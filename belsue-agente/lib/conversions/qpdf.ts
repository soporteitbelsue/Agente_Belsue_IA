import path from "node:path";
import { Worker } from "node:worker_threads";
import { ConversionError } from "./types";

/**
 * qpdf (compilado a WebAssembly, paquete npm @neslinesli93/qpdf-wasm) para
 * quitar contraseñas y restricciones de los PDF. Funciona en este servidor,
 * sin red ni programas del sistema.
 *
 * Cada llamada va en un hilo aparte: el módulo escribe directamente en la
 * consola y fija process.exitCode al terminar, y así nada de eso toca el
 * servidor. Además se puede cortar si tarda demasiado.
 *
 * La app arranca desde la carpeta del proyecto (`npm start`, también en el
 * contenedor del VPS), así que el paquete se busca desde ahí y no lo empaqueta
 * webpack.
 */
const QPDF_DIR = path.join(process.cwd(), "node_modules", "@neslinesli93", "qpdf-wasm", "dist");

const TIMEOUT_MS = 60_000;

const WORKER_CODE = `
const { parentPort, workerData } = require("node:worker_threads");
// Nunca a la red: el WebAssembly se lee del disco.
globalThis.fetch = () => Promise.reject(new Error("qpdf no puede usar la red"));
(async () => {
  const mod = require(workerData.js);
  const createModule = mod.default || mod;
  const qpdf = await createModule({ locateFile: () => workerData.wasm, noInitialRun: true, thisProgram: "qpdf" });
  qpdf.FS.writeFile("/entrada.pdf", workerData.input);
  let code;
  try {
    code = qpdf.callMain(workerData.args);
  } catch (e) {
    code = e && typeof e.status === "number" ? e.status : 2;
  }
  let output = null;
  try {
    output = qpdf.FS.readFile("/salida.pdf");
  } catch {}
  parentPort.postMessage({ code, output });
})().catch((e) => parentPort.postMessage({ code: -1, fatal: String((e && e.message) || e) }));
`;

interface QpdfResult {
  code: number;
  /** Lo que qpdf escribe en la consola (errores y avisos). Puede incluir la contraseña: no registrar. */
  messages: string;
  output: Uint8Array | null;
}

/** Ejecuta qpdf sobre `input` (que ve como /entrada.pdf; el resultado, en /salida.pdf). */
function runQpdf(args: string[], input: Uint8Array): Promise<QpdfResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_CODE, {
      eval: true,
      stdout: true,
      stderr: true,
      workerData: {
        js: path.join(QPDF_DIR, "qpdf.js"),
        wasm: path.join(QPDF_DIR, "qpdf.wasm"),
        args,
        input,
      },
    });
    let messages = "";
    worker.stdout.on("data", (d) => (messages += String(d)));
    worker.stderr.on("data", (d) => (messages += String(d)));

    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new ConversionError("El PDF está tardando demasiado en procesarse. Prueba con uno más pequeño.")),
        ),
      TIMEOUT_MS,
    );

    worker.on("message", (msg: { code: number; output: Uint8Array | null; fatal?: string }) => {
      if (msg.fatal) {
        finish(() => reject(new Error(`qpdf no ha arrancado: ${msg.fatal}`)));
        return;
      }
      // La salida de consola puede llegar justo después del mensaje.
      setImmediate(() => finish(() => resolve({ code: msg.code, messages, output: msg.output })));
    });
    worker.on("error", (err) => finish(() => reject(err)));
    worker.on("exit", (code) =>
      finish(() => reject(new Error(`qpdf ha terminado sin responder (código ${code})`))),
    );
  });
}

/**
 * Cómo está protegido un PDF:
 * - "ninguna": no está cifrado.
 * - "restricciones": cifrado solo con contraseña de propietario (no imprimir,
 *   no copiar…); se abre sin contraseña y se puede quitar sin ella.
 * - "contrasena": hace falta contraseña para abrirlo.
 */
export type Proteccion = "ninguna" | "restricciones" | "contrasena";

