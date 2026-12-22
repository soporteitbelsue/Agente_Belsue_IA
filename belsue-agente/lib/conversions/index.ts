/**
 * Registro de conversiones de la app "Transformar documentos".
 *
 * Para añadir una: crear su archivo en esta carpeta cumpliendo `Conversion`
 * (ver types.ts) y añadirla a la lista. La pantalla y la API la recogen
 * solas, también si admite varios archivos u opciones.
 *
 * Solo servidor: las conversiones importan librerías de Node.
 */
import { csvToXlsx } from "./csvToXlsx";
import { imagesToPdf } from "./imagesToPdf";
import { mergePdf } from "./mergePdf";
import { pdfToJpg } from "./pdfToJpg";
import { quitarContrasena } from "./quitarContrasena";
import { splitPdf } from "./splitPdf";
import type { Conversion, ConversionOption, ConversionSummary } from "./types";

/** En el orden en que salen en pantalla. */
export const CONVERSIONS: readonly Conversion[] = [
  pdfToJpg,
  imagesToPdf,
  mergePdf,
  splitPdf,
  quitarContrasena,
  csvToXlsx,
];

export function getConversion(id: string): Conversion | undefined {
  return CONVERSIONS.find((c) => c.id === id);
}

/** Lo que necesita la pantalla, sin las funciones (no viajan al navegador). */
export function conversionSummaries(): ConversionSummary[] {
  return CONVERSIONS.map(
    ({ id, title, description, extensions, accept, maxBytes, maxTotalBytes, files, options, hint, asksPassword }) => ({
      id,
      title,
      description,
      extensions,
      accept,
      maxBytes,
      maxTotalBytes,
      files,
      options,
      hint,
      asksPassword: asksPassword ?? false,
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
      values[option.name] = (given || option.default || "").slice(0, 200);
    }
  }
  for (const option of conversion.options) {
    if (!optionVisible(option, values)) delete values[option.name];
  }
  return values;
}
