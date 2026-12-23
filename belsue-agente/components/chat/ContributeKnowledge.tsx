"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import AddKnowledgeModal from "@/components/admin/AddKnowledgeModal";
import { DEFAULT_SCOPE, type AgentScope } from "@/lib/scopes";
import Icon from "@/components/ui/Icon";

const TILE =
  "flex h-[68px] w-full flex-col items-center justify-center gap-1 rounded-card bg-ios-surface text-xs font-medium text-ios-label shadow-ios transition-colors duration-150 hover:bg-ios-surface-hover";

/**
 * Botón "Aportar conocimiento" de la barra lateral del chat. Abre el mismo
 * formulario que la pantalla de Conocimiento, así que desde aquí se puede
 * añadir tanto una nota como un documento.
 *
 * Disponible para cualquier usuario autenticado: alimentar la base de
 * conocimiento es trabajo de todo el equipo.
 */
export default function ContributeKnowledge({
  scope = DEFAULT_SCOPE,
  className = TILE,
}: {
  scope?: AgentScope;
  /** Forma del botón: tesela de la barra desplegada o de la plegada. */
  className?: string;
} = {}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Aportar conocimiento"
        className={className}
      >
        <Icon name="book-open-text" className="h-[22px] w-[22px] text-ios-label" />
        Aportar
      </button>

      {/* El modal se monta en <body>: la barra lateral lleva backdrop-filter,
          y eso encierra cualquier "position: fixed" de dentro, así que sin
          portal el pop-up quedaba encajado en la barra en vez de cubrir la
          pantalla. Fuera de .ios conserva también su aspecto de siempre. */}
      {open &&
        createPortal(
          <AddKnowledgeModal scope={scope} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
