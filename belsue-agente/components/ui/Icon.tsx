import { PHOSPHOR, type IconName } from "./phosphorIcons";

export type { IconName };

/**
 * Color del icono. "current" toma el color del texto (text-belsue,
 * text-gray-500…) para el trazo y una versión suave para el relleno; los
 * demás son los colores por tipo del panel:
 * carpetas en dorado, HTML verde azulado, PDF naranja, imágenes verde y
 * borrar en rojo.
 */
export type IconTone = "current" | "carpeta" | "html" | "pdf" | "imagen" | "peligro";

const TONES: Record<IconTone, { fg: string; bg: string; opacity: number }> = {
  current: { fg: "currentColor", bg: "currentColor", opacity: 0.22 },
  carpeta: { fg: "#9a7424", bg: "#b8913a", opacity: 0.45 },
  html: { fg: "#0f766e", bg: "#0f766e", opacity: 0.22 },
  pdf: { fg: "#c2410c", bg: "#c2410c", opacity: 0.22 },
  imagen: { fg: "#15803d", bg: "#15803d", opacity: 0.22 },
  peligro: { fg: "#b91c1c", bg: "#b91c1c", opacity: 0.2 },
};

/** Fondo de la ficha que acompaña a un icono de color (listas de archivos). */
export const TONE_TILE: Record<IconTone, string> = {
  current: "bg-belsue-50 text-belsue",
  carpeta: "bg-[#fbf6ea]",
  html: "bg-[#e6f4f2]",
  pdf: "bg-[#fdeee6]",
  imagen: "bg-[#e8f5ec]",
  peligro: "bg-red-50",
};

/**
 * Icono duotono (Phosphor): un trazo y un relleno suave detrás.
 * Decorativo por defecto; con `label` se anuncia a los lectores de pantalla.
 */
export default function Icon({
  name,
  tone = "current",
  className = "h-5 w-5",
  label,
}: {
  name: IconName;
  tone?: IconTone;
  className?: string;
  label?: string;
}) {
  const [bg, fg] = PHOSPHOR[name];
  const t = TONES[tone];
  return (
    <svg
      className={className}
      viewBox="0 0 256 256"
      focusable="false"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {bg && <path d={bg} fill={t.bg} fillOpacity={t.opacity} />}
      <path d={fg} fill={t.fg} />
    </svg>
  );
}
