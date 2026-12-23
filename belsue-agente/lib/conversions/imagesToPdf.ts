import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConversionError, MB, type Conversion } from "./types";

/** A4 en puntos PDF (1/72 de pulgada). */
const A4 = { w: 595.28, h: 841.89 };
/** Margen alrededor de cada imagen, en puntos (≈ 8 mm). */
const MARGIN = 24;

function isJpeg(b: Buffer): boolean {
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

function isPng(b: Buffer): boolean {
  return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

/**
 * Orientación EXIF de un JPEG (1 = normal, 3 = 180°, 6 = girar 90° a la
 * derecha, 8 = girar 90° a la izquierda). Las fotos del móvil se guardan
 * "tumbadas" y llevan esta marca para que el visor las enderece; sin leerla,
 * saldrían giradas en el PDF.
 */
export function jpegOrientation(b: Buffer): number {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1]!;
    if (marker === 0xda || marker === 0xd9) return 1; // empiezan los datos de imagen
    const size = b.readUInt16BE(i + 2);
    if (marker === 0xe1 && b.toString("latin1", i + 4, i + 10) === "Exif\0\0") {
      const tiff = i + 10;
      const little = b.toString("latin1", tiff, tiff + 2) === "II";
      const u16 = (o: number) => (little ? b.readUInt16LE(o) : b.readUInt16BE(o));
      const u32 = (o: number) => (little ? b.readUInt32LE(o) : b.readUInt32BE(o));
      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 > b.length) return 1;
      const entries = u16(ifd);
      for (let e = 0; e < entries; e++) {
        const entry = ifd + 2 + e * 12;
        if (entry + 12 > b.length) return 1;
        if (u16(entry) === 0x0112) {
          const value = u16(entry + 8);
          // Las orientaciones con espejo (2, 4, 5, 7) son rarísimas: se
          // tratan como su giro sin espejo.
          return ({ 2: 1, 4: 3, 5: 6, 7: 8 } as Record<number, number>)[value] ?? value;
        }
      }
      return 1;
    }
    i += 2 + size;
  }
  return 1;
}

/**
 * JPG/PNG → PDF: una imagen por página A4, en el orden elegido. Cada página
 * va en vertical u horizontal según la imagen, y la imagen se ajusta con un
 * margen pequeño sin deformarse. Las fotos del móvil salen derechas.
 */
export const imagesToPdf: Conversion = {
  id: "imagenes-a-pdf",
  group: "convertir",
  title: "JPG/PNG → PDF",
  description: "Junta fotos o escaneos en un solo PDF, una imagen por página.",
  extensions: [".jpg", ".jpeg", ".png"],
  accept: ".jpg,.jpeg,.png,image/jpeg,image/png",
  maxBytes: 25 * MB,
  maxTotalBytes: 100 * MB,
  files: { min: 1, max: 50 },
  options: [],
  hint: "Hasta 50 imágenes, 25 MB cada una y 100 MB en total. Ordénalas antes de convertir: cada una será una página A4.",

  validate(head) {
    if (isJpeg(head) || isPng(head)) return null;
    if (head.toString("latin1", 4, 12).startsWith("ftyphei")) {
      return "Las fotos HEIC del iPhone no se admiten. Envíatelas como JPG o haz una captura de pantalla.";
    }
    return "El archivo no es una imagen JPG o PNG válida.";
  },

  async convert({ inputPaths, workDir, baseName }) {
    const { PDFDocument, degrees } = await import("pdf-lib");
    const pdf = await PDFDocument.create();

    for (const [n, inputPath] of inputPaths.entries()) {
      const bytes = await readFile(inputPath);
      let image;
      try {
        image = isPng(bytes) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      } catch {
        throw new ConversionError(
          `La imagen número ${n + 1} no se puede leer. Puede estar dañada.`,
        );
      }

      const orientation = isJpeg(bytes) ? jpegOrientation(bytes) : 1;
      const quarter = orientation === 6 || orientation === 8;
      // Medidas de la imagen ya enderezada.
      const iw = quarter ? image.height : image.width;
      const ih = quarter ? image.width : image.height;

      const landscape = iw > ih;
      const pw = landscape ? A4.h : A4.w;
      const ph = landscape ? A4.w : A4.h;
      const scale = Math.min((pw - 2 * MARGIN) / iw, (ph - 2 * MARGIN) / ih);
      const dw = iw * scale; // tamaño en la página, ya enderezada
      const dh = ih * scale;
      const X = (pw - dw) / 2;
      const Y = (ph - dh) / 2;

      const page = pdf.addPage([pw, ph]);
      // pdf-lib gira alrededor de la esquina inferior izquierda de la imagen
      // (en sentido antihorario para grados positivos): se compensa el punto
      // de anclaje para que la imagen girada caiga en su recuadro.
      if (orientation === 6) {
        page.drawImage(image, { x: X, y: Y + dh, width: dh, height: dw, rotate: degrees(-90) });
      } else if (orientation === 8) {
        page.drawImage(image, { x: X + dw, y: Y, width: dh, height: dw, rotate: degrees(90) });
      } else if (orientation === 3) {
        page.drawImage(image, { x: X + dw, y: Y + dh, width: dw, height: dh, rotate: degrees(180) });
      } else {
        page.drawImage(image, { x: X, y: Y, width: dw, height: dh });
      }
    }

    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await pdf.save());
    return { path: outPath, fileName: `${baseName}.pdf`, mimeType: "application/pdf" };
  },
};
