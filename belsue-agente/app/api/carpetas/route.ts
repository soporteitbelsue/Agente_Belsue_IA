import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { supabaseServer } from "@/lib/supabase";
import { authOptions } from "@/lib/authOptions";
import { requireAdmin } from "@/lib/auth";
import { AGENT_SCOPES } from "@/lib/scopes";
import { MAX_FOLDER_NAME } from "@/lib/folders";
import { FOLDER_FIELDS, loadFolders } from "@/lib/foldersServer";

export const runtime = "nodejs";

const createSchema = z.object({
  scope: z.enum(AGENT_SCOPES),
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "El nombre es obligatorio.")
        .max(MAX_FOLDER_NAME, `Como mucho ${MAX_FOLDER_NAME} caracteres.`),
    ),
});

/**
 * GET /api/carpetas — carpetas de los dos portales, para cualquiera con sesión.
 * Con `?usage=1` (solo administración), además cuánto hay en cada una.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }

  try {
    const folders = await loadFolders();
    const wantsUsage =
      new URL(req.url).searchParams.get("usage") === "1" &&
      session.user.role === "admin";
    if (!wantsUsage) return NextResponse.json({ folders });

    // Aquí el recuento no es un adorno: decide si al borrar hay que elegir
    // destino. Si falla, se dice en vez de enseñar carpetas "vacías".
    const { data, error } = await supabaseServer()
      .from("knowledge_folder_usage")
      .select("folder_id, total");
    if (error) throw new Error(error.message);

    const usage = Object.fromEntries(
      (data ?? []).map((r) => [r.folder_id as string, r.total as number]),
    );
    return NextResponse.json({ folders, usage });
  } catch (err) {
    console.error("[carpetas] Error al listar:", err);
    return NextResponse.json(
      { error: "No se han podido cargar las carpetas." },
      { status: 500 },
    );
  }
}

/** POST /api/carpetas — crea una carpeta en un portal (administración). */
export async function POST(req: NextRequest) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
      { status: 400 },
    );
  }

  const { data, error } = await supabaseServer()
    .from("knowledge_folders")
    .insert(parsed.data)
    .select(FOLDER_FIELDS)
    .single();
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: `Ya hay una carpeta "${parsed.data.name}" en ese portal.` },
        { status: 409 },
      );
    }
    console.error("[carpetas] Error al crear:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ folder: data }, { status: 201 });
}
