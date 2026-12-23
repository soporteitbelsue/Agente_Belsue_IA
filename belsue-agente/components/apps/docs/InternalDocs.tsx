"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { DocFile, DocFolder } from "@/lib/internalDocs";
import type { IconName, IconTone } from "@/components/ui/Icon";
import { ICON, Icono, KIND_LABEL, KIND_TONE, TONE_TILE, folderHref, formatDate, formatSize } from "./icons";

/** Carpeta del árbol completo (para la ruta de arriba y "Mover a…"). */
interface Nodo {
  id: string;
  parentId: string | null;
  name: string;
}

interface Listado {
  arbol: Nodo[];
  carpetas: DocFolder[];
  archivos: DocFile[];
}

type Elemento = { tipo: "carpeta"; data: DocFolder } | { tipo: "archivo"; data: DocFile };

type Accion =
  | { tipo: "nuevaCarpeta" }
  | { tipo: "renombrar"; item: Elemento }
  | { tipo: "mover"; item: Elemento }
  | { tipo: "borrar"; item: Elemento };

const API = "/api/apps/documentacion";
const ACCEPT = ".html,.htm,.pdf,.png,.jpg,.jpeg,.webp,.gif";
const EXTENSIONES = ACCEPT.split(",");
const MAX_BYTES = 25 * 1024 * 1024;

/** Llama a la API y devuelve el mensaje de error para el usuario, o null si fue bien. */
async function llamar(url: string, init: RequestInit): Promise<string | null> {
  try {
    const res = await fetch(url, init);
    if (res.ok) return null;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* respuesta sin JSON */
    }
    if (res.status === 413) return "El archivo pesa más de 25 MB.";
    return "No se ha podido completar. Inténtalo de nuevo.";
  } catch {
    return "No hay conexión con el servidor. Comprueba la red e inténtalo de nuevo.";
  }
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const BOTON_FILA =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800";

/**
 * Explorador de "Documentación interna": carpetas que crea el propio equipo
 * y archivos HTML, PDF e imágenes dentro. La carpeta abierta va en la URL
 * (?carpeta=…) para que funcionen "atrás" y los enlaces.
 */
