"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icono } from "@/components/apps/docs/icons";
import { CAMPO, json, llamar } from "@/components/apps/docs/Ventana";
import { STATUSES, formatDay, type ProjectSummary, type WorkStatus } from "@/lib/workStatus";
import { STATUS_STYLE } from "./StatusPill";
import { API, FormProyecto, LISTA, NuevoProyecto } from "./WorkActions";

/** Sin mayúsculas ni tildes: "formacion" encuentra "Formación". */
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

type Avance = ProjectSummary["updates"][number];

/**
 * ¿Encaja el proyecto con todas las palabras? Busca en la ficha y en todos
 * sus avances. Devuelve el avance que hay que enseñar: el último, o el que
 * contiene lo buscado si no está a la vista. null = no encaja.
 */
function buscar(p: ProjectSummary, palabras: string[]): { avance?: Avance } | null {
  const avance = p.updates[0];
  if (palabras.length === 0) return { avance };
  const ficha = plano([p.name, p.purpose, p.nextStep, p.waitingFor].join(" "));
  const textos = p.updates.map((u) => plano(u.body));
  if (!palabras.every((w) => ficha.includes(w) || textos.some((t) => t.includes(w)))) return null;
  const faltan = palabras.filter((w) => !ficha.includes(w));
  if (faltan.length === 0) return { avance };
  let i = textos.findIndex((t) => faltan.every((w) => t.includes(w)));
  if (i < 0) i = textos.findIndex((t) => faltan.some((w) => t.includes(w)));
  return { avance: p.updates[i] };
}

/**
 * Tablero de Seguimiento: una columna por estado y una tarjeta por proyecto.
 * Quien puede escribir arrastra las tarjetas para cambiar el estado (en
 * pantallas táctiles, desde "Editar" en la ficha). En el móvil las columnas
 * se pasan de lado. El tablero ocupa el alto que queda de pantalla y cada
 * columna tiene su propio scroll.
 */
