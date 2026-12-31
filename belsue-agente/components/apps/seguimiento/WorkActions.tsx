"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ICON, Icono } from "@/components/apps/docs/icons";
import { CAMPO, Ventana, json, llamar } from "@/components/apps/docs/Ventana";
import { LIMITS, MAX_FILES, STATUSES, today, type WorkProject, type WorkStatus, type WorkUpdate } from "@/lib/workStatus";

/** Botones y formularios de Seguimiento. Solo se pintan para quien puede escribir. */

export const API = "/api/apps/seguimiento";
export const LISTA = "/chat/apps/documentacion/seguimiento";
const MAX_BYTES = 25 * 1024 * 1024;
const AREA = `${CAMPO} !h-auto py-2`;
const PRINCIPAL =
  "inline-flex h-11 items-center gap-2 rounded-lg bg-belsue px-4 text-sm font-medium text-white transition hover:bg-belsue-700";
const SECUNDARIO = "btn-secundario inline-flex h-11 items-center gap-2 px-4 text-sm transition hover:bg-gray-50";
const ICONO =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800";

function Campo({ titulo, opcional, children }: { titulo: string; opcional?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">
        {titulo}
        {opcional && <span className="font-normal text-gray-500"> (opcional)</span>}
      </span>
      {children}
    </label>
  );
}

/** Envía y, si va bien, cierra la ventana y recarga los datos de la página. */
function useEnvio(onClose: () => void) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function enviar(url: string, init: RequestInit, irA?: string) {
    setOcupado(true);
    setError(null);
    const fallo = await llamar(url, init);
    setOcupado(false);
    if (fallo) return setError(fallo);
    onClose();
    if (irA) router.push(irA);
    router.refresh();
  }
  return { ocupado, error, setError, enviar };
}

interface Estado {
  estado: WorkStatus;
  proximoPaso: string;
  esperando: string;
}

/** Cómo está el proyecto: común a la ficha y a cada avance. */
function CamposEstado({ valor, onChange }: { valor: Estado; onChange: (v: Estado) => void }) {
  return (
    <>
      <Campo titulo="Estado del proyecto">
        <select
          value={valor.estado}
          onChange={(e) => onChange({ ...valor, estado: e.target.value as WorkStatus })}
          className={CAMPO}
        >
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </Campo>
      {valor.estado === "esperando" && (
        <Campo titulo="Qué necesitas y de quién">
          <input
            value={valor.esperando}
            maxLength={LIMITS.waitingFor}
            onChange={(e) => onChange({ ...valor, esperando: e.target.value })}
            placeholder="Por ejemplo: visto bueno de dirección al presupuesto"
            className={CAMPO}
          />
        </Campo>
      )}
      <Campo titulo="Próximo paso" opcional>
        <input
          value={valor.proximoPaso}
          maxLength={LIMITS.nextStep}
          onChange={(e) => onChange({ ...valor, proximoPaso: e.target.value })}
          className={CAMPO}
        />
      </Campo>
    </>
  );
}

const estadoDe = (p?: WorkProject): Estado => ({
  estado: p?.status ?? "en_marcha",
  proximoPaso: p?.nextStep ?? "",
  esperando: p?.waitingFor ?? "",
});
const estadoCompleto = (e: Estado) => e.estado !== "esperando" || e.esperando.trim() !== "";

export function FormProyecto({ proyecto, onClose }: { proyecto?: WorkProject; onClose: () => void }) {
  const [nombre, setNombre] = useState(proyecto?.name ?? "");
  const [paraQue, setParaQue] = useState(proyecto?.purpose ?? "");
  const [estado, setEstado] = useState(estadoDe(proyecto));
  const { ocupado, error, enviar } = useEnvio(onClose);
  return (
    <Ventana
      titulo={proyecto ? "Editar proyecto" : "Nuevo proyecto"}
      boton={proyecto ? "Guardar" : "Crear proyecto"}
      ocupado={ocupado}
      error={error}
      puedeEnviar={nombre.trim() !== "" && estadoCompleto(estado)}
      onClose={onClose}
      onSubmit={() =>
        void enviar(
          proyecto ? `${API}/${proyecto.id}` : API,
          json(proyecto ? "PATCH" : "POST", { nombre, paraQue, ...estado }),
        )
      }
    >
      <Campo titulo="Nombre">
        <input
          autoFocus
          value={nombre}
          maxLength={LIMITS.name}
          onChange={(e) => setNombre(e.target.value)}
          className={CAMPO}
        />
      </Campo>
      <Campo titulo="Para qué sirve" opcional>
        <textarea
          rows={3}
          value={paraQue}
          maxLength={LIMITS.purpose}
          onChange={(e) => setParaQue(e.target.value)}
          className={AREA}
        />
      </Campo>
      <CamposEstado valor={estado} onChange={setEstado} />
    </Ventana>
  );
}

