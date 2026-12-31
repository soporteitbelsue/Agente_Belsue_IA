import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import DocTabs from "@/components/apps/docs/DocTabs";
import Board from "@/components/apps/seguimiento/Board";
import { NuevoProyecto } from "@/components/apps/seguimiento/WorkActions";
import { APPS_PATH } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";
import { canWrite, listProjects } from "@/lib/workLog";
import type { ProjectSummary } from "@/lib/workStatus";

export const metadata = { title: "Seguimiento · El Formador" };
export const dynamic = "force-dynamic";

/** Portada de Seguimiento: el tablero de proyectos. */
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
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-5 px-4 pb-2 pt-6 sm:px-6">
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
          <p className="text-sm text-gray-500">En qué se está trabajando y cómo va cada proyecto.{editor && " Arrastra una tarjeta para cambiar su estado."}</p>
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
          <Board projects={projects} editor={editor} />
        )}
      </div>
    </div>
  );
}
