import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { ICON, Icono, KIND_TONE, formatSize } from "@/components/apps/docs/icons";
import StatusPill from "@/components/apps/seguimiento/StatusPill";
import { AccionesAvance, AccionesProyecto } from "@/components/apps/seguimiento/WorkActions";
import { APPS_PATH } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";
import { isUuid } from "@/lib/internalDocs";
import { canWrite, getProject } from "@/lib/workLog";
import { formatDay } from "@/lib/workStatus";

export const metadata = { title: "Seguimiento · El Formador" };
export const dynamic = "force-dynamic";

const ADJUNTO =
  "inline-flex min-h-[2.5rem] max-w-full items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 transition hover:bg-gray-50";

/** Un proyecto con todos sus avances, del más reciente al más antiguo. */
export default async function ProyectoPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "admin") redirect(APPS_PATH);
  if (!isUuid(params.id)) notFound();
  const found = await getProject(params.id);
  if (!found) notFound();

  const { project, updates } = found;
  const editor = canWrite(session);

  return (
    <div className="overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
        <div className="space-y-3">
          <Link
            href={`${APPS_PATH}/documentacion/seguimiento`}
            className="inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← Seguimiento
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 text-2xl font-bold text-gray-800 [overflow-wrap:anywhere]">{project.name}</h1>
            <StatusPill status={project.status} />
          </div>
          {project.purpose && (
            <p className="whitespace-pre-line text-sm text-gray-600 [overflow-wrap:anywhere]">{project.purpose}</p>
          )}
          {project.waitingFor && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 [overflow-wrap:anywhere]">
              <strong className="font-semibold">Hace falta:</strong> {project.waitingFor}
            </p>
          )}
          {project.nextStep && (
            <p className="text-sm text-gray-700 [overflow-wrap:anywhere]">
              <strong className="font-semibold">Próximo paso:</strong> {project.nextStep}
            </p>
          )}
          {editor && <AccionesProyecto proyecto={project} />}
        </div>

        <section aria-labelledby="avances" className="space-y-2">
          <h2 id="avances" className="text-sm font-semibold text-gray-800">
            Avances
          </h2>
          {updates.length === 0 ? (
            <p className="rounded-xl border border-gray-200 px-6 py-10 text-center text-sm text-gray-500">
              Sin avances todavía.
            </p>
          ) : (
            <ol className="divide-y divide-gray-100 rounded-xl border border-gray-200">
              {updates.map((u) => (
                <li key={u.id} className="flex items-start gap-2 py-3 pl-4 pr-2">
                  <div className="min-w-0 flex-1 space-y-2 py-1">
                    <time dateTime={u.date} className="block text-xs font-medium text-gray-500">
                      {formatDay(u.date)}
                    </time>
                    <p className="whitespace-pre-line text-sm text-gray-800 [overflow-wrap:anywhere]">{u.body}</p>
                    {(u.link || u.files.length > 0) && (
                      <div className="flex flex-wrap gap-2">
                        {u.files.map((f) => (
                          <a
                            key={f.id}
                            href={`/api/apps/seguimiento/archivos/${f.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={ADJUNTO}
                          >
                            <Icono name={ICON[f.kind]} tone={KIND_TONE[f.kind]} className="h-5 w-5 shrink-0" />
                            <span className="min-w-0 truncate">{f.name}</span>
                            <span className="shrink-0 text-xs text-gray-500">{formatSize(f.sizeBytes)}</span>
                          </a>
                        ))}
                        {u.link && (
                          <a href={u.link} target="_blank" rel="noopener noreferrer" className={ADJUNTO}>
                            <Icono name={ICON.nuevaPestana} className="h-5 w-5 shrink-0" />
                            <span className="min-w-0 truncate">{new URL(u.link).hostname}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  {editor && <AccionesAvance proyecto={project} avance={u} />}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
