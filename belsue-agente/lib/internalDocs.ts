/**
 * App "Documentación interna" (solo administración): carpetas que crean los
 * propios usuarios y archivos HTML, PDF e imágenes dentro.
 *
 * Los archivos van al bucket de Storage de siempre, bajo PREFIX, con un nombre
 * aleatorio; el nombre que ve el usuario solo está en la base de datos.
 * Nada de esto pasa por el agente de IA ni por la base de conocimiento.
 *
 * Solo servidor.
 */
import { NextResponse } from "next/server";
import { getServerSession, type Session } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { downloadFile } from "@/lib/storage";

export const PREFIX = "documentacion-interna";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type DocKind = "html" | "pdf" | "imagen";

/** Una carpeta tal como la ve la pantalla. */
export interface DocFolder {
  id: string;
  parentId: string | null;
  name: string;
  createdBy: string | null;
  createdAt: string;
}

/** Un archivo tal como lo ve la pantalla. */
export interface DocFile {
  id: string;
  folderId: string | null;
  name: string;
  kind: DocKind;
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
}

/**
 * Sesión de un admin, o la respuesta de error para devolver tal cual.
 * Como requireAdmin, pero además da el id del usuario y respeta la
 * contraseña temporal pendiente de cambiar.
 */
export async function adminSession(): Promise<
  { session: Session; error?: undefined } | { session?: undefined; error: NextResponse }
> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { error: jsonError("Tu sesión ha caducado. Vuelve a iniciar sesión.", 401) };
  }
  if (session.user.mustChangePassword) {
    return { error: jsonError("Antes tienes que cambiar tu contraseña temporal.", 403) };
  }
  if (session.user.role !== "admin") {
    return { error: jsonError("Esta app es solo para administración.", 403) };
  }
  return { session };
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/** ¿Es un uuid? Evita mandar basura a Postgres (y su error 500). */
export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

/**
 * Nombre visible limpio: sin rutas, sin caracteres de control, espacios
 * normalizados y recortado. "" si no queda nada.
 */
