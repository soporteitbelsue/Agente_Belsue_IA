/**
 * Apps de El Formador: herramientas sueltas, independientes del chat y del
 * agente de IA. Cada una es una pantalla bajo /chat/apps.
 *
 * Para añadir una app: una entrada aquí y su página en app/chat/apps/<id>/.
 * La pantalla de Apps la recoge sola.
 *
 * Seguro para el cliente: solo textos e iconos.
 */

export interface AppInfo {
  id: string;
  title: string;
  description: string;
  href: string;
  /** Trazo de un icono Heroicons (24px, contorno). */
  icon: string;
}

export const APPS_PATH = "/chat/apps";

export const APPS: readonly AppInfo[] = [
  {
    id: "transformar-documentos",
    title: "Transformar documentos",
    description:
      "PDF a JPG, fotos a PDF, unir y dividir PDF, quitar contraseñas, CSV a Excel. Sin subir nada a webs externas: todo se procesa en nuestro servidor y no se guarda.",
    href: `${APPS_PATH}/transformar-documentos`,
    icon: "M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5",
  },
];

/** Icono del botón "Apps" de las cabeceras (cuadrícula con un "+"). */
export const APPS_ICON =
  "M13.5 16.875h3.375m0 0h3.375m-3.375 0V13.5m0 3.375v3.375M6 10.5h2.25a2.25 2.25 0 002.25-2.25V6a2.25 2.25 0 00-2.25-2.25H6A2.25 2.25 0 003.75 6v2.25A2.25 2.25 0 006 10.5zm0 9.75h2.25A2.25 2.25 0 0010.5 18v-2.25a2.25 2.25 0 00-2.25-2.25H6a2.25 2.25 0 00-2.25 2.25V18A2.25 2.25 0 006 20.25zm9.75-9.75H18a2.25 2.25 0 002.25-2.25V6A2.25 2.25 0 0018 3.75h-2.25A2.25 2.25 0 0013.5 6v2.25a2.25 2.25 0 002.25 2.25z";
