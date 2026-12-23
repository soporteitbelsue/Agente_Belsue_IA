import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PDFDocument, PDFPage } from "pdf-lib";
import { withOcr, type OcrEngine } from "./ocr";
import { loadPdf } from "./pdfLib";
import { closePdfJs, openPdfJs, pageText, renderPage } from "./pdfjs";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

/**
 * OCR: convierte un PDF escaneado (o fotos) en un PDF en el que se puede
 * buscar, seleccionar y copiar el texto. La página se queda exactamente igual:
 * encima se pone una capa de texto invisible en el sitio de cada palabra.
 * Las páginas que ya tienen texto no se tocan.
 */

const MAX_OCR_PAGES = 50;
const MIN_TEXT_CHARS = 20;
/** 3 × 72 = 216 ppp: buen equilibrio entre acierto y tiempo. */
const OCR_SCALE = 3;
const OCR_MAX_SIDE = 3500;
/** Las fotos se meten en una página del tamaño de un A4 (por su lado mayor). */
const A4_LONG = 841.89;

const isImageName = (name: string) => /\.(jpe?g|png)$/i.test(name);

/**
 * Pone la capa de texto (un PDF de una página del tamaño de la imagen leída)
 * sobre la parte visible de `page`, teniendo en cuenta su recorte y su giro.
 */
async function overlayText(out: PDFDocument, page: PDFPage, textPdf: Uint8Array): Promise<void> {
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix } = await import("pdf-lib");
  const [layer] = await out.embedPdf(textPdf, [0]);
  if (!layer) return;
  const { x, y, width: w, height: h } = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  // Matriz de "página tal como se ve" → coordenadas del PDF.
  const m: [number, number, number, number, number, number] =
    rotation === 90 ? [0, 1, -1, 0, x + w, y]
    : rotation === 180 ? [-1, 0, 0, -1, x + w, y + h]
    : rotation === 270 ? [0, -1, 1, 0, x, y + h]
    : [1, 0, 0, 1, x, y];
  const [shownW, shownH] = rotation === 90 || rotation === 270 ? [h, w] : [w, h];
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
  page.drawPage(layer, { x: 0, y: 0, width: shownW, height: shownH });
  page.pushOperators(popGraphicsState());
}

/** Prepara una foto para el OCR: PNG, y no más grande de lo necesario. */
async function imageForOcr(bytes: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  const canvas = await import("@napi-rs/canvas");
  const image = await canvas.loadImage(bytes);
  const k = Math.min(1, OCR_MAX_SIDE / Math.max(image.width, image.height));
  const w = Math.round(image.width * k);
  const h = Math.round(image.height * k);
  const c = canvas.createCanvas(w, h);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  return { png: await c.encode("png"), width: image.width, height: image.height };
}

async function ocrPdf(
  inputPath: string,
  displayName: string,
  password: string,
  engine: OcrEngine,
): Promise<PDFDocument> {
  const doc = await loadPdf(inputPath, displayName, password);
  const pdf = await openPdfJs(new Uint8Array(await readFile(inputPath)), displayName, password);
  try {
    const pending: number[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await pageText(pdf, n);
      if (items.reduce((s, it) => s + it.text.trim().length, 0) < MIN_TEXT_CHARS) pending.push(n);
    }
    if (pending.length === 0) {
      throw new ConversionError("Este PDF ya tiene texto en todas sus páginas: no hace falta pasarle el OCR.");
    }
    if (pending.length > MAX_OCR_PAGES) {
      throw new ConversionError(
        `El PDF tiene ${pending.length} páginas escaneadas y como mucho se leen ${MAX_OCR_PAGES} a la vez. Divídelo con «Dividir PDF».`,
      );
    }
    for (const n of pending) {
      const image = await renderPage(pdf, n, { scale: OCR_SCALE, maxSide: OCR_MAX_SIDE, format: "png" });
      const { textPdf } = await engine.read(image.data, { pdf: true });
      if (textPdf.length) await overlayText(doc, doc.getPage(n - 1), textPdf);
    }
    return doc;
  } finally {
    await closePdfJs(pdf);
  }
}

export const ocrConversion: Conversion = {
  id: "ocr",
  group: "seguridad",
  title: "Reconocer texto (OCR)",
  description: "Convierte un escaneo o unas fotos en un PDF en el que se puede buscar y copiar el texto.",
  extensions: [".pdf", ".jpg", ".jpeg", ".png"],
  accept: ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png",
  maxBytes: 50 * MB,
  maxTotalBytes: 100 * MB,
  files: { min: 1, max: 20 },
  options: [],
  hint: `Un PDF escaneado (hasta 50 MB y ${MAX_OCR_PAGES} páginas) o hasta 20 fotos JPG/PNG, que salen en un PDF en el orden de la lista. Lee español; tarda unos segundos por página.`,
  slow: true,

  validate(head) {
    if (looksLikePdf(head)) return null;
    const jpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    const png = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    return jpeg || png
      ? null
      : "El archivo no es un PDF, JPG ni PNG válido. Comprueba que no sea otro tipo de archivo con la extensión cambiada.";
  },

  async convert({ inputPaths, originalNames, workDir, baseName, password }) {
    const images = originalNames.map(isImageName);
    if (images.includes(false) && inputPaths.length > 1) {
      throw new ConversionError("Sube un solo PDF, o solo fotos (JPG/PNG). No se pueden mezclar.");
    }

    const doc = await withOcr(async (engine) => {
      if (!images[0]) return ocrPdf(inputPaths[0]!, originalNames[0] ?? "el PDF", password, engine);

      const { PDFDocument } = await import("pdf-lib");
      const out = await PDFDocument.create();
      for (const [i, inputPath] of inputPaths.entries()) {
        const bytes = await readFile(inputPath);
        let prepared;
        try {
          prepared = await imageForOcr(bytes);
        } catch {
          throw new ConversionError(`No se ha podido abrir la imagen «${originalNames[i]}». Puede estar dañada.`);
        }
        const k = A4_LONG / Math.max(prepared.width, prepared.height);
        const page = out.addPage([prepared.width * k, prepared.height * k]);
        const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const embedded = isJpeg ? await out.embedJpg(bytes) : await out.embedPng(bytes);
        page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
        const { textPdf } = await engine.read(prepared.png, { pdf: true });
        if (textPdf.length) await overlayText(out, page, textPdf);
      }
      return out;
    });

    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await doc.save({ useObjectStreams: true }));
    return { path: outPath, fileName: `${baseName}-con-texto.pdf`, mimeType: "application/pdf" };
  },
};
