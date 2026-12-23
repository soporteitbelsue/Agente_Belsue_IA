import path from "node:path";
import { ConversionError } from "./types";

/**
 * OCR con tesseract.js (WebAssembly) y el modelo de español incluido en el
 * proyecto (@tesseract.js-data/spa). Todo en este servidor: el modelo se lee
 * del disco (con una ruta local tesseract.js nunca descarga nada) y no se
 * escribe caché.
 */

/** Modelo "best_int": el más preciso de los rápidos. */
const LANG_DIR = path.join(process.cwd(), "node_modules", "@tesseract.js-data", "spa", "4.0.0_best_int");

/** Tope por página: una página normal tarda 1-3 s. */
const PAGE_TIMEOUT_MS = 90_000;

/** Una palabra reconocida, con su caja en píxeles de la imagen. */
export interface OcrWord {
  text: string;
  /** Seguridad del reconocimiento, de 0 a 100. */
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrPage {
  /** PDF de una página con solo el texto (invisible), del tamaño de la imagen. */
  textPdf: Uint8Array;
  words: OcrWord[];
}

type TesseractWorker = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;

export class OcrEngine {
  private constructor(private readonly worker: TesseractWorker) {}

  static async start(): Promise<OcrEngine> {
    const mod = (await import("tesseract.js")) as typeof import("tesseract.js") & {
      default?: typeof import("tesseract.js");
    };
    const { createWorker, OEM } = mod.default ?? mod;
    const worker = await createWorker("spa", OEM.LSTM_ONLY, {
      langPath: LANG_DIR,
      gzip: true,
      cacheMethod: "none",
      logger: () => {},
      errorHandler: () => {},
    });
    return new OcrEngine(worker);
  }

  /** Reconoce una imagen (PNG/JPG). */
  async read(image: Buffer, { pdf }: { pdf: boolean }): Promise<OcrPage> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ConversionError("Una página está tardando demasiado en leerse. Prueba con un archivo más pequeño.")),
        PAGE_TIMEOUT_MS,
      );
    });
    try {
      const result = await Promise.race([
        this.worker.recognize(image, { pdfTitle: "OCR", pdfTextOnly: true }, { text: false, blocks: true, pdf }),
        timeout,
      ]);
      const words: OcrWord[] = [];
      for (const block of result.data.blocks ?? []) {
        for (const para of block.paragraphs) {
          for (const line of para.lines) {
            for (const w of line.words) {
              const text = w.text.trim();
              if (text) words.push({ text, confidence: w.confidence, ...w.bbox });
            }
          }
        }
      }
      const textPdf = pdf && result.data.pdf ? Uint8Array.from(result.data.pdf) : new Uint8Array();
      return { textPdf, words };
    } finally {
      clearTimeout(timer);
    }
  }

  async stop(): Promise<void> {
    await this.worker.terminate().catch(() => {});
  }
}

/** Arranca el OCR, ejecuta `fn` y lo apaga siempre (libera la memoria del motor). */
export async function withOcr<T>(fn: (ocr: OcrEngine) => Promise<T>): Promise<T> {
  const ocr = await OcrEngine.start();
  try {
    return await fn(ocr);
  } finally {
    await ocr.stop();
  }
}
