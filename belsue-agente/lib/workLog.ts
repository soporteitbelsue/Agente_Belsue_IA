/**
 * "Seguimiento": proyectos y avances para que dirección vea cómo va el
 * trabajo. Lo lee cualquier administrador; solo escribe EDITOR_EMAIL.
 *
 * Solo servidor.
 */
import type { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { adminSession, jsonError } from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";
import { LIMITS, STATUSES, type WorkProject, type WorkStatus, type WorkUpdate } from "@/lib/workStatus";

export const WORK_PREFIX = "seguimiento";

/** La única cuenta que puede escribir. */
const EDITOR_EMAIL = (process.env.SEGUIMIENTO_EDITOR_EMAIL || "soporteit@belsue.es").trim().toLowerCase();

export function canWrite(session: Session | null): boolean {
  return session?.user?.role === "admin" && session.user.email?.toLowerCase() === EDITOR_EMAIL;
}

/** Sesión de quien puede escribir, o la respuesta de error para devolver tal cual. */
export async function editorSession(): Promise<
  { session: Session; error?: undefined } | { session?: undefined; error: NextResponse }
> {
  const auth = await adminSession();
  if (auth.error) return auth;
  if (!canWrite(auth.session)) {
    return { error: jsonError("El seguimiento es solo de lectura para tu usuario.", 403) };
  }
  return auth;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
}

type Parsed<T> = { ok: T; error?: undefined } | { ok?: undefined; error: string };

/** Estado, próximo paso y a qué se espera. */
export function parseStatus(
  body: Record<string, unknown>,
): Parsed<{ status: WorkStatus; next_step: string; waiting_for: string }> {
  const status = STATUSES.find((s) => s.id === body.estado)?.id;
  if (!status) return { error: "Elige un estado." };
  const next_step = text(body.proximoPaso);
  if (next_step.length > LIMITS.nextStep) return { error: "El próximo paso es demasiado largo." };
  const waiting_for = status === "esperando" ? text(body.esperando) : "";
  if (status === "esperando" && !waiting_for) return { error: "Indica qué necesitas y de quién." };
  if (waiting_for.length > LIMITS.waitingFor) return { error: "Lo que esperas es demasiado largo." };
  return { ok: { status, next_step, waiting_for } };
}

export function parseProject(body: Record<string, unknown>) {
  const name = text(body.nombre).replace(/\s+/g, " ");
  if (!name) return { error: "Escribe el nombre del proyecto." };
  if (name.length > LIMITS.name) return { error: "El nombre es demasiado largo." };
  const purpose = text(body.paraQue);
  if (purpose.length > LIMITS.purpose) return { error: "La descripción es demasiado larga." };
  const state = parseStatus(body);
  if (state.error !== undefined) return { error: state.error };
  return { ok: { name, purpose, ...state.ok } };
}

export function parseUpdate(
  body: Record<string, unknown>,
): Parsed<{ body: string; update_date: string; link: string | null }> {
  const content = text(body.texto);
  if (!content) return { error: "Escribe qué has avanzado." };
  if (content.length > LIMITS.body) return { error: `El avance no puede pasar de ${LIMITS.body} caracteres.` };

  const date = text(body.fecha);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  // La segunda comprobación descarta días que no existen (31 de febrero).
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return { error: "La fecha no es válida." };
  }

  const raw = text(body.enlace);
  if (!raw) return { ok: { body: content, update_date: date, link: null } };
  // Solo http(s): un "javascript:" se ejecutaría al pulsarlo.
  let link: URL;
  try {
    link = new URL(raw);
  } catch {
    return { error: "El enlace no es válido. Cópialo entero, con https:// delante." };
  }
  if (!/^https?:$/.test(link.protocol) || link.href.length > LIMITS.link) {
    return { error: "El enlace no es válido. Cópialo entero, con https:// delante." };
  }
  return { ok: { body: content, update_date: date, link: link.href } };
}

const PROJECT_COLUMNS = "id, name, purpose, status, next_step, waiting_for, created_at";

interface ProjectRow {
  id: string;
  name: string;
  purpose: string;
  status: WorkStatus;
  next_step: string;
  waiting_for: string;
}

function toProject(row: ProjectRow): WorkProject {
  return {
    id: row.id,
    name: row.name,
    purpose: row.purpose,
    status: row.status,
    nextStep: row.next_step,
    waitingFor: row.waiting_for,
  };
}

export type ProjectSummary = WorkProject & { last: { date: string; body: string } | null };

/** Todos los proyectos con su último avance; primero los movidos más recientemente. */
export async function listProjects(): Promise<ProjectSummary[]> {
  const { data, error } = await supabaseServer()
    .from("work_projects")
    .select(`${PROJECT_COLUMNS}, work_updates(update_date, body)`)
    .order("created_at", { ascending: false })
    .order("update_date", { referencedTable: "work_updates", ascending: false })
    .order("created_at", { referencedTable: "work_updates", ascending: false })
    .limit(1, { referencedTable: "work_updates" });
  if (error) throw new Error(`[seguimiento] listado: ${error.message}`);
  return data
    .map((row) => {
      const last = row.work_updates[0];
      return { ...toProject(row as ProjectRow), last: last ? { date: last.update_date, body: last.body } : null };
    })
    .sort((a, b) => (b.last?.date ?? "").localeCompare(a.last?.date ?? ""));
}

/** Un proyecto con todos sus avances, del más reciente al más antiguo. */
export async function getProject(id: string): Promise<{ project: WorkProject; updates: WorkUpdate[] } | null> {
  const supabase = supabaseServer();
  const [project, updates] = await Promise.all([
    supabase.from("work_projects").select(PROJECT_COLUMNS).eq("id", id).maybeSingle(),
    supabase
      .from("work_updates")
      .select("id, update_date, body, link, work_update_files(id, name, kind, size_bytes)")
      .eq("project_id", id)
      .order("update_date", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  const error = project.error ?? updates.error;
  if (error) throw new Error(`[seguimiento] proyecto: ${error.message}`);
  if (!project.data) return null;
  return {
    project: toProject(project.data as ProjectRow),
    updates: (updates.data ?? []).map((u) => ({
      id: u.id,
      date: u.update_date,
      body: u.body,
      link: u.link,
      files: u.work_update_files.map((f) => ({
        id: f.id,
        name: f.name,
        kind: f.kind,
        sizeBytes: Number(f.size_bytes),
      })),
    })),
  };
}
