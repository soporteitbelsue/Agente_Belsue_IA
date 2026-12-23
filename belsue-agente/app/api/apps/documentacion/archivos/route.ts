import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  FILE_COLUMNS,
  FILE_NAME_MAX,
  MAX_FILE_BYTES,
  PREFIX,
  UNIQUE_VIOLATION,
  adminSession,
  classifyUpload,
  cleanName,
  isUuid,
  jsonError,
  toFile,
  uniqueName,
} from "@/lib/internalDocs";
import { removeFile, uploadFile } from "@/lib/storage";
import { supabaseServer } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/apps/documentacion/archivos  (multipart: archivo, carpeta)
 *
 * Un archivo por petición: la pantalla los sube de uno en uno, así cada uno
 * tiene su propio aviso si falla. Si ya hay uno con el mismo nombre en la
 * carpeta, se guarda como "nombre (2).ext"; nunca se pisa nada.
 */
export async function POST(request: Request) {
  const auth = await adminSession();
  if (auth.error) return auth.error;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_FILE_BYTES + 1024 * 1024) {
    return jsonError("El archivo pesa más de 25 MB.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("No se ha recibido el archivo. Vuelve a intentarlo.", 400);
  }
  const file = form.get("archivo");
  if (!(file instanceof File)) return jsonError("No se ha recibido el archivo.", 400);

  const rawFolder = form.get("carpeta");
  const folderId = typeof rawFolder === "string" && rawFolder !== "" ? rawFolder : null;
  if (folderId !== null && !isUuid(folderId)) return jsonError("Esa carpeta no existe.", 404);

  const name = cleanName(file.name, FILE_NAME_MAX);
  if (!name) return jsonError("El archivo no tiene nombre.", 400);
  const data = Buffer.from(await file.arrayBuffer());
  const type = classifyUpload(name, data);
  if ("error" in type) return jsonError(type.error, 415);

  const supabase = supabaseServer();
  if (folderId) {
    const { data: folder } = await supabase
      .from("internal_doc_folders")
      .select("id")
      .eq("id", folderId)
      .maybeSingle();
    if (!folder) return jsonError("La carpeta ya no existe. Puede que alguien la haya borrado.", 404);
  }

  // El nombre visible solo vive en la base; en Storage va uno aleatorio.
  const storagePath = `${PREFIX}/${randomUUID()}${type.ext}`;
  try {
    await uploadFile(storagePath, data, type.mime);
  } catch (err) {
    console.error("[documentacion] subir a Storage:", err instanceof Error ? err.message : err);
    return jsonError("No se ha podido guardar el archivo. Inténtalo de nuevo.", 500);
  }

  // Dos intentos por si otra persona sube a la vez uno con el mismo nombre.
  for (let attempt = 0; attempt < 2; attempt++) {
    let existing = supabase.from("internal_doc_files").select("name");
    existing = folderId ? existing.eq("folder_id", folderId) : existing.is("folder_id", null);
    const { data: rows } = await existing;
    const finalName = uniqueName(name, new Set((rows ?? []).map((r) => r.name.toLowerCase())));

    const { data: row, error } = await supabase
      .from("internal_doc_files")
      .insert({
        folder_id: folderId,
        name: finalName,
        kind: type.kind,
        mime_type: type.mime,
        size_bytes: data.length,
        storage_path: storagePath,
        created_by: auth.session.user.id,
      })
      .select(FILE_COLUMNS)
      .single();

    if (!error) {
      console.info(`[documentacion] subido ${type.kind}, ${data.length} B`);
      return NextResponse.json({ archivo: toFile(row) }, { status: 201 });
    }
    if (error.code !== UNIQUE_VIOLATION) {
      console.error("[documentacion] guardar archivo:", error.message);
      break;
    }
  }

  await removeFile(storagePath);
  return jsonError("No se ha podido guardar el archivo. Inténtalo de nuevo.", 500);
}
