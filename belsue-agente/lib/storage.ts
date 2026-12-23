import { supabaseServer } from "@/lib/supabase";

/** Bucket de Supabase Storage donde se guardan los documentos originales. */
export const DOCUMENTS_BUCKET = "documentos";

/**
 * Crea una URL firmada para que el navegador suba un archivo directamente a
 * Supabase Storage (evita el límite de tamaño de las API routes en serverless).
 */
export async function createSignedUpload(path: string): Promise<{
  path: string;
  token: string;
}> {
  const supabase = supabaseServer();
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo crear la URL de subida.");
  }
  return { path: data.path, token: data.token };
}

/**
 * Crea una URL firmada temporal para DESCARGAR un archivo de Storage.
 * `filename` fija el nombre con el que se guarda (Content-Disposition).
 */
export async function createSignedDownload(
  path: string,
  filename: string,
  expiresInSeconds = 120,
): Promise<string> {
  const supabase = supabaseServer();
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(path, expiresInSeconds, { download: filename });

  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo generar el enlace de descarga.");
  }
  return data.signedUrl;
}

/**
 * Crea una URL firmada para VER el archivo dentro de la página (sin la opción
 * `download`, que fuerza la descarga con Content-Disposition: attachment).
 *
 * La caducidad es más larga que la de descarga porque el visor de PDF del
 * navegador vuelve a pedir trozos del archivo según se pasan páginas: con un
 * enlace corto, la lección se quedaba a medias al desplazarse.
 */
export async function createSignedView(
  path: string,
  expiresInSeconds = 3600,
): Promise<string> {
  const supabase = supabaseServer();
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo generar el enlace.");
  }
  return data.signedUrl;
}

/** Descarga un archivo de Storage como Buffer (para indexarlo en el servidor). */
export async function downloadFile(path: string): Promise<Buffer> {
  const supabase = supabaseServer();
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .download(path);

  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo descargar el archivo.");
  }
  return Buffer.from(await data.arrayBuffer());
}

/** Elimina un archivo de Storage (best-effort). */
export async function removeFile(path: string): Promise<void> {
  const supabase = supabaseServer();
  const { error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .remove([path]);
  if (error) {
    console.error(`[storage] No se pudo borrar ${path}:`, error.message);
  }
}

/** Sube un archivo a Storage desde el servidor. No sobrescribe: la ruta debe ser nueva. */
export async function uploadFile(path: string, data: Buffer, contentType: string): Promise<void> {
  const supabase = supabaseServer();
  const { error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .upload(path, data, { contentType, upsert: false });
  if (error) throw new Error(error.message);
}

/** Elimina varios archivos de Storage (best-effort, por tandas). */
export async function removeFiles(paths: readonly string[]): Promise<void> {
  const supabase = supabaseServer();
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const { error } = await supabase.storage.from(DOCUMENTS_BUCKET).remove(batch);
    if (error) {
      console.error(`[storage] No se pudieron borrar ${batch.length} archivos:`, error.message);
    }
  }
}
