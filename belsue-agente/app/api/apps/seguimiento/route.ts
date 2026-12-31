import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";
import { editorSession, parseProject } from "@/lib/workLog";

export const dynamic = "force-dynamic";

/** POST /api/apps/seguimiento { nombre, paraQue, estado, proximoPaso, esperando } */
export async function POST(request: Request) {
  const auth = await editorSession();
  if (auth.error) return auth.error;
  const input = parseProject(await readJson(request));
  if (input.error !== undefined) return jsonError(input.error, 400);

  const { error } = await supabaseServer()
    .from("work_projects")
    .insert({ ...input.ok, created_by: auth.session.user.id });
  if (error) {
    console.error("[seguimiento] crear proyecto:", error.message);
    return jsonError("No se ha podido crear el proyecto.", 500);
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