export function cleanName(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

export const FOLDER_NAME_MAX = 120;
export const FILE_NAME_MAX = 160;

/** Extensiones que se aceptan al subir, por tipo. */
const EXTENSIONS: Record<string, { kind: DocKind; mime: string }> = {
  ".html": { kind: "html", mime: "text/html" },
  ".htm": { kind: "html", mime: "text/html" },
  ".pdf": { kind: "pdf", mime: "application/pdf" },
  ".png": { kind: "imagen", mime: "image/png" },
  ".jpg": { kind: "imagen", mime: "image/jpeg" },
  ".jpeg": { kind: "imagen", mime: "image/jpeg" },
  ".webp": { kind: "imagen", mime: "image/webp" },
  ".gif": { kind: "imagen", mime: "image/gif" },
};

export const ACCEPT = Object.keys(EXTENSIONS).join(",");

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

/** ¿Coincide el contenido con lo que dice la extensión? */
function contentMatches(ext: string, head: Buffer): boolean {
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  switch (ext) {
    case ".pdf":
      return head.subarray(0, 1024).includes("%PDF-");
    case ".png":
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case ".jpg":
    case ".jpeg":
      return starts(0xff, 0xd8, 0xff);
    case ".gif":
      return head.subarray(0, 4).toString("latin1") === "GIF8";
    case ".webp":
      return (
        head.subarray(0, 4).toString("latin1") === "RIFF" &&
        head.subarray(8, 12).toString("latin1") === "WEBP"
      );
    case ".html":
    case ".htm": {
      // Texto (sin bytes nulos, que delatan un binario) y con alguna etiqueta.
      const sample = head.subarray(0, 8192);
      return !sample.includes(0) && /<[a-z!]/i.test(sample.toString("utf8"));
    }
    default:
      return false;
  }
}

/** Tipo del archivo subido, o el mensaje de error para el usuario. */
export function classifyUpload(
  name: string,
  data: Buffer,
): { kind: DocKind; mime: string; ext: string } | { error: string } {
  const ext = extensionOf(name);
  const type = EXTENSIONS[ext];
  if (!type) {
    return { error: "Tipo de archivo no admitido. Sube HTML, PDF o imágenes (PNG, JPG, WEBP, GIF)." };
  }
  if (data.length === 0) return { error: "El archivo está vacío." };
  if (data.length > MAX_FILE_BYTES) {
    return { error: `Pesa ${Math.round(data.length / 1048576)} MB y el máximo es 25 MB.` };
  }
  if (!contentMatches(ext, data)) {
    return { error: "El contenido no corresponde a su extensión. Comprueba que no sea otro tipo de archivo renombrado." };
  }
  return { ...type, ext };
}

/** Código de Postgres de violación de unicidad (nombre repetido). */
export const UNIQUE_VIOLATION = "23505";

/** Nombre sin repetir en la carpeta: "informe.html" → "informe (2).html". */
export function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const ext = extensionOf(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** Fila de la base → objeto de la pantalla. */
export function toFolder(row: {
  id: string;
  parent_id: string | null;
  name: string;
  created_at: string;
  users?: { name: string } | { name: string }[] | null;
}): DocFolder {
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    createdBy: userName(row.users),
    createdAt: row.created_at,
  };
}

export function toFile(row: {
  id: string;
  folder_id: string | null;
  name: string;
  kind: DocKind;
  size_bytes: number;
  created_at: string;
  users?: { name: string } | { name: string }[] | null;
}): DocFile {
  return {
    id: row.id,
    folderId: row.folder_id,
    name: row.name,
    kind: row.kind,
    sizeBytes: Number(row.size_bytes),
    createdBy: userName(row.users),
    createdAt: row.created_at,
  };
}

function userName(users: { name: string } | { name: string }[] | null | undefined): string | null {
  if (!users) return null;
  return Array.isArray(users) ? (users[0]?.name ?? null) : users.name;
}

export const FOLDER_COLUMNS = "id, parent_id, name, created_at, users(name)";
export const FILE_COLUMNS = "id, folder_id, name, kind, size_bytes, created_at, users(name)";

/** Content-Disposition con el nombre en UTF-8 (tildes) y una alternativa ASCII. */
export function contentDisposition(type: "inline" | "attachment", fileName: string): string {
  const ascii = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Lee el cuerpo JSON de una petición; {} si no es JSON válido. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Un HTML subido puede llevar JavaScript. Se sirve aislado: con `sandbox`
 * (sin allow-same-origin) el navegador lo trata como de otro origen, así que
 * no puede leer la sesión ni llamar a nuestra API como el usuario. Puede
 * ejecutar sus scripts (gráficos, pestañas…) y abrir enlaces en otra pestaña.
 */
const HTML_SANDBOX =
  "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads";

/** El contenido de un archivo guardado, para verlo en la app o descargarlo. */
export async function serveFile(
  file: { name: string; kind: string; mime_type: string; storage_path: string },
  download: boolean,
): Promise<NextResponse> {
  let data: Buffer;
  try {
    data = await downloadFile(file.storage_path);
  } catch (err) {
    console.error("[documentacion] leer de Storage:", err instanceof Error ? err.message : err);
    return jsonError("No se ha podido abrir el archivo.", 500);
  }

  const headers: Record<string, string> = {
    "Content-Type": file.kind === "html" ? "text/html; charset=utf-8" : file.mime_type,
    "Content-Length": String(data.length),
    "Content-Disposition": contentDisposition(download ? "attachment" : "inline", file.name),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  if (file.kind === "html") headers["Content-Security-Policy"] = HTML_SANDBOX;
  if (file.kind === "imagen") {
    headers["Content-Security-Policy"] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";
  }
  return new NextResponse(new Uint8Array(data), { status: 200, headers });
}
