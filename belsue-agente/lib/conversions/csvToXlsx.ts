import { readFile } from "node:fs/promises";
import path from "node:path";
import { ConversionError, MB, SINGLE_FILE, type Conversion } from "./types";

/** Límites de una hoja de Excel. */
const EXCEL_MAX_ROWS = 1_048_576;
const EXCEL_MAX_COLS = 16_384;
/** Tope de caracteres de una celda en Excel. */
const EXCEL_MAX_CELL = 32_767;

/** Separadores que se prueban, por orden de preferencia en caso de empate. */
const DELIMITERS = [";", ",", "\t", "|"] as const;

// ---------------------------------------------------------------------------
// Texto: de bytes a string respetando tildes y eñes
// ---------------------------------------------------------------------------

/**
 * Decodifica el CSV. Se aceptan las codificaciones que salen de verdad en la
 * oficina:
 *  - UTF-8, con o sin BOM ("CSV UTF-8" de Excel, la mayoría de programas).
 *  - UTF-16 con BOM ("Texto Unicode" de Excel).
 *  - Windows-1252, que es lo que guarda Excel en español como "CSV (delimitado
 *    por comas)". Si el archivo no es UTF-8 válido, se lee así: es la única
 *    forma de que "Peñalver" no salga como "PeÃ±alver" ni como "Pe�alver".
 */
export function decodeCsv(bytes: Buffer): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch {
      // Node sin ICU completo: latin1 coincide con Windows-1252 en todas las
      // letras españolas (solo cambian €, comillas tipográficas y poco más).
      return bytes.toString("latin1");
    }
  }
}

// ---------------------------------------------------------------------------
// Lectura del CSV
// ---------------------------------------------------------------------------

/**
 * Parte el texto en filas y campos (RFC 4180): campos entre comillas, comillas
 * dobladas ("") dentro de ellos, y saltos de línea dentro de un campo. Acepta
 * finales de línea de Windows, Unix y Mac antiguo.
 *
 * `maxRows` corta la lectura (para la muestra con la que se detecta el
 * separador).
 */
export function parseCsv(text: string, delimiter: string, maxRows = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const n = text.length;

  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };

  while (i < n && rows.length < maxRows) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }

    if (ch === '"' && field === "") {
      inQuotes = true;
      i++;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      i++;
    } else if (ch === "\r" || ch === "\n") {
      endRow();
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }

  // Última fila sin salto de línea final (o comillas sin cerrar: nos
  // quedamos con lo leído en vez de perder la fila).
  if (rows.length < maxRows && (field !== "" || row.length > 0 || inQuotes)) {
    endRow();
  }
  return rows;
}

/**
 * Elige el separador probando cada candidato sobre las primeras filas: gana el
 * que da el mismo número de columnas (más de una) en más filas. A igualdad,
 * el que da más columnas, y luego el orden de DELIMITERS (el punto y coma
 * primero, que es el habitual en España).
 */
export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 64 * 1024);
  let best: { delimiter: string; score: number } = { delimiter: ";", score: -1 };

  for (const delimiter of DELIMITERS) {
    const rows = parseCsv(sample, delimiter, 50).filter(
      (r) => !(r.length === 1 && r[0] === ""),
    );
    if (rows.length === 0) continue;

    const counts = new Map<number, number>();
    for (const r of rows) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    let mode = 0;
    let modeRows = 0;
    for (const [cols, times] of counts) {
      if (times > modeRows || (times === modeRows && cols > mode)) {
        mode = cols;
        modeRows = times;
      }
    }
    if (mode <= 1) continue;

    const score = modeRows * 100_000 + mode;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

/** Caracteres de control que el XML de un .xlsx no admite (se quitan). */
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/** Nombre de hoja válido en Excel: 31 caracteres, sin []:*?/\ . */
function sheetName(baseName: string): string {
  const name = baseName.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31);
  return name || "Hoja1";
}

// ---------------------------------------------------------------------------
// La conversión
// ---------------------------------------------------------------------------

/**
 * CSV → Excel (.xlsx). Todas las celdas se guardan como TEXTO, a propósito:
 * así no se pierden los ceros a la izquierda de NIF, códigos postales,
 * pólizas o cuentas, ni Excel reinterpreta "1.234" o "03/04" a su manera. Las
 * columnas llevan además formato Texto, para que lo que se escriba después en
 * ellas tampoco se transforme.
 *
 * Un valor que empiece por "=" se queda como texto: nunca se convierte en
 * fórmula.
 */
