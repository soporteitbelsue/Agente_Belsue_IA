import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase";
import { requireAdmin } from "@/lib/auth";
import { MAX_FOLDER_NAME } from "@/lib/folders";

export const runtime = "nodejs";

const uuid = z.string().uuid();

const patchSchema = z.object({
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "El nombre no puede quedar vacío.")
        .max(MAX_FOLDER_NAME, `Como mucho ${MAX_FOLDER_NAME} caracteres.`),
    ),
});

/** P0001 = RAISE EXCEPTION de nuestras funciones: el mensaje es para leerlo. */
function dbError(error: { code?: string; message: string }): NextResponse {
  if (error.code === "23505") {
    return NextResponse.json(
      {
        error:
          "Ya hay otra carpeta con ese nombre. Para juntarlas, borra esta y pasa su contenido a la otra.",
      },
      { status: 409 },
    );
  }
  if (error.code === "P0001") {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  console.error("[carpetas] Error:", error);
  return NextResponse.json({ error: error.message }, { status: 500 });
}

/** PATCH /api/carpetas/[id] — renombra la carpeta y todo su contenido. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !uuid.safeParse(params.id).success) {
    return NextResponse.json(
      { error: parsed.error?.issues[0]?.message ?? "Datos inválidos." },
      { status: 400 },
    );
  }

  const { data, error } = await supabaseServer().rpc("knowledge_folder_rename", {
    p_id: params.id,
    p_name: parsed.data.name,
  });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, moved: data as number });
}

/**
 * DELETE /api/carpetas/[id]?destino=<id> — borra una carpeta. Si tiene
 * contenido, `destino` es obligatorio: los documentos se pasan, no se borran.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const target = new URL(req.url).searchParams.get("destino");
  if (
    !uuid.safeParse(params.id).success ||
    (target && !uuid.safeParse(target).success)
  ) {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  const { data, error } = await supabaseServer().rpc("knowledge_folder_delete", {
    p_id: params.id,
    p_target: target || null,
  });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, moved: data as number });
}
