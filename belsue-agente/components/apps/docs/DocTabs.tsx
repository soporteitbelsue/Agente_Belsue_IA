import Link from "next/link";
import { APPS_PATH } from "@/lib/apps";

const TABS = [
  { id: "archivos", label: "Archivos", href: `${APPS_PATH}/documentacion` },
  { id: "seguimiento", label: "Seguimiento", href: `${APPS_PATH}/documentacion/seguimiento` },
] as const;

/** Apartados de Documentación interna. */
export default function DocTabs({ active }: { active: (typeof TABS)[number]["id"] }) {
  return (
    <nav aria-label="Apartados" className="flex gap-6 border-b border-gray-200">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === active ? "page" : undefined}
          className={`-mb-px border-b-2 px-1 py-2.5 text-sm font-medium transition ${
            t.id === active
              ? "border-ember text-belsue"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
