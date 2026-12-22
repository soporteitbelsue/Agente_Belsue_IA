import Link from "next/link";
import DocumentConverter from "@/components/apps/DocumentConverter";
import { APPS_PATH } from "@/lib/apps";
import { conversionSummaries } from "@/lib/conversions";

export const metadata = { title: "Transformar documentos · El Formador" };

/** App "Transformar documentos": conversor de archivos propio, sin IA. */
export default function TransformarDocumentosPage() {
  return (
    <div className="overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6">
        <div>
          <Link
            href={APPS_PATH}
            className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← Apps
          </Link>
          <h1 className="text-2xl font-bold text-gray-800">Transformar documentos</h1>
          <p className="text-sm text-gray-500">
            El archivo se convierte en nuestro servidor y se borra en cuanto
            termina. No se guarda, no sale a internet y el asistente no lo ve.
          </p>
        </div>

        <DocumentConverter conversions={conversionSummaries()} />
      </div>
    </div>
  );
}
