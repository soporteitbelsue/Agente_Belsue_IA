import { MAX_ORGANIZE_PAGES } from "./organizarPdf";
import { closePdfJs, openPdfJs, renderPage } from "./pdfjs";
import { withSlot } from "./run";
import { ConversionError } from "./types";

/** Lado mayor de cada miniatura, en píxeles (el doble de lo que se ve, para pantallas nítidas). */
const THUMB_SIDE = 260;

/**
 * Miniaturas de las páginas de un PDF, para ordenarlas en pantalla. Se hacen
 * en memoria: el PDF no se escribe en disco ni se guarda.
 */
export async function pdfThumbnails(
  bytes: Uint8Array,
  displayName: string,
  password: string,
): Promise<string[]> {
  return withSlot(async () => {
    const pdf = await openPdfJs(bytes, displayName, password);
    try {
      if (pdf.numPages > MAX_ORGANIZE_PAGES) {
        throw new ConversionError(`El PDF tiene ${pdf.numPages} páginas y el máximo es ${MAX_ORGANIZE_PAGES}.`);
      }
      const out: string[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        page.cleanup();
        const { data } = await renderPage(pdf, n, {
          scale: THUMB_SIDE / Math.max(width, height, 1),
          maxSide: THUMB_SIDE,
          format: "jpeg",
          quality: 70,
        });
        out.push(`data:image/jpeg;base64,${data.toString("base64")}`);
      }
      return out;
    } finally {
      await closePdfJs(pdf);
    }
  });
}
