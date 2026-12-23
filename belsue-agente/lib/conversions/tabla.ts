import type { PositionedText } from "./pdfjs";

/**
 * De texto suelto con posiciones (lo que hay en un PDF) a una tabla.
 *
 * Un PDF no guarda tablas, solo trozos de texto colocados en la página. Se
 * reconstruyen así:
 *  1. Los trozos a la misma altura forman una línea.
 *  2. Dentro de la línea, un hueco ancho separa una celda de la siguiente.
 *  3. Las columnas salen de los "pasillos" en blanco que atraviesan todas las
 *     líneas con varias celdas (como los ve el ojo en una tabla impresa).
 * Las líneas de una sola celda (títulos, párrafos) van enteras a la columna A.
 */

interface Cell {
  text: string;
  x0: number;
  x1: number;
}

/** Agrupa en líneas (de arriba abajo) y, dentro, en celdas (de izquierda a derecha). */
function toLines(items: PositionedText[]): Cell[][] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { y: number; h: number; items: PositionedText[] }[] = [];
  for (const it of sorted) {
    const h = Math.max(it.height, 1);
    const line = lines.find((l) => Math.abs(l.y - it.y) <= 0.5 * Math.min(l.h, h));
    if (line) line.items.push(it);
    else lines.push({ y: it.y, h, items: [it] });
  }
  lines.sort((a, b) => a.y - b.y);

  return lines.map((line) => {
    const parts = line.items.sort((a, b) => a.x - b.x);
    const cells: Cell[] = [];
    let current: Cell | null = null;
    let lastEnd = -Infinity;
    for (const p of parts) {
      const h = Math.max(p.height, 1);
      const gap = p.x - lastEnd;
      if (!current || gap > Math.max(4, 0.9 * h)) {
        current = { text: p.text.trim(), x0: p.x, x1: p.x + p.width };
        cells.push(current);
      } else {
        // Mismo bloque: se junta, con espacio si hay hueco entre medias.
        current.text += (gap > 0.15 * h && !current.text.endsWith(" ") ? " " : "") + p.text.trim();
        current.x1 = Math.max(current.x1, p.x + p.width);
      }
      lastEnd = Math.max(lastEnd, p.x + p.width);
    }
    return cells.filter((c) => c.text);
  });
}

/** Rangos horizontales de las columnas, a partir de las líneas con varias celdas. */
function columnRanges(lines: Cell[][]): [number, number][] {
  const spans = lines.filter((l) => l.length > 1).flat().map((c) => [c.x0, c.x1] as [number, number]);
  if (spans.length === 0) return [];
  spans.sort((a, b) => a[0] - b[0]);
  const ranges: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = ranges[ranges.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else ranges.push([a, b]);
  }
  return ranges;
}

/** Filas de una página, cada una con sus celdas ya en su columna. */
export function buildTable(items: PositionedText[]): string[][] {
  const lines = toLines(items);
  const ranges = columnRanges(lines);
  return lines.map((cells) => {
    if (cells.length === 1 || ranges.length === 0) return cells.map((c) => c.text);
    const row: string[] = [];
    for (const c of cells) {
      // La columna cuyo rango contiene el inicio de la celda (o la más cercana).
      let col = ranges.findIndex(([a, b]) => c.x0 >= a - 1 && c.x0 <= b + 1);
      if (col < 0) {
        let best = Infinity;
        ranges.forEach(([a], i) => {
          const d = Math.abs(a - c.x0);
          if (d < best) {
            best = d;
            col = i;
          }
        });
      }
      // Si dos celdas caen en la misma columna, la segunda se añade a la primera.
      row[col] = row[col] ? `${row[col]} ${c.text}` : c.text;
    }
    return Array.from(row, (v) => v ?? "");
  });
}

export type CellValue =
  | { kind: "text"; value: string }
  | { kind: "number"; value: number; numFmt?: string }
  | { kind: "date"; value: Date };

/**
 * Interpreta una celda escrita a la española: "1.234,56" → 1234,56;
 * "345,60 €" → número con formato de euros; "21 %" → porcentaje;
 * "12/03/2026" → fecha. Lo que empieza por cero ("00123", nº de póliza) se
 * queda como texto para no perder el cero.
 */
export function parseCell(raw: string): CellValue {
  const text = raw.trim();
  if (!text) return { kind: "text", value: "" };

  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (date) {
    const [d, m, y] = [Number(date[1]), Number(date[2]), Number(date[3])];
    const value = new Date(Date.UTC(y, m - 1, d));
    if (value.getUTCMonth() === m - 1 && value.getUTCDate() === d) return { kind: "date", value };
    return { kind: "text", value: text };
  }

  let s = text.replace(/ /g, " ");
  let numFmt: string | undefined;
  let factor = 1;
  if (/^-?\s*€|€$/.test(s)) {
    s = s.replace(/€/g, "").trim();
    numFmt = '#,##0.00 "€"';
  } else if (/%$/.test(s)) {
    s = s.replace(/%$/, "").trim();
    numFmt = "0.00%";
    factor = 0.01;
  }
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/^\(|\)$/g, "").replace(/^-\s*/, "");
  if (/^0\d/.test(s)) return { kind: "text", value: text };
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(s)) return { kind: "text", value: text };
  const value = Number(s.replace(/\./g, "").replace(",", ".")) * factor * (negative ? -1 : 1);
  if (!Number.isFinite(value)) return { kind: "text", value: text };
  if (!numFmt && s.includes(",")) numFmt = "#,##0.00";
  else if (!numFmt && /\./.test(s)) numFmt = "#,##0";
  return { kind: "number", value, numFmt };
}
