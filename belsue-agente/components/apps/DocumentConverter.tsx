"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import type { ConversionOption, ConversionSummary } from "@/lib/conversions/types";

type Estado =
  | { tipo: "inicial" }
  | { tipo: "convirtiendo" }
  | { tipo: "hecho"; nombre: string }
  | { tipo: "error"; mensaje: string };

/** Archivo elegido, con un id estable para reordenar la lista. */
interface Elegido {
  id: number;
  file: File;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}

/** Nombre del archivo descargado, leído de Content-Disposition. */
function fileNameFrom(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      /* sigue con el nombre simple */
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header);
  return plain?.[1] ?? fallback;
}

function visible(option: ConversionOption, values: Record<string, string>): boolean {
  return !option.showWhen || values[option.showWhen.name] === option.showWhen.value;
}

function valoresIniciales(c: ConversionSummary): Record<string, string> {
  return Object.fromEntries(
    c.options.map((o) => [o.name, o.default ?? (o.type === "select" ? (o.choices?.[0]?.value ?? "") : "")]),
  );
}

/**
 * Lo que impide convertir todavía, con un mensaje para el usuario; null si
 * está todo listo. Es la misma comprobación que hace el servidor, para no
 * subir algo que va a rechazar.
 */
function problema(
  c: ConversionSummary,
  archivos: Elegido[],
  values: Record<string, string>,
): string | null {
  const varios = c.files.max > 1;
  for (const { file } of archivos) {
    const nombre = file.name.toLowerCase();
    const cual = varios ? `«${file.name}»: ` : "";
    if (!c.extensions.some((ext) => nombre.endsWith(ext))) {
      return `${cual}${varios ? "tipo" : "Tipo"} de archivo no admitido. Para ${c.title} sube archivos ${c.extensions.join(", ")}.`;
    }
    if (file.size === 0) return `${cual}${varios ? "está" : "El archivo está"} vacío.`;
    if (file.size > c.maxBytes) {
      return `${cual}${varios ? "pesa" : "El archivo pesa"} ${formatSize(file.size)} y el máximo es ${formatSize(c.maxBytes)}.`;
    }
  }
  if (archivos.length > c.files.max) {
    return c.files.max === 1
      ? `Para ${c.title} elige un solo archivo.`
      : `Como máximo ${c.files.max} archivos a la vez.`;
  }
  const total = archivos.reduce((s, a) => s + a.file.size, 0);
  if (varios && total > c.maxTotalBytes) {
    return `Entre todos pesan ${formatSize(total)} y el máximo es ${formatSize(c.maxTotalBytes)}.`;
  }
  if (archivos.length > 0 && archivos.length < c.files.min) {
    return `Para ${c.title} hacen falta al menos ${c.files.min} archivos.`;
  }
  for (const o of c.options) {
    if (o.type === "text" && visible(o, values) && !values[o.name]?.trim()) {
      return `Rellena «${o.label}».`;
    }
  }
  return null;
}

const BOTON_FILA =
  "flex h-11 w-11 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-30";

