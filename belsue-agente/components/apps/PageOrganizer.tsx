"use client";

import { useState } from "react";
import Icon from "@/components/ui/Icon";

/** Una página en pantalla: cuál del original, cuánto girada y si se quita. */
export interface Pagina {
  /** Número de la página en el PDF original (base 1). */
  n: number;
  rot: 0 | 90 | 180 | 270;
  quitada: boolean;
  src: string;
}

/** Lo que se manda al servidor: "3,1@90,2" (las quitadas no van). */
export function ordenDe(paginas: Pagina[]): string {
  return paginas
    .filter((p) => !p.quitada)
    .map((p) => (p.rot ? `${p.n}@${p.rot}` : String(p.n)))
    .join(",");
}

const BOTON =
  "flex h-9 w-9 items-center justify-center rounded-md text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-30";

/**
 * Cuadrícula de miniaturas para ordenar, girar y quitar páginas. Se puede
 * arrastrar con el ratón; las flechas hacen lo mismo con teclado o en el móvil.
 */
export default function PageOrganizer({
  paginas,
  onChange,
  disabled,
}: {
  paginas: Pagina[];
  onChange: (p: Pagina[]) => void;
  disabled: boolean;
}) {
  const [arrastrada, setArrastrada] = useState<number | null>(null);
  const [encima, setEncima] = useState<number | null>(null);

  const mover = (from: number, to: number) => {
    if (to < 0 || to >= paginas.length || from === to) return;
    const next = [...paginas];
    const [p] = next.splice(from, 1);
    next.splice(to, 0, p!);
    onChange(next);
  };
  const cambiar = (i: number, cambio: Partial<Pagina>) =>
    onChange(paginas.map((p, j) => (j === i ? { ...p, ...cambio } : p)));

  const quedan = paginas.filter((p) => !p.quitada).length;
  const ordenOriginal = paginas.every((p, i) => p.n === i + 1 && !p.rot && !p.quitada);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
        <span>
          {quedan} de {paginas.length} {paginas.length === 1 ? "página" : "páginas"}
          {quedan < paginas.length && ` · ${paginas.length - quedan} quitadas`}
        </span>
        {!ordenOriginal && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onChange([...paginas].sort((a, b) => a.n - b.n).map((p) => ({ ...p, rot: 0, quitada: false })))
            }
            className="text-sm font-medium text-belsue hover:underline disabled:opacity-50"
          >
            Deshacer cambios
          </button>
        )}
      </div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {paginas.map((p, i) => (
          <li
            key={p.n}
            draggable={!disabled}
            onDragStart={(e) => {
              setArrastrada(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (arrastrada === null) return;
              e.preventDefault();
              setEncima(i);
            }}
            onDragLeave={() => setEncima((v) => (v === i ? null : v))}
            onDrop={(e) => {
              e.preventDefault();
              if (arrastrada !== null) mover(arrastrada, i);
              setArrastrada(null);
              setEncima(null);
            }}
            onDragEnd={() => {
              setArrastrada(null);
              setEncima(null);
            }}
            className={`flex flex-col rounded-lg border bg-white p-2 transition ${
              encima === i && arrastrada !== i ? "border-belsue ring-2 ring-belsue/30" : "border-gray-200"
            } ${arrastrada === i ? "opacity-40" : ""} ${disabled ? "" : "cursor-grab active:cursor-grabbing"}`}
          >
            <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded bg-gray-50">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura generada al vuelo (data:) */}
              <img
                src={p.src}
                alt={`Página ${p.n}`}
                draggable={false}
                style={{ transform: `rotate(${p.rot}deg)` }}
                className={`max-h-full max-w-full shadow-sm transition-transform ${p.quitada ? "opacity-25 grayscale" : ""}`}
              />
              {p.quitada && (
                <span className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded bg-white/90 px-2 py-1 text-center text-xs font-semibold text-red-700">
                  Quitada
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-1">
              <span className="pl-1 text-sm font-semibold text-gray-700" title={`Página ${p.n} del original`}>
                {p.n}
              </span>
              <span className="flex">
                <button type="button" className={BOTON} disabled={disabled || i === 0} onClick={() => mover(i, i - 1)} aria-label={`Mover la página ${p.n} antes`} title="Mover antes">
                  <Icon name="caret-up" className="h-4 w-4 -rotate-90" />
                </button>
                <button type="button" className={BOTON} disabled={disabled || i === paginas.length - 1} onClick={() => mover(i, i + 1)} aria-label={`Mover la página ${p.n} después`} title="Mover después">
                  <Icon name="caret-down" className="h-4 w-4 -rotate-90" />
                </button>
                <button type="button" className={BOTON} disabled={disabled || p.quitada} onClick={() => cambiar(i, { rot: ((p.rot + 90) % 360) as Pagina["rot"] })} aria-label={`Girar la página ${p.n}`} title="Girar a la derecha">
                  <Icon name="arrow-clockwise" className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className={`${BOTON} ${p.quitada ? "" : "hover:!bg-red-50 hover:!text-red-700"}`}
                  disabled={disabled}
                  onClick={() => cambiar(i, { quitada: !p.quitada })}
                  aria-label={p.quitada ? `Recuperar la página ${p.n}` : `Quitar la página ${p.n}`}
                  title={p.quitada ? "Recuperar" : "Quitar"}
                >
                  <Icon name={p.quitada ? "arrow-counter-clockwise" : "trash"} tone={p.quitada ? "current" : "peligro"} className="h-4 w-4" />
                </button>
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
