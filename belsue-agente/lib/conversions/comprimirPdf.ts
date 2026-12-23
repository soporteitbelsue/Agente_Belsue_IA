import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { inflateSync } from "node:zlib";
import type { PDFContext, PDFDict, PDFObject, PDFRef as PdfRefType } from "pdf-lib";
import { loadPdf } from "./pdfLib";
import { optimizarPdf } from "./qpdf";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

/**
 * Comprimir PDF. Casi todo el peso de un PDF son sus imágenes (escaneos,
 * fotos): en los niveles media y fuerte se vuelven a guardar como JPEG con
 * menos resolución y calidad. Después, qpdf compacta el resto sin pérdida.
 */

const LEVELS = {
  // Lado mayor de cada imagen en píxeles y calidad JPEG.
  // 2200 px ≈ 190 ppp en un A4; 1500 px ≈ 130 ppp (se lee bien en pantalla).
  media: { maxSide: 2200, quality: 72 },
  fuerte: { maxSide: 1500, quality: 55 },
} as const;

/** Imágenes más grandes que esto (en píxeles) no se tocan: no caben en memoria con holgura. */
const MAX_PIXELS = 40_000_000;

// ---------------------------------------------------------------------------
// Lectura de imágenes del PDF
// ---------------------------------------------------------------------------

/** Deshace los predictores PNG (TIFF no se usa en la práctica) de un flujo Flate. */
export function unpredictPng(data: Uint8Array, colors: number, columns: number): Uint8Array {
  const bpp = colors;
  const rowBytes = colors * columns;
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)]!;
    const src = r * (rowBytes + 1) + 1;
    const dst = r * rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const raw = data[src + i]!;
      const left = i >= bpp ? out[dst + i - bpp]! : 0;
      const up = r > 0 ? out[dst - rowBytes + i]! : 0;
      const upLeft = r > 0 && i >= bpp ? out[dst - rowBytes + i - bpp]! : 0;
      let v: number;
      switch (type) {
        case 1: v = raw + left; break;
        case 2: v = raw + up; break;
        case 3: v = raw + ((left + up) >> 1); break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
          break;
        }
        default: v = raw;
      }
      out[dst + i] = v & 0xff;
    }
  }
  return out;
}

interface Pdf {
  ctx: PDFContext;
  lib: typeof import("pdf-lib");
}

function lookup(pdf: Pdf, obj: PDFObject | undefined): PDFObject | undefined {
  return obj instanceof pdf.lib.PDFRef ? pdf.ctx.lookup(obj) : obj;
}

/** Componentes de color (1 gris, 3 RGB) si el espacio de color se puede tratar; null si no. */
function colorComponents(pdf: Pdf, cs: PDFObject | undefined): 1 | 3 | null {
  const { PDFName, PDFArray, PDFRawStream, PDFNumber } = pdf.lib;
  const v = lookup(pdf, cs);
  if (v === PDFName.of("DeviceRGB")) return 3;
  if (v === PDFName.of("DeviceGray")) return 1;
  if (v instanceof PDFArray && v.get(0) === PDFName.of("ICCBased")) {
    const profile = lookup(pdf, v.get(1));
    if (profile instanceof PDFRawStream) {
      const n = profile.dict.get(PDFName.of("N"));
      const comps = n instanceof PDFNumber ? n.asNumber() : 0;
      if (comps === 3 || comps === 1) return comps;
    }
  }
  return null;
}

/** El filtro de un flujo, sin la barra ("DCTDecode"); "" si no tiene; null si son varios. */
function singleFilter(pdf: Pdf, dict: PDFDict): string | null {
  const { PDFName, PDFArray } = pdf.lib;
  const f = lookup(pdf, dict.get(PDFName.of("Filter")));
  if (f instanceof PDFName) return f.decodeText();
  if (f instanceof PDFArray && f.size() === 1) {
    const only = lookup(pdf, f.get(0));
    return only instanceof PDFName ? only.decodeText() : null;
  }
  return f === undefined ? "" : null;
}

const num = (pdf: Pdf, dict: PDFDict, key: string): number => {
  const v = lookup(pdf, dict.get(pdf.lib.PDFName.of(key)));
  return v instanceof pdf.lib.PDFNumber ? v.asNumber() : NaN;
};

/**
 * Vuelve a guardar las imágenes del PDF como JPEG más ligeros. Devuelve
 * cuántas ha cambiado.
 */
