import { STATUSES, type WorkStatus } from "@/lib/workStatus";

/** Colores de cada estado. Aquí y no en lib/: Tailwind solo lee app/ y components/. */
export const STATUS_STYLE: Record<WorkStatus, { pill: string; bar: string }> = {
  en_marcha: { pill: "bg-green-100 text-green-800", bar: "bg-green-600" },
  esperando: { pill: "bg-amber-100 text-amber-800", bar: "bg-amber-300" },
  pausa: { pill: "bg-gray-100 text-gray-700", bar: "bg-gray-400" },
  terminado: { pill: "bg-belsue-50 text-belsue", bar: "bg-belsue" },
};

export default function StatusPill({ status }: { status: WorkStatus }) {
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status].pill}`}
    >
      {STATUSES.find((s) => s.id === status)!.label}
    </span>
  );
}
