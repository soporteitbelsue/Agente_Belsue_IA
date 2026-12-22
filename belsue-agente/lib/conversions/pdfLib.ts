import { readFile } from "node:fs/promises";
import type { PDFDocument } from "pdf-lib";
import { descifrarPdf } from "./qpdf";
import { ConversionError } from "./types";

function isEncryptedError(err: unknown): boolean {
  const name = (err as { constructor?: { name?: string } })?.constructor?.name;
  const message = err instanceof Error ? err.message : "";
  return name === "EncryptedPDFError" || /encrypt/i.test(message);
}

/**
 * Abre un PDF con pdf-lib y traduce sus errores a mensajes para el usuario.
 *
 * pdf-lib no sabe descifrar: si el PDF está cifrado se descifra antes con
 * qpdf. Los que solo tienen restricciones se abren sin más; los que piden
 * contraseña usan la que haya escrito el usuario o hacen que la pantalla la
 * pida.
 */
export async function loadPdf(
  path: string,
  displayName: string,
  password = "",
): Promise<PDFDocument> {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = await readFile(path);
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (!isEncryptedError(err)) {
      throw new ConversionError(
        `No se ha podido abrir «${displayName}». Puede estar dañado o incompleto.`,
      );
    }
  }
  const plain = await descifrarPdf(bytes, password, displayName);
  try {
    return await PDFDocument.load(plain, { updateMetadata: false });
  } catch {
    throw new ConversionError(
      `No se ha podido abrir «${displayName}». Puede estar dañado o incompleto.`,
    );
  }
}
