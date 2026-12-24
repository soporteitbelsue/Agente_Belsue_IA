"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import type { ConversionGroup, ConversionOption, ConversionSummary } from "@/lib/conversions/types";
import Icon, { TONE_TILE, type IconName, type IconTone } from "@/components/ui/Icon";
import PageOrganizer, { ordenDe, type Pagina } from "./PageOrganizer";

/** Icono y color de cada herramienta en el menú y en la cabecera del panel. */
const ASPECTO: Record<string, { icon: IconName; tone: IconTone }> = {
  "pdf-a-jpg": { icon: "file-jpg", tone: "imagen" },
  "imagenes-a-pdf": { icon: "file-pdf", tone: "pdf" },
  "csv-a-excel": { icon: "file-xls", tone: "excel" },
  "excel-a-csv": { icon: "file-csv", tone: "html" },
  "excel-a-pdf": { icon: "file-pdf", tone: "granate" },
  "pdf-a-excel": { icon: "file-xls", tone: "excel" },
  "unir-pdf": { icon: "arrows-merge", tone: "azul" },
  "dividir-pdf": { icon: "scissors", tone: "violeta" },
  "organizar-paginas": { icon: "cards", tone: "ambar" },
  "comprimir-pdf": { icon: "arrows-in", tone: "html" },
  "proteger-pdf": { icon: "shield-check", tone: "granate" },
  "quitar-contrasena": { icon: "lock-open", tone: "carpeta" },
  ocr: { icon: "scan", tone: "azul" },
};

function aspecto(id: string) {
  return ASPECTO[id] ?? { icon: "file-text" as IconName, tone: "current" as IconTone };
}

/** Ficha cuadrada de color con el icono de una herramienta. */
function Ficha({ id, grande = false }: { id: string; grande?: boolean }) {
  const { icon, tone } = aspecto(id);
  return (
    <span
      className={`flex shrink-0 items-center justify-center ${TONE_TILE[tone]} ${
        grande ? "h-12 w-12 rounded-xl" : "h-8 w-8 rounded-lg"
      }`}
    >
      <Icon name={icon} tone={tone} className={grande ? "h-7 w-7" : "h-[18px] w-[18px]"} />
    </span>
  );
}

type Estado =
  | { tipo: "inicial" }
  | { tipo: "convirtiendo" }
  | { tipo: "hecho"; nombre: string; tamano: number; antes: number }
  | { tipo: "error"; mensaje: string };

/** Archivo elegido, con un id estable para reordenar la lista. */
interface Elegido {
  id: number;
  file: File;
}

/** Miniaturas para «Ordenar o quitar páginas». */
type Miniaturas =
  | { tipo: "nada" }
  | { tipo: "cargando" }
  | { tipo: "listas"; paginas: Pagina[] }
  | { tipo: "error"; mensaje: string };

const GRUPOS: { id: ConversionGroup; titulo: string }[] = [
  { id: "convertir", titulo: "Cambiar de formato" },
  { id: "organizar", titulo: "Organizar y reducir PDF" },
  { id: "seguridad", titulo: "Contraseñas y texto" },
];

/** Igual que en el servidor (protegerPdf.ts). */
const MIN_CONTRASENA_NUEVA = 4;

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
  miniaturas: Miniaturas,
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
    if (o.type === "paginas" && miniaturas.tipo === "listas" && miniaturas.paginas.every((p) => p.quitada)) {
      return "Has quitado todas las páginas: deja al menos una.";
    }
  }
  return null;
}

const BOTON_FILA =
  "flex h-11 w-11 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-30";

const CAMPO =
  "h-11 min-w-0 flex-1 rounded-lg border px-3 text-base focus:border-belsue focus:outline-none sm:text-sm";