/** Icono de trazo (24px). */
function Icono({ d }: { d: string }) {
  return (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

/**
 * Conversor de archivos. Sube los archivos a nuestra API, que los convierte
 * en el servidor, y descarga el resultado. Nada pasa por el chat ni por el
 * agente.
 */
export default function DocumentConverter({
  conversions,
}: {
  conversions: ConversionSummary[];
}) {
  const [conversionId, setConversionId] = useState(conversions[0]?.id ?? "");
  const [archivos, setArchivos] = useState<Elegido[]>([]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    conversions[0] ? valoresIniciales(conversions[0]) : {},
  );
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });
  const [arrastrando, setArrastrando] = useState(false);
  // Contraseña del PDF: solo se pide, en una ventana, cuando el servidor dice
  // que el archivo la necesita. `ventana` lleva el mensaje del servidor.
  const [contrasena, setContrasena] = useState("");
  const [verContrasena, setVerContrasena] = useState(false);
  const [ventana, setVentana] = useState<{ mensaje: string; fallida: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const contrasenaRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const ventanaAbierta = ventana !== null;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (ventanaAbierta && !dialog.open) dialog.showModal();
    if (!ventanaAbierta && dialog.open) dialog.close();
  }, [ventanaAbierta]);

  // Con cada aviso (también "no es correcta"), el cursor vuelve al campo.
  useEffect(() => {
    if (ventana) contrasenaRef.current?.select();
  }, [ventana]);
  const siguienteId = useRef(1);

  const conversion = conversions.find((c) => c.id === conversionId) ?? conversions[0];
  if (!conversion) return null;

  const ocupado = estado.tipo === "convirtiendo";
  const varios = conversion.files.max > 1;
  const aviso = archivos.length > 0 ? problema(conversion, archivos, values) : null;

  /** Olvida la contraseña: al cambiar de archivos o de conversión deja de valer. */
  function olvidarContrasena() {
    setContrasena("");
    setVerContrasena(false);
    setVentana(null);
  }

  function enviarContrasena(e: FormEvent) {
    e.preventDefault();
    if (contrasena) void convertir(contrasena);
  }

  function anadir(lista: FileList | File[] | null | undefined) {
    if (!lista || ocupado) return;
    const nuevos = Array.from(lista).map((file) => ({ id: siguienteId.current++, file }));
    if (nuevos.length === 0) return;
    // Con una conversión de un solo archivo, el nuevo sustituye al anterior.
    setArchivos((prev) => (varios ? [...prev, ...nuevos] : nuevos.slice(0, 1)));
    setEstado({ tipo: "inicial" });
    if (!varios) olvidarContrasena();
    if (inputRef.current) inputRef.current.value = "";
  }

  function mover(index: number, paso: -1 | 1) {
    setArchivos((prev) => {
      const next = [...prev];
      const destino = index + paso;
      if (destino < 0 || destino >= next.length) return prev;
      [next[index], next[destino]] = [next[destino]!, next[index]!];
      return next;
    });
  }

  function quitar(id: number) {
    setArchivos((prev) => prev.filter((a) => a.id !== id));
    setEstado({ tipo: "inicial" });
    olvidarContrasena();
  }

  function cambiarConversion(id: string) {
    if (ocupado) return;
    const nueva = conversions.find((c) => c.id === id);
    if (!nueva) return;
    setConversionId(id);
    setValues(valoresIniciales(nueva));
    olvidarContrasena();
    // Se conservan los archivos que valen para la nueva conversión.
    setArchivos((prev) =>
      prev
        .filter(({ file }) => nueva.extensions.some((ext) => file.name.toLowerCase().endsWith(ext)))
        .slice(0, nueva.files.max),
    );
    setEstado({ tipo: "inicial" });
    if (inputRef.current) inputRef.current.value = "";
  }

  async function convertir(password = contrasena) {
    if (archivos.length === 0 || ocupado || aviso) return;

    setEstado({ tipo: "convirtiendo" });
    try {
      const form = new FormData();
      for (const { file } of archivos) form.append("archivo", file);
      for (const o of conversion!.options) {
        if (visible(o, values)) form.append(`opcion:${o.name}`, values[o.name] ?? "");
      }
      if (password) form.append("contrasena", password);
      const res = await fetch(`/api/apps/convertir/${conversion!.id}`, {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        let mensaje = "No se ha podido convertir. Inténtalo de nuevo.";
        try {
          const body = (await res.json()) as { error?: string; code?: string };
          if (body.error) mensaje = body.error;
          if (body.code === "contrasena") {
            // El aviso va en la ventana de la contraseña, no bajo el botón.
            setVentana({ mensaje, fallida: !!password });
            setEstado({ tipo: "inicial" });
            return;
          }
        } catch {
          if (res.status === 413) mensaje = "Los archivos son demasiado grandes.";
        }
        setVentana(null);
        setEstado({ tipo: "error", mensaje });
        return;
      }

      const blob = await res.blob();
      const nombre = fileNameFrom(res.headers.get("content-disposition"), "resultado");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Se libera en cuanto el navegador ha empezado la descarga.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setVentana(null);
      setEstado({ tipo: "hecho", nombre });
    } catch {
      setVentana(null);
      setEstado({
        tipo: "error",
        mensaje: "No hay conexión con el servidor. Comprueba la red e inténtalo de nuevo.",
      });
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    anadir(e.dataTransfer.files);
  }

  const opcionesVisibles = conversion.options.filter((o) => visible(o, values));
  const pasoOpciones = opcionesVisibles.length > 0;

  return (
    <>
      <div className="space-y-6">
        {/* 1. Tipo de conversión */}
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-gray-700">
            1. ¿Qué quieres hacer?
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {conversions.map((c) => {
              const activa = c.id === conversion.id;
              return (
                <label
                  key={c.id}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-4 transition ${
                    activa
                      ? "border-belsue bg-belsue/5 ring-1 ring-belsue"
                      : "border-gray-200 bg-white hover:border-belsue/40"
                  } ${ocupado ? "cursor-not-allowed opacity-60" : ""}`}
                >
                  <input
                    type="radio"
                    name="conversion"
                    value={c.id}
                    checked={activa}
                    disabled={ocupado}
                    onChange={() => cambiarConversion(c.id)}
                    className="mt-1 accent-[rgb(var(--belsue))]"
                  />
                  <span>
                    <span className="block font-semibold text-gray-800">{c.title}</span>
                    <span className="block text-sm text-gray-500">{c.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 2. Archivos */}
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-700">
            2. {varios ? "Elige los archivos" : "Elige el archivo"}
          </p>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!ocupado) setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={onDrop}
            onClick={() => !ocupado && inputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !ocupado) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={varios ? "Añadir archivos" : "Elegir archivo"}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 text-center transition ${
              varios && archivos.length > 0 ? "py-5" : "py-10"
            } ${
              arrastrando
                ? "border-belsue bg-belsue/5"
                : "border-gray-300 bg-white hover:border-belsue/50 hover:bg-gray-50"
            } ${ocupado ? "cursor-wait opacity-60" : ""}`}
          >
            <svg className="h-8 w-8 text-belsue" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            {!varios && archivos[0] ? (
              <p className="text-sm text-gray-700">
                <span className="font-semibold [overflow-wrap:anywhere]">{archivos[0].file.name}</span>{" "}
                <span className="text-gray-400">({formatSize(archivos[0].file.size)})</span>
                <span className="mt-1 block text-xs text-gray-500">Pulsa para cambiar de archivo</span>
              </p>
            ) : (
              <p className="text-sm text-gray-600">
                {varios && archivos.length > 0 ? "Añade más: arrastra aquí o " : "Arrastra aquí o "}
                <span className="font-semibold text-belsue">
                  pulsa para {varios ? "elegirlos" : "elegirlo"}
                </span>
              </p>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={conversion.accept}
              multiple={varios}
              className="hidden"
              onChange={(e) => anadir(e.target.files)}
            />
          </div>
          <p className="mt-2 text-xs text-gray-500">{conversion.hint}</p>

          {/* Lista ordenable: el orden es el del resultado. */}
          {varios && archivos.length > 0 && (
            <ol className="mt-3 divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
              {archivos.map((a, i) => (
                <li key={a.id} className="flex items-center gap-2 py-1 pl-3 pr-1">
                  <span className="w-6 shrink-0 text-sm font-semibold text-belsue">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-sm text-gray-800">
                    <span className="block truncate" title={a.file.name}>{a.file.name}</span>
                    <span className="block text-xs text-gray-400">{formatSize(a.file.size)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => mover(i, -1)}
                    disabled={i === 0 || ocupado}
                    aria-label={`Subir ${a.file.name}`}
                    title="Subir"
                    className={BOTON_FILA}
                  >
                    <Icono d="M4.5 15.75l7.5-7.5 7.5 7.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => mover(i, 1)}
                    disabled={i === archivos.length - 1 || ocupado}
                    aria-label={`Bajar ${a.file.name}`}
                    title="Bajar"
                    className={BOTON_FILA}
                  >
                    <Icono d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => quitar(a.id)}
                    disabled={ocupado}
                    aria-label={`Quitar ${a.file.name}`}
                    title="Quitar"
                    className={`${BOTON_FILA} hover:!text-red-700`}
                  >
                    <Icono d="M6 18L18 6M6 6l12 12" />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* 3. Opciones de la conversión */}
        {pasoOpciones && (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-gray-700">
              3. Opciones
            </p>
            {opcionesVisibles.map((o) => (
              <label key={o.name} className="block">
                <span className="mb-1 block text-sm font-medium text-gray-700">{o.label}</span>
                {o.type === "select" ? (
                  <select
                    value={values[o.name] ?? ""}
                    disabled={ocupado}
                    onChange={(e) => setValues((v) => ({ ...v, [o.name]: e.target.value }))}
                    className="h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-belsue focus:outline-none sm:max-w-md sm:text-sm"
                  >
                    {o.choices?.map((ch) => (
                      <option key={ch.value} value={ch.value}>
                        {ch.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={values[o.name] ?? ""}
                    placeholder={o.placeholder}
                    disabled={ocupado}
                    onChange={(e) => setValues((v) => ({ ...v, [o.name]: e.target.value }))}
                    className="h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-belsue focus:outline-none sm:max-w-md sm:text-sm"
                  />
                )}
                {o.help && <span className="mt-1 block text-xs text-gray-500">{o.help}</span>}
              </label>
            ))}
          </div>
        )}

        {/* Convertir */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void convertir()}
            disabled={archivos.length === 0 || ocupado || !!aviso}
            className="inline-flex items-center gap-2 rounded-lg bg-belsue px-5 py-2.5 text-sm font-medium text-white transition hover:bg-belsue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado && (
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
                <path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            )}
            {ocupado ? "Convirtiendo…" : "Convertir y descargar"}
          </button>

          <div aria-live="polite">
            {aviso && estado.tipo !== "convirtiendo" && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {aviso}
              </p>
            )}
            {!aviso && estado.tipo === "error" && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {estado.mensaje}
              </p>
            )}
            {estado.tipo === "hecho" && (
              <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
                Listo. Se ha descargado <span className="font-semibold">{estado.nombre}</span>. Los
                archivos ya se han borrado del servidor.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Ventana de la contraseña: solo aparece si el PDF la pide. El margen
          va con ! porque los space-y de los contenedores anularían el centrado. */}
      <dialog
        ref={dialogRef}
        aria-labelledby="titulo-contrasena"
        onCancel={(e) => {
          e.preventDefault();
          if (!ocupado) olvidarContrasena();
        }}
        className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-0 shadow-xl backdrop:bg-gray-900/40"
      >
        <form onSubmit={enviarContrasena} className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-belsue-50 text-belsue">
              <Icono d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </span>
            <div className="min-w-0">
              <h2 id="titulo-contrasena" className="text-base font-semibold text-gray-900">
                Este PDF tiene contraseña
              </h2>
              <p
                className={`mt-1 text-sm [overflow-wrap:anywhere] ${ventana?.fallida ? "text-red-700" : "text-gray-600"}`}
                role={ventana?.fallida ? "alert" : undefined}
              >
                {ventana?.mensaje}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="contrasena-pdf" className="mb-1 block text-sm font-medium text-gray-700">
              Contraseña del PDF
            </label>
            <div className="flex gap-2">
              <input
                id="contrasena-pdf"
                ref={contrasenaRef}
                type={verContrasena ? "text" : "password"}
                value={contrasena}
                disabled={ocupado}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setContrasena(e.target.value)}
                className={`h-11 min-w-0 flex-1 rounded-lg border px-3 text-base focus:border-belsue focus:outline-none sm:text-sm ${
                  ventana?.fallida ? "border-red-300" : "border-gray-300"
                }`}
              />
              <button
                type="button"
                onClick={() => setVerContrasena((v) => !v)}
                aria-pressed={verContrasena}
                className="h-11 shrink-0 rounded-lg border border-gray-300 px-3 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                {verContrasena ? "Ocultar" : "Mostrar"}
              </button>
            </div>
            <p className="mt-1 text-xs text-gray-500">Solo se usa para abrir el PDF: no se guarda.</p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={olvidarContrasena}
              disabled={ocupado}
              className="h-11 rounded-lg px-4 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={ocupado || !contrasena}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-belsue px-5 text-sm font-medium text-white transition hover:bg-belsue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ocupado && (
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
                  <path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
              )}
              {ocupado ? "Comprobando…" : "Continuar"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
