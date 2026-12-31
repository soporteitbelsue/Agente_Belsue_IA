/** Seguimiento: tipos, estados y límites. Seguro para el cliente. */
import type { DocKind } from "@/lib/internalDocs";

export type WorkStatus = "en_marcha" | "esperando" | "pausa" | "terminado";

/** En el orden de las columnas del tablero. */
export const STATUSES: readonly { id: WorkStatus; label: string; group: string }[] = [
  { id: "en_marcha", label: "En marcha", group: "En marcha" },
  { id: "terminado", label: "Terminado", group: "Terminados" },
  { id: "esperando", label: "Esperando respuesta", group: "Esperando respuesta" },
  { id: "pausa", label: "En pausa", group: "En pausa" },
];

export const LIMITS = { name: 120, purpose: 500, nextStep: 300, waitingFor: 300, body: 2000, link: 1000 } as const;
export const MAX_FILES = 5;

export interface WorkFile {
  id: string;
  name: string;
  kind: DocKind;
  sizeBytes: number;
}

export interface WorkUpdate {
  id: string;
  /** AAAA-MM-DD */
  date: string;
  body: string;
  link: string | null;
  files: WorkFile[];
}

export interface WorkProject {
  id: string;
  name: string;
  purpose: string;
  status: WorkStatus;
  nextStep: string;
  waitingFor: string;
}

/** Un proyecto con el texto de sus avances (el más reciente, primero), para el tablero y su buscador. */
export type ProjectSummary = WorkProject & { updates: { date: string; body: string }[] };

/** "2026-12-31" → "31 dic 2026", sin que la zona horaria cambie el día. */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Hoy en España, como AAAA-MM-DD (el servidor va en UTC). */
export function today(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
}
