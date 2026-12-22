"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import PortalLogo from "@/components/PortalLogo";
import { APPS_ICON, APPS_PATH } from "@/lib/apps";
import {
  DEFAULT_SCOPE,
  SCOPE_LIST,
  parseScope,
  type ScopeConfig,
} from "@/lib/scopes";

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/** Páginas que pertenecen a un portal pero reciben el ámbito por query param. */
const SCOPED_PAGES = ["/documentos", "/conocimiento"];

/** Pestaña de la barra superior. La activa, en granate con subrayado dorado. */
function NavTab({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`relative rounded-lg px-3 py-1.5 text-sm font-medium transition ${
        active
          ? "bg-belsue-50 font-semibold text-belsue after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ember"
          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
      }`}
    >
      {children}
    </Link>
  );
}

function HeaderInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data: session } = useSession();

  // La página de login no lleva header, y las de chat traen la suya propia
  // (ChatHeader), con la navegación dentro de su menú de opciones.
  if (pathname === "/login") return null;
  if (SCOPE_LIST.some((s) => pathname === s.path)) return null;

  const user = session?.user;

  // Con una contraseña temporal pendiente sólo se puede ir a cambiarla: no
  // enseñamos navegación que el middleware va a rebotar de vuelta.
  const locked = user?.mustChangePassword === true;

  // Portal activo: por la ruta (el chat de cada portal) o por el query param
  // (documentos y conocimiento, que son las mismas páginas para ambos).
  const portal: ScopeConfig | null =
    SCOPE_LIST.find((s) => pathname.startsWith(s.path)) ??
    (SCOPED_PAGES.some((p) => pathname.startsWith(p))
      ? SCOPE_LIST.find((s) => s.id === parseScope(searchParams.get("scope")))!
      : null);

  const inAdmin = pathname.startsWith("/admin");

  return (
    <header className="header-glow z-30 text-gray-800">
      {/* A todo el ancho, no centrada: el contenido de la aplicación (barra
          lateral, conversación y panel de fuentes) también ocupa toda la
          pantalla, y una cabecera estrecha dejaba los lados vacíos.

          Rejilla de tres columnas en vez de márgenes automáticos: con estos
          últimos el hueco sobrante se reparte entre logo y acciones, y las
          pestañas quedaban escoradas al ser un bloque más ancho que el otro.
          Con las columnas laterales iguales (1fr), el centro es el centro
          real de la pantalla. */}
      <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3 sm:px-6">
        {/* Identidad: dentro de un portal, el logo lleva a su chat. */}
        <Link
          href={portal?.path ?? "/"}
          className="flex min-w-0 items-center gap-2.5 justify-self-start"
        >
          {/* El robot en los dos portales; Administración, su propio logo. */}
          <PortalLogo scope={!portal && inAdmin ? "admin" : DEFAULT_SCOPE} />
          <span className="min-w-0">
            <span className="block truncate text-lg font-semibold leading-tight tracking-tight">
              {portal?.title ?? (inAdmin ? "Administración" : "Asistente Belsué")}
            </span>
            {portal && (
              <span className="hidden text-xs text-gray-500 sm:block">
                Asistente Belsué
              </span>
            )}
          </span>
        </Link>

        {user ? (
          <>
            {/* Navegación del portal, en pestañas: se ve dónde estás. */}
            <nav className="hidden items-center gap-1 justify-self-center md:flex">
              {portal && !locked && (
                <>
                  <NavTab href={portal.path} active={pathname === portal.path}>
                    Chat
                  </NavTab>
                  {portal.extraLinks?.map((link) => (
                    <NavTab
                      key={link.href}
                      href={link.href}
                      active={pathname.startsWith(link.href)}
                    >
                      {link.label}
                    </NavTab>
                  ))}
                  <NavTab
                    href={`/conocimiento?scope=${portal.id}`}
                    active={pathname.startsWith("/conocimiento")}
                  >
                    Conocimiento
                  </NavTab>
                </>
              )}

              {user.role === "admin" && !locked && (
                <NavTab href="/admin" active={inAdmin}>
                  Administración
                </NavTab>
              )}
            </nav>

            {/* Acciones, pegadas al borde derecho. */}
            <div className="col-start-3 flex items-center gap-3 justify-self-end">
            {/* Apps de El Formador, junto al botón de portales. */}
            {portal?.id === "seguros" && !locked && (
              <Link
                href={APPS_PATH}
                title="Apps"
                aria-current={pathname.startsWith(APPS_PATH) ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition ${
                  pathname.startsWith(APPS_PATH)
                    ? "bg-belsue text-white"
                    : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d={APPS_ICON} />
                </svg>
                <span className="hidden sm:inline">Apps</span>
              </Link>
            )}

            {/* Volver al selector de portales. */}
            {pathname !== "/" && !locked && (
              <Link
                href="/"
                title="Cambiar de portal"
                className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                <span className="hidden sm:inline">Portales</span>
              </Link>
            )}

            {/* El nombre lleva a la cuenta: de momento, cambiar la contraseña. */}
            <Link
              href="/cuenta/contrasena"
              title="Cambiar mi contraseña"
              className="flex items-center gap-2 rounded-md px-1.5 py-1 transition hover:bg-gray-100"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-belsue-50 text-xs font-bold text-belsue ring-1 ring-belsue-100">
                {initials(user.name ?? "?")}
              </span>
              <span className="hidden text-sm font-medium lg:inline">
                {user.name}
              </span>
            </Link>
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-sm text-gray-700 transition hover:bg-gray-50"
              title="Cerrar sesión"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75"
                />
              </svg>
              <span className="hidden sm:inline">Salir</span>
            </button>
            </div>
          </>
        ) : null}
      </div>
    </header>
  );
}

export default function SiteHeader() {
  // useSearchParams necesita un límite de Suspense para no bloquear el
  // renderizado estático de las páginas que cuelgan de este layout.
  return (
    <Suspense fallback={null}>
      <HeaderInner />
    </Suspense>
  );
}
