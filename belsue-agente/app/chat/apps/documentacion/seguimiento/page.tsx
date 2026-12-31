import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import DocTabs from "@/components/apps/docs/DocTabs";
import StatusPill from "@/components/apps/seguimiento/StatusPill";
import { NuevoProyecto } from "@/components/apps/seguimiento/WorkActions";
import { APPS_PATH } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";
import { canWrite, listProjects, type ProjectSummary } from "@/lib/workLog";
import { STATUSES, formatDay } from "@/lib/workStatus";

export const metadata = { title: "Seguimiento · El Formador" };
export const dynamic = "force-dynamic";

/** Portada de Seguimiento: todos los proyectos, agrupados por estado. */
export default async function SeguimientoPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "admin") redirect(APPS_PATH);

  const editor = canWrite(session);
  let projects: ProjectSummary[] | null = null;
  try {
    projects = await listProjects();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
  }

  return (
    <div className="overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        <div>
          <Link
            href={APPS_PATH}
            className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← Apps
          </Link>
          <h1 className="text-2xl font-bold text-gray-800">Documentación interna</h1>
        </div>
        <DocTabs active="seguimiento" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-500">En qué se está trabajando y cómo va cada proyecto.</p>
          {editor && projects && <NuevoProyecto />}
        </div>

        {!projects ? (
          <p className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            No se ha podido cargar el seguimiento. Inténtalo de nuevo en un momento.
          </p>
        ) : projects.length === 0 ? (
          <p className="rounded-xl border border-gray-200 px-6 py-14 text-center text-sm text-gray-500">
            Todavía no hay proyectos.
          </p>
        ) : (
          STATUSES.map((s) => {
            const group = projects!.filter((p) => p.status === s.id);
            if (group.length === 0) return null;
            return (
              <section key={s.id} aria-labelledby={`grupo-${s.id}`} className="space-y-2">
                <h2 id={`grupo-${s.id}`} className="text-sm font-semibold text-gray-800">
                  {s.group} <span className="font-normal text-gray-500">({group.length})</span>
                </h2>
                <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                  {group.map((p) => (
                    <li key={p.id}>
                      <Proyecto project={p} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

function Proyecto({ project: p }: { project: ProjectSummary }) {
  return (
    <Link
      href={`${APPS_PATH}/documentacion/seguimiento/${p.id}`}
      className="block space-y-1.5 px-4 py-3.5 transition hover:bg-gray-50"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-medium text-gray-800 [overflow-wrap:anywhere]">{p.name}</span>
        <StatusPill status={p.status} />
      </span>
      {p.waitingFor && (
        <span className="block text-sm font-medium text-amber-800 [overflow-wrap:anywhere]">
          Hace falta: {p.waitingFor}
        </span>
      )}
      <span className="line-clamp-2 text-sm text-gray-600 [overflow-wrap:anywhere]">
        {p.last ? (
          <>
            <span className="text-gray-500">{formatDay(p.last.date)}:</span> {p.last.body}
          </>
        ) : (
          p.purpose || "Sin avances todavía."
        )}
      </span>
      {p.nextStep && p.status !== "terminado" && (
        <span className="block text-sm text-gray-500 [overflow-wrap:anywhere]">Próximo paso: {p.nextStep}</span>
      )}
    </Link>
  );
}