export default function InternalDocs({ folderId }: { folderId: string | null }) {
  const [datos, setDatos] = useState<Listado | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [subida, setSubida] = useState<{ total: number; hechos: number; actual: string } | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [arrastrando, setArrastrando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(`${API}?carpeta=${folderId ?? "raiz"}`, { cache: "no-store" });
      const body = (await res.json()) as Listado & { error?: string };
      if (!res.ok) {
        setErrorCarga(body.error ?? "No se ha podido cargar la documentación.");
        setDatos(null);
        return;
      }
      setErrorCarga(null);
      setDatos(body);
    } catch {
      setErrorCarga("No hay conexión con el servidor. Comprueba la red e inténtalo de nuevo.");
    }
  }, [folderId]);

  useEffect(() => {
    setDatos(null);
    setAvisos([]);
    void cargar();
  }, [cargar]);

  /** De la raíz a la carpeta abierta. */
  const ruta = useMemo(() => {
    if (!datos || !folderId) return [];
    const porId = new Map(datos.arbol.map((n) => [n.id, n]));
    const out: Nodo[] = [];
    for (let n = porId.get(folderId); n && out.length < 50; n = n.parentId ? porId.get(n.parentId) : undefined) {
      out.unshift(n);
    }
    return out;
  }, [datos, folderId]);

  const carpetaActual = ruta.at(-1) ?? null;
  const ocupado = subida !== null;

  async function subir(lista: FileList | File[] | null | undefined) {
    if (!lista || ocupado) return;
    const archivos = Array.from(lista);
    if (archivos.length === 0) return;
    if (inputRef.current) inputRef.current.value = "";

    const errores: string[] = [];
    setAvisos([]);
    for (const [i, file] of archivos.entries()) {
      setSubida({ total: archivos.length, hechos: i, actual: file.name });
      const nombre = file.name.toLowerCase();
      if (!EXTENSIONES.some((ext) => nombre.endsWith(ext))) {
        errores.push(`«${file.name}»: tipo no admitido. Sube HTML, PDF o imágenes.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        errores.push(`«${file.name}»: pesa ${formatSize(file.size)} y el máximo es 25 MB.`);
        continue;
      }
      const form = new FormData();
      form.append("archivo", file);
      form.append("carpeta", folderId ?? "");
      const error = await llamar(`${API}/archivos`, { method: "POST", body: form });
      if (error) errores.push(`«${file.name}»: ${error}`);
    }
    setSubida(null);
    setAvisos(errores);
    await cargar();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    void subir(e.dataTransfer.files);
  }

  const vacia = datos && datos.carpetas.length === 0 && datos.archivos.length === 0;

  return (
    <div
      className="space-y-4"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files") || !datos) return;
        e.preventDefault();
        if (!ocupado) setArrastrando(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false);
      }}
      onDrop={onDrop}
    >
      {/* Ruta y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Ruta de carpetas" className="min-w-0 text-sm">
          <ol className="flex flex-wrap items-center gap-1 text-gray-500">
            <li>
              {folderId ? (
                <Link href={folderHref(null)} className="font-medium text-belsue hover:underline">
                  Inicio
                </Link>
              ) : (
                <span className="font-semibold text-gray-800">Inicio</span>
              )}
            </li>
            {ruta.map((n, i) => (
              <li key={n.id} className="flex min-w-0 items-center gap-1">
                <span aria-hidden>›</span>
                {i === ruta.length - 1 ? (
                  <span className="font-semibold text-gray-800 [overflow-wrap:anywhere]" aria-current="page">
                    {n.name}
                  </span>
                ) : (
                  <Link href={folderHref(n.id)} className="font-medium text-belsue hover:underline [overflow-wrap:anywhere]">
                    {n.name}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </nav>

        {datos && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAccion({ tipo: "nuevaCarpeta" })}
              disabled={ocupado}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
            >
              <Icono name={ICON.carpetaNueva} />
              Nueva carpeta
            </button>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={ocupado}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-belsue px-4 text-sm font-medium text-white transition hover:bg-belsue-700 disabled:opacity-50"
            >
              <Icono name={ICON.subir} />
              Subir archivos
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => void subir(e.target.files)}
            />
          </div>
        )}
      </div>

      {/* Estado de la subida y avisos */}
      <div aria-live="polite" className="space-y-2">
        {subida && (
          <p className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
            <svg className="h-4 w-4 shrink-0 animate-spin text-belsue" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
              <path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Subiendo {subida.hechos + 1} de {subida.total}: {subida.actual}
            </span>
          </p>
        )}
        {avisos.length > 0 && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">
                {avisos.length === 1 ? "Un archivo no se ha subido:" : `${avisos.length} archivos no se han subido:`}
              </p>
              <button type="button" onClick={() => setAvisos([])} className="text-xs underline">
                Cerrar
              </button>
            </div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 [overflow-wrap:anywhere]">
              {avisos.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Contenido */}
      {errorCarga ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <p>{errorCarga}</p>
          {folderId && (
            <Link href={folderHref(null)} className="mt-2 inline-block font-medium underline">
              Volver al inicio
            </Link>
          )}
        </div>
      ) : !datos ? (
        <p className="py-10 text-center text-sm text-gray-500">Cargando…</p>
      ) : (
        <div
          className={`relative overflow-hidden rounded-xl border bg-white transition ${
            arrastrando ? "border-belsue ring-2 ring-belsue/30" : "border-gray-200"
          }`}
        >
          {arrastrando && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/90 text-sm font-semibold text-belsue">
              Suelta aquí para subirlos a {carpetaActual ? `«${carpetaActual.name}»` : "Inicio"}
            </div>
          )}

          {vacia ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <span className={`flex h-12 w-12 items-center justify-center rounded-full ${TONE_TILE.carpeta}`}>
                <Icono name={ICON.carpeta} tone="carpeta" className="h-6 w-6" />
              </span>
              <p className="font-medium text-gray-800">
                {folderId ? "Esta carpeta está vacía" : "Todavía no hay nada"}
              </p>
              <p className="max-w-sm text-sm text-gray-500">
                Crea carpetas para organizarlo o sube archivos: HTML (como los artifacts), PDF o
                imágenes. También puedes arrastrarlos aquí.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {datos.carpetas.map((c) => (
                <Fila
                  key={c.id}
                  href={folderHref(c.id)}
                  icono={ICON.carpeta}
                  tono="carpeta"
                  nombre={c.name}
                  detalle={[c.createdBy, formatDate(c.createdAt)].filter(Boolean).join(" · ")}
                  item={{ tipo: "carpeta", data: c }}
                  onAccion={setAccion}
                  ocupado={ocupado}
                />
              ))}
              {datos.archivos.map((a) => (
                <Fila
                  key={a.id}
                  href={`/chat/apps/documentacion/ver/${a.id}`}
                  icono={ICON[a.kind]}
                  tono={KIND_TONE[a.kind]}
                  nombre={a.name}
                  detalle={[KIND_LABEL[a.kind], formatSize(a.sizeBytes), a.createdBy, formatDate(a.createdAt)]
                    .filter(Boolean)
                    .join(" · ")}
                  item={{ tipo: "archivo", data: a }}
                  onAccion={setAccion}
                  ocupado={ocupado}
                  descarga={`${API}/archivos/${a.id}?descargar=1`}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {datos && (
        <p className="text-xs text-gray-500">
          HTML, PDF e imágenes de hasta 25 MB. Solo lo ve administración y el asistente de IA no
          tiene acceso.
        </p>
      )}

      {accion && datos && (
        <Dialogos
          accion={accion}
          arbol={datos.arbol}
          folderId={folderId}
          onClose={() => setAccion(null)}
          onDone={async () => {
            setAccion(null);
            await cargar();
          }}
        />
      )}
    </div>
  );
}

function Fila({
  href,
  icono,
  tono,
  nombre,
  detalle,
  item,
  onAccion,
  ocupado,
  descarga,
}: {
  href: string;
  icono: IconName;
  tono: IconTone;
  nombre: string;
  detalle: string;
  item: Elemento;
  onAccion: (a: Accion) => void;
  ocupado: boolean;
  descarga?: string;
}) {
  const que = item.tipo === "carpeta" ? "la carpeta" : "";
  return (
    <li className="flex items-center gap-1 py-1.5 pl-3 pr-1 hover:bg-gray-50">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1.5 pr-2">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TONE_TILE[tono]}`}>
          <Icono name={icono} tone={tono} />
        </span>
        <span className="min-w-0">
          <span className="block font-medium text-gray-800 [overflow-wrap:anywhere]">{nombre}</span>
          {detalle && <span className="block text-xs text-gray-500">{detalle}</span>}
        </span>
      </Link>
      {descarga && (
        <a href={descarga} aria-label={`Descargar ${nombre}`} title="Descargar" className={`${BOTON_FILA} max-sm:hidden`}>
          <Icono name={ICON.descargar} />
        </a>
      )}
      <button
        type="button"
        disabled={ocupado}
        onClick={() => onAccion({ tipo: "renombrar", item })}
        aria-label={`Cambiar el nombre de ${que} ${nombre}`.replace("  ", " ")}
        title="Cambiar nombre"
        className={BOTON_FILA}
      >
        <Icono name={ICON.renombrar} />
      </button>
      <button
        type="button"
        disabled={ocupado}
        onClick={() => onAccion({ tipo: "mover", item })}
        aria-label={`Mover ${que} ${nombre}`.replace("  ", " ")}
        title="Mover a otra carpeta"
        className={BOTON_FILA}
      >
        <Icono name={ICON.mover} />
      </button>
      <button
        type="button"
        disabled={ocupado}
        onClick={() => onAccion({ tipo: "borrar", item })}
        aria-label={`Borrar ${que} ${nombre}`.replace("  ", " ")}
        title="Borrar"
        className={`${BOTON_FILA} hover:!bg-red-50 hover:!text-red-700`}
      >
        <Icono name={ICON.borrar} tone="peligro" />
      </button>
    </li>
  );
}

/** Ventana modal (dialog nativo): foco atrapado y Escape para cerrar. */
function Ventana({
  titulo,
  children,
  boton,
  peligro = false,
  ocupado,
  error,
  puedeEnviar = true,
  onSubmit,
  onClose,
}: {
  titulo: string;
  children: ReactNode;
  boton: string;
  peligro?: boolean;
  ocupado: boolean;
  error: string | null;
  puedeEnviar?: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="titulo-ventana"
      onCancel={(e) => {
        e.preventDefault();
        if (!ocupado) onClose();
      }}
      className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-0 shadow-xl backdrop:bg-gray-900/40"
    >
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!ocupado && puedeEnviar) onSubmit();
        }}
        className="space-y-4 p-6"
      >
        <h2 id="titulo-ventana" className="text-base font-semibold text-gray-900 [overflow-wrap:anywhere]">
          {titulo}
        </h2>
        {children}
        {error && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={ocupado}
            className="h-11 rounded-lg px-4 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={ocupado || !puedeEnviar}
            className={`h-11 rounded-lg px-5 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
              peligro ? "bg-red-700 hover:bg-red-800" : "bg-belsue hover:bg-belsue-700"
            }`}
          >
            {ocupado ? "Un momento…" : boton}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Carpetas en orden de árbol, con su profundidad, para el desplegable de "Mover a…". */
function enOrden(arbol: Nodo[]): { nodo: Nodo; nivel: number }[] {
  const hijos = new Map<string | null, Nodo[]>();
  for (const n of arbol) hijos.set(n.parentId, [...(hijos.get(n.parentId) ?? []), n]);
  const out: { nodo: Nodo; nivel: number }[] = [];
  const visitar = (padre: string | null, nivel: number) => {
    for (const n of hijos.get(padre) ?? []) {
      out.push({ nodo: n, nivel });
      if (nivel < 30) visitar(n.id, nivel + 1);
    }
  };
  visitar(null, 0);
  return out;
}

/** La carpeta y todas las que cuelgan de ella. */
function descendientes(arbol: Nodo[], id: string): Set<string> {
  const out = new Set([id]);
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const n of arbol) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        crecio = true;
      }
    }
  }
  return out;
}

