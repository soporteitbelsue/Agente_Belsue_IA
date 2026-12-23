"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { formatDistanceToNow, isToday, isThisWeek, isThisMonth } from "date-fns";
import { es } from "date-fns/locale";
import ContributeKnowledge from "@/components/chat/ContributeKnowledge";
import {
  DEFAULT_SCOPE,
  scopeConfig,
  type AgentScope,
  type ExtraLinkIcon,
} from "@/lib/scopes";
import type { Conversation } from "@/types";
import Icon, { type IconName } from "@/components/ui/Icon";

/** Icono de cada sección extra. */
const EXTRA_LINK_ICONS: Record<ExtraLinkIcon, IconName> = {
  cursos: "graduation-cap",
  contactos: "phone",
};

/** Iconos propios de la barra. */
const ICONS = {
  compose: "note-pencil",
  search: "magnifying-glass",
  sidebar: "sidebar-simple",
  stack: "stack",
  trash: "trash",
} satisfies Record<string, IconName>;

/** Botón-tesela de los accesos rápidos (Aportar, Ver, Cursos, Contactos). */
const TILE =
  "flex h-[68px] flex-col items-center justify-center gap-1 rounded-card bg-ios-surface text-xs font-medium text-ios-label shadow-ios transition-colors duration-150 hover:bg-ios-surface-hover";

/** Tesela de la barra plegada: icono con una etiqueta pequeña debajo. */
const RAIL_TILE =
  "flex h-[60px] w-[64px] flex-col items-center justify-center gap-1 rounded-card bg-ios-surface text-[11px] font-medium text-ios-label shadow-ios transition-colors duration-150 hover:bg-ios-surface-hover";

/** Botón redondo gris de la barra (redactar, plegar…). */
const ROUND =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ios-fill text-ios-accent transition-colors duration-150 hover:bg-ios-fill-hover";

type ConvItem = Pick<
  Conversation,
  "id" | "title" | "message_count" | "last_message_at" | "created_at"
>;

interface Group {
  label: string;
  items: ConvItem[];
}

function groupByDate(items: ConvItem[]): Group[] {
  const groups: Record<string, ConvItem[]> = {
    Hoy: [],
    "Esta semana": [],
    "Este mes": [],
    Anteriores: [],
  };
  for (const c of items) {
    const d = new Date(c.last_message_at);
    if (isToday(d)) groups["Hoy"]!.push(c);
    else if (isThisWeek(d, { weekStartsOn: 1 })) groups["Esta semana"]!.push(c);
    else if (isThisMonth(d)) groups["Este mes"]!.push(c);
    else groups["Anteriores"]!.push(c);
  }
  return Object.entries(groups)
    .filter(([, arr]) => arr.length > 0)
    .map(([label, arr]) => ({ label, items: arr }));
}

