import { readFile } from "node:fs/promises";
import path from "node:path";
import { withOcr, type OcrEngine } from "./ocr";
import { closePdfJs, openPdfJs, pageText, renderPage, type PdfJsDocument, type PositionedText } from "./pdfjs";
import { buildTable, parseCell } from "./tabla";
import {
  ConversionError,
  MB,
  NOT_A_PDF,
  XLSX_MIME,
  loadExcelJs,
  looksLikePdf,
  type Conversion,
} from "./types";

const MAX_PAGES = 100;
/** Páginas escaneadas que se leen con OCR como mucho (cada una tarda unos segundos). */
const MAX_OCR_PAGES = 30;
/** Menos caracteres que esto en una página = escaneada (o casi vacía). */
const MIN_TEXT_CHARS = 20;
/** Resolución para el OCR: 3 × 72 = 216 ppp. */
const OCR_SCALE = 3;
const OCR_MAX_SIDE = 3500;
/** Palabras leídas con menos seguridad que esto (0-100) se descartan. */
const MIN_CONFIDENCE = 45;

/** Texto de una página escaneada, leído con OCR y pasado a puntos de la página. */
async function ocrPageText(pdf: PdfJsDocument, n: number, ocr: OcrEngine): Promise<PositionedText[]> {
  const page = await pdf.getPage(n);
  const { width } = page.getViewport({ scale: 1 });
  page.cleanup();
  const image = await renderPage(pdf, n, { scale: OCR_SCALE, maxSide: OCR_MAX_SIDE, format: "png" });
  const { words } = await ocr.read(image.data, { pdf: false });
  const k = width / image.width;
  // Manchas y bordes que el OCR toma por letras ("o", "|") traen poca seguridad.
  return words.filter((w) => w.confidence >= MIN_CONFIDENCE).map((w) => ({
    text: w.text,
    x: w.x0 * k,
    y: w.y1 * k,
    width: (w.x1 - w.x0) * k,
    height: (w.y1 - w.y0) * k,
  }));
}

/**
 * PDF → Excel: reconstruye las tablas del PDF a partir de la posición del
 * texto. Las páginas escaneadas se leen con OCR.
 */
export const pdfToExcel: Conversion = {
  id: "pdf-a-excel",
  group: "convertir",
  title: "PDF → Excel",
  description: "Saca las tablas de un PDF a una hoja de Excel. Si es escaneado, lee el texto con OCR.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 25 * MB,
  maxTotalBytes: 25 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "hojas",
      label: "¿Cómo lo reparto?",
      type: "select",
      default: "por-pagina",
      choices: [
        { value: "por-pagina", label: "Una hoja de Excel por cada página" },
        { value: "junto", label: "Todo en una sola hoja" },
      ],
    },
  ],
  hint: `Hasta 25 MB y ${MAX_PAGES} páginas (${MAX_OCR_PAGES} si son escaneadas). Funciona mejor con PDF sacados de un programa (no escaneados) y tablas sencillas: revisa el resultado.`,
  slow: true,

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, options, password }) {
    const bytes = new Uint8Array(await readFile(inputPath!));
    const pdf = await openPdfJs(bytes, originalNames[0] ?? "el PDF", password);
    let pages: string[][][];
    try {
      const total = pdf.numPages;
      if (total < 1) throw new ConversionError("El PDF no tiene páginas.");
      if (total > MAX_PAGES) {
        throw new ConversionError(
          `El PDF tiene ${total} páginas y el máximo es ${MAX_PAGES}. Saca antes las que necesites con «Dividir PDF».`,
        );
      }

      const texts = [];
      for (let n = 1; n <= total; n++) texts.push((await pageText(pdf, n)).items);
      const scanned = texts
        .map((items, i) => (items.reduce((s, it) => s + it.text.trim().length, 0) < MIN_TEXT_CHARS ? i : -1))
        .filter((i) => i >= 0);
      if (scanned.length > MAX_OCR_PAGES) {
        throw new ConversionError(
          `El PDF tiene ${scanned.length} páginas escaneadas y como mucho se leen ${MAX_OCR_PAGES}. Divídelo en partes más pequeñas.`,
        );
      }
      if (scanned.length > 0) {
        await withOcr(async (ocr) => {
          for (const i of scanned) texts[i] = await ocrPageText(pdf, i + 1, ocr);
        });
      }
      pages = texts.map((items) => buildTable(items));
    } finally {
      await closePdfJs(pdf);
    }

    if (pages.every((rows) => rows.length === 0)) {
      throw new ConversionError("No se ha encontrado texto en el PDF: no hay nada que pasar a Excel.");
    }

    const ExcelJS = await loadExcelJs();
    const workbook = new ExcelJS.Workbook();
    const writeRows = (sheet: import("exceljs").Worksheet, rows: string[][]) => {
      for (const r of rows) {
        const row = sheet.addRow([]);
        r.forEach((raw, c) => {
          const cell = row.getCell(c + 1);
          const parsed = parseCell(raw);
          cell.value = parsed.value;
          if (parsed.kind === "number" && parsed.numFmt) cell.numFmt = parsed.numFmt;
          if (parsed.kind === "date") cell.numFmt = "dd/mm/yyyy";
        });
      }
    };
    const fitColumns = (sheet: import("exceljs").Worksheet) => {
      sheet.columns.forEach((col) => {
        let max = 8;
        col.eachCell?.({ includeEmpty: false }, (cell) => {
          const v = cell.value instanceof Date ? "00/00/0000" : String(cell.value ?? "");
          max = Math.max(max, Math.min(60, v.length + 2));
        });
        col.width = max;
      });
    };

    if (options.hojas === "junto") {
      const sheet = workbook.addWorksheet("PDF");
      pages.forEach((rows, i) => {
        if (i > 0 && rows.length > 0) sheet.addRow([]);
        writeRows(sheet, rows);
      });
      fitColumns(sheet);
    } else {
      pages.forEach((rows, i) => {
        const sheet = workbook.addWorksheet(`Página ${i + 1}`);
        writeRows(sheet, rows);
        fitColumns(sheet);
      });
    }

    const outPath = path.join(workDir, "resultado.xlsx");
    await workbook.xlsx.writeFile(outPath);
    return { path: outPath, fileName: `${baseName}.xlsx`, mimeType: XLSX_MIME };
  },
};
