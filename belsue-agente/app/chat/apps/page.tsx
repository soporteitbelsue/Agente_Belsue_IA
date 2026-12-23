import Link from "next/link";
import { getServerSession } from "next-auth";
import { appsFor } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";

export const metadata = { title: "Apps · El Formador" };

/** Pantalla de Apps de El Formador: una tarjeta por herramienta. */
export default async function AppsPage() {
  const session = await getServerSession(authOptions);
  const apps = appsFor(session?.user?.role);
  return (
    <div className="overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div>
          <Link
            href="/chat"
            className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← Volver al chat
          </Link>
          <h1 className="text-2xl font-bold text-gray-800">Apps</h1>
          <p className="text-sm text-gray-500">
            Herramientas para el día a día. Funcionan en nuestro servidor, sin
            webs externas y sin pasar por el asistente.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {apps.map((app) => (
            <Link
              key={app.id}
              href={app.href}
              className="group flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-belsue/40 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-belsue/10 text-belsue">
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d={app.icon} />
                </svg>
              </span>
              <span>
                <span className="block font-semibold text-gray-800 group-hover:text-belsue">
                  {app.title}
                </span>
                {app.adminOnly && (
                  <span className="mt-1 inline-block rounded-full bg-belsue-50 px-2 py-0.5 text-xs font-medium text-belsue">
                    Solo administración
                  </span>
                )}
                <span className="mt-1 block text-sm text-gray-500">{app.description}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
