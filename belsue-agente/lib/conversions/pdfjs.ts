import { ensureSumPrecise } from "@/lib/pdfPolyfill";
import { descifrarPdf } from "./qpdf";
import { ConversionError } from "./types";

/**
 * pdf.js (vía `unpdf`) para leer y pintar páginas en el servidor: miniaturas,
 * PDF → JPG, PDF → Excel y OCR. Todo en local, sin red.
 */

export type PdfJsDocument = Awaited<ReturnType<typeof import("unpdf")["getDocumentProxy"]>>;

const DAMAGED = "No se ha podido abrir el PDF. Puede estar dañado o incompleto.";

/**
 * Abre un PDF con pdf.js. Los que solo tienen restricciones se abren sin más;
 * si pide contraseña, se descifra antes con qpdf (con la que haya escrito el
 * usuario o pidiéndola). Hay que cerrarlo con `closePdfJs`.
 */
export async function openPdfJs(
  bytes: Uint8Array,
  displayName: string,
  password = "",
): Promise<PdfJsDocument> {
  ensureSumPrecise();
  const { getDocumentProxy } = await import("unpdf");
  const open = async (data: Uint8Array) => {
    try {
      return await getDocumentProxy(data);
    } catch (err) {
      if ((err as { name?: string })?.name === "PasswordException") return null;
      throw new ConversionError(DAMAGED);
    }
  };
  // pdf.js se queda con los bytes que recibe: se le pasa una copia.
  const pdf = await open(bytes.slice());
  if (pdf) return pdf;
  const plain = await descifrarPdf(bytes, password, displayName);
  const opened = await open(plain);
  if (!opened) throw new ConversionError(DAMAGED);
  return opened;
}

export async function closePdfJs(pdf: PdfJsDocument): Promise<void> {
  await pdf.cleanup();
  await pdf.loadingTask.destroy();
}

/**
 * Pinta una página sobre fondo blanco y la devuelve como imagen.
 * `scale` es sobre los 72 ppp del PDF; `maxSide` frena los planos gigantes.
 */
export async function renderPage(
  pdf: PdfJsDocument,
  pageNumber: number,
  { scale, maxSide, format, quality = 85 }: { scale: number; maxSide: number; format: "png" | "jpeg"; quality?: number },
): Promise<{ data: Buffer; width: number; height: number }> {
  const { renderPageAsImage } = await import("unpdf");
  const canvas = await import("@napi-rs/canvas");
  const page = await pdf.getPage(pageNumber);
  const { width, height } = page.getViewport({ scale: 1 });
  const s = Math.min(scale, maxSide / Math.max(width, height, 1));
  const png = await renderPageAsImage(pdf, pageNumber, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale: s,
  });
  page.cleanup();
  // unpdf pinta con transparencia: se pone fondo blanco (si no, en JPG lo
  // transparente saldría negro y el OCR leería peor).
  const image = await canvas.loadImage(Buffer.from(png));
  const out = canvas.createCanvas(image.width, image.height);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  const data = format === "png" ? await out.encode("png") : await out.encode("jpeg", quality);
  return { data, width: image.width, height: image.height };
}

/** Un trozo de texto con su posición en la página (origen arriba a la izquierda, en puntos). */
export interface PositionedText {
  text: string;
  x: number;
  /** Línea base. */
  y: number;
  width: number;
  height: number;
}

/** El texto de una página con sus posiciones. Vacío si es una página escaneada. */
export async function pageText(
  pdf: PdfJsDocument,
  pageNumber: number,
): Promise<{ items: PositionedText[]; width: number; height: number }> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: PositionedText[] = [];
  for (const raw of content.items) {
    if (!("str" in raw) || !raw.str.trim()) continue;
    // La matriz de la página (giros, recortes) se aplica para que x/y sean
    // las de la página tal como se ve.
    const [a, b, , , e, f] = raw.transform as number[];
    const [x, y] = viewport.convertToViewportPoint(e!, f!) as [number, number];
    const size = Math.hypot(a!, b!) || raw.height || 10;
    items.push({ text: raw.str, x, y, width: Math.abs(raw.width), height: size });
  }
  page.cleanup();
  return { items, width: viewport.width, height: viewport.height };
}
