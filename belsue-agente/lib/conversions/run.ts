import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ConversionError, type Conversion } from "./types";

/**
 * Ejecución de una conversión: carpeta temporal propia, límite de trabajos a
 * la vez y limpieza garantizada.
 *
 * Los archivos de los clientes no se guardan: se escriben en una carpeta
 * temporal, se convierten, el resultado se lee a memoria para devolverlo y la
 * carpeta se borra entera, haya ido bien o mal.
 */

const PREFIX = "belsue-conversion-";

/** Conversiones simultáneas: el VPS tiene 4 GB y los comparte con la base de datos. */
const MAX_CONCURRENT = 2;
let running = 0;

/** Restos de más de una hora (si el proceso se cayó a mitad) se barren. */
const STALE_MS = 60 * 60 * 1000;

/** Nombre del archivo subido sin extensión, apto para nombrar la descarga. */
export function safeBaseName(fileName: string): string {
  const base = path
    .basename(fileName.replace(/\\/g, "/"))
    .replace(/\.[^.]*$/, "")
    // Fuera caracteres de control y los que Windows no admite en un nombre.
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return base || "documento";
}

/** Borra carpetas temporales huérfanas de conversiones anteriores. */
async function sweepStale(): Promise<void> {
  const tmp = os.tmpdir();
  let entries: string[];
  try {
    entries = await readdir(tmp);
  } catch {
    return;
  }
  const now = Date.now();
  await Promise.all(
    entries
      .filter((e) => e.startsWith(PREFIX))
      .map(async (e) => {
        const dir = path.join(tmp, e);
        try {
          const { mtimeMs } = await stat(dir);
          if (now - mtimeMs > STALE_MS) await rm(dir, { recursive: true, force: true });
        } catch {
          // Otro proceso la acaba de borrar: nada que hacer.
        }
      }),
  );
}

export interface ConversionResult {
  data: Buffer;
  fileName: string;
  mimeType: string;
}

/**
 * Convierte `input` con `conversion`. Lanza ConversionError con un mensaje
 * para el usuario si el servidor está ocupado o la conversión lo rechaza.
 */
export async function runConversion(
  conversion: Conversion,
  input: Buffer,
  originalName: string,
): Promise<ConversionResult> {
  if (running >= MAX_CONCURRENT) {
    throw new ConversionError(
      "El servidor está ocupado con otras conversiones. Inténtalo de nuevo en unos segundos.",
      503,
    );
  }
  running++;

  let workDir: string | null = null;
  try {
    void sweepStale();
    workDir = await mkdtemp(path.join(os.tmpdir(), PREFIX));

    // El archivo se guarda con un nombre fijo, nunca con el que trae: así el
    // nombre del usuario no interviene en ninguna ruta del servidor.
    const ext = conversion.extensions[0] ?? "";
    const inputPath = path.join(workDir, `entrada${ext}`);
    await writeFile(inputPath, input);

    const output = await conversion.convert({
      inputPath,
      workDir,
      baseName: safeBaseName(originalName),
    });

    // Comprobación de seguridad: el resultado tiene que estar en la carpeta.
    const resolved = path.resolve(output.path);
    if (!resolved.startsWith(path.resolve(workDir) + path.sep)) {
      throw new Error("La conversión devolvió un archivo fuera de su carpeta temporal.");
    }

    return {
      data: await readFile(resolved),
      fileName: output.fileName,
      mimeType: output.mimeType,
    };
  } finally {
    running--;
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch((err) => {
        console.error("[apps] No se pudo borrar la carpeta temporal:", err);
      });
    }
  }
}