const CAMPO =
  "h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-belsue focus:outline-none sm:text-sm";

function Dialogos({
  accion,
  arbol,
  folderId,
  onClose,
  onDone,
}: {
  accion: Accion;
  arbol: Nodo[];
  folderId: string | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const item = accion.tipo === "nuevaCarpeta" ? null : accion.item;
  const nombreActual = item?.data.name ?? "";
  // Al renombrar un archivo se edita sin la extensión (el servidor la conserva).
  const ext = item?.tipo === "archivo" ? (/\.[^.]+$/.exec(nombreActual)?.[0] ?? "") : "";
  const [nombre, setNombre] = useState(
    accion.tipo === "renombrar" ? (ext ? nombreActual.slice(0, -ext.length) : nombreActual) : "",
  );
  const ubicacion =
    item?.tipo === "carpeta" ? item.data.parentId : item?.tipo === "archivo" ? item.data.folderId : null;
  const [destino, setDestino] = useState<string>(ubicacion ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ejecutar(url: string, init: RequestInit) {
    setOcupado(true);
    setError(null);
    const fallo = await llamar(url, init);
    setOcupado(false);
    if (fallo) setError(fallo);
    else await onDone();
  }

  if (accion.tipo === "nuevaCarpeta") {
    return (
      <Ventana
        titulo="Nueva carpeta"
        boton="Crear carpeta"
        ocupado={ocupado}
        error={error}
        puedeEnviar={nombre.trim() !== ""}
        onClose={onClose}
        onSubmit={() => void ejecutar(`${API}/carpetas`, json("POST", { nombre, padre: folderId }))}
      >
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-gray-700">Nombre</span>
          <input
            autoFocus
            value={nombre}
            maxLength={120}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Por ejemplo: Producto Hogar Plus"
            className={CAMPO}
          />
        </label>
      </Ventana>
    );
  }

  const it = accion.item;
  const base = it.tipo === "carpeta" ? `${API}/carpetas/${it.data.id}` : `${API}/archivos/${it.data.id}`;

  if (accion.tipo === "renombrar") {
    return (
      <Ventana
        titulo={it.tipo === "carpeta" ? "Cambiar el nombre de la carpeta" : "Cambiar el nombre del archivo"}
        boton="Guardar"
        ocupado={ocupado}
        error={error}
        puedeEnviar={nombre.trim() !== "" && nombre.trim() + ext !== nombreActual}
        onClose={onClose}
        onSubmit={() => void ejecutar(base, json("PATCH", { nombre: nombre + ext }))}
      >
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-gray-700">Nombre</span>
          <div className="flex items-center gap-2">
            <input
              autoFocus
              value={nombre}
              maxLength={it.tipo === "carpeta" ? 120 : 150}
              onChange={(e) => setNombre(e.target.value)}
              className={CAMPO}
            />
            {ext && <span className="shrink-0 text-sm text-gray-500">{ext}</span>}
          </div>
        </label>
      </Ventana>
    );
  }

  if (accion.tipo === "mover") {
    const prohibidas = it.tipo === "carpeta" ? descendientes(arbol, it.data.id) : new Set<string>();
    const opciones = enOrden(arbol).filter(({ nodo }) => !prohibidas.has(nodo.id));
    const elegido = destino === "" ? null : destino;
    return (
      <Ventana
        titulo={`Mover «${it.data.name}»`}
        boton="Mover aquí"
        ocupado={ocupado}
        error={error}
        puedeEnviar={elegido !== ubicacion}
        onClose={onClose}
        onSubmit={() =>
          void ejecutar(base, json("PATCH", it.tipo === "carpeta" ? { padre: elegido } : { carpeta: elegido }))
        }
      >
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-gray-700">Llevar a</span>
          <select autoFocus value={destino} onChange={(e) => setDestino(e.target.value)} className={CAMPO}>
            <option value="">Inicio{ubicacion === null ? " (está aquí)" : ""}</option>
            {opciones.map(({ nodo, nivel }) => (
              <option key={nodo.id} value={nodo.id}>
                {"   ".repeat(nivel + 1)}
                {nodo.name}
                {nodo.id === ubicacion ? " (está aquí)" : ""}
              </option>
            ))}
          </select>
        </label>
      </Ventana>
    );
  }

  // Borrar
  const esCarpeta = it.tipo === "carpeta";
  return (
    <Ventana
      titulo={esCarpeta ? `¿Borrar la carpeta «${it.data.name}»?` : `¿Borrar «${it.data.name}»?`}
      boton="Borrar"
      peligro
      ocupado={ocupado}
      error={error}
      onClose={onClose}
      onSubmit={() => void ejecutar(base, { method: "DELETE" })}
    >
      <p className="text-sm text-gray-600">
        {esCarpeta
          ? "Se borrará también todo lo que contiene: subcarpetas y archivos. No se puede deshacer."
          : "El archivo se borrará para todos. No se puede deshacer."}
      </p>
    </Ventana>
  );
}