export default function Board({ projects, editor }: { projects: ProjectSummary[]; editor: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(projects);
  const [arrastrada, setArrastrada] = useState<string | null>(null);
  /** Columna donde se ha soltado. Se aplica en dragend: si la tarjeta cambia de
   *  sitio antes, el navegador no da el arrastre por terminado y falla el siguiente. */
  const destino = useRef<WorkStatus | null>(null);
  const [encima, setEncima] = useState<WorkStatus | null>(null);
  const [aEsperar, setAEsperar] = useState<ProjectSummary | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setItems(projects), [projects]);

  const palabras = useMemo(() => plano(busqueda).split(/\s+/).filter(Boolean), [busqueda]);
  const visibles = useMemo(
    () =>
      items.flatMap((project) => {
        const r = buscar(project, palabras);
        return r ? [{ project, avance: r.avance }] : [];
      }),
    [items, palabras],
  );
  const buscando = palabras.length > 0;

  async function terminarArrastre(p: ProjectSummary) {
    const status = destino.current;
    destino.current = null;
    setArrastrada(null);
    setEncima(null);
    if (!status || p.status === status) return;
    setError(null);
    // Para esperar hay que decir a qué: se pregunta antes de moverla.
    if (status === "esperando") return setAEsperar({ ...p, status });

    setItems((prev) => prev.map((x) => (x.id === p.id ? { ...x, status, waitingFor: "" } : x)));
    const fallo = await llamar(
      `${API}/${p.id}`,
      json("PATCH", { nombre: p.name, paraQue: p.purpose, estado: status, proximoPaso: p.nextStep }),
    );
    if (fallo) {
      setItems((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      setError(`«${p.name}» no se ha movido. ${fallo}`);
    }
    router.refresh();
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          En qué se está trabajando y cómo va cada proyecto.
          {editor && " Arrastra una tarjeta para cambiar su estado."}
        </p>
        <div className="flex flex-wrap items-center gap-3 max-sm:w-full">
          <div className="relative w-full sm:w-72">
            <Icono
              name="magnifying-glass"
              className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500"
            />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setBusqueda("");
              }}
              aria-label="Buscar en proyectos y avances"
              placeholder="Buscar proyecto o avance"
              className={`${CAMPO} !pl-10`}
            />
          </div>
          {editor && <NuevoProyecto />}
        </div>
      </div>
      <p role="status" className={buscando ? "text-sm text-gray-600" : "sr-only"}>
        {buscando &&
          (visibles.length === 0
            ? `No hay nada con «${busqueda.trim()}».`
            : `${visibles.length} ${visibles.length === 1 ? "proyecto encontrado" : "proyectos encontrados"}`)}
      </p>
      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="-mx-4 flex min-h-[20rem] flex-1 snap-x snap-mandatory scroll-px-4 items-start gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {STATUSES.map((s) => {
          const cards = visibles.filter((v) => v.project.status === s.id);
          return (
            <section
              key={s.id}
              aria-labelledby={`columna-${s.id}`}
              data-columna={s.id}
              onDragOver={(e) => {
                if (!arrastrada) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setEncima(s.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                destino.current = s.id;
              }}
              className={`flex max-h-full w-[82vw] max-w-xs shrink-0 flex-col snap-start overflow-hidden rounded-xl border bg-gray-50 transition lg:w-auto lg:min-w-[15rem] lg:max-w-none lg:flex-1 ${
                encima === s.id ? "border-belsue ring-2 ring-belsue/30" : "border-gray-200"
              }`}
            >
              <div className={`h-1 shrink-0 ${STATUS_STYLE[s.id].bar}`} />
              <h2
                id={`columna-${s.id}`}
                className="flex shrink-0 items-center justify-between px-3 pb-1 pt-3 text-sm font-semibold text-gray-800"
              >
                {s.group}
                <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700">
                  {cards.length}
                </span>
              </h2>
              <ul className="min-h-[6rem] space-y-2 overflow-y-auto overscroll-contain p-2">
                {cards.map(({ project: p, avance }) => (
                  <li
                    key={p.id}
                    draggable={editor}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", p.name);
                      destino.current = null;
                      setArrastrada(p.id);
                    }}
                    onDragEnd={() => void terminarArrastre(p)}
                    className={arrastrada === p.id ? "opacity-40" : ""}
                  >
                    <Tarjeta project={p} avance={avance} />
                  </li>
                ))}
                {cards.length === 0 && (
                  <li className="px-2 py-6 text-center text-sm text-gray-500">{buscando ? "Sin resultados" : "Nada por aquí"}</li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {aEsperar && <FormProyecto proyecto={aEsperar} onClose={() => setAEsperar(null)} />}
    </>
  );
}

function Tarjeta({ project: p, avance }: { project: ProjectSummary; avance?: Avance }) {
  const esUltimo = avance === p.updates[0];
  return (
    <Link
      href={`${LISTA}/${p.id}`}
      draggable={false}
      className="block space-y-2 rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition hover:border-belsue/40 hover:shadow-md"
    >
      <span className="block font-bold leading-snug text-gray-900 [overflow-wrap:anywhere]">{p.name}</span>
      {p.waitingFor && (
        <span className="block rounded-md bg-amber-50 px-2 py-1 text-sm text-amber-800 [overflow-wrap:anywhere]">
          <strong className="font-semibold">Hace falta:</strong> {p.waitingFor}
        </span>
      )}
      <span className={`${esUltimo ? "line-clamp-3" : "line-clamp-6"} text-sm text-gray-600 [overflow-wrap:anywhere]`}>
        {avance?.body ?? (p.purpose || "Sin avances todavía.")}
      </span>
      {p.nextStep && p.status !== "terminado" && (
        <span className="line-clamp-2 text-sm text-gray-600 [overflow-wrap:anywhere]">
          <strong className="font-medium text-gray-700">Próximo paso:</strong> {p.nextStep}
        </span>
      )}
      {avance && (
        <span className="block text-xs text-gray-500">
          {esUltimo ? "Último avance" : "Avance"}: {formatDay(avance.date)}
        </span>
      )}
    </Link>
  );
}
