import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cifrarPdf, descifrarPdf, proteccionPdf } from "./qpdf";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

/** Mínimo razonable; el máximo lo pone el formato (127 bytes en AES-256). */
export const MIN_NEW_PASSWORD = 4;
const MAX_NEW_PASSWORD_BYTES = 127;

/**
 * Proteger PDF: guarda una copia que pide contraseña al abrirla (AES-256).
 * Opcionalmente, además, no deja imprimir, copiar el texto ni modificarlo.
 * La contraseña no se guarda ni se registra en ningún sitio.
 */
export const protegerPdf: Conversion = {
  id: "proteger-pdf",
  group: "seguridad",
  title: "Proteger PDF",
  description: "Guarda una copia del PDF que pide contraseña para abrirse.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 50 * MB,
  maxTotalBytes: 50 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "permisos",
      label: "Con la contraseña, ¿qué se puede hacer?",
      type: "select",
      default: "todo",
      choices: [
        { value: "todo", label: "Todo: verlo, imprimirlo y copiar el texto" },
        { value: "solo-ver", label: "Solo verlo: sin imprimir, copiar ni modificar" },
      ],
      help: "«Solo verlo» lo respetan Adobe, Edge y Chrome, pero algunos programas lo ignoran: no lo uses como única protección de algo delicado.",
    },
  ],
  hint: "Hasta 50 MB. Al convertir te pediremos la contraseña nueva dos veces. Apúntala: si se pierde, no hay forma de recuperarla.",
  newPassword: true,

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, options, password, newPassword }) {
    if (newPassword.length < MIN_NEW_PASSWORD) {
      throw new ConversionError(`La contraseña nueva tiene que tener al menos ${MIN_NEW_PASSWORD} caracteres.`, 400);
    }
    if (Buffer.byteLength(newPassword, "utf8") > MAX_NEW_PASSWORD_BYTES) {
      throw new ConversionError("La contraseña nueva es demasiado larga. Usa una más corta.", 400);
    }
    const nombre = originalNames[0] ?? "el PDF";
    let bytes: Uint8Array = await readFile(inputPath!);
    // Si ya estaba protegido, primero se abre (con su contraseña actual).
    if ((await proteccionPdf(bytes, nombre)) !== "ninguna") {
      bytes = await descifrarPdf(bytes, password, nombre);
    }
    const protegido = await cifrarPdf(bytes, newPassword, options.permisos === "solo-ver");
    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, protegido);
    return { path: outPath, fileName: `${baseName}-protegido.pdf`, mimeType: "application/pdf" };
  },
};
