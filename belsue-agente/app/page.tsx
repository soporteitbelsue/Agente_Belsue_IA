import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import PortalLogo from "@/components/PortalLogo";
import { APPS_ICON, APPS_PATH, appsFor } from "@/lib/apps";
import { SCOPE_LIST, type AgentScope } from "@/lib/scopes";

/**
 * Puerta de entrada: al iniciar sesión se elige portal. Cada uno es un espacio
 * independiente, con su propio conocimiento, su historial y sus documentos.
 */

/** Qué se puede hacer dentro de cada portal (para el detalle de la tarjeta). */
const PORTAL_HIGHLIGHTS: Record<AgentScope, string[]> = {
  seguros: [
    "Coberturas, exclusiones y condicionados",
    "Comparativas entre compañías",
    "Argumentarios y objeciones de venta",
  ],
  procedimientos: [
    "Cómo nos organizamos y quién lleva cada cosa",
    "Pasos de los trámites internos",
    "Cursos de formación interna, con seguimiento",
  ],
};

function Check() {
  return (
    <svg
      className="mt-[3px] h-3.5 w-3.5 shrink-0 text-belsue"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={3}
      stroke="currentColor"
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

/** Tarjeta de acceso. El icono lo pone quien la usa (imagen o dibujo). */
function PortalCard({
  href,
  icon,
  title,
  description,
  highlights,
  /** Posición en la fila: retrasa su entrada para que aparezcan en cascada. */
  index,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  highlights: string[];
  index: number;
}) {
  return (
    <Link
      href={href}
      style={{ animationDelay: `${index * 0.09}s` }}
      className="glass animate-rise group relative flex flex-col overflow-hidden rounded-2xl border border-white/5 p-6 transition duration-200 hover:-translate-y-1 hover:border-belsue/50 focus:outline-none focus-visible:border-[rgb(var(--belsue-text))]"
    >
      {/* Filo de luz arriba y resplandor de esquina, que se encienden al
          pasar por encima. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--belsue-bright))] to-transparent opacity-60 transition duration-300 group-hover:via-[rgb(var(--belsue-text))] group-hover:opacity-100"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[rgb(var(--belsue-bright)/0.25)] opacity-0 blur-3xl transition duration-500 group-hover:opacity-100"
      />

      {/* El icono se inclina y crece un poco al pasar por encima. */}
      <span className="inline-block transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110">
        {icon}
      </span>

      <h2 className="mt-4 text-lg font-bold text-gray-900">{title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-gray-500">{description}</p>

      <ul className="mt-4 space-y-2 text-sm text-gray-600">
        {highlights.map((item, i) => (
          <li
            key={item}
            // Los puntos se van escribiendo detrás de la tarjeta que los trae.
            style={{ animationDelay: `${index * 0.09 + 0.2 + i * 0.08}s` }}
            className="animate-rise flex gap-2"
          >
            <Check />
            <span>{item}</span>
          </li>
        ))}
      </ul>

      <span className="mt-6 inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-belsue">
        Entrar
        <svg
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
        </svg>
      </span>
    </Link>
  );
}

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  // Sin sesión no hay portales que elegir (el middleware ya filtra, esto es
  // el cinturón de seguridad).
  if (!session?.user) redirect("/login");

  const isAdmin = session.user.role === "admin";
  const firstName = session.user.name?.trim().split(/\s+/)[0];
  const apps = appsFor(session.user.role);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-12">
        <div className="animate-rise mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
            Hola{firstName && <>, <span className="text-glow">{firstName}</span></>}
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-gray-500 sm:text-base">
            ¿Con qué quieres trabajar hoy? Cada portal organiza su propia
            información, y el asistente responde con la de los dos desde
            cualquiera de ellos.
          </p>
        </div>

        <div
          className={`grid gap-5 sm:grid-cols-2 ${isAdmin ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
        >
          {SCOPE_LIST.map((portal, i) => (
            <PortalCard
              key={portal.id}
              index={i + 1}
              href={portal.path}
              title={portal.title}
              description={portal.description}
              highlights={PORTAL_HIGHLIGHTS[portal.id]}
              icon={
                <PortalLogo
                  scope={portal.id}
                  className="glow-ring h-14 w-14 rounded-2xl bg-[#fff] p-1.5"
                />
              }
            />
          ))}

          <PortalCard
            index={SCOPE_LIST.length + 1}
            href={APPS_PATH}
            title="Apps"
            description="Herramientas para el día a día, en nuestro servidor y sin pasar por el asistente."
            highlights={apps.map((app) => app.title)}
            icon={
              <span className="glow-ring flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fff] text-belsue">
                <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d={APPS_ICON} />
                </svg>
              </span>
            }
          />

          {isAdmin && (
            <PortalCard
              index={SCOPE_LIST.length + 2}
              href="/admin"
              title="Administración"
              description="Documentos de ambos portales, usuarios y métricas de uso."
              highlights={[
                "Documentos de ambos portales",
                "Gestión de usuarios",
                "Métricas de uso",
              ]}
              icon={
                <PortalLogo
                  scope="admin"
                  className="glow-ring h-14 w-14 rounded-2xl bg-[#fff] p-1.5"
                />
              }
            />
          )}
        </div>
      </div>

      <footer className="relative pb-6 text-center text-xs text-gray-400">
        Asistente Belsué · {SCOPE_LIST.map((s) => s.title).join(" + ")}
      </footer>
    </div>
  );
}
