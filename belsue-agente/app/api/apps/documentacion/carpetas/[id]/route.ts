import { NextResponse } from "next/server";
import {
  FOLDER_NAME_MAX,
  UNIQUE_VIOLATION,
  adminSession,
  cleanName,
  isUuid,
  jsonError,
  readJson,
} from "@/lib/internalDocs";
import { removeFiles } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";

type Params = { params: { id: string } };

const GONE = "Esa carpeta ya no existe. Puede que alguien la haya borrado.";

/**
 * PATCH /api/apps/documentacion/carpetas/<id>
 *   { nombre }        → renombrar
 *   { padre: id|null } → mover (null = a la raíz)
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const body = await readJson(request);
  const supabase = supabaseServer();

  if ("padre" in body) {
    const parentId = body.padre ?? null;
    if (parentId !== null && !isUuid(parentId)) return jsonError("La carpeta de destino no existe.", 404);
    const { error } = await supabase.rpc("internal_doc_move_folder", {
      p_id: params.id,
      p_parent: parentId,
    });
    if (error) {
      if (error.message.includes("CARPETA_DENTRO_DE_SI_MISMA")) {
        return jsonError("No se puede mover una carpeta dentro de sí misma ni de una de sus subcarpetas.", 400);
      }
      if (error.message.includes("CARPETA_NO_EXISTE")) {
        return jsonError("La carpeta o el destino ya no existen.", 404);
      }
      if (error.code === UNIQUE_VIOLATION) {
        return jsonError("En el destino ya hay una carpeta con ese nombre. Cámbiale el nombre antes de moverla.", 409);
      }
      console.error("[documentacion] mover carpeta:", error.message);
      return jsonError("No se ha podido mover la carpeta.", 500);
    }
    return NextResponse.json({ ok: true });
  }

  const name = cleanName(body.nombre, FOLDER_NAME_MAX);
  if (!name) return jsonError("Escribe un nombre para la carpeta.", 400);
  const { data, error } = await supabase
    .from("internal_doc_folders")
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .select("id");
  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return jsonError(`Ya hay una carpeta llamada «${name}» en el mismo sitio.`, 409);
    }
    console.error("[documentacion] renombrar carpeta:", error.message);
    return jsonError("No se ha podido cambiar el nombre.", 500);
  }
  if (!data?.length) return jsonError(GONE, 404);
  return NextResponse.json({ ok: true });
}

/** DELETE /api/apps/documentacion/carpetas/<id>: la carpeta y todo lo que contiene. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const { data, error } = await supabaseServer().rpc("internal_doc_delete_folder", {
    p_id: params.id,
  });
  if (error) {
    if (error.message.includes("CARPETA_NO_EXISTE")) return jsonError(GONE, 404);
    console.error("[documentacion] borrar carpeta:", error.message);
    return jsonError("No se ha podido borrar la carpeta.", 500);
  }
  // La base ya no los tiene; se quitan también del almacenamiento.
  const paths = Array.isArray(data) ? (data as string[]) : [];
  await removeFiles(paths);
  return NextResponse.json({ ok: true, archivosBorrados: paths.length });
}
