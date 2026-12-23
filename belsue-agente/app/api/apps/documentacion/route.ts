import { NextResponse } from "next/server";
import {
  FILE_COLUMNS,
  FOLDER_COLUMNS,
  adminSession,
  isUuid,
  jsonError,
  toFile,
  toFolder,
} from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * Orden alfabético en español, sin distinguir mayúsculas ni tildes y con los
 * números por su valor ("Informe 2" antes que "Informe 10"). Se ordena aquí y
 * no en Postgres para no depender de la intercalación de la base.
 */
const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });
const byName = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);

/**
 * GET /api/apps/documentacion?carpeta=<id>  (sin carpeta = la raíz)
 *
 * Lo que hay en una carpeta, más el árbol entero de carpetas (solo id,
 * padre y nombre) para la ruta de arriba y para "Mover a…".
 */
export async function GET(request: Request) {
  const auth = await adminSession();
  if (auth.error) return auth.error;

  const raw = new URL(request.url).searchParams.get("carpeta");
  const folderId = raw && raw !== "raiz" ? raw : null;
  if (folderId !== null && !isUuid(folderId)) return jsonError("Esa carpeta no existe.", 404);

  const supabase = supabaseServer();
  const tree = await supabase
    .from("internal_doc_folders")
    .select("id, parent_id, name")
    .order("name");
  if (tree.error) {
    console.error("[documentacion] árbol:", tree.error.message);
    return jsonError("No se ha podido cargar la documentación.", 500);
  }
  if (folderId && !tree.data.some((f) => f.id === folderId)) {
    return jsonError("Esa carpeta ya no existe. Puede que alguien la haya borrado o movido.", 404);
  }

  let folders = supabase.from("internal_doc_folders").select(FOLDER_COLUMNS).order("name");
  let files = supabase.from("internal_doc_files").select(FILE_COLUMNS).order("name");
  folders = folderId ? folders.eq("parent_id", folderId) : folders.is("parent_id", null);
  files = folderId ? files.eq("folder_id", folderId) : files.is("folder_id", null);
  const [f, a] = await Promise.all([folders, files]);
  if (f.error || a.error) {
    console.error("[documentacion] listado:", f.error?.message ?? a.error?.message);
    return jsonError("No se ha podido cargar la documentación.", 500);
  }

  return NextResponse.json(
    {
      arbol: tree.data.map((t) => ({ id: t.id, parentId: t.parent_id, name: t.name })).sort(byName),
      carpetas: f.data.map(toFolder).sort(byName),
      archivos: a.data.map(toFile).sort(byName),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