async function recompressImages(
  doc: import("pdf-lib").PDFDocument,
  { maxSide, quality }: { maxSide: number; quality: number },
): Promise<number> {
  const lib = await import("pdf-lib");
  const canvas = await import("@napi-rs/canvas");
  const { PDFName, PDFRawStream, PDFRef } = lib;
  const pdf: Pdf = { ctx: doc.context, lib };

  // Las máscaras de transparencia (SMask) tienen que seguir en gris: no se tocan.
  const masks = new Set<PdfRefType>();
  for (const [, obj] of pdf.ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const m = obj.dict.get(PDFName.of("SMask"));
      if (m instanceof PDFRef) masks.add(m);
    }
  }

  let changed = 0;
  for (const [ref, obj] of pdf.ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || masks.has(ref)) continue;
    const dict = obj.dict;
    if (dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    // Casos que cambiarían el aspecto si se tocan: máscaras, colores
    // invertidos (Decode), transparencia por color (Mask), menos de 8 bits.
    if (dict.get(PDFName.of("ImageMask")) || dict.get(PDFName.of("Decode")) || dict.get(PDFName.of("Mask"))) continue;
    if (num(pdf, dict, "BitsPerComponent") !== 8) continue;
    const width = num(pdf, dict, "Width");
    const height = num(pdf, dict, "Height");
    if (!(width > 0 && height > 0) || width * height > MAX_PIXELS) continue;
    const comps = colorComponents(pdf, dict.get(PDFName.of("ColorSpace")));
    if (!comps) continue;
    const filter = singleFilter(pdf, dict);
    const original = obj.contents;
    // Las pequeñas (logos, iconos) no merecen la pena.
    if (original.length < 20_000) continue;

    let image: import("@napi-rs/canvas").Image | import("@napi-rs/canvas").Canvas;
    try {
      if (filter === "DCTDecode") {
        image = await canvas.loadImage(Buffer.from(original));
      } else if (filter === "FlateDecode" || filter === "") {
        let pixels: Uint8Array = filter === "" ? original : inflateSync(original);
        const parms = lookup(pdf, dict.get(PDFName.of("DecodeParms"))) as PDFDict | undefined;
        const predictor = parms instanceof lib.PDFDict ? num(pdf, parms, "Predictor") : NaN;
        if (predictor >= 10) pixels = unpredictPng(pixels, comps, width);
        else if (predictor > 1) continue;
        if (pixels.length < width * height * comps) continue;
        const c = canvas.createCanvas(width, height);
        const data = new Uint8ClampedArray(width * height * 4);
        for (let i = 0, j = 0; i < width * height; i++, j += comps) {
          data[i * 4] = pixels[j]!;
          data[i * 4 + 1] = pixels[comps === 3 ? j + 1 : j]!;
          data[i * 4 + 2] = pixels[comps === 3 ? j + 2 : j]!;
          data[i * 4 + 3] = 255;
        }
        c.getContext("2d").putImageData(new canvas.ImageData(data, width, height), 0, 0);
        image = c;
      } else continue;
    } catch {
      continue; // Formato raro (CMYK, JPEG dañado…): se deja como estaba.
    }

    const k = Math.min(1, maxSide / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    const out = canvas.createCanvas(w, h);
    const ctx = out.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, w, h);
    const jpeg = await out.encode("jpeg", quality);
    if (jpeg.length >= original.length * 0.9) continue;

    const newDict = dict.clone(pdf.ctx);
    for (const key of ["Filter", "DecodeParms", "Length", "ColorSpace", "BitsPerComponent", "Width", "Height"]) {
      newDict.delete(PDFName.of(key));
    }
    newDict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
    newDict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
    newDict.set(PDFName.of("BitsPerComponent"), pdf.ctx.obj(8));
    newDict.set(PDFName.of("Width"), pdf.ctx.obj(w));
    newDict.set(PDFName.of("Height"), pdf.ctx.obj(h));
    pdf.ctx.assign(ref, PDFRawStream.of(newDict, new Uint8Array(jpeg)));
    changed++;
  }
  return changed;
}

function formatMb(bytes: number): string {
  return bytes < MB
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / MB).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}

export const comprimirPdf: Conversion = {
  id: "comprimir-pdf",
  group: "organizar",
  title: "Comprimir PDF",
  description: "Reduce lo que pesa un PDF, sobre todo si lleva escaneos o fotos.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 100 * MB,
  maxTotalBytes: 100 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "nivel",
      label: "¿Cuánto lo comprimo?",
      type: "select",
      default: "media",
      choices: [
        { value: "media", label: "Media (recomendada): reduce mucho y se sigue viendo bien" },
        { value: "fuerte", label: "Fuerte: lo mínimo posible, para enviar por correo o subir a webs" },
        { value: "ligera", label: "Ligera: sin perder nada de calidad (reduce menos)" },
      ],
    },
  ],
  hint: "Hasta 100 MB. Tu original no cambia. Si el PDF tenía contraseña, la copia comprimida sale sin ella.",

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, options, password }) {
    const originalSize = (await readFile(inputPath!)).length;
    const doc = await loadPdf(inputPath!, originalNames[0] ?? "el PDF", password);
    const level = options.nivel === "fuerte" || options.nivel === "ligera" ? options.nivel : "media";
    if (level !== "ligera") await recompressImages(doc, LEVELS[level]);
    const saved = await doc.save({ useObjectStreams: true });
    let result: Uint8Array = saved;
    try {
      result = await optimizarPdf(saved);
    } catch {
      // Si qpdf no puede con él, vale lo que ha guardado pdf-lib.
    }
    if (result.length > saved.length) result = saved;

    if (result.length >= originalSize * 0.97) {
      throw new ConversionError(
        level === "fuerte"
          ? `Este PDF ya está todo lo comprimido que se puede (${formatMb(originalSize)}) sin estropear su calidad.`
          : `No se ha podido reducir: este PDF ya está bien comprimido (${formatMb(originalSize)}).${level === "ligera" ? " Prueba el nivel «Media»." : " Prueba el nivel «Fuerte»."}`,
      );
    }
    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, result);
    return { path: outPath, fileName: `${baseName}-comprimido.pdf`, mimeType: "application/pdf" };
  },
};

