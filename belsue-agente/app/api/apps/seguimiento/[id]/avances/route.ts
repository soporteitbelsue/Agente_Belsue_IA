import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  FILE_NAME_MAX,
  MAX_FILE_BYTES,
  classifyUpload,
  cleanName,
  isUuid,
  jsonError,
} from "@/lib/internalDocs";
import { removeFiles, uploadFile } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";
import { WORK_PREFIX, editorSession, parseStatus, parseUpdate } from "@/lib/workLog";
import { MAX_FILES } from "@/lib/workStatus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/apps/seguimiento/<proyecto>/avances  (multipart)
 *   texto, fecha, enlace, archivo (hasta 5, 25 MB en total)
 *   estado, proximoPaso, esperando → cómo queda el proyecto
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return jsonError("Ese proyecto ya no existe.", 404);

  const TOO_BIG = "Los adjuntos pesan más de 25 MB en total.";
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 1024 * 1024) {
    return jsonError(TOO_BIG, 413);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("No se ha recibido el avance. Vuelve a intentarlo.", 400);
  }

  const fields = Object.fromEntries(form.entries());
  const update = parseUpdate(fields);
  if (update.error !== undefined) return jsonError(update.error, 400);
  const state = parseStatus(fields);
  if (state.error !== undefined) return jsonError(state.error, 400);

  const uploads = form.getAll("archivo").filter((f): f is File => f instanceof File);
  if (uploads.length > MAX_FILES) return jsonError(`Como mucho ${MAX_FILES} adjuntos por avance.`, 400);
  if (uploads.reduce((sum, f) => sum + f.size, 0) > MAX_FILE_BYTES) return jsonError(TOO_BIG, 413);

  // Se comprueban todos antes de guardar ninguno.
  const files: { data: Buffer; row: { name: string; kind: string; mime_type: string; size_bytes: number; storage_path: string } }[] = [];
  for (const file of uploads) {
    const name = cleanName(file.name, FILE_NAME_MAX);
    if (!name) return jsonError("Uno de los adjuntos no tiene nombre.", 400);
    const data = Buffer.from(await file.arrayBuffer());
    const type = classifyUpload(name, data);
    if ("error" in type) return jsonError(`«${name}»: ${type.error}`, 415);
    files.push({
      data,
      row: {
        name,
        kind: type.kind,
        mime_type: type.mime,
        size_bytes: data.length,
        storage_path: `${WORK_PREFIX}/${randomUUID()}${type.ext}`,
      },
    });
  }

  const saved: string[] = [];
  try {
    for (const { data, row } of files) {
      await uploadFile(row.storage_path, data, row.mime_type);
      saved.push(row.storage_path);
    }
    const { error } = await supabaseServer().rpc("work_add_update", {
      p_project: params.id,
      p_date: update.ok.update_date,
      p_body: update.ok.body,
      p_link: update.ok.link,
      p_files: files.map((f) => f.row),
      p_status: state.ok.status,
      p_next_step: state.ok.next_step,
      p_waiting: state.ok.waiting_for,
      p_user: auth.session.user.id,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (saved.length) await removeFiles(saved);
    if (message.includes("PROYECTO_NO_EXISTE")) return jsonError("Ese proyecto ya no existe.", 404);
    console.error("[seguimiento] guardar avance:", message);
    return jsonError("No se ha podido guardar el avance. Inténtalo de nuevo.", 500);
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
