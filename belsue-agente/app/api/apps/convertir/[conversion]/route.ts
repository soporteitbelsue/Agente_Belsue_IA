import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { getConversion, readOptions } from "@/lib/conversions";
import { runConversion, type UploadedFile } from "@/lib/conversions/run";
import { ConversionError } from "@/lib/conversions/types";

/**
 * POST /api/apps/convertir/{conversión}
 *
 * App "Transformar documentos". Recibe uno o varios archivos (campo
 * `archivo`, repetido y en orden, de un formulario multipart) y las opciones
 * de la conversión (campos `opcion:<nombre>`), lo convierte en este servidor
 * y devuelve el resultado para descargar.
 *
 * Aislada del asistente a propósito: no importa nada del chat, de OpenAI ni
 * de la base de conocimiento, no guarda nada en base de datos ni en Storage,
 * y no registra ni el nombre ni el contenido de los archivos.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function error(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status });
}

/** Las contraseñas de PDF no pasan de 127 bytes; se deja margen para acentos. */
const MAX_PASSWORD = 256;

function formatMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** Content-Disposition con el nombre en UTF-8 (tildes) y una alternativa ASCII. */
function attachment(fileName: string): string {
  const ascii = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function POST(
  request: Request,
  { params }: { params: { conversion: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return error("Tu sesión ha caducado. Vuelve a iniciar sesión.", 401);
  }
  if (session.user.mustChangePassword) {
    return error("Antes tienes que cambiar tu contraseña temporal.", 403);
  }

  const conversion = getConversion(params.conversion);
  if (!conversion) return error("Esa conversión no existe.", 404);

  const limit = formatMb(conversion.maxBytes);
  const totalLimit = formatMb(conversion.maxTotalBytes);
  const { min, max } = conversion.files;
  const several = max > 1;

  // Primer filtro antes de leer nada: el tamaño que anuncia el navegador.
  // Se deja un margen para la envoltura del formulario.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > conversion.maxTotalBytes + 1024 * 1024) {
    return error(
      several
        ? `Los archivos pesan demasiado entre todos. El máximo es ${totalLimit}.`
        : `El archivo es demasiado grande. El máximo es ${limit}.`,
      413,
    );
  }

  let files: File[];
  let form: FormData;
  try {
    form = await request.formData();
    files = form.getAll("archivo").filter((v): v is File => v instanceof File);
  } catch {
    return error("No se ha podido leer lo enviado. Vuelve a intentarlo.", 400);
  }

  if (files.length === 0) return error("No se ha recibido ningún archivo.", 400);
  if (files.length < min) {
    return error(`Para ${conversion.title} hacen falta al menos ${min} archivos.`, 400);
  }
  if (files.length > max) {
    return error(
      max === 1
        ? `Para ${conversion.title} sube un solo archivo.`
        : `Como máximo ${max} archivos a la vez.`,
      400,
    );
  }

  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > conversion.maxTotalBytes) {
    return error(`Los archivos pesan demasiado entre todos. El máximo es ${totalLimit}.`, 413);
  }

  const inputs: UploadedFile[] = [];
  for (const file of files) {
    const name = file.name || "";
    // Con varios archivos, el mensaje dice cuál falla.
    const which = several ? `«${name || "sin nombre"}»: ` : "";
    // "«foto.jpg»: el archivo…" con varios; "El archivo…" con uno solo.
    const say = (text: string) => (which ? which + text : text[0]!.toUpperCase() + text.slice(1));
    if (file.size === 0) return error(say("el archivo está vacío."), 400);
    if (file.size > conversion.maxBytes) {
      return error(say(`el archivo es demasiado grande. El máximo es ${limit}.`), 413);
    }
    const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
    if (!conversion.extensions.includes(ext)) {
      return error(
        say(`tipo de archivo no admitido. Para ${conversion.title} sube archivos ${conversion.extensions.join(", ")}.`),
        415,
      );
    }
    const data = Buffer.from(await file.arrayBuffer());
    const invalid = conversion.validate(data.subarray(0, 8192));
    if (invalid) return error(which ? which + invalid : invalid, 415);
    inputs.push({ data, name });
  }

  const options = readOptions(conversion, (n) => {
    const v = form.get(`opcion:${n}`);
    return typeof v === "string" ? v : null;
  });

  // Las contraseñas van tal cual (los espacios cuentan) y nunca se registran.
  const rawPassword = form.get("contrasena");
  const password = typeof rawPassword === "string" ? rawPassword.slice(0, MAX_PASSWORD) : "";
  const rawNew = form.get("contrasenaNueva");
  const newPassword =
    conversion.newPassword && typeof rawNew === "string" ? rawNew.slice(0, MAX_PASSWORD) : "";
  if (conversion.newPassword && !newPassword) {
    return error("Escribe la contraseña nueva para el PDF.", 400);
  }

  const started = Date.now();
  try {
    const result = await runConversion(conversion, inputs, options, password, newPassword);
    console.info(
      `[apps] ${conversion.id}: ${inputs.length} archivo(s), ${total} B → ${result.data.length} B en ${Date.now() - started} ms`,
    );
    return new NextResponse(new Uint8Array(result.data), {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Length": String(result.data.length),
        "Content-Disposition": attachment(result.fileName),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof ConversionError) {
      console.info(`[apps] ${conversion.id}: rechazada (${err.status})`);
      return error(err.message, err.status, err.code);
    }
    // Solo el tipo de error, sin datos del archivo.
    console.error(
      `[apps] ${conversion.id}: fallo interno:`,
      err instanceof Error ? err.message : err,
    );
    return error(
      "No se ha podido convertir el archivo. Si vuelve a pasar, avisa a soporte IT.",
      500,
    );
  }
}
