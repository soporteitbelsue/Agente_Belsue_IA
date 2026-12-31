import { NextResponse } from "next/server";
import { isUuid, jsonError, readJson } from "@/lib/internalDocs";
import { removeFiles } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";
import { editorSession, parseProject } from "@/lib/workLog";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };
const GONE = "Ese proyecto ya no existe.";

/** PATCH /api/apps/seguimiento/<id>: los datos del proyecto, completos. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);
  const input = parseProject(await readJson(request));
  if (input.error !== undefined) return jsonError(input.error, 400);

  const { data, error } = await supabaseServer()
    .from("work_projects")
    .update({ ...input.ok, updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .select("id");
  if (error) {
    console.error("[seguimiento] cambiar proyecto:", error.message);
    return jsonError("No se ha podido guardar el cambio.", 500);
  }
  if (!data.length) return jsonError(GONE, 404);
  return NextResponse.json({ ok: true });
}

/** DELETE /api/apps/seguimiento/<id>: el proyecto con sus avances y adjuntos. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const supabase = supabaseServer();
  const files = await supabase
    .from("work_update_files")
    .select("storage_path, work_updates!inner(project_id)")
    .eq("work_updates.project_id", params.id);
  const { data, error } = files.error
    ? files
    : await supabase.from("work_projects").delete().eq("id", params.id).select("id");
  if (error) {
    console.error("[seguimiento] borrar proyecto:", error.message);
    return jsonError("No se ha podido borrar el proyecto.", 500);
  }
  if (!data?.length) return jsonError(GONE, 404);
  await removeFiles((files.data ?? []).map((f) => f.storage_path));
  return NextResponse.json({ ok: true });
}
