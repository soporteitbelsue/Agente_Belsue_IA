import { NextResponse } from "next/server";
import {
  FOLDER_COLUMNS,
  FOLDER_NAME_MAX,
  UNIQUE_VIOLATION,
  adminSession,
  cleanName,
  isUuid,
  jsonError,
  readJson,
  toFolder,
} from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";

/** POST /api/apps/documentacion/carpetas  { nombre, padre }  (padre null = raíz) */
export async function POST(request: Request) {
  const auth = await adminSession();
  if (auth.error) return auth.error;

  const body = await readJson(request);
  const name = cleanName(body.nombre, FOLDER_NAME_MAX);
  if (!name) return jsonError("Escribe un nombre para la carpeta.", 400);
  const parentId = body.padre ?? null;
  if (parentId !== null && !isUuid(parentId)) return jsonError("Esa carpeta no existe.", 404);

  const supabase = supabaseServer();
  const { data, error } = await supabase
    .from("internal_doc_folders")
    .insert({ name, parent_id: parentId, created_by: auth.session.user.id })
    .select(FOLDER_COLUMNS)
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return jsonError(`Ya hay una carpeta llamada «${name}» aquí.`, 409);
    }
    if (error.code === "23503") {
      return jsonError("La carpeta donde la creas ya no existe.", 404);
    }
    console.error("[documentacion] crear carpeta:", error.message);
    return jsonError("No se ha podido crear la carpeta.", 500);
  }
  return NextResponse.json({ carpeta: toFolder(data) }, { status: 201 });
}
