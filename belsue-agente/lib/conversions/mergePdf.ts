import { writeFile } from "node:fs/promises";
import path from "node:path";
import { loadPdf } from "./pdfLib";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

/** Páginas como máximo en el PDF unido. */
const MAX_PAGES = 1000;

/** Unir PDF: junta varios PDF en uno, en el orden elegido. */
export const mergePdf: Conversion = {
  id: "unir-pdf",
  group: "organizar",
  title: "Unir PDF",
  description: "Junta varios PDF en uno solo, en el orden que elijas.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 25 * MB,
  maxTotalBytes: 100 * MB,
  files: { min: 2, max: 30 },
  options: [],
  hint: "De 2 a 30 PDF, 25 MB cada uno y 100 MB en total. Ordénalos antes de unir: el primero de la lista irá delante.",

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths, originalNames, workDir, baseName, password }) {
    const { PDFDocument } = await import("pdf-lib");
    const merged = await PDFDocument.create();

    for (const [n, inputPath] of inputPaths.entries()) {
      const source = await loadPdf(inputPath, originalNames[n] ?? `PDF ${n + 1}`, password);
      if (merged.getPageCount() + source.getPageCount() > MAX_PAGES) {
        throw new ConversionError(
          `El PDF unido pasaría de ${MAX_PAGES} páginas. Únelos en varias tandas.`,
        );
      }
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    }

    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await merged.save());
    return { path: outPath, fileName: `${baseName}-unido.pdf`, mimeType: "application/pdf" };
  },
};
