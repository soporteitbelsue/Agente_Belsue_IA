import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { ICON, Icono, KIND_LABEL, folderHref, formatDate, formatSize } from "@/components/apps/docs/icons";
import { APPS_PATH } from "@/lib/apps";
import { authOptions } from "@/lib/authOptions";
import { FILE_COLUMNS, isUuid, toFile } from "@/lib/internalDocs";
import { supabaseServer } from "@/lib/supabase";

export const metadata = { title: "Documentación interna · El Formador" };

/**
 * Permisos del marco donde se ve un HTML subido. Sin allow-same-origin: el
 * documento queda en un origen aparte y su JavaScript no puede tocar la
 * sesión ni la aplicación. (La API lo sirve además con la cabecera CSP
 * sandbox, por si se abre directamente.)
 */
const HTML_SANDBOX =
  "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads";

/** Visor de un archivo de Documentación interna, a toda la altura disponible. */
export default async function VerDocumentoPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "admin") redirect(APPS_PATH);
  if (!isUuid(params.id)) notFound();

  const supabase = supabaseServer();
  const { data: row } = await supabase
    .from("internal_doc_files")
    .select(FILE_COLUMNS)
    .eq("id", params.id)
    .maybeSingle();
  if (!row) notFound();
  const file = toFile(row);

  let folderName = "Inicio";
  if (file.folderId) {
    const { data: folder } = await supabase
      .from("internal_doc_folders")
      .select("name")
      .eq("id", file.folderId)
      .maybeSingle();
    if (folder) folderName = folder.name;
  }

  const src = `/api/apps/documentacion/archivos/${file.id}`;
  const detalle = [KIND_LABEL[file.kind], formatSize(file.sizeBytes), file.createdBy, formatDate(file.createdAt)]
    .filter(Boolean)
    .join(" · ");
  const boton =
    "inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <Link
            href={folderHref(file.folderId)}
            className="inline-flex items-center gap-1 text-sm font-medium text-belsue hover:underline"
          >
            ← {folderName}
          </Link>
          <h1 className="text-lg font-semibold text-gray-800 [overflow-wrap:anywhere]">{file.name}</h1>
          <p className="text-xs text-gray-500">{detalle}</p>
        </div>
        <div className="flex gap-2">
          <a href={src} target="_blank" rel="noopener noreferrer" className={boton}>
            <Icono name={ICON.nuevaPestana} className="h-4 w-4" />
            <span className="max-sm:sr-only">Abrir en otra pestaña</span>
          </a>
          <a href={`${src}?descargar=1`} className={boton}>
            <Icono name={ICON.descargar} className="h-4 w-4" />
            <span className="max-sm:sr-only">Descargar</span>
          </a>
        </div>
      </div>

      <div className="min-h-0 flex-1 bg-gray-50">
        {file.kind === "imagen" ? (
          <div className="flex h-full items-center justify-center overflow-auto p-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por nuestra API */}
            <img src={src} alt={file.name} className="max-h-full max-w-full rounded-lg object-contain shadow-sm" />
          </div>
        ) : (
          <iframe
            src={src}
            title={file.name}
            className="h-full w-full border-0 bg-white"
            referrerPolicy="no-referrer"
            // El visor de PDF del navegador no funciona dentro de un sandbox;
            // un PDF no ejecuta código de la página, así que no hace falta.
            sandbox={file.kind === "html" ? HTML_SANDBOX : undefined}
          />
        )}
      </div>
    </div>
  );
}
