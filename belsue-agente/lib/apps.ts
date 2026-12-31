/**
 * Apps de El Formador: herramientas sueltas, independientes del chat y del
 * agente de IA. Cada una es una pantalla bajo /chat/apps.
 *
 * Para añadir una app: una entrada aquí y su página en app/chat/apps/<id>/.
 * La pantalla de Apps la recoge sola.
 *
 * Seguro para el cliente: solo textos e iconos.
 */

import type { IconName } from "@/components/ui/Icon";

export interface AppInfo {
  id: string;
  title: string;
  description: string;
  href: string;
  /** Icono (Phosphor, duotono). */
  icon: IconName;
  /** Solo la ven los usuarios con rol admin (la página y su API lo comprueban también). */
  adminOnly?: boolean;
}

export const APPS_PATH = "/chat/apps";

export const APPS: readonly AppInfo[] = [
  {
    id: "transformar-documentos",
    title: "Transformar documentos",
    description:
      "PDF a JPG, fotos a PDF, unir y dividir PDF, quitar contraseñas, CSV a Excel. Sin subir nada a webs externas: todo se procesa en nuestro servidor y no se guarda.",
    href: `${APPS_PATH}/transformar-documentos`,
    icon: "arrows-left-right",
  },
  {
    id: "documentacion",
    title: "Documentación interna",
    description:
      "Carpetas con análisis, informes y artifacts (HTML), PDF e imágenes, y el seguimiento de los proyectos en marcha. El asistente no los ve.",
    href: `${APPS_PATH}/documentacion`,
    icon: "book-open-text",
    adminOnly: true,
  },
];

/** Las apps que puede ver alguien con este rol. */
export function appsFor(role: string | undefined): AppInfo[] {
  return APPS.filter((app) => !app.adminOnly || role === "admin");
}

/** Icono del botón "Apps" de las cabeceras. */
export const APPS_ICON: IconName = "squares-four";
