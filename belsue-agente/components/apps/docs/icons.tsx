import Icon, { TONE_TILE, type IconName, type IconTone } from "@/components/ui/Icon";

/** Iconos de la app Documentación interna (Phosphor duotono). */
export const ICON = {
  carpeta: "folder",
  carpetaNueva: "folder-plus",
  html: "file-html",
  pdf: "file-pdf",
  imagen: "file-image",
  renombrar: "pencil-simple",
  mover: "arrow-square-right",
  descargar: "download-simple",
  subir: "upload-simple",
  borrar: "trash",
  nuevaPestana: "arrow-square-out",
} as const satisfies Record<string, IconName>;

/** Color de cada tipo de archivo: el icono y el fondo de su ficha. */
export const KIND_TONE = { html: "html", pdf: "pdf", imagen: "imagen" } as const satisfies Record<string, IconTone>;

export { TONE_TILE };

export function Icono({
  name,
  tone,
  className = "h-5 w-5",
}: {
  name: IconName;
  tone?: IconTone;
  className?: string;
}) {
  return <Icon name={name} tone={tone} className={className} />;
}

export const KIND_LABEL = { html: "HTML", pdf: "PDF", imagen: "Imagen" } as const;

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

/** Dirección de una carpeta dentro de la app (null = la raíz). */
export function folderHref(id: string | null): string {
  return id ? `/chat/apps/documentacion?carpeta=${id}` : "/chat/apps/documentacion";
}