/** Número de paso, en un círculo. */
function Paso({ n }: { n: number }) {
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-belsue text-[11px] font-bold text-white" aria-hidden>
      {n}
    </span>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Ventana modal (dialog nativo). El margen va con ! porque los space-y de los contenedores anularían el centrado. */
function useDialog(abierta: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierta && !d.open) d.showModal();
    if (!abierta && d.open) d.close();
  }, [abierta]);
  return ref;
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
  const [miniaturas, setMiniaturas] = useState<Miniaturas>({ tipo: "nada" });

  // Contraseña del PDF: solo se pide, en una ventana, cuando el servidor dice
  // que el archivo la necesita. `ventana` lleva el mensaje del servidor y qué
  // hay que repetir al escribirla (convertir o preparar las miniaturas).
  const [contrasena, setContrasena] = useState("");
  const [verContrasena, setVerContrasena] = useState(false);
  const [ventana, setVentana] = useState<{ mensaje: string; fallida: boolean; para: "convertir" | "miniaturas" } | null>(null);

  // Contraseña NUEVA (Proteger PDF): se pide dos veces antes de convertir.
  const [nueva, setNueva] = useState({ abierta: false, una: "", otra: "", ver: false, intento: false });

  const inputRef = useRef<HTMLInputElement>(null);
  const contrasenaRef = useRef<HTMLInputElement>(null);
  const nuevaRef = useRef<HTMLInputElement>(null);
  const dialogRef = useDialog(ventana !== null);
  const nuevaDialogRef = useDialog(nueva.abierta);
  const siguienteId = useRef(1);

  // Con cada aviso (también "no es correcta"), el cursor vuelve al campo.
  useEffect(() => {
    if (ventana) contrasenaRef.current?.select();
  }, [ventana]);
  useEffect(() => {
    if (nueva.abierta) nuevaRef.current?.focus();
  }, [nueva.abierta]);

  const conversion = conversions.find((c) => c.id === conversionId) ?? conversions[0];
  const conPaginas = !!conversion?.options.some((o) => o.type === "paginas");
  const primerArchivo = archivos[0];

  // «Ordenar o quitar páginas»: al elegir el PDF se piden sus miniaturas.
  const pideMiniaturas = conPaginas && primerArchivo ? primerArchivo.id : null;
  useEffect(() => {
    if (pideMiniaturas === null) {
      setMiniaturas({ tipo: "nada" });
      return;
    }
    void cargarMiniaturas(contrasena);
    // Solo al cambiar de archivo o de conversión; la contraseña la reintenta la ventana.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pideMiniaturas]);

  if (!conversion) return null;

  const ocupado = estado.tipo === "convirtiendo";
  const varios = conversion.files.max > 1;
  const aviso = archivos.length > 0 ? problema(conversion, archivos, values, miniaturas) : null;
  const esperandoMiniaturas = conPaginas && miniaturas.tipo !== "listas";

  async function cargarMiniaturas(password: string) {
    const file = archivos[0]?.file;
    if (!file) return;
    setMiniaturas({ tipo: "cargando" });
    try {
      const form = new FormData();
      form.append("archivo", file);
      if (password) form.append("contrasena", password);
      const res = await fetch("/api/apps/convertir/miniaturas", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { paginas?: string[]; error?: string; code?: string };
      if (!res.ok || !body.paginas) {
        const mensaje = body.error ?? "No se han podido preparar las páginas. Inténtalo de nuevo.";
        if (body.code === "contrasena") {
          setVentana({ mensaje, fallida: !!password, para: "miniaturas" });
          setMiniaturas({ tipo: "nada" });
          return;
        }
        setMiniaturas({ tipo: "error", mensaje });
        return;
      }
      setVentana(null);
      setMiniaturas({
        tipo: "listas",
        paginas: body.paginas.map((src, i) => ({ n: i + 1, rot: 0, quitada: false, src })),
      });
    } catch {
      setMiniaturas({ tipo: "error", mensaje: "No hay conexión con el servidor. Comprueba la red e inténtalo de nuevo." });
    }
  }

  /** Olvida las contraseñas: al cambiar de archivos o de conversión dejan de valer. */
  function olvidarContrasena() {
    setContrasena("");
    setVerContrasena(false);
    setVentana(null);
    setNueva({ abierta: false, una: "", otra: "", ver: false, intento: false });
  }

  function enviarContrasena(e: FormEvent) {
    e.preventDefault();
    if (!contrasena) return;
    if (ventana?.para === "miniaturas") void cargarMiniaturas(contrasena);
    else void convertir(contrasena);
  }

  const problemaNueva =
    nueva.una.length < MIN_CONTRASENA_NUEVA
      ? `Tiene que tener al menos ${MIN_CONTRASENA_NUEVA} caracteres.`
      : nueva.una !== nueva.otra
        ? "Las dos contraseñas no coinciden."
        : null;

  function enviarNueva(e: FormEvent) {
    e.preventDefault();
    setNueva((n) => ({ ...n, intento: true }));
    if (problemaNueva) return;
    setNueva((n) => ({ ...n, abierta: false }));
    void convertir(contrasena, nueva.una);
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
    const nuevaConv = conversions.find((c) => c.id === id);
    if (!nuevaConv) return;
    setConversionId(id);
    setValues(valoresIniciales(nuevaConv));
    olvidarContrasena();
    // Se conservan los archivos que valen para la nueva conversión.
    setArchivos((prev) =>
      prev
        .filter(({ file }) => nuevaConv.extensions.some((ext) => file.name.toLowerCase().endsWith(ext)))
        .slice(0, nuevaConv.files.max)
        // Id nuevo: así se vuelven a pedir las miniaturas si hacen falta.
        .map((a) => ({ ...a, id: siguienteId.current++ })),
    );
    setEstado({ tipo: "inicial" });
    if (inputRef.current) inputRef.current.value = "";
  }

  function pulsarConvertir() {
    if (conversion!.newPassword) {
      setNueva((n) => ({ ...n, abierta: true, intento: false }));
      return;
    }
    void convertir();
  }

  async function convertir(password = contrasena, contrasenaNueva = nueva.una) {
    if (archivos.length === 0 || ocupado || aviso || esperandoMiniaturas) return;

    setEstado({ tipo: "convirtiendo" });
    try {
      const form = new FormData();
      for (const { file } of archivos) form.append("archivo", file);
      for (const o of conversion!.options) {
        if (!visible(o, values)) continue;
        const valor = o.type === "paginas" && miniaturas.tipo === "listas" ? ordenDe(miniaturas.paginas) : (values[o.name] ?? "");
        form.append(`opcion:${o.name}`, valor);
      }
      if (password) form.append("contrasena", password);
      if (conversion!.newPassword) form.append("contrasenaNueva", contrasenaNueva);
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
            setVentana({ mensaje, fallida: !!password, para: "convertir" });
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
      setEstado({
        tipo: "hecho",
        nombre,
        tamano: blob.size,
        antes: archivos.reduce((s, x) => s + x.file.size, 0),
      });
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

  const opcionesVisibles = conversion.options.filter((o) => visible(o, values) && o.type !== "paginas");
  const comprimir = conversion.id === "comprimir-pdf";

  return (
    <>
      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]">
        {/* Menú de herramientas, por apartados */}
        <fieldset className="rounded-xl border border-gray-200 bg-white p-2 lg:sticky lg:top-4">
          <legend className="sr-only">¿Qué quieres hacer?</legend>
          {GRUPOS.map((g) => {
            const del = conversions.filter((c) => c.group === g.id);
            if (del.length === 0) return null;
            return (
              <div key={g.id} className="pb-1">
                <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  {g.titulo}
                </p>
                <div className="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-1">
                  {del.map((c) => {
                    const activa = c.id === conversion.id;
                    return (
                      <label
                        key={c.id}
                        title={c.description}
                        className={`relative flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1 text-sm transition [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-belsue/40 ${
                          activa
                            ? "bg-belsue-50 font-semibold text-belsue"
                            : "font-medium text-gray-700 hover:bg-gray-50"
                        } ${ocupado ? "cursor-not-allowed opacity-60" : ""}`}
                      >
                        {activa && (
                          <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-belsue" aria-hidden />
                        )}
                        <input
                          type="radio"
                          name="conversion"
                          value={c.id}
                          checked={activa}
                          disabled={ocupado}
                          onChange={() => cambiarConversion(c.id)}
                          className="sr-only"
                        />
                        <Ficha id={c.id} />
                        <span className="min-w-0 flex-1 leading-tight lg:truncate">{c.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </fieldset>

        {/* Panel de trabajo de la herramienta elegida */}
        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm" aria-labelledby="titulo-herramienta">
          <div className="flex items-center gap-4 border-b border-gray-100 px-5 py-4">
            <Ficha id={conversion.id} grande />
            <div className="min-w-0">
              <h2 id="titulo-herramienta" className="text-lg font-bold text-gray-900">{conversion.title}</h2>
              <p className="text-sm text-gray-500">{conversion.description}</p>
            </div>
          </div>

          <div className={`grid gap-5 p-5 ${opcionesVisibles.length > 0 ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
            {/* Archivos */}
            <div className="min-w-0">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-800">
                <Paso n={1} /> {varios ? "Elige los archivos" : "Elige el archivo"}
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
                className={`flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed px-5 transition ${
                  archivos.length > 0 ? "py-3" : "py-9"
                } ${
                  arrastrando
                    ? "border-belsue bg-belsue-50"
                    : "border-gray-200 bg-gray-50/60 hover:border-belsue/50 hover:bg-belsue-50/40"
                } ${ocupado ? "cursor-wait opacity-60" : ""}`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-belsue shadow-sm">
                  <Icon name="upload-simple" className="h-6 w-6" />
                </span>
                {!varios && primerArchivo ? (
                  <p className="min-w-0 text-sm text-gray-700">
                    <span className="font-semibold [overflow-wrap:anywhere]">{primerArchivo.file.name}</span>{" "}
                    <span className="text-gray-400">({formatSize(primerArchivo.file.size)})</span>
                    <span className="block text-xs text-gray-500">Pulsa o arrastra otro para cambiarlo</span>
                  </p>
                ) : (
                  <p className="text-sm text-gray-600">
                    <span className="block font-semibold text-gray-800">
                      {varios && archivos.length > 0 ? "Añade más archivos" : "Arrastra aquí"}
                    </span>
                    o <span className="font-semibold text-belsue">pulsa para {varios ? "elegirlos" : "elegirlo"}</span>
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
              <p className="mt-2 flex items-start gap-1.5 text-xs text-gray-500">
                <Icon name="info" className="mt-px h-4 w-4 shrink-0 text-gray-400" />
                {conversion.hint}
              </p>

              {/* Lista ordenable: el orden es el del resultado. */}
              {varios && archivos.length > 0 && (
                <ol className="mt-3 max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 bg-white">
                  {archivos.map((a, i) => (
                    <li key={a.id} className="flex items-center gap-2 py-1 pl-3 pr-1">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-belsue-50 text-xs font-semibold text-belsue">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 text-sm text-gray-800">
                        <span className="block truncate" title={a.file.name}>{a.file.name}</span>
                        <span className="block text-xs text-gray-400">{formatSize(a.file.size)}</span>
                      </span>
                      <button type="button" onClick={() => mover(i, -1)} disabled={i === 0 || ocupado} aria-label={`Subir ${a.file.name}`} title="Subir" className={BOTON_FILA}>
                        <Icon name="caret-up" />
                      </button>
                      <button type="button" onClick={() => mover(i, 1)} disabled={i === archivos.length - 1 || ocupado} aria-label={`Bajar ${a.file.name}`} title="Bajar" className={BOTON_FILA}>
                        <Icon name="caret-down" />
                      </button>
                      <button type="button" onClick={() => quitar(a.id)} disabled={ocupado} aria-label={`Quitar ${a.file.name}`} title="Quitar" className={`${BOTON_FILA} hover:!text-red-700`}>
                        <Icon name="x" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Opciones de la conversión */}
            {opcionesVisibles.length > 0 && (
              <div className="min-w-0 space-y-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                  <Paso n={2} /> Opciones
                </p>
                {opcionesVisibles.map((o) => (
                  <label key={o.name} className="block">
                    <span className="mb-1 block text-sm font-medium text-gray-700">{o.label}</span>
                    {o.type === "select" ? (
                      <select
                        value={values[o.name] ?? ""}
                        disabled={ocupado}
                        onChange={(e) => setValues((v) => ({ ...v, [o.name]: e.target.value }))}
                        className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-base focus:border-belsue focus:outline-none sm:text-sm"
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
                        className="h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-belsue focus:outline-none sm:text-sm"
                      />
                    )}
                    {o.help && <span className="mt-1 block text-xs text-gray-500">{o.help}</span>}
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Páginas del PDF (Ordenar o quitar páginas): a todo el ancho */}
          {conPaginas && primerArchivo && (
            <div className="border-t border-gray-100 px-5 py-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-800">
                <Paso n={2} /> Ordena las páginas
              </p>
              {miniaturas.tipo === "cargando" && (
                <p className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-6 text-sm text-gray-600">
                  <Spinner /> Preparando las páginas…
                </p>
              )}
              {miniaturas.tipo === "error" && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{miniaturas.mensaje}</p>
              )}
              {miniaturas.tipo === "nada" && (
                <p className="text-sm text-gray-500">Escribe la contraseña del PDF para ver sus páginas.</p>
              )}
              {miniaturas.tipo === "listas" && (
                <PageOrganizer
                  paginas={miniaturas.paginas}
                  disabled={ocupado}
                  onChange={(paginas) => setMiniaturas({ tipo: "listas", paginas })}
                />
              )}
              {conversion.options.find((o) => o.type === "paginas")?.help && miniaturas.tipo === "listas" && (
                <p className="mt-2 text-xs text-gray-500">{conversion.options.find((o) => o.type === "paginas")?.help}</p>
              )}
            </div>
          )}

          {/* Convertir */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-gray-100 bg-gray-50/70 px-5 py-4">
            <button
              type="button"
              onClick={pulsarConvertir}
              disabled={archivos.length === 0 || ocupado || !!aviso || esperandoMiniaturas}
              className="inline-flex items-center gap-2 rounded-lg bg-belsue px-5 py-2.5 text-sm font-medium text-white transition hover:bg-belsue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ocupado ? <Spinner /> : <Icon name="download-simple" className="h-4 w-4" />}
              {ocupado ? (conversion.slow ? "Leyendo…" : "Convirtiendo…") : "Convertir y descargar"}
            </button>

            <div aria-live="polite" className="min-w-0 flex-1 basis-64">
              {ocupado && conversion.slow && (
                <p className="text-sm text-gray-500">
                  Puede tardar un poco: unos segundos por página. No cierres esta pestaña.
                </p>
              )}
              {!ocupado && archivos.length === 0 && estado.tipo === "inicial" && (
                <p className="text-sm text-gray-400">Elige {varios ? "los archivos" : "un archivo"} para empezar.</p>
              )}
              {aviso && !ocupado && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <Icon name="warning-circle" tone="ambar" className="h-5 w-5 shrink-0" />
                  {aviso}
                </p>
              )}
              {!aviso && estado.tipo === "error" && (
                <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <Icon name="warning-circle" tone="peligro" className="h-5 w-5 shrink-0" />
                  {estado.mensaje}
                </p>
              )}
              {estado.tipo === "hecho" && (
                <p className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
                  <Icon name="check-circle" tone="imagen" className="h-5 w-5 shrink-0" />
                  <span>
                    Listo. Se ha descargado <span className="font-semibold">{estado.nombre}</span>
                    {comprimir && estado.antes > 0 ? (
                      <>
                        : pasa de {formatSize(estado.antes)} a{" "}
                        <span className="font-semibold">{formatSize(estado.tamano)}</span> (
                        {Math.round((1 - estado.tamano / estado.antes) * 100)} % menos).
                      </>
                    ) : (
                      <> ({formatSize(estado.tamano)}).</>
                    )}{" "}
                    Los archivos ya se han borrado del servidor.
                  </span>
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Ventana de la contraseña del PDF: solo aparece si el PDF la pide. */}
      <dialog
        ref={dialogRef}
        aria-labelledby="titulo-contrasena"
        onCancel={(e) => {
          e.preventDefault();
          if (!ocupado) setVentana(null);
        }}
        className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-0 shadow-xl backdrop:bg-gray-900/40"
      >
        <form onSubmit={enviarContrasena} className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-belsue-50 text-belsue">
              <Icon name="lock-key" />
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
                className={`${CAMPO} ${ventana?.fallida ? "border-red-300" : "border-gray-300"}`}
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
              onClick={() => setVentana(null)}
              disabled={ocupado}
              className="h-11 rounded-lg px-4 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={ocupado || !contrasena || miniaturas.tipo === "cargando"}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-belsue px-5 text-sm font-medium text-white transition hover:bg-belsue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {(ocupado || miniaturas.tipo === "cargando") && <Spinner />}
              {ocupado || miniaturas.tipo === "cargando" ? "Comprobando…" : "Continuar"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Ventana de la contraseña NUEVA (Proteger PDF). */}
      <dialog
        ref={nuevaDialogRef}
        aria-labelledby="titulo-nueva"
        onCancel={(e) => {
          e.preventDefault();
          setNueva((n) => ({ ...n, abierta: false }));
        }}
        className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-0 shadow-xl backdrop:bg-gray-900/40"
      >
        <form onSubmit={enviarNueva} className="space-y-4 p-6" noValidate>
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-belsue-50 text-belsue">
              <Icon name="lock-key" />
            </span>
            <div className="min-w-0">
              <h2 id="titulo-nueva" className="text-base font-semibold text-gray-900">
                Contraseña para el PDF
              </h2>
              <p className="mt-1 text-sm text-gray-600">
                Hará falta para abrirlo. Apúntala: si se pierde, no hay forma de recuperarla.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700">Contraseña nueva</span>
              <div className="flex gap-2">
                <input
                  ref={nuevaRef}
                  type={nueva.ver ? "text" : "password"}
                  value={nueva.una}
                  autoComplete="new-password"
                  spellCheck={false}
                  onChange={(e) => setNueva((n) => ({ ...n, una: e.target.value }))}
                  className={`${CAMPO} border-gray-300`}
                />
                <button
                  type="button"
                  onClick={() => setNueva((n) => ({ ...n, ver: !n.ver }))}
                  aria-pressed={nueva.ver}
                  className="h-11 shrink-0 rounded-lg border border-gray-300 px-3 text-sm text-gray-600 transition hover:bg-gray-50"
                >
                  {nueva.ver ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700">Repítela</span>
              <input
                type={nueva.ver ? "text" : "password"}
                value={nueva.otra}
                autoComplete="new-password"
                spellCheck={false}
                onChange={(e) => setNueva((n) => ({ ...n, otra: e.target.value }))}
                className={`${CAMPO} w-full ${nueva.intento && problemaNueva ? "border-red-300" : "border-gray-300"}`}
              />
            </label>
            {nueva.intento && problemaNueva && (
              <p className="text-sm text-red-700" role="alert">{problemaNueva}</p>
            )}
            <p className="text-xs text-gray-500">No se guarda en ningún sitio: solo se usa para proteger esta copia.</p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNueva((n) => ({ ...n, abierta: false }))}
              className="h-11 rounded-lg px-4 text-sm font-medium text-gray-600 transition hover:bg-gray-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-belsue px-5 text-sm font-medium text-white transition hover:bg-belsue-700"
            >
              Proteger y descargar
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
