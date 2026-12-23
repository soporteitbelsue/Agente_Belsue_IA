/**
 * Registro de conversiones de la app "Transformar documentos".
 *
 * Para añadir una: crear su archivo en esta carpeta cumpliendo `Conversion`
 * (ver types.ts) y añadirla a la lista. La pantalla y la API la recogen
 * solas, también si admite varios archivos u opciones.
 *
 * Solo servidor: las conversiones importan librerías de Node.
 */
import { comprimirPdf } from "./comprimirPdf";
import { csvToXlsx } from "./csvToXlsx";
import { excelToCsv } from "./excelToCsv";
import { excelToPdf } from "./excelToPdf";
import { imagesToPdf } from "./imagesToPdf";
import { mergePdf } from "./mergePdf";
import { ocrConversion } from "./ocrPdf";
import { organizarPdf } from "./organizarPdf";
import { pdfToExcel } from "./pdfToExcel";
import { pdfToJpg } from "./pdfToJpg";
import { protegerPdf } from "./protegerPdf";
import { quitarContrasena } from "./quitarContrasena";
import { splitPdf } from "./splitPdf";
import type { Conversion, ConversionOption, ConversionSummary } from "./types";

/** En el orden en que salen en pantalla (agrupadas por `group`). */
export const CONVERSIONS: readonly Conversion[] = [
  // Cambiar de formato
  pdfToJpg,
  imagesToPdf,
  pdfToExcel,
  excelToPdf,
  csvToXlsx,
  excelToCsv,
  // Organizar y reducir PDF
  mergePdf,
  splitPdf,
  organizarPdf,
  comprimirPdf,
  // Contraseñas y texto
  quitarContrasena,
  protegerPdf,
  ocrConversion,
];

export function getConversion(id: string): Conversion | undefined {
  return CONVERSIONS.find((c) => c.id === id);
}

/** Lo que necesita la pantalla, sin las funciones (no viajan al navegador). */
export function conversionSummaries(): ConversionSummary[] {
  return CONVERSIONS.map(
    ({ id, group, title, description, extensions, accept, maxBytes, maxTotalBytes, files, options, hint, newPassword, slow }) => ({
      id,
      group,
      newPassword: newPassword ?? false,
      slow: slow ?? false,
      title,
      description,
      extensions,
      accept,
      maxBytes,
      maxTotalBytes,
      files,
      options,
      hint,
    }),
  );
}

/** ¿Se muestra esta opción con los valores elegidos? */
export function optionVisible(option: ConversionOption, values: Record<string, string>): boolean {
  return !option.showWhen || values[option.showWhen.name] === option.showWhen.value;
}

/**
 * Lee las opciones que manda el navegador y las deja en valores válidos:
 * en un desplegable, solo uno de sus valores; en un texto, recortado. Lo que
 * no corresponde a ninguna opción se ignora.
 */
export function readOptions(
  conversion: Conversion,
  raw: (name: string) => string | null,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const option of conversion.options) {
    const given = raw(option.name)?.trim() ?? "";
    if (option.type === "select") {
      const valid = option.choices?.some((c) => c.value === given);
      values[option.name] = valid ? given : (option.default ?? option.choices?.[0]?.value ?? "");
    } else {
      // La lista de páginas de un PDF largo ("12,3@90,4,…") es más larga que un texto normal.
      values[option.name] = (given || option.default || "").slice(0, option.type === "paginas" ? 4000 : 200);
    }
  }
  for (const option of conversion.options) {
    if (!optionVisible(option, values)) delete values[option.name];
  }
  return values;
}