export default function ConversationSidebar({
  scope = DEFAULT_SCOPE,
  onNavigate,
  collapsed = false,
  onToggleCollapsed,
}: {
  /** Pestaña activa: su historial es independiente del de la otra. */
  scope?: AgentScope;
  onNavigate?: () => void;
  /** Barra plegada: solo iconos (nueva conversación y accesos rápidos). */
  collapsed?: boolean;
  /** Si se pasa, muestra el botón de plegar/desplegar (solo escritorio). */
  onToggleCollapsed?: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeId = searchParams.get("id");
  const config = scopeConfig(scope);

  const [conversations, setConversations] = useState<ConvItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      // Historial común a los dos portales: el chat es el mismo.
      const res = await fetch("/api/conversations");
      const data = await res.json();
      if (res.ok) setConversations(data.conversations ?? []);
    } catch {
      /* silencioso */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const handler = () => load();
    window.addEventListener("conversations-changed", handler);
    return () => window.removeEventListener("conversations-changed", handler);
  }, [load]);

  function goTo(id: string | null) {
    router.push(id ? `${config.path}?id=${id}` : config.path);
    onNavigate?.();
  }

  async function handleDelete(id: string) {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    setConfirmId(null);
    try {
      await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    } catch {
      /* si falla, el próximo load lo corrige */
    }
    if (activeId === id) goTo(null);
  }

  // Búsqueda por título, en el navegador: filtra lo que ya está cargado.
  const term = query.trim().toLocaleLowerCase("es");
  const visible = term
    ? conversations.filter((c) =>
        (c.title || "Nueva conversación").toLocaleLowerCase("es").includes(term),
      )
    : conversations;
  const groups = groupByDate(visible);

  // Accesos rápidos: "Aportar" y "Ver" siempre y, según el portal, Cursos y
  // Contactos.
  const tileCount = 2 + (config.extraLinks?.length ?? 0);

  const knowledgeLabel =
    scope === "procedimientos"
      ? "Ver procedimientos del equipo"
      : "Ver conocimiento del equipo";
  const knowledgeHref = `/conocimiento?scope=${scope}`;
  const knowledgeIcon = (
    <Icon name={ICONS.stack} className="h-[22px] w-[22px]" />
  );

  const toggleButton = onToggleCollapsed && (
    <button
      type="button"
      onClick={onToggleCollapsed}
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Desplegar la barra lateral" : "Plegar la barra lateral"}
      title={collapsed ? "Desplegar la barra lateral" : "Plegar la barra lateral"}
      className={ROUND}
    >
      <Icon name={ICONS.sidebar} className="h-[22px] w-[22px]" />
    </button>
  );

  // Barra plegada: una columna de iconos. El historial se ve al desplegarla.
  if (collapsed) {
    return (
      <nav aria-label="Accesos del chat" className="flex h-full flex-col items-center gap-3 py-4">
        {toggleButton}
        <button
          type="button"
          onClick={() => goTo(null)}
          aria-label="Nueva conversación"
          title="Nueva conversación"
          className={ROUND}
        >
          <Icon name={ICONS.compose} className="h-[22px] w-[22px]" />
        </button>

        <span aria-hidden className="my-1 h-px w-10 bg-ios-separator" />

        <ContributeKnowledge scope={scope} className={RAIL_TILE} />
        <Link href={knowledgeHref} aria-label={knowledgeLabel} title={knowledgeLabel} className={RAIL_TILE}>
          {knowledgeIcon}
          Ver
        </Link>
        {config.extraLinks?.map((link) => (
          <Link key={link.href} href={link.href} title={link.label} className={RAIL_TILE}>
            <Icon name={EXTRA_LINK_ICONS[link.icon]} className="h-[22px] w-[22px]" />
            {link.label}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 px-4 pb-3 pt-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-ios-label">
            Chats
          </h2>
          <div className="flex items-center gap-2">
            {toggleButton}
            <button
              type="button"
              onClick={() => goTo(null)}
              aria-label="Nueva conversación"
              title="Nueva conversación"
              className={ROUND}
            >
              <Icon name={ICONS.compose} className="h-[22px] w-[22px]" />
            </button>
          </div>
        </div>

        <label className="flex h-11 items-center gap-2 rounded-field bg-ios-fill px-3 text-ios-secondary focus-within:bg-ios-fill-hover focus-within:outline focus-within:outline-2 focus-within:outline-ios-accent">
          <Icon name={ICONS.search} className="h-[18px] w-[18px] shrink-0" />
          <span className="sr-only">Buscar conversaciones</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar"
            className="ios-plain-field h-full min-w-0 flex-1 text-[15px] text-ios-label placeholder:text-ios-secondary focus:outline-none"
          />
        </label>

        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${tileCount}, minmax(0, 1fr))` }}
        >
          <ContributeKnowledge scope={scope} />
          <Link
            href={knowledgeHref}
            onClick={() => onNavigate?.()}
            aria-label={knowledgeLabel}
            title={knowledgeLabel}
            className={TILE}
          >
            {knowledgeIcon}
            Ver
          </Link>
          {config.extraLinks?.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => onNavigate?.()}
              className={TILE}
            >
              <Icon name={EXTRA_LINK_ICONS[link.icon]} className="h-[22px] w-[22px]" />
              {link.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {loading ? (
          <div className="overflow-hidden rounded-card bg-ios-surface shadow-ios">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex min-h-[60px] flex-col justify-center gap-2 px-4">
                <div className="h-3 w-3/4 animate-pulse rounded-full bg-ios-fill" />
                <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-ios-fill" />
              </div>
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="mt-10 flex flex-col items-center px-4 text-center text-ios-secondary">
            <Icon name="chat-circle-dots" className="mb-2 h-8 w-8" />
            <p className="text-[15px]">Empieza tu primera consulta</p>
          </div>
        ) : groups.length === 0 ? (
          <p className="mt-8 text-center text-[15px] text-ios-secondary">
            Sin resultados para «{query.trim()}»
          </p>
        ) : (
          groups.map((group, gi) => (
            <section
              key={group.label}
              className="animate-rise mb-5"
              style={{ animationDelay: `${gi * 0.06}s` }}
            >
              <h3 className="px-4 pb-1.5 text-[13px] font-semibold text-ios-secondary">
                {group.label}
              </h3>
              <ul className="overflow-hidden rounded-card bg-ios-surface shadow-ios">
                {group.items.map((c, i) => {
                  const active = c.id === activeId;
                  return (
                    <li key={c.id} className="group/item relative">
                      {/* Separador con sangría izquierda, como en iOS. */}
                      {i > 0 && (
                        <span aria-hidden className="absolute left-4 right-0 top-0 h-px bg-ios-separator" />
                      )}
                      <button
                        type="button"
                        onClick={() => goTo(c.id)}
                        aria-current={active ? "true" : undefined}
                        className={`flex min-h-[60px] w-full flex-col items-start justify-center px-4 py-2 text-left transition-colors duration-150 focus-visible:![outline-offset:-2px] ${
                          active
                            ? "bg-ios-fill-active hover:bg-ios-fill-hover"
                            : "hover:bg-ios-fill"
                        }`}
                      >
                        <span className="block w-full truncate pr-8 text-[15px] font-semibold text-ios-label">
                          {c.title || "Nueva conversación"}
                        </span>
                        <span className="mt-0.5 block w-full truncate pr-8 text-[13px] text-ios-secondary">
                          {formatDistanceToNow(new Date(c.last_message_at), {
                            addSuffix: true,
                            locale: es,
                          })}
                          {" · "}
                          {c.message_count}{" "}
                          {c.message_count === 1 ? "mensaje" : "mensajes"}
                        </span>
                      </button>

                      {/* Eliminar / confirmar */}
                      {confirmId === c.id ? (
                        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(c.id)}
                            className="rounded-full bg-red-700 px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Borrar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="rounded-full bg-ios-surface-hover px-3 py-1.5 text-xs font-medium text-ios-label"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(c.id)}
                          aria-label="Eliminar conversación"
                          title="Eliminar"
                          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ios-secondary opacity-0 transition duration-150 hover:bg-ios-fill hover:text-red-700 focus-visible:opacity-100 group-hover/item:opacity-100"
                        >
                          <Icon name={ICONS.trash} className="h-[18px] w-[18px]" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
