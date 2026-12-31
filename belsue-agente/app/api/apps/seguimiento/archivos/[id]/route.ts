import { adminSession, isUuid, jsonError, serveFile } from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/apps/seguimiento/archivos/<id>: un adjunto. Lo puede ver cualquier administrador. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await adminSession();
  if (auth.error) return auth.error;
  const GONE = "Ese archivo ya no existe.";
  if (!isUuid(params.id)) return jsonError(GONE, 404);

  const { data: file } = await supabaseServer()
    .from("work_update_files")
    .select("name, kind, mime_type, storage_path")
    .eq("id", params.id)
    .maybeSingle();
  return file ? serveFile(file, false) : jsonError(GONE, 404);
}
