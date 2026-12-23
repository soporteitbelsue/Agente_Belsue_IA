import { writeFile } from "node:fs/promises";
import path from "node:path";
import { loadPdf } from "./pdfLib";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

export const MAX_ORGANIZE_PAGES = 300;

/** Una página del resultado: cuál del original (base 1) y cuánto girarla. */
export interface PageChoice {
  page: number;
  rotate: 0 | 90 | 180 | 270;
}

/**
 * Lee la lista que manda la pantalla: "3,1@90,2" = la 3, la 1 girada 90° a la
 * derecha, la 2. Las que no aparecen se quitan.
 */
export function parseOrder(spec: string, total: number): PageChoice[] {
  const tokens = spec.split(",").map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    throw new ConversionError("Has quitado todas las páginas: deja al menos una.");
  }
  return tokens.map((token) => {
    const m = /^(\d+)(?:@(0|90|180|270))?$/.exec(token);
    if (!m) throw new ConversionError("La lista de páginas no es válida. Vuelve a elegir el archivo.", 400);
    const page = Number(m[1]);
    if (page < 1 || page > total) {
      throw new ConversionError("La lista de páginas no corresponde a este PDF. Vuelve a elegir el archivo.", 400);
    }
    return { page, rotate: Number(m[2] ?? 0) as PageChoice["rotate"] };
  });
}

/** Ordenar, girar y quitar páginas de un PDF, con miniaturas en pantalla. */
export const organizarPdf: Conversion = {
  id: "organizar-paginas",
  group: "organizar",
  title: "Ordenar o quitar páginas",
  description: "Cambia el orden de las páginas, gíralas o quita las que sobran.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 50 * MB,
  maxTotalBytes: 50 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "orden",
      label: "Páginas",
      type: "paginas",
      help: "Arrastra las páginas para ordenarlas, o usa las flechas. Las que quites no saldrán en el PDF nuevo.",
    },
  ],
  hint: `Hasta 50 MB y ${MAX_ORGANIZE_PAGES} páginas. Tu original no cambia: se descarga una copia.`,

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, options, password }) {
    const { PDFDocument, degrees } = await import("pdf-lib");
    const source = await loadPdf(inputPath!, originalNames[0] ?? "el PDF", password);
    const total = source.getPageCount();
    if (total > MAX_ORGANIZE_PAGES) {
      throw new ConversionError(`El PDF tiene ${total} páginas y el máximo es ${MAX_ORGANIZE_PAGES}.`);
    }
    const choices = parseOrder(options.orden ?? "", total);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(source, choices.map((c) => c.page - 1));
    copied.forEach((page, i) => {
      const rotate = choices[i]!.rotate;
      if (rotate) page.setRotation(degrees((page.getRotation().angle + rotate) % 360));
      out.addPage(page);
    });
    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await out.save());
    return { path: outPath, fileName: `${baseName}-ordenado.pdf`, mimeType: "application/pdf" };
  },
};
