import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { pdfThumbnails } from "@/lib/conversions/miniaturas";
import { ConversionError, MB, looksLikePdf, NOT_A_PDF } from "@/lib/conversions/types";

/**
 * POST /api/apps/convertir/miniaturas
 *
 * Miniaturas de las páginas de un PDF (campo `archivo`) para «Ordenar o quitar
 * páginas». Mismas reglas que las conversiones: solo con sesión, sin IA, sin
 * red, y el PDF no se guarda en ningún sitio (se lee en memoria).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 50 * MB;

function error(message: string, status: number, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return error("Tu sesión ha caducado. Vuelve a iniciar sesión.", 401);
  if (session.user.mustChangePassword) return error("Antes tienes que cambiar tu contraseña temporal.", 403);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + MB) {
    return error("El archivo es demasiado grande. El máximo es 50 MB.", 413);
  }
  let file: File | null = null;
  let password = "";
  try {
    const form = await request.formData();
    const v = form.get("archivo");
    file = v instanceof File ? v : null;
    const pw = form.get("contrasena");
    password = typeof pw === "string" ? pw.slice(0, 256) : "";
  } catch {
    return error("No se ha podido leer lo enviado. Vuelve a intentarlo.", 400);
  }
  if (!file || file.size === 0) return error("No se ha recibido ningún archivo.", 400);
  if (file.size > MAX_BYTES) return error("El archivo es demasiado grande. El máximo es 50 MB.", 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePdf(Buffer.from(bytes.subarray(0, 8192)))) return error(NOT_A_PDF, 415);

  try {
    const paginas = await pdfThumbnails(bytes, file.name || "el PDF", password);
    return NextResponse.json({ paginas }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ConversionError) return error(err.message, err.status, err.code);
    console.error("[apps] miniaturas: fallo interno:", err instanceof Error ? err.message : err);
    return error("No se han podido preparar las páginas. Si vuelve a pasar, avisa a soporte IT.", 500);
  }
}
