"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import NoteForm, { type EditableNote } from "@/components/admin/NoteForm";
import AddKnowledgeModal from "@/components/admin/AddKnowledgeModal";
import DocumentMetaForm, {
  type EditableDocument,
} from "@/components/admin/DocumentMetaForm";
import { CardsSkeleton } from "@/components/Skeleton";
import DocumentViewer from "@/components/DocumentViewer";
import { parseScope, scopeConfig, type AgentScope } from "@/lib/scopes";
import {
  useCategoryFilterOptions,
  useCategoryLookup,
} from "@/components/CategoriesProvider";

/** Nota o documento: en esta pantalla se tratan igual. */
interface Item {
  id: string;
  name: string;
  description: string | null;
  content: string | null;
  company: string | null;
  category: string | null;
  scopes: AgentScope[];
  file_type: string;
  file_size: number;
  created_at: string;
  author: string | null;
  downloadable: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

const TYPE_LABEL: Record<string, string> = {
  nota: "Nota",
  pdf: "PDF",
  docx: "Word",
  pptx: "PowerPoint",
  txt: "Texto",
  video: "Vídeo",
  jpg: "Imagen",
  png: "Imagen",
};

/** Lo que el navegador sabe pintar sin descargar (ver /api/documents/[id]/view). */
const VIEWABLE = new Set(["pdf", "txt", "video", "jpg", "png"]);

const TYPE_FILTERS = [
  { value: "", label: "Todo" },
  { value: "nota", label: "Solo notas" },
  { value: "documento", label: "Solo documentos" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Carpetas del panel. Agrupan por la compañía (o el área, en procedimientos)
 * que se escribe a mano en cada documento y nota: el campo ya existía, esto
 * solo lo pinta como carpeta. Es organización visual nuestra — el agente sigue
 * viendo el mismo conocimiento y no se entera de las carpetas.
 */
const NO_FOLDER = "__sin_asignar__";

interface Folder {
  key: string;
  label: string;
  docs: number;
  notes: number;
}

/** Clave de agrupado: sin espacios ni mayúsculas, para que "AXA" y "axa" caigan juntas. */
function folderKey(item: Item): string {
  const raw = (item.company ?? "").trim();
  return raw ? raw.toLowerCase() : NO_FOLDER;
}

function folderSummary(folder: Folder): string {
  const parts: string[] = [];
  if (folder.docs > 0)
    parts.push(`${folder.docs} ${folder.docs === 1 ? "documento" : "documentos"}`);
  if (folder.notes > 0)
    parts.push(`${folder.notes} ${folder.notes === 1 ? "nota" : "notas"}`);
  return parts.join(" · ");
}

/** Ventana con fondo oscuro, para los formularios y las confirmaciones. */
function Modal({
  onClose,
  children,
  wide = false,
}: {
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div
        className={`my-8 w-full rounded-lg bg-white p-5 shadow-xl ${wide ? "max-w-2xl" : "max-w-lg"}`}
      >
        <div className="mb-2 flex justify-end">
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ConocimientoContent() {
  const scope = parseScope(useSearchParams().get("scope"));
  const config = scopeConfig(scope);
  const categoryOptions = useCategoryFilterOptions(scope);
  const { label: categoryLabel, badge: categoryBadge } = useCategoryLookup();

  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  // Carpeta abierta; null = rejilla de carpetas. Se guarda también el nombre
  // porque un filtro puede dejarla vacía, y entonces ya no está en `folders`.
  const [openFolder, setOpenFolder] = useState<{
    key: string;
    label: string;
  } | null>(null);

  const [adding, setAdding] = useState(false);
  const [editNote, setEditNote] = useState<EditableNote | null>(null);
  const [editDoc, setEditDoc] = useState<EditableDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  // Documento abierto en el visor a pantalla completa.
  const [viewer, setViewer] = useState<{
    title: string;
    subtitle?: string;
    url?: string;
    video?: boolean;
    text?: string;
  } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ scope });
      if (category) params.set("category", category);
      if (type) params.set("type", type);
      const res = await fetch(`/api/documents/browse?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Error al cargar.");
      setItems(data.items as Item[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido.");
    } finally {
      setLoading(false);
    }
  }, [category, type, scope]);

  useEffect(() => {
    load();
    const handler = () => load();
    window.addEventListener("document-uploaded", handler);
    return () => window.removeEventListener("document-uploaded", handler);
  }, [load]);

  useEffect(() => {
    setCategory("");
  }, [scope]);

  // Cambiar de portal sí saca de la carpeta: las de un portal no existen en el
  // otro. Los filtros de tipo y categoría, en cambio, acotan lo que hay dentro
  // sin echarte fuera, que es como se espera que funcione una carpeta.
  useEffect(() => {
    setOpenFolder(null);
  }, [scope]);

  /** Abre el documento a pantalla completa, sin descargarlo. */
  async function ver(item: Item) {
    // Las notas no tienen archivo: su texto ya lo tenemos.
    if (item.file_type === "nota") {
      setViewer({
        title: item.name,
        subtitle: item.company ?? undefined,
        text: item.content ?? "",
      });
      return;
    }

    setOpeningId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${item.id}/view`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo abrir.");
      setViewer({
        title: item.name,
        subtitle: item.company ?? undefined,
        url: data.url as string,
        video: data.video === true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir.");
    } finally {
      setOpeningId(null);
    }
  }

  async function download(item: Item) {
    setOpeningId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${item.id}/download`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo descargar.");
      window.open(data.url, "_blank");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo descargar.");
    } finally {
      setOpeningId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    // Las notas y los documentos se borran por rutas distintas: la de notas
    // deja borrar al autor; la de documentos, a administración (y a todos en
    // El Formador). El servidor decide y lo indica en can_delete.
    const url =
      deleteTarget.file_type === "nota"
        ? `/api/documents/note/${deleteTarget.id}`
        : `/api/documents/${deleteTarget.id}`;
    try {
      const res = await fetch(url, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo borrar.");
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo borrar.");
    } finally {
      setDeleting(false);
    }
  }

  const term = search.trim().toLowerCase();
  const filtered = term
    ? items.filter(
        (i) =>
          i.name.toLowerCase().includes(term) ||
          (i.content ?? "").toLowerCase().includes(term) ||
          (i.description ?? "").toLowerCase().includes(term) ||
          (i.company ?? "").toLowerCase().includes(term),
      )
    : items;

  const folders = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const item of items) {
      const key = folderKey(item);
      const folder = map.get(key) ?? {
        key,
        label: key === NO_FOLDER ? "Sin asignar" : (item.company ?? "").trim(),
        docs: 0,
        notes: 0,
      };
      if (item.file_type === "nota") folder.notes += 1;
      else folder.docs += 1;
      map.set(key, folder);
    }
    return [...map.values()].sort((a, b) => {
      // "Sin asignar" al final: es el cajón de lo que falta por colocar.
      if (a.key === NO_FOLDER) return 1;
      if (b.key === NO_FOLDER) return -1;
      return a.label.localeCompare(b.label, "es");
    });
  }, [items]);

  // Dentro de una carpeta se busca EN esa carpeta: si has entrado a Allianz a
  // propósito, escribir "hogar" no debería devolverte lo de Mapfre. En la
  // rejilla, donde no hay carpeta abierta, la búsqueda sí atraviesa todo.
  const searching = term.length > 0;
  // Una carpeta que un filtro ha dejado vacía ya no aparece en `folders`, pero
  // se sigue mostrando: expulsar de golpe al elegir "Vida" en la carpeta de
  // una compañía que no tiene vida es desconcertante.
  const current = openFolder
    ? (folders.find((f) => f.key === openFolder.key) ?? {
        ...openFolder,
        docs: 0,
        notes: 0,
      })
    : null;
  const showFolders = !searching && !current;
  const visible = current
    ? filtered.filter((i) => folderKey(i) === current.key)
    : searching
      ? filtered
      : [];

  return (
    <div className="mx-auto w-full max-w-[1700px] space-y-6 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href={config.path}
            className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← Volver a {config.title}
          </Link>
          <h1 className="text-2xl font-bold text-gray-800">
            {config.knowledge.title}
          </h1>
          <p className="text-sm text-gray-500">
            Todo lo que sabe el agente en este portal: notas escritas por el
            equipo y documentos subidos. Cualquiera puede aportar.
          </p>
        </div>
        <button
          onClick={() => setAdding(true)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-belsue px-4 py-2 text-sm font-medium text-white transition hover:bg-belsue-700"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Añadir conocimiento
        </button>
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            current
              ? `Buscar en ${current.label}…`
              : "Buscar por título, contenido o compañía…"
          }
          className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-belsue focus:outline-none"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-belsue focus:outline-none"
        >
          {TYPE_FILTERS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-belsue focus:outline-none"
        >
          {categoryOptions.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}
      {loading && <CardsSkeleton />}

      {!loading && current && (
        <div className="flex flex-wrap items-baseline gap-3">
          <button
            onClick={() => setOpenFolder(null)}
            className="text-sm font-medium text-belsue hover:underline"
          >
            ← Todas las carpetas
          </button>
          <h2 className="text-lg font-semibold text-gray-800">
            {current.label}
          </h2>
          <span className="text-sm text-gray-400">
            {searching
              ? `${visible.length} ${
                  visible.length === 1 ? "resultado" : "resultados"
                }`
              : (folderSummary(current) || "nada con este filtro")}
          </span>
        </div>
      )}

      {!loading && searching && !current && (
        <p className="text-sm text-gray-500">
          Resultados de todas las carpetas.
        </p>
      )}

      {!loading && showFolders && folders.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {folders.map((folder) => (
            <button
              key={folder.key}
              onClick={() =>
                setOpenFolder({ key: folder.key, label: folder.label })
              }
              className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:border-belsue hover:shadow-md"
            >
              <svg
                className={`h-9 w-9 shrink-0 ${
                  folder.key === NO_FOLDER ? "text-gray-300" : "text-belsue"
                }`}
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z"
                />
              </svg>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-gray-800">
                  {folder.label}
                </span>
                <span className="block text-xs text-gray-500">
                  {folderSummary(folder)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {!loading &&
        (showFolders ? folders.length === 0 : visible.length === 0) && (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 py-16 text-center">
            <svg className="mb-3 h-12 w-12 text-gray-300" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
            </svg>
            <p className="text-sm text-gray-500">
              {items.length === 0
                ? "Todavía no hay nada aquí. Añade la primera nota o sube un documento."
                : "No hay resultados para esa búsqueda."}
            </p>
          </div>
        )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {visible.map((item) => (
          <div
            key={item.id}
            className="flex flex-col rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <h3 className="min-w-0 font-semibold text-gray-800 [overflow-wrap:anywhere]">{item.name}</h3>
              <div className="flex shrink-0 flex-wrap justify-end gap-1">
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium ${
                    item.file_type === "nota"
                      ? "bg-yellow-100 text-yellow-800"
                      : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {TYPE_LABEL[item.file_type] ?? item.file_type}
                </span>
                {item.category && (
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${categoryBadge(
                      item.category,
                    )}`}
                  >
                    {categoryLabel(item.category)}
                  </span>
                )}
              </div>
            </div>

            {item.content ? (
              // Recortado a seis líneas: con varias columnas, una nota larga
              // estiraba toda la fila. El texto completo está al editarla.
              <p className="line-clamp-6 whitespace-pre-wrap text-sm text-gray-600">
                {item.content}
              </p>
            ) : (
              <p className="text-sm text-gray-500 [overflow-wrap:anywhere]">
                {item.description || (
                  <span className="text-gray-400">Sin descripción</span>
                )}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 pt-2 text-xs text-gray-400">
              {item.company && <span>🏢 {item.company}</span>}
              <span>✍️ {item.author ?? "—"}</span>
              <span>{new Date(item.created_at).toLocaleDateString("es-ES")}</span>
              {item.file_type !== "nota" && (
                <span>{formatBytes(item.file_size)}</span>
              )}

              <span className="ml-auto flex items-center gap-3">
                {/* Ver antes que descargar: casi siempre basta con echar un
                    vistazo, y bajarse un PDF de 8 MB para eso es absurdo. */}
                {(item.file_type === "nota" ||
                  item.file_type === "video" ||
                  (item.downloadable && VIEWABLE.has(item.file_type))) && (
                  <button
                    onClick={() => ver(item)}
                    disabled={openingId === item.id}
                    className="font-medium text-belsue hover:underline disabled:opacity-50"
                  >
                    {openingId === item.id ? "Abriendo…" : "Ver"}
                  </button>
                )}
                {item.downloadable && (
                  <button
                    onClick={() => download(item)}
                    disabled={openingId === item.id}
                    className="font-medium text-gray-500 hover:text-belsue hover:underline disabled:opacity-50"
                    title={
                      VIEWABLE.has(item.file_type)
                        ? undefined
                        : "Este formato no se puede ver aquí; súbelo en PDF si quieres leerlo dentro"
                    }
                  >
                    Descargar
                  </button>
                )}
                {item.can_edit && (
                  <button
                    onClick={() =>
                      item.file_type === "nota"
                        ? setEditNote({
                            id: item.id,
                            name: item.name,
                            content: item.content,
                            company: item.company,
                            category: item.category,
                            scopes: item.scopes,
                          })
                        : setEditDoc({
                            id: item.id,
                            name: item.name,
                            description: item.description,
                            company: item.company,
                            category: item.category,
                            scopes: item.scopes,
                          })
                    }
                    className="font-medium text-gray-500 hover:text-belsue hover:underline"
                  >
                    Editar
                  </button>
                )}
                {item.can_delete && (
                  <button
                    onClick={() => setDeleteTarget(item)}
                    className="font-medium text-gray-400 hover:text-red-600 hover:underline"
                  >
                    Borrar
                  </button>
                )}
              </span>
            </div>
          </div>
        ))}
      </div>

      {viewer && (
        <DocumentViewer
          title={viewer.title}
          subtitle={viewer.subtitle}
          url={viewer.url}
          video={viewer.video}
          text={viewer.text}
          onClose={() => setViewer(null)}
        />
      )}

      {adding && (
        <AddKnowledgeModal
          scope={scope}
          onClose={() => setAdding(false)}
          onSaved={load}
        />
      )}

      {editNote && (
        <Modal onClose={() => setEditNote(null)}>
          <NoteForm
            embedded
            scope={scope}
            note={editNote}
            onSaved={() => {
              load();
              setTimeout(() => setEditNote(null), 1000);
            }}
          />
        </Modal>
      )}

      {editDoc && (
        <Modal onClose={() => setEditDoc(null)}>
          <DocumentMetaForm
            doc={editDoc}
            onSaved={() => {
              load();
              setTimeout(() => setEditDoc(null), 1000);
            }}
          />
        </Modal>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-800">
              ¿Borrar {deleteTarget.file_type === "nota" ? "la nota" : "el documento"}?
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Se borrará <b>{deleteTarget.name}</b> y el agente dejará de
              responder con {deleteTarget.file_type === "nota" ? "ella" : "él"}.
            </p>
            {deleteTarget.file_type !== "nota" && (
              <p className="mt-2 text-sm text-gray-500">
                También se borra el archivo original, y si es material de un
                curso, la lección desaparece del curso.
              </p>
            )}
            <p className="mt-2 text-sm text-gray-500">No se puede deshacer.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-lg px-4 py-2 text-sm font-medium text-gray-500 hover:text-gray-700"
              >
                Cancelar
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? "Borrando…" : "Borrar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConocimientoPage() {
  return (
    <Suspense fallback={null}>
      <ConocimientoContent />
    </Suspense>
  );
}
