import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureSumPrecise } from "@/lib/pdfPolyfill";
import { descifrarPdf } from "./qpdf";
import { ConversionError, MB, NOT_A_PDF, SINGLE_FILE, looksLikePdf, type Conversion } from "./types";

/** Páginas como máximo: cada una se pinta en memoria y el servidor es modesto. */
const MAX_PAGES = 100;

/** Escala sobre los 72 ppp del PDF: 2 ≈ 144 ppp, nítido en pantalla e impresión normal. */
const SCALE = 2;

/** Lado máximo de la imagen, en píxeles: frena planos y carteles gigantes. */
const MAX_SIDE_PX = 5000;

/** Calidad JPEG (0-100). */
const JPEG_QUALITY = 85;

/**
 * PDF → JPG: una imagen por página. Con una sola página se descarga el .jpg;
 * con varias, un .zip con todas.
 */
export const pdfToJpg: Conversion = {
  id: "pdf-a-jpg",
  group: "convertir",
  title: "PDF → JPG",
  description: "Convierte cada página del PDF en una imagen JPG.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 25 * MB,
  maxTotalBytes: 25 * MB,
  ...SINGLE_FILE,
  hint: `Hasta 25 MB y ${MAX_PAGES} páginas. Si tiene varias páginas, se descargan todas juntas en un .zip.`,

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, password }) {
    ensureSumPrecise();
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const canvas = await import("@napi-rs/canvas");

    const open = async (data: Uint8Array) => {
      try {
        return await getDocumentProxy(data);
      } catch (err) {
        if ((err as { name?: string })?.name === "PasswordException") return null;
        throw new ConversionError(
          "No se ha podido abrir el PDF. Puede estar dañado o incompleto.",
        );
      }
    };

    // pdf.js abre solo los PDF con restricciones; si pide contraseña, se
    // descifra antes con qpdf (lee el archivo de nuevo: pdf.js se queda los bytes).
    let pdf = await open(new Uint8Array(await readFile(inputPath!)));
    if (!pdf) {
      const plain = await descifrarPdf(await readFile(inputPath!), password, originalNames[0] ?? "el PDF");
      pdf = await open(plain);
      if (!pdf) throw new ConversionError("No se ha podido abrir el PDF. Puede estar dañado o incompleto.");
    }

    try {
      const pages = pdf.numPages;
      if (pages < 1) throw new ConversionError("El PDF no tiene páginas.");
      if (pages > MAX_PAGES) {
        throw new ConversionError(
          `El PDF tiene ${pages} páginas y el máximo es ${MAX_PAGES}. Divídelo en partes más pequeñas.`,
        );
      }

      const digits = Math.max(2, String(pages).length);
      const files: { name: string; path: string }[] = [];

      for (let n = 1; n <= pages; n++) {
        const page = await pdf.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        const scale = Math.min(SCALE, MAX_SIDE_PX / Math.max(width, height, 1));

        // unpdf pinta la página en PNG (con transparencia). Al pasarla a JPG
        // se pone fondo blanco: si no, lo transparente saldría negro.
        const png = await renderPageAsImage(pdf, n, {
          canvasImport: () => import("@napi-rs/canvas"),
          scale,
        });
        const image = await canvas.loadImage(Buffer.from(png));
        const out = canvas.createCanvas(image.width, image.height);
        const ctx = out.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, image.width, image.height);
        ctx.drawImage(image, 0, 0);
        const jpg = await out.encode("jpeg", JPEG_QUALITY);

        const name = `${baseName}-pagina-${String(n).padStart(digits, "0")}.jpg`;
        const filePath = path.join(workDir, `pagina-${n}.jpg`);
        await writeFile(filePath, jpg);
        files.push({ name, path: filePath });
        page.cleanup();
      }

      if (files.length === 1) {
        return { path: files[0]!.path, fileName: `${baseName}.jpg`, mimeType: "image/jpeg" };
      }

      // Varias páginas: un .zip. Sin comprimir (nivel 0): el JPG ya va
      // comprimido y volver a hacerlo solo gasta tiempo.
      const { zipSync } = await import("fflate");
      const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
      for (const f of files) {
        entries[f.name] = [new Uint8Array(await readFile(f.path)), { level: 0 }];
      }
      const zipPath = path.join(workDir, "resultado.zip");
      await writeFile(zipPath, zipSync(entries));
      return { path: zipPath, fileName: `${baseName}.zip`, mimeType: "application/zip" };
    } finally {
      await pdf.cleanup();
      await pdf.loadingTask.destroy();
    }
  },
};
