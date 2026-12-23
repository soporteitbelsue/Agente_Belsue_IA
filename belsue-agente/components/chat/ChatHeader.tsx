"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import PortalLogo from "@/components/PortalLogo";
import { SCOPE_LIST, scopeConfig, type AgentScope } from "@/lib/scopes";
import { APPS_ICON, APPS_PATH } from "@/lib/apps";
import UiIcon, { type IconName } from "@/components/ui/Icon";

/** Icono del chat (Phosphor, duotono), del color del texto que lo rodea. */
function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return <UiIcon name={name} className={className} />;
}

const ICONS = {
  menu: "list",
  more: "dots-three",
  sources: "files",
  link: "caret-right",
  portals: "compass",
  account: "user-circle",
  logout: "sign-out",
  check: "check",
} satisfies Record<string, IconName>;

/** Cierra un menú desplegable al pulsar fuera o con Escape. */
function useDismiss(
  open: boolean,
  setOpen: (open: boolean) => void,
  menuRef: RefObject<HTMLElement>,
  buttonRef: RefObject<HTMLElement>,
) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen, menuRef, buttonRef]);
}

const DROPDOWN =
  "animate-rise absolute right-0 top-full z-40 mt-2 overflow-hidden rounded-card border border-ios-separator bg-ios-surface py-1 shadow-[0_10px_30px_rgba(0,0,0,0.12)]";

/** Fila del selector de portales: logo, nombre y una marca en el actual. */
function PortalRow({
  logo,
  href,
  title,
  current,
  onClick,
}: {
  logo: AgentScope | "admin";
  href: string;
  title: string;
  current: boolean;
  onClick: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={current ? "page" : undefined}
      className={`${ITEM} ${current ? "font-semibold" : ""}`}
    >
      <PortalLogo scope={logo} className="h-8 w-8 rounded-lg bg-[#fff]" />
      <span className="flex-1 truncate">{title}</span>
      {current && (
        <span className="text-ios-accent">
          <Icon name={ICONS.check} />
        </span>
      )}
    </Link>
  );
}

/** Iniciales para el avatar del usuario ("Cecilia Ferraz" → "CF"). */
function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

const ITEM =
  "flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left text-[15px] text-ios-label transition-colors duration-150 hover:bg-ios-fill";

