"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * Visor a pantalla completa. Sirve para un archivo (PDF o texto, que el
 * navegador sabe pintar por su cuenta) y para el texto de una nota.
 *
 * Lo usan las lecciones de los cursos, el listado de conocimiento y las
 * fuentes del chat: leer un documento no debería obligar a descargarlo y
 * abrirlo aparte.
 */
export default function DocumentViewer({
  title,
  subtitle,
  url,
  video = false,
  text,
  notice,
  onClose,
  extra,
}: {
  title: string;
  subtitle?: string;
  /** Archivo a mostrar en el marco. */
  url?: string;
  /**
   * true si `url` es un vídeo incrustado: necesita permisos propios (pantalla
   * completa, sonido) que un PDF no usa.
   */
  video?: boolean;
  /**
   * Texto plano, para las notas, que no tienen archivo. Si es una lista, cada
   * trozo va en su propio bloque (los fragmentos que leyó el agente).
   */
  text?: string | string[];
  /** Aviso encima del texto: por ejemplo, que no está el PDF original. */
  notice?: string;
  onClose: () => void;
  /** Controles propios de quien lo abre (por ejemplo, anterior y siguiente). */
  extra?: React.ReactNode;
}) {
  // Escape cierra, que es lo que espera cualquiera a pantalla completa.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Se monta en <body>: los mensajes del chat llevan una animación con
  // transform, y eso encierra cualquier "position: fixed" de dentro. Sin
  // portal, el visor quedaba metido en el globo del mensaje, pequeño y
  // cortado, en vez de ocupar toda la pantalla.
  if (typeof document === "undefined") return null;

  const blocks = Array.isArray(text) ? text : text ? [text] : [];

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#05070f]">
      <div className="flex items-center justify-between gap-3 px-4 py-2 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-sm font-medium">{title}</span>
          {subtitle && (
            <span className="hidden shrink-0 text-xs text-white/50 sm:inline">
              {subtitle}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {extra}
          {url && !video && (
            // Algunos navegadores (sobre todo en el móvil) no pintan el PDF
            // dentro de la página: así siempre queda una salida.
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir el documento en una pestaña nueva"
              className="rounded-md bg-white/10 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-white/20"
            >
              Abrir en pestaña
            </a>
          )}
          <button
            onClick={onClose}
            title="Cerrar (Esc)"
            className="rounded-md bg-white/10 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-white/20"
          >
            Cerrar
          </button>
        </div>
      </div>

      {url && video ? (
        // El vídeo se centra sobre fondo negro guardando su proporción, en vez
        // de estirarse a toda la pantalla y salir deformado.
        <div className="flex flex-1 items-center justify-center bg-black p-2 sm:p-6">
          <div className="aspect-video max-h-full w-full max-w-6xl">
            <iframe
              src={url}
              title={title}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
        </div>
      ) : url ? (
        <iframe
          src={url}
          title={title}
          className="min-h-0 w-full flex-1 border-0 bg-white"
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-white">
          <div className="mx-auto max-w-3xl px-6 py-10">
            <h1 className="mb-4 text-2xl font-bold text-gray-800">{title}</h1>
            {notice && (
              <p className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
                {notice}
              </p>
            )}
            {blocks.length > 1 ? (
              <div className="flex flex-col gap-4">
                {blocks.map((b, i) => (
                  <p
                    key={i}
                    className="whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 leading-relaxed text-gray-700"
                  >
                    {b}
                  </p>
                ))}
              </div>
            ) : (
              <p className="whitespace-pre-wrap leading-relaxed text-gray-700">
                {blocks[0]}
              </p>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
