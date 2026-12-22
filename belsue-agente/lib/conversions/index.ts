/**
 * Registro de conversiones de la app "Transformar documentos".
 *
 * Para añadir una (JPG → PDF, unir PDF…): crear su archivo en esta carpeta
 * cumpliendo `Conversion` (ver types.ts) y añadirla a la lista. La pantalla y
 * la API la recogen solas.
 *
 * Solo servidor: las conversiones importan librerías de Node.
 */
import { csvToXlsx } from "./csvToXlsx";
import { pdfToJpg } from "./pdfToJpg";
import type { Conversion, ConversionSummary } from "./types";

export const CONVERSIONS: readonly Conversion[] = [pdfToJpg, csvToXlsx];

export function getConversion(id: string): Conversion | undefined {
  return CONVERSIONS.find((c) => c.id === id);
}

/** Lo que necesita la pantalla, sin las funciones (no viajan al navegador). */
export function conversionSummaries(): ConversionSummary[] {
  return CONVERSIONS.map(({ id, title, description, extensions, accept, maxBytes, hint }) => ({
    id,
    title,
    description,
    extensions,
    accept,
    maxBytes,
    hint,
  }));
}
