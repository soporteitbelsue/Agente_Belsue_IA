"use client";

import { useCallback, useEffect, useState } from "react";
import {
  EMPTY_FOLDERS,
  findFolder,
  type FoldersByScope,
  type KnowledgeFolder,
} from "@/lib/folders";

/** Carpetas de los dos portales, recién leídas al abrir la pantalla. */
export function useFolders(): {
  folders: FoldersByScope;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [folders, setFolders] = useState<FoldersByScope>(EMPTY_FOLDERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/carpetas");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setFolders(data.folders as FoldersByScope);
      setError(null);
    } catch {
      setError("No se han podido cargar las carpetas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { folders, loading, error, refresh };
}

/**
 * Desplegable de carpeta. No deja escribir: las carpetas las crea
 * administración en /admin/carpetas.
 *
 * `original` es la que ya tenía lo que se edita: si no está en la lista (viene
 * de otro portal, por ejemplo) se sigue ofreciendo, para no cambiarla sin querer.
 */
export default function FolderSelect({
  value,
  onChange,
  folders,
  loading,
  error,
  original,
  disabled,
}: {
  value: string;
  onChange: (name: string) => void;
  folders: KnowledgeFolder[];
  loading: boolean;
  error: string | null;
  original?: string | null;
  disabled?: boolean;
}) {
  const extra = original && !findFolder(folders, original) ? original : null;
  const selected = findFolder(folders, value)?.name ?? value;

  return (
    <label className="text-sm">
      <span className="mb-1 block font-medium text-gray-600">
        Carpeta <span className="text-belsue">*</span>
      </span>
      <select
        value={selected}
        onChange={(e) => onChange(e.target.value)}
        required
        disabled={disabled || loading}
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-belsue focus:outline-none focus:ring-1 focus:ring-belsue"
      >
        <option value="" disabled>
          {loading ? "Cargando…" : "Elige una carpeta"}
        </option>
        {extra && <option value={extra}>{extra}</option>}
        {folders.map((f) => (
          <option key={f.id} value={f.name}>
            {f.name}
          </option>
        ))}
      </select>
      <span
        className={`mt-1 block text-xs ${error ? "text-red-500" : "text-gray-400"}`}
      >
        {error ?? "¿Falta alguna? La crea administración."}
      </span>
    </label>
  );
}
