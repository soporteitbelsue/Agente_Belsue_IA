"use client";

import { useRef, useState, type DragEvent } from "react";
import type { ConversionSummary } from "@/lib/conversions/types";

type Estado =
  | { tipo: "inicial" }
  | { tipo: "convirtiendo" }
  | { tipo: "hecho"; nombre: string }
  | { tipo: "error"; mensaje: string };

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

/**
 * Conversor de archivos. Sube el archivo a nuestra API, que lo convierte en el
 * servidor, y descarga el resultado. Nada pasa por el chat ni por el agente.
 */
export default function DocumentConverter({
  conversions,
}: {
  conversions: ConversionSummary[];
}) {
  const [conversionId, setConversionId] = useState(conversions[0]?.id ?? "");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });
  const [arrastrando, setArrastrando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const conversion = conversions.find((c) => c.id === conversionId) ?? conversions[0];
  if (!conversion) return null;

  const ocupado = estado.tipo === "convirtiendo";

  /** Validación en el navegador: evita subir algo que el servidor va a rechazar. */
  function comprobar(file: File, c: ConversionSummary): string | null {
    const nombre = file.name.toLowerCase();
    if (!c.extensions.some((ext) => nombre.endsWith(ext))) {
      return `Tipo de archivo no admitido. Para ${c.title} sube un archivo ${c.extensions.join(" o ")}.`;
    }
    if (file.size === 0) return "El archivo está vacío.";
    if (file.size > c.maxBytes) {
      return `El archivo pesa ${formatSize(file.size)} y el máximo es ${formatSize(c.maxBytes)}.`;
    }
    return null;
  }

  function elegir(file: File | null | undefined) {
    if (!file || ocupado) return;
    setArchivo(file);
    const fallo = comprobar(file, conversion!);
    setEstado(fallo ? { tipo: "error", mensaje: fallo } : { tipo: "inicial" });
  }

  function cambiarConversion(id: string) {
    if (ocupado) return;
    setConversionId(id);
    const nueva = conversions.find((c) => c.id === id);
    // Si el archivo elegido no vale para la nueva conversión, se descarta.
    if (archivo && nueva && comprobar(archivo, nueva)) setArchivo(null);
    setEstado({ tipo: "inicial" });
    if (inputRef.current) inputRef.current.value = "";
  }

  async function convertir() {
    if (!archivo || ocupado) return;
    const fallo = comprobar(archivo, conversion!);
    if (fallo) {
      setEstado({ tipo: "error", mensaje: fallo });
      return;
    }

    setEstado({ tipo: "convirtiendo" });
    try {
      const form = new FormData();
      form.append("archivo", archivo);
      const res = await fetch(`/api/apps/convertir/${conversion!.id}`, {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        let mensaje = "No se ha podido convertir el archivo. Inténtalo de nuevo.";
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) mensaje = body.error;
        } catch {
          if (res.status === 413) mensaje = "El archivo es demasiado grande.";
        }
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
      setEstado({ tipo: "hecho", nombre });
    } catch {
      setEstado({
        tipo: "error",
        mensaje: "No hay conexión con el servidor. Comprueba la red e inténtalo de nuevo.",
      });
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    elegir(e.dataTransfer.files?.[0]);
  }

  return (
    <div className="space-y-5">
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

      {/* 2. Archivo */}
      <div>
        <p className="mb-2 text-sm font-semibold text-gray-700">2. Elige el archivo</p>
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
          aria-label="Elegir archivo"
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center transition ${
            arrastrando
              ? "border-belsue bg-belsue/5"
              : "border-gray-300 bg-white hover:border-belsue/50 hover:bg-gray-50"
          } ${ocupado ? "cursor-wait opacity-60" : ""}`}
        >
          <svg className="h-8 w-8 text-belsue" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          {archivo ? (
            <p className="text-sm text-gray-700">
              <span className="font-semibold">{archivo.name}</span>{" "}
              <span className="text-gray-400">({formatSize(archivo.size)})</span>
              <span className="mt-1 block text-xs text-gray-500">Pulsa para cambiar de archivo</span>
            </p>
          ) : (
            <p className="text-sm text-gray-600">
              Arrastra aquí el archivo o <span className="font-semibold text-belsue">pulsa para elegirlo</span>
            </p>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={conversion.accept}
            className="hidden"
            onChange={(e) => elegir(e.target.files?.[0])}
          />
        </div>
        <p className="mt-2 text-xs text-gray-500">{conversion.hint}</p>
      </div>

      {/* 3. Convertir */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={convertir}
          disabled={!archivo || ocupado || estado.tipo === "error"}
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
      </div>

      <div aria-live="polite">
        {estado.tipo === "error" && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {estado.mensaje}
          </p>
        )}
        {estado.tipo === "hecho" && (
          <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
            Listo. Se ha descargado <span className="font-semibold">{estado.nombre}</span>. El
            archivo ya se ha borrado del servidor.
          </p>
        )}
      </div>
    </div>
  );
}
