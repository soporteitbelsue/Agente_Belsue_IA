import { NextResponse } from "next/server";
import {
  FILE_NAME_MAX,
  UNIQUE_VIOLATION,
  adminSession,
  cleanName,
  extensionOf,
  isUuid,
  jsonError,
  readJson,
  serveFile,
} from "@/lib/internalDocs";
import { removeFile } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

const GONE = "Ese archivo ya no existe. Puede que alguien lo haya borrado.";

/**
 * GET /api/apps/documentacion/archivos/<id>[?descargar=1]
 * El contenido del archivo, para verlo dentro de la app o descargarlo.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const { data: file } = await supabaseServer()
    .from("internal_doc_files")
    .select("name, kind, mime_type, storage_path")
    .eq("id", params.id)
    .maybeSingle();
  if (!file) return jsonError(GONE, 404);

  return serveFile(file, new URL(request.url).searchParams.get("descargar") === "1");
}

/**
 * PATCH /api/apps/documentacion/archivos/<id>
 *   { nombre }          → renombrar (se conserva la extensión)
 *   { carpeta: id|null } → mover (null = a la raíz)
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const body = await readJson(request);
  const supabase = supabaseServer();
  const { data: current } = await supabase
    .from("internal_doc_files")
    .select("name")
    .eq("id", params.id)
    .maybeSingle();
  if (!current) return jsonError(GONE, 404);

  let change: Record<string, unknown>;
  if ("carpeta" in body) {
    const folderId = body.carpeta ?? null;
    if (folderId !== null && !isUuid(folderId)) return jsonError("La carpeta de destino no existe.", 404);
    change = { folder_id: folderId };
  } else {
    let name = cleanName(body.nombre, FILE_NAME_MAX - 6);
    if (!name) return jsonError("Escribe un nombre para el archivo.", 400);
    // Sin su extensión, al descargarlo el ordenador no sabría abrirlo.
    const ext = extensionOf(current.name);
    if (ext && extensionOf(name) !== ext) name += ext;
    change = { name };
  }

  const { error } = await supabase
    .from("internal_doc_files")
    .update({ ...change, updated_at: new Date().toISOString() })
    .eq("id", params.id);
  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return jsonError(
        "carpeta" in change
          ? `En el destino ya hay un archivo llamado «${current.name}». Cámbiale el nombre antes de moverlo.`
          : "Ya hay un archivo con ese nombre en esta carpeta.",
        409,
      );
    }
    if (error.code === "23503") return jsonError("La carpeta de destino ya no existe.", 404);
    console.error("[documentacion] cambiar archivo:", error.message);
    return jsonError("No se ha podido guardar el cambio.", 500);
  }
  return NextResponse.json({ ok: true });
}

/** DELETE /api/apps/documentacion/archivos/<id> */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const { data, error } = await supabaseServer()
    .from("internal_doc_files")
    .delete()
    .eq("id", params.id)
    .select("storage_path");
  if (error) {
    console.error("[documentacion] borrar archivo:", error.message);
    return jsonError("No se ha podido borrar el archivo.", 500);
  }
  if (!data?.length) return jsonError(GONE, 404);
  await removeFile(data[0]!.storage_path);
  return NextResponse.json({ ok: true });
}
