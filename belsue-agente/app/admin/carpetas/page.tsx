"use client";

import { useCallback, useEffect, useState } from "react";
import AdminTabs from "@/components/admin/AdminTabs";
import Icon from "@/components/ui/Icon";
import {
  EMPTY_FOLDERS,
  MAX_FOLDER_NAME,
  type FoldersByScope,
  type KnowledgeFolder,
} from "@/lib/folders";
import { SCOPE_LIST, type AgentScope } from "@/lib/scopes";

function cuantos(n: number): string {
  if (n === 0) return "vacía";
  return `${n} ${n === 1 ? "elemento" : "elementos"}`;
}

export default function CarpetasPage() {
  const [folders, setFolders] = useState<FoldersByScope>(EMPTY_FOLDERS);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newName, setNewName] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<{
    folder: KnowledgeFolder;
    target: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/carpetas?usage=1");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Error al cargar.");
      setFolders(data.folders as FoldersByScope);
      setUsage(data.usage as Record<string, number>);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar.");
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(scope: AgentScope) {
    const name = (newName[scope] ?? "").trim();
    if (!name || busy) return;
    if (await send("/api/carpetas", "POST", { scope, name })) {
      setNewName((p) => ({ ...p, [scope]: "" }));
    }
  }

  async function saveEdit() {
    if (!editing?.name.trim() || busy) return;
    if (
      await send(`/api/carpetas/${editing.id}`, "PATCH", {
        name: editing.name.trim(),
      })
    ) {
      setEditing(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const query = deleting.target ? `?destino=${deleting.target}` : "";
    await send(`/api/carpetas/${deleting.folder.id}${query}`, "DELETE");
    // También si falla: el aviso de error está en la página, debajo.
    setDeleting(null);
  }

  const deletingUses = deleting ? (usage[deleting.folder.id] ?? 0) : 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 overflow-y-auto px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Carpetas</h1>
        <p className="mt-1 text-sm text-gray-500">
          Las carpetas en las que se guarda el conocimiento de cada portal. Al
          añadir una nota o un documento, el equipo elige una de estas.
        </p>
      </div>

      <AdminTabs active="/admin/carpetas" />

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </div>
      )}
      {loading && <p className="text-sm text-gray-500">Cargando…</p>}

      {!loading &&
        SCOPE_LIST.map((scope) => (
          <section
            key={scope.id}
            className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm"
          >
            <h2 className="mb-3 text-lg font-semibold text-gray-800">
              {scope.title}
            </h2>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                create(scope.id);
              }}
              className="mb-3 flex flex-col gap-2 sm:flex-row"
            >
              <input
                value={newName[scope.id] ?? ""}
                onChange={(e) =>
                  setNewName((p) => ({ ...p, [scope.id]: e.target.value }))
                }
                maxLength={MAX_FOLDER_NAME}
                disabled={busy}
                aria-label={`Nueva carpeta en ${scope.title}`}
                placeholder={
                  scope.id === "seguros"
                    ? "Nueva carpeta. Ej: Mapfre"
                    : "Nueva carpeta. Ej: Recepción"
                }
                className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-belsue focus:outline-none sm:max-w-sm"
              />
              <button
                type="submit"
                disabled={busy || !(newName[scope.id] ?? "").trim()}
                className="rounded-lg bg-belsue px-4 py-2 text-sm font-medium text-white hover:bg-belsue-700 disabled:opacity-40"
              >
                Crear carpeta
              </button>
            </form>

            {folders[scope.id].length === 0 && (
              <p className="py-3 text-sm text-gray-400">
                Este portal todavía no tiene carpetas.
              </p>
            )}

            <ul className="divide-y divide-gray-100">
              {folders[scope.id].map((folder) => (
                <li
                  key={folder.id}
                  className="flex flex-wrap items-center gap-3 py-2.5"
                >
                  <Icon
                    name="folder"
                    tone="carpeta"
                    className="h-6 w-6 shrink-0"
                  />
                  {editing?.id === folder.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveEdit();
                      }}
                      className="flex flex-1 flex-wrap items-center gap-2"
                    >
                      <input
                        value={editing.name}
                        onChange={(e) =>
                          setEditing({ ...editing, name: e.target.value })
                        }
                        autoFocus
                        maxLength={MAX_FOLDER_NAME}
                        disabled={busy}
                        aria-label="Nombre de la carpeta"
                        className="min-w-0 flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-belsue focus:outline-none sm:max-w-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy || !editing.name.trim()}
                        className="rounded-lg bg-belsue px-3 py-1.5 text-sm font-medium text-white hover:bg-belsue-700 disabled:opacity-40"
                      >
                        {busy ? "Guardando…" : "Guardar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        disabled={busy}
                        className="px-2 py-1.5 text-sm font-medium text-gray-500 hover:text-gray-700"
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="min-w-0 font-medium text-gray-800 [overflow-wrap:anywhere]">
                        {folder.name}
                      </span>
                      <span className="text-xs text-gray-400">
                        {cuantos(usage[folder.id] ?? 0)}
                      </span>
                      <span className="ml-auto flex items-center gap-3 text-sm">
                        <button
                          onClick={() =>
                            setEditing({ id: folder.id, name: folder.name })
                          }
                          disabled={busy}
                          className="font-medium text-gray-500 hover:text-belsue hover:underline"
                        >
                          Renombrar
                        </button>
                        <button
                          onClick={() => setDeleting({ folder, target: "" })}
                          disabled={busy}
                          className="font-medium text-gray-400 hover:text-red-600 hover:underline"
                        >
                          Borrar
                        </button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-800">
              ¿Borrar la carpeta «{deleting.folder.name}»?
            </h2>
            {deletingUses > 0 ? (
              <label className="mt-2 block text-sm text-gray-500">
                Dentro hay {cuantos(deletingUses)}. No se borra nada: elige a
                qué carpeta se pasa.
                <select
                  value={deleting.target}
                  onChange={(e) =>
                    setDeleting({ ...deleting, target: e.target.value })
                  }
                  disabled={busy}
                  className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-gray-800 focus:border-belsue focus:outline-none"
                >
                  <option value="">Elige una carpeta</option>
                  {folders[deleting.folder.scope]
                    .filter((f) => f.id !== deleting.folder.id)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <p className="mt-2 text-sm text-gray-500">Está vacía.</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleting(null)}
                disabled={busy}
                className="btn-secundario px-4 py-2 text-sm font-medium"
              >
                Cancelar
              </button>
              <button
                onClick={confirmDelete}
                disabled={busy || (deletingUses > 0 && !deleting.target)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
              >
                {busy
                  ? "Borrando…"
                  : deletingUses > 0
                    ? "Pasar contenido y borrar"
                    : "Borrar carpeta"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
