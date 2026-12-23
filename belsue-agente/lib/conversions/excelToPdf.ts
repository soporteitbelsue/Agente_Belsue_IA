import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Cell, CellValue as ExcelValue, Worksheet } from "exceljs";
import type { PDFFont, PDFPage, RGB } from "pdf-lib";
import { cellToText } from "./excelToCsv";
import { ConversionError, MB, loadExcelJs, validateXlsx, type Conversion } from "./types";

/**
 * Excel → PDF: dibuja cada hoja como una tabla, con sus anchos de columna,
 * negritas, colores de fondo, alineación y celdas combinadas, ajustada al
 * ancho de la página (como "Ajustar todas las columnas en una página" de
 * Excel). No incluye gráficos ni imágenes.
 */

const MAX_ROWS = 5000;
const MAX_COLS = 200;
const MAX_PAGES = 500;

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 36;
const FOOTER = 16;
const PAD = 2.5;

// ---------------------------------------------------------------------------
// Formatos de número, a la española
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

/** Aplica lo esencial de un formato de Excel: decimales, miles, %, € y fechas. */
export function formatValue(value: ExcelValue, numFmt: string | undefined): string {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    if ("formula" in value || "sharedFormula" in value) {
      return formatValue((value as { result?: ExcelValue }).result ?? null, numFmt);
    }
    return cellToText(value, "es");
  }
  const fmt = (numFmt ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, (m) => (m.includes("€") ? "€" : ""));
  if (typeof value === "number" && /[dmy]{1,4}/i.test(fmt) && !/0/.test(fmt) && value > 0 && value < 2958466) {
    // Número de serie de fecha de Excel (días desde 1899-12-30).
    return formatValue(new Date(Math.round((value - 25569) * 86400000)), numFmt);
  }
  if (value instanceof Date) {
    const d = `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
    const withTime = /h/i.test(fmt) || value.getUTCHours() || value.getUTCMinutes();
    return withTime ? `${d} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}` : d;
  }
  if (typeof value !== "number") return cellToText(value, "es");

  const section = fmt.split(";")[0] ?? "";
  const percent = section.includes("%");
  const decimals = /\.(0+)/.exec(section)?.[1]?.length ?? (section && /0/.test(section) ? 0 : undefined);
  const grouping = section.includes(",") || section.includes("€");
  const n = percent ? value * 100 : value;
  const text =
    decimals === undefined
      ? String(Number(n.toPrecision(15))).replace(".", ",")
      : new Intl.NumberFormat("es-ES", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
          useGrouping: grouping ? "always" : false,
        } as Intl.NumberFormatOptions).format(n);
  return `${text}${percent ? " %" : ""}${section.includes("€") ? " €" : ""}`;
}

// ---------------------------------------------------------------------------
// Dibujo
// ---------------------------------------------------------------------------

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

/** Las fuentes estándar del PDF solo tienen los caracteres de Windows-1252: el resto se cambia. */
function makeSafe(font: PDFFont) {
  const cache = new Map<string, boolean>();
  return (text: string) =>
    Array.from(text.replace(/\t/g, " ").replace(/\r\n?/g, "\n"))
      .map((ch) => {
        if (ch === "\n") return ch;
        let ok = cache.get(ch);
        if (ok === undefined) {
          try {
            font.encodeText(ch);
            ok = true;
          } catch {
            ok = false;
          }
          cache.set(ch, ok);
        }
        return ok ? ch : "?";
      })
      .join("");
}

/** Color ARGB de Excel ("FF1F4E79") a RGB de pdf-lib. Null si no hay o es transparente. */
async function argb(color: { argb?: string } | undefined): Promise<RGB | null> {
  const hex = color?.argb;
  if (!hex || !/^[0-9a-f]{8}$/i.test(hex) || hex.slice(0, 2) === "00") return null;
  const { rgb } = await import("pdf-lib");
  const [r, g, b] = [2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return rgb(r!, g!, b!);
}

/** Parte un texto en líneas que quepan en `width`. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && font.widthOfTextAtSize(next.trimEnd(), size) > width) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** Ancho de columna de Excel (en caracteres) a puntos. */
const colPoints = (chars: number | undefined) => ((chars ?? 8.43) * 7 + 5) * 0.75;

interface Layout {
  cols: number[]; // índices de columna visibles (base 1)
  colX: Map<number, number>; // x (sin escalar) del borde izquierdo
  colW: Map<number, number>;
  rows: number[];
  rowH: Map<number, number>;
  width: number;
  /** Celdas combinadas: maestra → hasta qué fila/columna llega. */
  merges: Map<string, { r2: number; c2: number }>;
  /** Celdas tapadas por una combinación (no se dibujan). */
  covered: Set<string>;
}

function hasValue(v: ExcelValue): boolean {
  return v !== null && v !== undefined && !(typeof v === "string" && v === "");
}

function layoutOf(sheet: Worksheet): Layout | null {
  let lastRow = 0;
  let lastCol = 0;
  sheet.eachRow({ includeEmpty: false }, (row, r) => {
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (hasValue(cell.value) || cell.fill?.type === "pattern") {
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, c);
      }
    });
  });
  if (lastRow === 0) return null;
  if (lastRow > MAX_ROWS) {
    throw new ConversionError(
      `La hoja «${sheet.name}» tiene ${lastRow.toLocaleString("es-ES")} filas y el máximo es ${MAX_ROWS.toLocaleString("es-ES")}.`,
    );
  }
  if (lastCol > MAX_COLS) {
    throw new ConversionError(`La hoja «${sheet.name}» tiene ${lastCol} columnas y el máximo es ${MAX_COLS}.`);
  }

  const merges = new Map<string, { r2: number; c2: number }>();
  const covered = new Set<string>();
  const decode = (ref: string) => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
    const c = [...m[1]!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    return { r: Number(m[2]), c };
  };
  const model = sheet.model as { merges?: string[] };
  for (const range of model.merges ?? []) {
    const [a, b] = range.split(":");
    if (!a || !b) continue;
    const s = decode(a);
    const e = decode(b);
    merges.set(`${s.r}:${s.c}`, { r2: e.r, c2: e.c });
    for (let r = s.r; r <= e.r; r++) for (let c = s.c; c <= e.c; c++) if (r !== s.r || c !== s.c) covered.add(`${r}:${c}`);
    lastRow = Math.max(lastRow, Math.min(e.r, MAX_ROWS));
    lastCol = Math.max(lastCol, Math.min(e.c, MAX_COLS));
  }

  const cols: number[] = [];
  const colX = new Map<number, number>();
  const colW = new Map<number, number>();
  let x = 0;
  for (let c = 1; c <= lastCol; c++) {
    const col = sheet.getColumn(c);
    if (col.hidden) continue;
    const w = colPoints(col.width);
    cols.push(c);
    colX.set(c, x);
    colW.set(c, w);
    x += w;
  }
  const rows: number[] = [];
  const rowH = new Map<number, number>();
  for (let r = 1; r <= lastRow; r++) {
    const row = sheet.getRow(r);
    if (row.hidden) continue;
    rows.push(r);
    rowH.set(r, row.height || 15);
  }
  return { cols, colX, colW, rows, rowH, width: x, merges, covered };
}

/**
 * Filas sin alto fijo con celdas de «Ajustar texto»: Excel las agranda para
 * que se vea todo; aquí igual.
 */
function autoRowHeights(sheet: Worksheet, L: Layout, fonts: Fonts): void {
  const safe = makeSafe(fonts.regular);
  for (const r of L.rows) {
    const row = sheet.getRow(r);
    if (row.height) continue;
    let needed = L.rowH.get(r)!;
    for (const c of L.cols) {
      if (L.covered.has(`${r}:${c}`) || L.merges.has(`${r}:${c}`)) continue;
      const cell = row.getCell(c);
      if (!cell.alignment?.wrapText || !hasValue(cell.value)) continue;
      const f = cell.font ?? {};
      const font = f.bold ? fonts.bold : fonts.regular;
      const size = f.size ?? 11;
      const lines = wrap(safe(formatValue(cell.value, cell.numFmt)), font, size, L.colW.get(c)! - 2 * PAD);
      needed = Math.max(needed, lines.length * size * 1.15 + 2 * PAD + 1);
    }
    L.rowH.set(r, Math.min(needed, 400));
  }
}

async function drawSheet(
  doc: import("pdf-lib").PDFDocument,
  sheet: Worksheet,
  fonts: Fonts,
  orientation: string,
  grid: boolean,
): Promise<number> {
  const L = layoutOf(sheet);
  if (!L) return 0;
  autoRowHeights(sheet, L, fonts);
  const { rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = await import("pdf-lib");

  const portraitW = A4.w - 2 * MARGIN;
  const landscape = orientation === "horizontal" || (orientation === "auto" && L.width > portraitW);
  const pageW = landscape ? A4.h : A4.w;
  const pageH = landscape ? A4.w : A4.h;
  const usableW = pageW - 2 * MARGIN;
  const usableH = pageH - 2 * MARGIN - FOOTER;
  const scale = Math.min(1, usableW / L.width);

  // Filas por página.
  const pagesRows: number[][] = [[]];
  let used = 0;
  for (const r of L.rows) {
    const h = L.rowH.get(r)! * scale;
    if (used + h > usableH && pagesRows[pagesRows.length - 1]!.length > 0) {
      pagesRows.push([]);
      used = 0;
    }
    pagesRows[pagesRows.length - 1]!.push(r);
    used += h;
  }
  if (doc.getPageCount() + pagesRows.length > MAX_PAGES) {
    throw new ConversionError(`El PDF pasaría de ${MAX_PAGES} páginas. Convierte menos hojas o filas a la vez.`);
  }

  const gridColor = rgb(0.82, 0.84, 0.86);
  const safe = makeSafe(fonts.regular);

  for (const [p, rows] of pagesRows.entries()) {
    const page: PDFPage = doc.addPage([pageW, pageH]);
    const rowTop = new Map<number, number>();
    let y = pageH - MARGIN;
    for (const r of rows) {
      rowTop.set(r, y);
      y -= L.rowH.get(r)! * scale;
    }
    const left = MARGIN;

    // Celdas de la página, en orden.
    for (const r of rows) {
      const row = sheet.getRow(r);
      for (const c of L.cols) {
        if (L.covered.has(`${r}:${c}`)) continue;
        const cell: Cell = row.getCell(c);
        const merge = L.merges.get(`${r}:${c}`);
        // Ancho y alto (con las combinadas, hasta donde llegan en esta página).
        let w = 0;
        for (const cc of L.cols) if (cc >= c && cc <= (merge?.c2 ?? c)) w += L.colW.get(cc)!;
        let h = 0;
        for (const rr of rows) if (rr >= r && rr <= (merge?.r2 ?? r)) h += L.rowH.get(rr)!;
        const x0 = left + L.colX.get(c)! * scale;
        const top = rowTop.get(r)!;
        const cw = w * scale;
        const ch = h * scale;

        const fill = cell.fill?.type === "pattern" && cell.fill.pattern === "solid" ? await argb(cell.fill.fgColor) : null;
        if (fill) page.drawRectangle({ x: x0, y: top - ch, width: cw, height: ch, color: fill });
        if (grid) {
          page.drawRectangle({ x: x0, y: top - ch, width: cw, height: ch, borderColor: gridColor, borderWidth: 0.4 * Math.max(scale, 0.5) });
        }
        const b = cell.border;
        const line = (x1: number, y1: number, x2: number, y2: number, style?: string) =>
          page.drawLine({
            start: { x: x1, y: y1 },
            end: { x: x2, y: y2 },
            thickness: (style === "medium" ? 1.2 : style === "thick" ? 1.8 : 0.6) * Math.max(scale, 0.5),
            color: rgb(0.2, 0.2, 0.2),
          });
        if (b?.top?.style) line(x0, top, x0 + cw, top, b.top.style);
        if (b?.bottom?.style) line(x0, top - ch, x0 + cw, top - ch, b.bottom.style);
        if (b?.left?.style) line(x0, top, x0, top - ch, b.left.style);
        if (b?.right?.style) line(x0 + cw, top, x0 + cw, top - ch, b.right.style);

        if (!hasValue(cell.value)) continue;
        const text = safe(formatValue(cell.value, cell.numFmt));
        if (!text) continue;
        const f = cell.font ?? {};
        const font = f.bold && f.italic ? fonts.boldItalic : f.bold ? fonts.bold : f.italic ? fonts.italic : fonts.regular;
        const size = Math.max(3, (f.size ?? 11) * scale);
        const color = (await argb(f.color)) ?? rgb(0.1, 0.1, 0.1);
        const al = cell.alignment ?? {};
        const isNumber = typeof cell.value === "number" || cell.value instanceof Date ||
          (typeof cell.value === "object" && cell.value !== null && "result" in cell.value && typeof (cell.value as { result?: unknown }).result === "number");
        const horizontal = al.horizontal ?? (isNumber ? "right" : "left");
        const innerW = cw - 2 * PAD * scale;
        // Sin «Ajustar texto», Excel lo enseña todo en una línea.
        const lines = al.wrapText ? wrap(text, font, size, innerW) : [text.replace(/\n+/g, " ")];
        const lineH = size * 1.15;
        const blockH = lines.length * lineH;
        const vertical = al.vertical ?? "bottom";
        let ty =
          vertical === "top"
            ? top - PAD * scale - size
            : vertical === "middle"
              ? top - ch / 2 + blockH / 2 - size
              : top - ch + PAD * scale + (lines.length - 1) * lineH + size * 0.2;

        // Recorte: el texto no se sale de su celda (salvo el texto a la
        // izquierda que pasa por encima de celdas vacías, como en Excel).
        let clipW = cw;
        if (!al.wrapText && horizontal === "left" && !merge) {
          const tw = Math.max(...lines.map((l) => font.widthOfTextAtSize(l, size)));
          for (const cc of L.cols) {
            if (cc <= c || clipW >= tw + 2 * PAD * scale) continue;
            if (hasValue(row.getCell(cc).value) || L.covered.has(`${r}:${cc}`)) break;
            clipW += L.colW.get(cc)! * scale;
          }
        }
        page.pushOperators(pushGraphicsState(), rectangle(x0, top - ch, clipW, ch), clip(), endPath());
        for (const l of lines) {
          const tw = font.widthOfTextAtSize(l, size);
          const tx =
            horizontal === "right"
              ? x0 + cw - PAD * scale - tw
              : horizontal === "center" || horizontal === "centerContinuous"
                ? x0 + (cw - tw) / 2
                : x0 + PAD * scale + (al.indent ?? 0) * 7 * scale;
          page.drawText(l, { x: tx, y: ty, size, font, color });
          ty -= lineH;
        }
        page.pushOperators(popGraphicsState());
      }
    }

    // Pie: nombre de la hoja y página.
    const footer = safe(`${sheet.name} · página ${p + 1} de ${pagesRows.length}`);
    const fw = fonts.regular.widthOfTextAtSize(footer, 8);
    page.drawText(footer, { x: (pageW - fw) / 2, y: MARGIN / 2, size: 8, font: fonts.regular, color: rgb(0.45, 0.45, 0.45) });
  }
  return pagesRows.length;
}

export const excelToPdf: Conversion = {
  id: "excel-a-pdf",
  group: "convertir",
  title: "Excel → PDF",
  description: "Pasa las hojas de un Excel (.xlsx) a PDF, ajustadas al ancho de la página.",
  extensions: [".xlsx"],
  accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  maxBytes: 25 * MB,
  maxTotalBytes: 25 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "hojas",
      label: "¿Qué hojas?",
      type: "select",
      default: "todas",
      choices: [
        { value: "todas", label: "Todas las hojas visibles" },
        { value: "primera", label: "Solo la primera hoja" },
      ],
    },
    {
      name: "orientacion",
      label: "Orientación",
      type: "select",
      default: "auto",
      choices: [
        { value: "auto", label: "Automática (horizontal si la tabla es ancha)" },
        { value: "vertical", label: "Vertical" },
        { value: "horizontal", label: "Horizontal" },
      ],
    },
    {
      name: "cuadricula",
      label: "Líneas de la cuadrícula",
      type: "select",
      default: "si",
      choices: [
        { value: "si", label: "Sí, con líneas grises entre celdas" },
        { value: "no", label: "No, solo los bordes que tenga el Excel" },
      ],
    },
  ],
  hint: `Hasta 25 MB y ${MAX_ROWS.toLocaleString("es-ES")} filas por hoja. Se ajusta al ancho de la página; los gráficos e imágenes no se incluyen. Para un resultado idéntico, usa «Guardar como PDF» en Excel.`,

  validate: validateXlsx,

  async convert({ inputPaths: [inputPath], workDir, baseName, options }) {
    const ExcelJS = await loadExcelJs();
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.readFile(inputPath!);
    } catch {
      throw new ConversionError("No se ha podido abrir el Excel. Puede estar dañado o protegido con contraseña.");
    }
    let sheets = workbook.worksheets.filter((s) => s.state !== "hidden" && s.state !== "veryHidden");
    if (options.hojas === "primera") sheets = sheets.slice(0, 1);
    if (sheets.length === 0) throw new ConversionError("El Excel no tiene ninguna hoja visible.");

    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const fonts: Fonts = {
      regular: await doc.embedFont(StandardFonts.Helvetica),
      bold: await doc.embedFont(StandardFonts.HelveticaBold),
      italic: await doc.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    };
    let pages = 0;
    for (const sheet of sheets) {
      pages += await drawSheet(doc, sheet, fonts, options.orientacion ?? "auto", options.cuadricula !== "no");
    }
    if (pages === 0) throw new ConversionError("Las hojas están vacías: no hay nada que pasar a PDF.");
    doc.setTitle(baseName);
    doc.setProducer("Asistente Belsué");

    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await doc.save());
    return { path: outPath, fileName: `${baseName}.pdf`, mimeType: "application/pdf" };
  },
};
