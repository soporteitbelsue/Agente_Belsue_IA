import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { descifrarPdf, proteccionPdf } from "./qpdf";
import { ConversionError, MB, NOT_A_PDF, SINGLE_FILE, looksLikePdf, type Conversion } from "./types";

/**
 * Quitar contraseña: devuelve el mismo PDF sin contraseña de apertura ni
 * restricciones (imprimir, copiar…). Hace falta conocer la contraseña; si el
 * PDF solo tiene restricciones, no.
 */
export const quitarContrasena: Conversion = {
  id: "quitar-contrasena",
  group: "seguridad",
  title: "Quitar contraseña",
  description: "Guarda una copia del PDF que se abre sin contraseña. Necesitas saberla.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 50 * MB,
  maxTotalBytes: 50 * MB,
  ...SINGLE_FILE,
  hint: "Hasta 50 MB. Si el PDF pide contraseña, te la preguntaremos al convertir. Tu original no cambia.",

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, password }) {
    const bytes = await readFile(inputPath!);
    const nombre = originalNames[0] ?? "el PDF";
    if ((await proteccionPdf(bytes, nombre)) === "ninguna") {
      throw new ConversionError("Este PDF no tiene contraseña ni restricciones: ya se puede usar tal cual.");
    }
    const plain = await descifrarPdf(bytes, password, nombre);
    const fileName = `${baseName}-sin-contraseña.pdf`;
    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, plain);
    return { path: outPath, fileName, mimeType: "application/pdf" };
  },
};
