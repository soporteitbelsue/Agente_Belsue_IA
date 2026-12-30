import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";

const schema = z
  .object({
    /** La carpeta que se queda. */
    destino: z.string().uuid(),
    /** Las que se vacían en ella y desaparecen. */
    ids: z.array(z.string().uuid()).min(1).max(100),
  })
  .refine((b) => !b.ids.includes(b.destino));

/**
 * POST /api/carpetas/fusionar — junta varias carpetas en una (administración).
 *
 * Es borrar cada una pasando su contenido al destino. Cada paso es completo en
 * sí mismo: si uno falla, lo ya juntado queda bien y se puede repetir el resto.
 */
export async function POST(req: NextRequest) {
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  const supabase = supabaseServer();
  let moved = 0;
  for (const id of new Set(parsed.data.ids)) {
    const { data, error } = await supabase.rpc("knowledge_folder_delete", {
      p_id: id,
      p_target: parsed.data.destino,
    });
    if (error) {
      console.error("[carpetas] Error al fusionar:", error);
      return NextResponse.json(
        {
          error: `No se han podido juntar todas las carpetas: ${error.message} Revisa la lista y repite con las que falten.`,
        },
        { status: error.code === "P0001" ? 409 : 500 },
      );
    }
    moved += data as number;
  }
  return NextResponse.json({ ok: true, moved });
}
