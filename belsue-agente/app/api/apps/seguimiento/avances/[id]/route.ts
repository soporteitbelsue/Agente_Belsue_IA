import { NextResponse } from "next/server";
import { isUuid, jsonError, readJson } from "@/lib/internalDocs";
import { removeFiles } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";
import { editorSession, parseUpdate } from "@/lib/workLog";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };
const GONE = "Ese avance ya no existe.";

/** PATCH /api/apps/seguimiento/avances/<id> { texto, fecha, enlace } */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);
  const input = parseUpdate(await readJson(request));
  if (input.error !== undefined) return jsonError(input.error, 400);

  const { data, error } = await supabaseServer()
    .from("work_updates")
    .update(input.ok)
    .eq("id", params.id)
    .select("id");
  if (error) {
    console.error("[seguimiento] cambiar avance:", error.message);
    return jsonError("No se ha podido guardar el cambio.", 500);
  }
  if (!data.length) return jsonError(GONE, 404);
  return NextResponse.json({ ok: true });
}

/** DELETE /api/apps/seguimiento/avances/<id>: el avance y sus adjuntos. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const supabase = supabaseServer();
  const files = await supabase.from("work_update_files").select("storage_path").eq("update_id", params.id);
  const { data, error } = files.error
    ? files
    : await supabase.from("work_updates").delete().eq("id", params.id).select("id");
  if (error) {
    console.error("[seguimiento] borrar avance:", error.message);
    return jsonError("No se ha podido borrar el avance.", 500);
  }
  if (!data?.length) return jsonError(GONE, 404);
  await removeFiles((files.data ?? []).map((f) => f.storage_path));
  return NextResponse.json({ ok: true });
}
