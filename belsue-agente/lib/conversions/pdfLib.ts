import { readFile } from "node:fs/promises";
import type { PDFDocument } from "pdf-lib";
import { ConversionError } from "./types";

/**
 * Abre un PDF con pdf-lib y traduce sus errores a mensajes para el usuario.
 *
 * Un PDF cifrado (con contraseña de apertura o solo de permisos) se rechaza:
 * pdf-lib no sabe descifrar, y copiar sus páginas daría un documento ilegible.
 */
export async function loadPdf(path: string, displayName: string): Promise<PDFDocument> {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = await readFile(path);
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    const name = (err as { name?: string; constructor?: { name?: string } })?.constructor?.name;
    const message = err instanceof Error ? err.message : "";
    if (name === "EncryptedPDFError" || /encrypt/i.test(message)) {
      throw new ConversionError(
        `«${displayName}» está protegido con contraseña o tiene restricciones. Quítaselas y vuelve a intentarlo.`,
      );
    }
    throw new ConversionError(
      `No se ha podido abrir «${displayName}». Puede estar dañado o incompleto.`,
    );
  }
}
