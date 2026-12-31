import { STATUSES, type WorkStatus } from "@/lib/workStatus";

export default function StatusPill({ status }: { status: WorkStatus }) {
  const s = STATUSES.find((x) => x.id === status)!;
  return (
    <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${s.pill}`}>
      {s.label}
    </span>
  );
}
