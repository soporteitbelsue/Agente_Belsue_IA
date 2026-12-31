import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import DocTabs from "@/components/apps/docs/DocTabs";
import InternalDocs from "@/components/apps/docs/InternalDocs";
import { APPS_PATH } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";
import { isUuid } from "@/lib/internalDocs";

export const metadata = { title: "Documentación interna · El Formador" };

/** App "Documentación interna": carpetas y archivos del equipo de administración. */
export default async function DocumentacionPage({
  searchParams,
}: {
  searchParams: { carpeta?: string };
}) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "admin") redirect(APPS_PATH);

  const folderId = isUuid(searchParams.carpeta) ? searchParams.carpeta : null;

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
          <p className="text-sm text-gray-500">
            Análisis, informes y artifacts del equipo, organizados en carpetas. Solo
            administración.
          </p>
        </div>

        <DocTabs active="archivos" />

        <InternalDocs folderId={folderId} />
      </div>
    </div>
  );
}
