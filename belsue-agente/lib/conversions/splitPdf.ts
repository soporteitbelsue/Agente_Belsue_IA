import { writeFile } from "node:fs/promises";
import path from "node:path";
import { loadPdf } from "./pdfLib";
import { ConversionError, MB, NOT_A_PDF, looksLikePdf, type Conversion } from "./types";

/** Páginas como máximo al separar cada una en un PDF (van todas en un .zip). */
const MAX_SEPARATE = 300;

/**
 * Lee una lista de páginas como "1-3, 5, 8-10" y la devuelve en el orden
 * escrito (base 1). Lanza ConversionError con un mensaje claro si algo no
 * cuadra con un PDF de `total` páginas.
 */
export function parsePages(spec: string, total: number): number[] {
  const tokens = spec
    .replace(/[–—]/g, "-") // guiones largos, que Word y el móvil ponen solos
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new ConversionError("Escribe qué páginas quieres sacar, por ejemplo: 1-3, 5");
  }

  const pages: number[] = [];
  for (const token of tokens) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!m) {
      throw new ConversionError(
        `No entiendo «${token}». Usa números y guiones, por ejemplo: 1-3, 5, 8-10`,
      );
    }
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from < 1 || to < 1) throw new ConversionError("Las páginas empiezan en el 1.");
    if (to < from) {
      throw new ConversionError(`En «${token}» el rango va al revés: escribe ${to}-${from}.`);
    }
    if (to > total) {
      throw new ConversionError(
        `La página ${to} no existe: el PDF tiene ${total} ${total === 1 ? "página" : "páginas"}.`,
      );
    }
    for (let p = from; p <= to; p++) pages.push(p);
  }
  return pages;
}

/**
 * Dividir PDF:
 *  - "extraer": las páginas elegidas, en el orden escrito, a un PDF nuevo.
 *  - "separar": cada página en un PDF aparte, todos juntos en un .zip.
 */
export const splitPdf: Conversion = {
  id: "dividir-pdf",
  group: "organizar",
  title: "Dividir PDF",
  description: "Saca unas páginas a un PDF nuevo, o separa cada página en un PDF aparte.",
  extensions: [".pdf"],
  accept: ".pdf,application/pdf",
  maxBytes: 50 * MB,
  maxTotalBytes: 50 * MB,
  files: { min: 1, max: 1 },
  options: [
    {
      name: "modo",
      label: "¿Cómo lo divido?",
      type: "select",
      default: "extraer",
      choices: [
        { value: "extraer", label: "Sacar unas páginas a un PDF nuevo" },
        { value: "separar", label: "Cada página en un PDF aparte (.zip)" },
      ],
    },
    {
      name: "paginas",
      label: "Páginas",
      type: "text",
      placeholder: "1-3, 5, 8-10",
      help: "Separadas por comas; un guion para un rango. Salen en el orden que escribas.",
      showWhen: { name: "modo", value: "extraer" },
    },
  ],
  hint: `Hasta 50 MB. Al separar, como máximo ${MAX_SEPARATE} páginas.`,

  validate(head) {
    return looksLikePdf(head) ? null : NOT_A_PDF;
  },

  async convert({ inputPaths: [inputPath], originalNames, workDir, baseName, options, password }) {
    const { PDFDocument } = await import("pdf-lib");
    const source = await loadPdf(inputPath!, originalNames[0] ?? "el PDF", password);
    const total = source.getPageCount();

    if (options.modo === "separar") {
      if (total < 2) throw new ConversionError("El PDF solo tiene una página: no hay nada que separar.");
      if (total > MAX_SEPARATE) {
        throw new ConversionError(
          `El PDF tiene ${total} páginas y como máximo se separan ${MAX_SEPARATE}. Saca primero una parte con "Sacar unas páginas".`,
        );
      }
      const { zipSync } = await import("fflate");
      const digits = Math.max(2, String(total).length);
      const entries: Record<string, Uint8Array> = {};
      for (let i = 0; i < total; i++) {
        const single = await PDFDocument.create();
        const [page] = await single.copyPages(source, [i]);
        single.addPage(page!);
        entries[`${baseName}-pagina-${String(i + 1).padStart(digits, "0")}.pdf`] = await single.save();
      }
      const zipPath = path.join(workDir, "resultado.zip");
      await writeFile(zipPath, zipSync(entries, { level: 1 }));
      return { path: zipPath, fileName: `${baseName}-paginas.zip`, mimeType: "application/zip" };
    }

    const pages = parsePages(options.paginas ?? "", total);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(source, pages.map((p) => p - 1));
    for (const page of copied) out.addPage(page);

    // Nombre con las páginas pedidas: "poliza-paginas-1-3_5.pdf".
    const label = (options.paginas ?? "")
      .replace(/[–—]/g, "-")
      .split(/[,;\s]+/)
      .filter(Boolean)
      .join("_")
      .slice(0, 40);
    const outPath = path.join(workDir, "resultado.pdf");
    await writeFile(outPath, await out.save());
    return { path: outPath, fileName: `${baseName}-paginas-${label}.pdf`, mimeType: "application/pdf" };
  },
};
