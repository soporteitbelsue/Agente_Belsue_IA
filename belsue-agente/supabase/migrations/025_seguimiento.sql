-- ============================================================
--  Migración: "Seguimiento" (dentro de Documentación interna)
--
--  Proyectos en curso y sus avances con fecha, para que dirección
--  vea cómo va el trabajo. Lo lee cualquier administrador; quién
--  escribe lo decide la aplicación (lib/workLog.ts).
--
--  Los adjuntos van al bucket "documentos", bajo seguimiento/.
--  El agente de IA no ve nada de esto.
--
--  Se puede volver a ejecutar sin duplicar nada.
-- ============================================================

CREATE TABLE IF NOT EXISTS work_projects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  purpose      text NOT NULL DEFAULT '' CHECK (char_length(purpose) <= 500),
  status       text NOT NULL DEFAULT 'en_marcha'
               CHECK (status IN ('en_marcha', 'esperando', 'pausa', 'terminado')),
  next_step    text NOT NULL DEFAULT '' CHECK (char_length(next_step) <= 300),
  -- Qué hace falta y de quién. Solo (y siempre) si está esperando respuesta.
  waiting_for  text NOT NULL DEFAULT '' CHECK (char_length(waiting_for) <= 300),
  created_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'esperando') = (btrim(waiting_for) <> ''))
);

CREATE TABLE IF NOT EXISTS work_updates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL REFERENCES work_projects (id) ON DELETE CASCADE,
  update_date  date NOT NULL,
  body         text NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 2000),
  link         text CHECK (link ~* '^https?://' AND char_length(link) <= 1000),
  created_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_updates_project_idx
  ON work_updates (project_id, update_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS work_update_files (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  update_id     uuid NOT NULL REFERENCES work_updates (id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 160),
  kind          text NOT NULL CHECK (kind IN ('html', 'pdf', 'imagen')),
  mime_type     text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0),
  storage_path  text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_update_files_update_idx ON work_update_files (update_id);

-- ------------------------------------------------------------
--  Apuntar un avance: el texto, sus adjuntos y cómo queda el
--  proyecto. Todo o nada.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION work_add_update(
  p_project    uuid,
  p_date       date,
  p_body       text,
  p_link       text,
  p_files      jsonb,
  p_status     text,
  p_next_step  text,
  p_waiting    text,
  p_user       uuid
)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE work_projects
     SET status = p_status, next_step = p_next_step,
         waiting_for = p_waiting, updated_at = now()
   WHERE id = p_project;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROYECTO_NO_EXISTE';
  END IF;

  INSERT INTO work_updates (project_id, update_date, body, link, created_by)
  VALUES (p_project, p_date, p_body, p_link, p_user)
  RETURNING id INTO v_id;

  INSERT INTO work_update_files (update_id, name, kind, mime_type, size_bytes, storage_path)
  SELECT v_id, f.name, f.kind, f.mime_type, f.size_bytes, f.storage_path
    FROM jsonb_to_recordset(p_files)
      AS f(name text, kind text, mime_type text, size_bytes bigint, storage_path text);

  RETURN v_id;
END;
$$;

-- ------------------------------------------------------------
--  Seguridad (mismo criterio que 023): RLS sin políticas, la
--  clave anónima no puede leer nada por la API REST pública.
-- ------------------------------------------------------------
ALTER TABLE work_projects     ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_updates      ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_update_files ENABLE ROW LEVEL SECURITY;

GRANT ALL ON work_projects, work_updates, work_update_files
  TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION
  work_add_update(uuid, date, text, text, jsonb, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  work_add_update(uuid, date, text, text, jsonb, text, text, text, uuid)
  TO service_role;

-- Que la API REST vea las tablas nuevas sin reiniciar.
NOTIFY pgrst, 'reload schema';
