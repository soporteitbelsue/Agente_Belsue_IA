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

  // Carpetas marcadas para fusionar. Siempre de un mismo portal.
  const [selected, setSelected] = useState<string[]>([]);
  const [merging, setMerging] = useState<{
    folders: KnowledgeFolder[];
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
      // La lista puede haber cambiado (otra pestaña, una fusión a medias).
      await load();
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

  function toggle(folder: KnowledgeFolder) {
    setSelected((prev) => {
      if (prev.includes(folder.id)) return prev.filter((i) => i !== folder.id);
      // Marcar en un portal desmarca lo del otro: entre portales no se fusiona.
      const same = folders[folder.scope].map((f) => f.id);
      return [...prev.filter((i) => same.includes(i)), folder.id];
    });
  }

  /** Se propone quedarse con la que más contenido tiene. */
  function openMerge(list: KnowledgeFolder[]) {
    const biggest = list.reduce((a, b) =>
      (usage[b.id] ?? 0) > (usage[a.id] ?? 0) ? b : a,
    );
    setMerging({ folders: list, target: biggest.id });
  }

  async function confirmMerge() {
    if (!merging) return;
    await send("/api/carpetas/fusionar", "POST", {
      destino: merging.target,
      ids: merging.folders
        .map((f) => f.id)
        .filter((id) => id !== merging.target),
    });
    setSelected([]);
    setMerging(null);
  }

  const deletingUses = deleting ? (usage[deleting.folder.id] ?? 0) : 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 overflow-y-auto px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Carpetas</h1>
        <p className="mt-1 text-sm text-gray-500">
          Las carpetas en las que se guarda el conocimiento de cada portal. Al
          añadir una nota o un documento, el equipo elige una de estas. Si hay
          carpetas repetidas, márcalas y pulsa Fusionar.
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
        SCOPE_LIST.map((scope) => {
          const marked = folders[scope.id].filter((f) =>
            selected.includes(f.id),
          );
          return (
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
                  <input
                    type="checkbox"
                    checked={selected.includes(folder.id)}
                    onChange={() => toggle(folder)}
                    disabled={busy}
                    aria-label={`Marcar ${folder.name} para fusionar`}
                    className="h-4 w-4 shrink-0 accent-belsue"
                  />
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

            {marked.length > 0 && (
              <div className="sticky bottom-2 mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm shadow-md">
                <span className="text-gray-600">
                  {marked.length === 1
                    ? "1 carpeta marcada. Marca al menos otra para fusionar."
                    : `${marked.length} carpetas marcadas`}
                </span>
                <span className="ml-auto flex items-center gap-3">
                  <button
                    onClick={() => setSelected([])}
                    disabled={busy}
                    className="font-medium text-gray-500 hover:text-gray-700"
                  >
                    Desmarcar
                  </button>
                  <button
                    onClick={() => openMerge(marked)}
                    disabled={busy || marked.length < 2}
                    className="rounded-lg bg-belsue px-4 py-2 font-medium text-white hover:bg-belsue-700 disabled:opacity-40"
                  >
                    Fusionar
                  </button>
                </span>
              </div>
            )}
          </section>
          );
        })}

      {merging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-800">
              Fusionar {merging.folders.length} carpetas
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              ¿Cuál se queda? El contenido de las demás pasa a ella y las demás
              desaparecen. No se borra ningún documento, pero no se puede
              deshacer.
            </p>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
              {merging.folders.map((f) => (
                <label
                  key={f.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm ${
                    merging.target === f.id
                      ? "border-belsue"
                      : "border-gray-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="destino"
                    checked={merging.target === f.id}
                    onChange={() => setMerging({ ...merging, target: f.id })}
                    disabled={busy}
                    className="accent-belsue"
                  />
                  <span className="min-w-0 font-medium text-gray-800 [overflow-wrap:anywhere]">
                    {f.name}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-gray-400">
                    {cuantos(usage[f.id] ?? 0)}
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setMerging(null)}
                disabled={busy}
                className="btn-secundario px-4 py-2 text-sm font-medium"
              >
                Cancelar
              </button>
              <button
                onClick={confirmMerge}
                disabled={busy}
                className="rounded-lg bg-belsue px-4 py-2 text-sm font-medium text-white hover:bg-belsue-700 disabled:opacity-40"
              >
                {busy ? "Fusionando…" : "Fusionar"}
              </button>
            </div>
          </div>
        </div>
      )}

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
