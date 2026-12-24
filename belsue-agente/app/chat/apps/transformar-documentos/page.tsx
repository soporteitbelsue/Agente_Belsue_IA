import Link from "next/link";
import DocumentConverter from "@/components/apps/DocumentConverter";
import Icon from "@/components/ui/Icon";
import { APPS_PATH } from "@/lib/apps";
import { conversionSummaries } from "@/lib/conversions";

export const metadata = { title: "Transformar documentos · El Formador" };

const GARANTIAS = [
  { icon: "cloud-slash", texto: "No sale a internet" },
  { icon: "trash", texto: "Se borra al terminar" },
  { icon: "shield-check", texto: "El asistente no lo ve" },
] as const;

/** App "Transformar documentos": conversor de archivos propio, sin IA. */
export default function TransformarDocumentosPage() {
  return (
    <div className="overflow-y-auto">
      <div className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <Link
              href={APPS_PATH}
              className="mb-1 inline-flex items-center gap-1 text-sm font-medium text-gray-500 transition hover:text-belsue"
            >
              <Icon name="arrow-left" className="h-4 w-4" /> Apps
            </Link>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Transformar documentos</h1>
          </div>
          <ul className="flex flex-wrap gap-2" aria-label="Privacidad">
            {GARANTIAS.map((g) => (
              <li
                key={g.texto}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-600"
              >
                <Icon name={g.icon} tone="excel" className="h-4 w-4" />
                {g.texto}
              </li>
            ))}
          </ul>
        </header>

        <DocumentConverter conversions={conversionSummaries()} />
      </div>
    </div>
  );
}