/** Fila del menú: enlace o botón con icono a la izquierda. */
function MenuRow({
  icon,
  href,
  onClick,
  trailing,
  className = "",
  children,
}: {
  icon: IconName;
  href?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const content = (
    <>
      <span className="text-ios-secondary">
        <Icon name={icon} />
      </span>
      <span className="flex-1 truncate">{children}</span>
      {trailing}
    </>
  );
  return href ? (
    <Link href={href} onClick={onClick} className={`${ITEM} ${className}`}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={`${ITEM} ${className}`}>
      {content}
    </button>
  );
}

/**
 * Cabecera translúcida de la pantalla de chat. Sustituye en estas pantallas a
 * la barra granate común: la navegación, las fuentes, la cuenta y la salida
 * pasan al menú de opciones de la derecha.
 */
export default function ChatHeader({
  scope,
  onOpenSidebar,
}: {
  scope: AgentScope;
  /** Abre el historial en pantallas estrechas. */
  onOpenSidebar: () => void;
}) {
  const config = scopeConfig(scope);
  const { data: session } = useSession();
  const user = session?.user;

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useDismiss(menuOpen, setMenuOpen, menuRef, buttonRef);

  const [portalsOpen, setPortalsOpen] = useState(false);
  const portalsRef = useRef<HTMLDivElement>(null);
  const portalsButtonRef = useRef<HTMLButtonElement>(null);
  useDismiss(portalsOpen, setPortalsOpen, portalsRef, portalsButtonRef);

  const close = () => setMenuOpen(false);
  const closePortals = () => setPortalsOpen(false);

  return (
    // Superpuesta al chat (absolute): los mensajes pasan por debajo y se
    // intuyen a través del cristal.
    <header className="ios-bar absolute inset-x-0 top-0 z-30 border-b border-ios-separator">
      <div className="flex h-16 items-center gap-3 px-4">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Abrir historial"
          className="-ml-1 flex h-11 w-11 items-center justify-center rounded-full text-ios-accent transition-colors duration-150 hover:bg-ios-fill md:hidden"
        >
          <Icon name={ICONS.menu} className="h-6 w-6" />
        </button>

        {/* El robot, logo del asistente en los dos portales, con el aro dorado. */}
        <PortalLogo scope="seguros" className="glow-ring h-10 w-10 rounded-full bg-[#fff]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold leading-tight text-ios-label">
            Asistente Belsué
          </p>
          <p className="truncate text-[13px] leading-tight text-ios-secondary">
            {config.title}
          </p>
        </div>

        {/* Apps de El Formador (conversor de documentos…): a la vista, junto
            al selector de portales. Son herramientas aparte del chat. */}
        {scope === "seguros" && (
          <Link
            href={APPS_PATH}
            title="Apps"
            className="flex h-11 shrink-0 items-center gap-2 rounded-xl bg-ios-surface px-3 text-[15px] font-semibold text-ios-label shadow-ios transition-colors duration-150 hover:bg-ios-surface-hover lg:px-4"
          >
            <span className="text-ios-accent">
              <Icon name={APPS_ICON} />
            </span>
            <span className="sr-only lg:not-sr-only">Apps</span>
          </Link>
        )}

        {/* Cambiar de portal: siempre a la vista, no escondido en el menú.
            Despliega los portales para saltar directamente, sin pasar por la
            pantalla de inicio. */}
        <div ref={portalsRef} className="relative shrink-0">
          <button
            ref={portalsButtonRef}
            type="button"
            onClick={() => setPortalsOpen((o) => !o)}
            aria-haspopup="true"
            aria-expanded={portalsOpen}
            title="Cambiar de portal"
            className={`flex h-11 items-center gap-2 rounded-xl px-3 text-[15px] font-semibold text-ios-label shadow-ios transition-colors duration-150 lg:px-4 ${
              portalsOpen ? "bg-ios-surface-hover" : "bg-ios-surface hover:bg-ios-surface-hover"
            }`}
          >
            <span className="text-ios-accent">
              <Icon name={ICONS.portals} />
            </span>
            <span className="sr-only lg:not-sr-only">Portales</span>
          </button>

          {portalsOpen && (
            <div className={`${DROPDOWN} w-64`}>
              <p className="px-4 pb-1 pt-2 text-[13px] font-semibold text-ios-secondary">
                Portales
              </p>
              {SCOPE_LIST.map((portal) => (
                <PortalRow
                  key={portal.id}
                  logo={portal.id}
                  href={portal.path}
                  title={portal.title}
                  current={portal.id === scope}
                  onClick={closePortals}
                />
              ))}
              {user?.role === "admin" && (
                <PortalRow
                  logo="admin"
                  href="/admin"
                  title="Administración"
                  current={false}
                  onClick={closePortals}
                />
              )}
            </div>
          )}
        </div>

        {/* Usuario: lleva a su cuenta (cambiar contraseña). En móvil no cabe
            y queda dentro del menú de opciones. */}
        {user && (
          <Link
            href="/cuenta/contrasena"
            title="Mi cuenta · cambiar contraseña"
            className="hidden h-11 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-0.5 transition-colors duration-150 hover:bg-ios-fill sm:flex lg:pr-3.5"
          >
            <span
              aria-hidden
              className="flex h-10 w-10 items-center justify-center rounded-full bg-ios-fill-hover text-[13px] font-semibold text-ios-label"
            >
              {initials(user.name ?? "?")}
            </span>
            <span className="hidden max-w-[160px] truncate text-[15px] font-medium text-ios-label lg:inline">
              {user.name}
            </span>
            <span className="sr-only lg:hidden">{user.name}, mi cuenta</span>
          </Link>
        )}

        <div ref={menuRef} className="relative">
          <button
            ref={buttonRef}
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-haspopup="true"
            aria-expanded={menuOpen}
            aria-label="Opciones"
            className={`flex h-11 w-11 items-center justify-center rounded-full text-ios-accent transition-colors duration-150 ${
              menuOpen ? "bg-ios-fill-hover" : "bg-ios-fill hover:bg-ios-fill-hover"
            }`}
          >
            <Icon name={ICONS.more} className="h-6 w-6" />
          </button>

          {menuOpen && (
            <div className={`${DROPDOWN} w-72`}>
              {!!config.extraLinks?.length && (
                <>
                  {config.extraLinks.map((link) => (
                    <MenuRow key={link.href} icon={ICONS.link} href={link.href} onClick={close}>
                      {link.label}
                    </MenuRow>
                  ))}
                  <div className="my-1 border-t border-ios-separator" />
                </>
              )}
              {/* En pantallas anchas el usuario ya está en la cabecera. */}
              {user && (
                <MenuRow icon={ICONS.account} href="/cuenta/contrasena" onClick={close} className="sm:hidden">
                  <span className="block truncate">{user.name}</span>
                  <span className="block text-[13px] text-ios-secondary">
                    Cambiar contraseña
                  </span>
                </MenuRow>
              )}
              <MenuRow icon={ICONS.logout} onClick={() => signOut({ callbackUrl: "/login" })}>
                Cerrar sesión
              </MenuRow>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
