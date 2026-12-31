"use client";

import { useEffect, useRef, type FormEvent, type ReactNode } from "react";

/** Llama a la API y devuelve el mensaje de error para el usuario, o null si fue bien. */
export async function llamar(url: string, init: RequestInit): Promise<string | null> {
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

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const CAMPO =
  "h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-belsue focus:outline-none sm:text-sm";

/** Ventana modal (dialog nativo): foco atrapado y Escape para cerrar. */
export function Ventana({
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
