import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { CellValue as ExcelValue, Worksheet } from "exceljs";
import { safeBaseName } from "./run";
import { ConversionError, MB, SINGLE_FILE, loadExcelJs, validateXlsx, type Conversion } from "./types";

type Formato = "es" | "int";

const pad = (n: number) => String(n).padStart(2, "0");

/** El valor de una celda como lo escribiría Excel en un CSV. */
export function cellToText(value: ExcelValue, formato: Formato): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    // exceljs da las fechas en UTC (Excel no guarda zona horaria).
    const d = `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
    const h = value.getUTCHours();
    const m = value.getUTCMinutes();
    return h || m ? `${d} ${pad(h)}:${pad(m)}` : d;
  }
  if (typeof value === "number") {
    const s = String(Number(value.toPrecision(15)));
    return formato === "es" ? s.replace(".", ",") : s;
  }
  if (typeof value === "boolean") {
    return formato === "es" ? (value ? "VERDADERO" : "FALSO") : value ? "TRUE" : "FALSE";
  }
  if (typeof value === "string") return value;
  if ("richText" in value) return value.richText.map((r) => r.text).join("");
  if ("formula" in value || "sharedFormula" in value) {
    return cellToText((value as { result?: ExcelValue }).result ?? null, formato);
  }
  if ("hyperlink" in value) return String((value as { text?: unknown }).text ?? value.hyperlink);
  if ("error" in value) return String(value.error);
  return "";
}

/** Una hoja entera como CSV (filas separadas por CRLF, como Excel). */
export function sheetToCsv(sheet: Worksheet, formato: Formato): string {
  const sep = formato === "es" ? ";" : ",";
  // Entre comillas solo lo que lo necesita (como hace Excel): el separador,
  // comillas, saltos de línea o espacios al principio o al final.
  const quote = (s: string) =>
    s.includes(sep) || /["\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  const lines: string[] = [];
  const cols = sheet.columnCount;
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= cols; c++) {
      const cell = row.getCell(c);
      // En una combinada el valor va solo en la primera celda, como en Excel.
      const tapada = cell.isMerged && cell.master !== cell;
      cells.push(tapada ? "" : quote(cellToText(cell.value, formato)));
    }
    lines.push(cells.join(sep));
  }
  // Las filas vacías del final no son datos.
  while (lines.length > 0 && lines[lines.length - 1]!.split(sep).every((c) => c === "")) lines.pop();
  return lines.join("\r\n") + (lines.length ? "\r\n" : "");
}

/** UTF-8 con BOM: así Excel abre bien las tildes y eñes al hacer doble clic. */
const BOM = "﻿";

export const excelToCsv: Conversion = {
  id: "excel-a-csv",
  group: "convertir",
  title: "Excel → CSV",
  description: "Pasa una hoja de Excel (.xlsx) a CSV, con tildes y eñes bien.",
  extensions: [".xlsx"],
  accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  maxBytes: 25 * MB,
  maxTotalBytes: 25 * MB,
  files: SINGLE_FILE.files,
  options: [
    {
      name: "hojas",
      label: "¿Qué hojas?",
      type: "select",
      default: "primera",
      choices: [
        { value: "primera", label: "Solo la primera hoja" },
        { value: "todas", label: "Todas las hojas (un CSV por hoja, en un .zip)" },
      ],
    },
    {
      name: "formato",
      label: "Formato",
      type: "select",
      default: "es",
      choices: [
        { value: "es", label: "Español: separado por ; y decimales con coma (1234,56)" },
        { value: "int", label: "Internacional: separado por , y decimales con punto (1234.56)" },
      ],
      help: "El español es el que abre bien el Excel de la oficina; el internacional, el que suelen pedir las webs y otros programas.",
    },
  ],
  hint: "Hasta 25 MB. Se guarda lo que se ve en cada celda (el resultado de las fórmulas, no la fórmula). Los .xls antiguos hay que guardarlos antes como .xlsx.",

  validate: validateXlsx,

  async convert({ inputPaths: [inputPath], workDir, baseName, options }) {
    const ExcelJS = await loadExcelJs();
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.readFile(inputPath!);
    } catch {
      throw new ConversionError("No se ha podido abrir el Excel. Puede estar dañado o protegido con contraseña.");
    }
    const formato: Formato = options.formato === "int" ? "int" : "es";
    const sheets = workbook.worksheets.filter((s) => s.state !== "hidden" && s.state !== "veryHidden");
    if (sheets.length === 0) throw new ConversionError("El Excel no tiene ninguna hoja visible.");

    if (options.hojas !== "todas" || sheets.length === 1) {
      const csv = sheetToCsv(sheets[0]!, formato);
      if (!csv) throw new ConversionError("La hoja está vacía: no hay nada que convertir.");
      const outPath = path.join(workDir, "resultado.csv");
      await writeFile(outPath, BOM + csv, "utf8");
      return { path: outPath, fileName: `${baseName}.csv`, mimeType: "text/csv; charset=utf-8" };
    }

    const { zipSync, strToU8 } = await import("fflate");
    const entries: Record<string, Uint8Array> = {};
    for (const sheet of sheets) {
      const csv = sheetToCsv(sheet, formato);
      if (!csv) continue;
      let name = `${baseName}-${safeBaseName(sheet.name)}.csv`;
      for (let n = 2; entries[name]; n++) name = `${baseName}-${safeBaseName(sheet.name)} (${n}).csv`;
      entries[name] = strToU8(BOM + csv);
    }
    if (Object.keys(entries).length === 0) throw new ConversionError("Todas las hojas están vacías.");
    const zipPath = path.join(workDir, "resultado.zip");
    await writeFile(zipPath, zipSync(entries, { level: 6 }));
    return { path: zipPath, fileName: `${baseName}-csv.zip`, mimeType: "application/zip" };
  },
};
