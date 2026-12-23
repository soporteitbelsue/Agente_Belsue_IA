import { useState } from "react";
import { useSession } from "next-auth/react";
import type { ChatMessage } from "@/types";
import { parseQuickReplies } from "@/lib/quickReplies";
import { downloadAsPdf, guessTitle } from "@/lib/fichaPdf";
import Markdown from "./Markdown";
import SourceDocuments from "./SourceDocuments";
import ThinkingDots from "./ThinkingDots";
import Icon from "@/components/ui/Icon";

/** Botón de acción bajo la respuesta: sin fondo, icono gris, 44 px de área. */
const ACTION =
  "flex h-11 w-11 items-center justify-center rounded-full text-ios-secondary transition-colors duration-150 hover:bg-ios-fill hover:text-ios-label disabled:opacity-40";

interface Props {
  message: ChatMessage;
  isStreaming?: boolean;
  /** Muestra los botones que ofrezca el mensaje (solo en el último). */
  showOptions?: boolean;
  /** Envía la opción elegida como siguiente mensaje. */
  onOption?: (option: string) => void;
  /** Guarda (o quita) la valoración de la respuesta. */
  onFeedback?: (id: string, value: 1 | -1 | null) => void;
}

export default function MessageBubble({
  message,
  isStreaming = false,
  showOptions = false,
  onOption,
  onFeedback,
}: Props) {
  // Los hooks van antes del retorno de los mensajes del usuario: deben
  // ejecutarse siempre y en el mismo orden.
  const { data: session } = useSession();
  const [downloading, setDownloading] = useState(false);

  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] whitespace-pre-wrap rounded-[20px_20px_6px_20px] [overflow-wrap:anywhere] bg-ios-accent px-3.5 py-2.5 text-white">
          {message.content}
        </div>
      </div>
    );
  }

  const sources = message.sources ?? [];
  const canRate = !!message.id && !!onFeedback && !isStreaming;
  const fb = message.feedback ?? null;

  // El marcador de los botones se quita SIEMPRE del texto, también en los
  // mensajes antiguos, para que no asome en pantalla.
  const { text, options } = parseQuickReplies(message.content);
  const quickReplies = showOptions && !isStreaming ? options : [];

  const canDownload = !isStreaming && text.trim().length > 0;

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadAsPdf({
        content: text,
        title: guessTitle(text),
        author: session?.user?.name ?? undefined,
      });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex justify-start">
      <div className="flex max-w-[82%] flex-col items-start">
        <div className="max-w-full rounded-[20px_20px_20px_6px] [overflow-wrap:anywhere] bg-ios-surface px-3.5 py-2.5 text-ios-label shadow-ios">
          {isStreaming && message.content === "" ? (
            <ThinkingDots />
          ) : (
            <>
              <Markdown content={text} />
              {isStreaming && <span className="streaming-cursor" aria-hidden />}
            </>
          )}
          {message.incomplete && (
            <p className="mt-1 text-[13px] italic text-ios-secondary">
              (respuesta incompleta)
            </p>
          )}
        </div>

        {/* Elección ofrecida por el agente: un clic responde por ti. */}
        {quickReplies.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2.5">
            {quickReplies.map((option, i) => (
              <button
                key={option}
                type="button"
                onClick={() => onOption?.(option)}
                style={{ animationDelay: `${i * 0.05}s` }}
                className="animate-msg min-h-[36px] rounded-full border border-ios-border bg-ios-surface px-4 py-1.5 text-[15px] text-ios-label shadow-ios transition-colors duration-150 hover:bg-ios-surface-hover"
              >
                {option}
              </button>
            ))}
          </div>
        )}

        {/* Documentos de los que sale la respuesta: un clic abre el PDF. */}
        {sources.length > 0 && !isStreaming && (
          <SourceDocuments sources={sources} answer={text} />
        )}

        {/* Acciones: PDF y valoración. Botones sin fondo con iconos de trazo
            en gris y área táctil de 44 px. */}
        {(canDownload || canRate) && (
          <div className="-ml-2.5 mt-0.5 flex flex-wrap items-center">
            {/* Descarga en PDF: pensado para la ficha rellena, que se sube al
                programa de tarificación, pero sirve para cualquier respuesta. */}
            {canDownload && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                aria-label={downloading ? "Generando PDF" : "Descargar esta respuesta en PDF"}
                title="Descargar esta respuesta en PDF"
                className={ACTION}
              >
                <Icon name="download-simple" className={`h-5 w-5 ${downloading ? "animate-pulse" : ""}`} />
              </button>
            )}

            {canRate && (
              <>
                <button
                  type="button"
                  onClick={() => onFeedback!(message.id!, fb === 1 ? null : 1)}
                  aria-label="Respuesta útil"
                  aria-pressed={fb === 1}
                  title="Útil"
                  className={`${ACTION} ${fb === 1 ? "!text-ios-label" : ""}`}
                >
                  <Icon name="thumbs-up" className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onFeedback!(message.id!, fb === -1 ? null : -1)}
                  aria-label="Respuesta poco útil"
                  aria-pressed={fb === -1}
                  title="Poco útil"
                  className={`${ACTION} ${fb === -1 ? "!text-ios-label" : ""}`}
                >
                  <Icon name="thumbs-down" className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