export async function proteccionPdf(input: Uint8Array, displayName: string): Promise<Proteccion> {
  // En esta versión de qpdf, --requires-password e --is-encrypted fallan sin
  // contraseña en vez de dar su código; --show-encryption sí distingue los
  // tres casos. (Su salida incluye la contraseña: nunca se registra.)
  const { code, messages } = await runQpdf(["--show-encryption", "/entrada.pdf"], input);
  if (/invalid password/i.test(messages)) return "contrasena";
  if (code === 0) return /not encrypted/i.test(messages) ? "ninguna" : "restricciones";
  throw new ConversionError(
    `No se ha podido abrir «${displayName}». Puede estar dañado o incompleto.`,
  );
}

/**
 * Devuelve el PDF sin cifrado. `password` puede ir vacía (basta para los que
 * solo tienen restricciones). Si la contraseña falta o no es correcta, lanza
 * un ConversionError marcado para que la pantalla la pida.
 *
 * Si la contraseña no vale, se prueba sin ella: al unir varios PDF se escribe
 * una sola contraseña, y los que solo tienen restricciones la rechazan.
 */
export async function descifrarPdf(
  input: Uint8Array,
  password: string,
  displayName: string,
): Promise<Uint8Array> {
  const decrypt = (pw: string) =>
    runQpdf([...(pw ? [`--password=${pw}`] : []), "--decrypt", "/entrada.pdf", "/salida.pdf"], input);

  let { code, messages, output } = await decrypt(password);
  if (password && /invalid password/i.test(messages)) {
    ({ code, messages, output } = await decrypt(""));
  }

  if (/invalid password/i.test(messages)) {
    throw new ConversionError(
      password
        ? `La contraseña de «${displayName}» no es correcta. Revísala (mayúsculas, acentos, espacios) y vuelve a intentarlo.`
        : `«${displayName}» está protegido con contraseña. Escríbela para continuar.`,
      422,
      "contrasena",
    );
  }
  // 0 = bien; 3 = bien con avisos (PDF algo irregular, pero el resultado vale).
  if ((code === 0 || code === 3) && output && output.length > 0) return output;
  throw new ConversionError(
    `No se ha podido abrir «${displayName}». Puede estar dañado o incompleto.`,
  );
}

/**
 * Cifra un PDF (ya sin cifrar) con AES-256. `userPassword` es la que pide al
 * abrirlo. Con `restringir`, además no deja imprimir, copiar ni modificar: la
 * contraseña de propietario es otra, aleatoria, que no se guarda en ningún
 * sitio (si fuera la misma, al abrirlo con ella se podría hacer de todo).
 */
export async function cifrarPdf(
  input: Uint8Array,
  userPassword: string,
  restringir: boolean,
): Promise<Uint8Array> {
  const { randomBytes } = await import("node:crypto");
  const ownerPassword = restringir ? randomBytes(24).toString("base64url") : userPassword;
  const args = [
    "--encrypt",
    `--user-password=${userPassword}`,
    `--owner-password=${ownerPassword}`,
    "--bits=256",
    ...(restringir ? ["--print=none", "--extract=n", "--modify=none"] : []),
    "--",
    "/entrada.pdf",
    "/salida.pdf",
  ];
  const { code, output } = await runQpdf(args, input);
  if ((code === 0 || code === 3) && output && output.length > 0) return output;
  throw new Error(`qpdf no ha podido cifrar el PDF (código ${code})`);
}

/**
 * Compresión sin pérdida: agrupa los objetos en flujos comprimidos y vuelve a
 * comprimir todo lo que ya iba comprimido al nivel máximo. No toca la calidad.
 */
export async function optimizarPdf(input: Uint8Array): Promise<Uint8Array> {
  const { code, output } = await runQpdf(
    [
      "--object-streams=generate",
      "--compress-streams=y",
      "--recompress-flate",
      "--compression-level=9",
      "--remove-unreferenced-resources=yes",
      "/entrada.pdf",
      "/salida.pdf",
    ],
    input,
  );
  if ((code === 0 || code === 3) && output && output.length > 0) return output;
  throw new Error(`qpdf no ha podido optimizar el PDF (código ${code})`);
}