export const csvToXlsx: Conversion = {
  id: "csv-a-excel",
  group: "convertir",
  title: "CSV → Excel",
  description: "Pasa un archivo CSV a una hoja de Excel (.xlsx), con tildes y eñes bien.",
  extensions: [".csv", ".txt"],
  accept: ".csv,.txt,text/csv,text/plain",
  maxBytes: 25 * MB,
  maxTotalBytes: 25 * MB,
  ...SINGLE_FILE,
  hint: "Hasta 25 MB. El separador (; o ,) y la codificación se detectan solos. Las celdas se guardan como texto para no perder ceros a la izquierda.",

  validate(head) {
    if (head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b) {
      return "Este archivo es un Excel o un archivo comprimido, no un CSV. Si ya es .xlsx, no hace falta convertirlo.";
    }
    if (head.subarray(0, 1024).includes("%PDF-")) {
      return "Este archivo es un PDF, no un CSV.";
    }
    const utf16 =
      (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff);
    if (!utf16 && head.includes(0)) {
      return "El archivo no parece un CSV de texto. Comprueba que no sea otro tipo de archivo con la extensión cambiada.";
    }
    return null;
  },

  async convert({ inputPaths: [inputPath], workDir, baseName }) {
    const text = decodeCsv(await readFile(inputPath!));
    const delimiter = detectDelimiter(text);
    const rows = parseCsv(text, delimiter);

    // Las líneas vacías del final (muy habituales) no son datos.
    while (rows.length > 0 && rows[rows.length - 1]!.every((c) => c.trim() === "")) {
      rows.pop();
    }
    if (rows.length === 0) {
      throw new ConversionError("El CSV está vacío: no hay ninguna fila que convertir.");
    }
    if (rows.length > EXCEL_MAX_ROWS) {
      throw new ConversionError(
        `El CSV tiene ${rows.length.toLocaleString("es-ES")} filas y Excel admite como máximo ${EXCEL_MAX_ROWS.toLocaleString("es-ES")}.`,
      );
    }

    const columns = rows.reduce((max, r) => Math.max(max, r.length), 0);
    if (columns > EXCEL_MAX_COLS) {
      throw new ConversionError(
        `El CSV tiene ${columns.toLocaleString("es-ES")} columnas y Excel admite como máximo ${EXCEL_MAX_COLS.toLocaleString("es-ES")}.`,
      );
    }

    // Ancho de cada columna según su contenido (con tope), como haría un
    // doble clic en el borde de la columna.
    const widths = new Array<number>(columns).fill(8);
    for (const r of rows.slice(0, 2000)) {
      r.forEach((cell, c) => {
        const longest = Math.max(...cell.split(/\r?\n/).map((l) => l.length));
        widths[c] = Math.min(60, Math.max(widths[c]!, longest + 2));
      });
    }

    // exceljs es CommonJS: según quién lo cargue llega con o sin `default`.
    const mod = (await import("exceljs")) as typeof import("exceljs") & {
      default?: typeof import("exceljs");
    };
    const ExcelJS = mod.default ?? mod;
    const outPath = path.join(workDir, "resultado.xlsx");
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      filename: outPath,
      useStyles: true,
      useSharedStrings: false,
    });
    const sheet = workbook.addWorksheet(sheetName(baseName));
    sheet.columns = widths.map((width) => ({ width, style: { numFmt: "@" } }));

    for (const r of rows) {
      const values = r.map((cell) => {
        const clean = cell.replace(INVALID_XML, "");
        return clean.length > EXCEL_MAX_CELL ? clean.slice(0, EXCEL_MAX_CELL) : clean;
      });
      const row = sheet.addRow(values);
      // Celdas con saltos de línea: que se vean en varias líneas.
      if (values.some((v) => v.includes("\n"))) {
        row.alignment = { wrapText: true, vertical: "top" };
      }
      row.commit();
    }
    sheet.commit();
    await workbook.commit();

    return {
      path: outPath,
      fileName: `${baseName}.xlsx`,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  },
};