function FormAvance({
  proyecto,
  avance,
  onClose,
}: {
  proyecto: WorkProject;
  avance?: WorkUpdate;
  onClose: () => void;
}) {
  const [texto, setTexto] = useState(avance?.body ?? "");
  const [fecha, setFecha] = useState(avance?.date ?? today());
  const [enlace, setEnlace] = useState(avance?.link ?? "");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [estado, setEstado] = useState(estadoDe(proyecto));
  const { ocupado, error, setError, enviar } = useEnvio(onClose);

  function guardar() {
    if (avance) {
      return void enviar(`${API}/avances/${avance.id}`, json("PATCH", { texto, fecha, enlace }));
    }
    if (archivos.length > MAX_FILES) return setError(`Como mucho ${MAX_FILES} adjuntos por avance.`);
    if (archivos.reduce((s, f) => s + f.size, 0) > MAX_BYTES) {
      return setError("Los adjuntos pesan más de 25 MB en total.");
    }
    const form = new FormData();
    for (const [k, v] of Object.entries({ texto, fecha, enlace, ...estado })) form.append(k, v);
    for (const f of archivos) form.append("archivo", f);
    void enviar(`${API}/${proyecto.id}/avances`, { method: "POST", body: form });
  }

  return (
    <Ventana
      titulo={avance ? "Editar avance" : "Apuntar avance"}
      boton="Guardar"
      ocupado={ocupado}
      error={error}
      puedeEnviar={texto.trim() !== "" && fecha !== "" && (avance !== undefined || estadoCompleto(estado))}
      onClose={onClose}
      onSubmit={guardar}
    >
      <Campo titulo="Qué has avanzado">
        <textarea
          autoFocus
          rows={4}
          value={texto}
          maxLength={LIMITS.body}
          onChange={(e) => setTexto(e.target.value)}
          className={AREA}
        />
      </Campo>
      <Campo titulo="Fecha">
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={CAMPO} />
      </Campo>
      <Campo titulo="Enlace" opcional>
        <input
          type="url"
          value={enlace}
          maxLength={LIMITS.link}
          onChange={(e) => setEnlace(e.target.value)}
          placeholder="https://"
          className={CAMPO}
        />
      </Campo>
      {!avance && (
        <>
          <Campo titulo="Adjuntos" opcional>
            <input
              type="file"
              multiple
              accept=".html,.htm,.pdf,.png,.jpg,.jpeg,.webp,.gif"
              onChange={(e) => setArchivos(Array.from(e.target.files ?? []))}
              className="block w-full text-sm text-gray-600"
            />
            <span className="mt-1 block text-xs text-gray-500">
              PDF, imágenes o HTML. Hasta {MAX_FILES} archivos y 25 MB en total.
            </span>
          </Campo>
          <CamposEstado valor={estado} onChange={setEstado} />
        </>
      )}
    </Ventana>
  );
}

function Borrar({
  titulo,
  texto,
  url,
  irA,
  onClose,
}: {
  titulo: string;
  texto: string;
  url: string;
  irA?: string;
  onClose: () => void;
}) {
  const { ocupado, error, enviar } = useEnvio(onClose);
  return (
    <Ventana
      titulo={titulo}
      boton="Borrar"
      peligro
      ocupado={ocupado}
      error={error}
      onClose={onClose}
      onSubmit={() => void enviar(url, { method: "DELETE" }, irA)}
    >
      <p className="text-sm text-gray-600">{texto}</p>
    </Ventana>
  );
}

export function NuevoProyecto() {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={PRINCIPAL}>
        <Icono name="plus" />
        Nuevo proyecto
      </button>
      {abierto && <FormProyecto onClose={() => setAbierto(false)} />}
    </>
  );
}

export function AccionesProyecto({ proyecto }: { proyecto: WorkProject }) {
  const [abierto, setAbierto] = useState<"avance" | "editar" | "borrar" | null>(null);
  const cerrar = () => setAbierto(null);
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => setAbierto("avance")} className={PRINCIPAL}>
        <Icono name="plus" />
        Apuntar avance
      </button>
      <button type="button" onClick={() => setAbierto("editar")} className={SECUNDARIO}>
        <Icono name={ICON.renombrar} />
        Editar
      </button>
      <button
        type="button"
        onClick={() => setAbierto("borrar")}
        aria-label="Borrar proyecto"
        title="Borrar proyecto"
        className={`${ICONO} hover:!bg-red-50`}
      >
        <Icono name={ICON.borrar} tone="peligro" />
      </button>
      {abierto === "avance" && <FormAvance proyecto={proyecto} onClose={cerrar} />}
      {abierto === "editar" && <FormProyecto proyecto={proyecto} onClose={cerrar} />}
      {abierto === "borrar" && (
        <Borrar
          titulo={`¿Borrar «${proyecto.name}»?`}
          texto="Se borrarán también todos sus avances y adjuntos. No se puede deshacer."
          url={`${API}/${proyecto.id}`}
          irA={LISTA}
          onClose={cerrar}
        />
      )}
    </div>
  );
}

export function AccionesAvance({ proyecto, avance }: { proyecto: WorkProject; avance: WorkUpdate }) {
  const [abierto, setAbierto] = useState<"editar" | "borrar" | null>(null);
  const cerrar = () => setAbierto(null);
  return (
    <div className="flex shrink-0">
      <button
        type="button"
        onClick={() => setAbierto("editar")}
        aria-label="Editar avance"
        title="Editar avance"
        className={ICONO}
      >
        <Icono name={ICON.renombrar} />
      </button>
      <button
        type="button"
        onClick={() => setAbierto("borrar")}
        aria-label="Borrar avance"
        title="Borrar avance"
        className={`${ICONO} hover:!bg-red-50`}
      >
        <Icono name={ICON.borrar} tone="peligro" />
      </button>
      {abierto === "editar" && <FormAvance proyecto={proyecto} avance={avance} onClose={cerrar} />}
      {abierto === "borrar" && (
        <Borrar
          titulo="¿Borrar este avance?"
          texto="Se borrarán también sus adjuntos. No se puede deshacer."
          url={`${API}/avances/${avance.id}`}
          onClose={cerrar}
        />
      )}
    </div>
  );
}
