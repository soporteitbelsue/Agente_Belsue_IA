import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { getConversion } from "@/lib/conversions";
import { runConversion } from "@/lib/conversions/run";
import { ConversionError } from "@/lib/conversions/types";

/**
 * POST /api/apps/convertir/{conversión}
 *
 * App "Transformar documentos". Recibe un archivo (campo `archivo` de un
 * formulario multipart), lo convierte en este servidor y lo devuelve para
 * descargar.
 *
 * Aislada del asistente a propósito: no importa nada del chat, de OpenAI ni
 * de la base de conocimiento, no guarda nada en base de datos ni en Storage,
 * y no registra ni el nombre ni el contenido de los archivos.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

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

  // Primer filtro antes de leer nada: el tamaño que anuncia el navegador.
  // Se deja un margen para la envoltura del formulario.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > conversion.maxBytes + 1024 * 1024) {
    return error(`El archivo es demasiado grande. El máximo es ${limit}.`, 413);
  }

  let file: File;
  try {
    const form = await request.formData();
    const value = form.get("archivo");
    if (!(value instanceof File)) {
      return error("No se ha recibido ningún archivo.", 400);
    }
    file = value;
  } catch {
    return error("No se ha podido leer el archivo enviado. Vuelve a intentarlo.", 400);
  }

  if (file.size === 0) return error("El archivo está vacío.", 400);
  if (file.size > conversion.maxBytes) {
    return error(`El archivo es demasiado grande. El máximo es ${limit}.`, 413);
  }

  const name = file.name || "";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
  if (!conversion.extensions.includes(ext)) {
    return error(
      `Tipo de archivo no admitido. Para ${conversion.title} sube un archivo ${conversion.extensions.join(" o ")}.`,
      415,
    );
  }

  const data = Buffer.from(await file.arrayBuffer());
  const invalid = conversion.validate(data.subarray(0, 8192));
  if (invalid) return error(invalid, 415);

  const started = Date.now();
  try {
    const result = await runConversion(conversion, data, name);
    console.info(
      `[apps] ${conversion.id}: ${data.length} B → ${result.data.length} B en ${Date.now() - started} ms`,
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
      return error(err.message, err.status);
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
