-- ============================================================
--  Migración: app "Documentación interna" (solo administración)
--
--  Carpetas que crean los propios usuarios y archivos dentro
--  (HTML como los artifacts, PDF e imágenes). Los archivos van
--  al bucket "documentos" de Storage, bajo documentacion-interna/,
--  con un nombre aleatorio: el nombre visible solo está aquí.
--
--  Nada de esto entra en la base de conocimiento: el agente de IA
--  no lo ve.
--
--  Se puede volver a ejecutar sin duplicar nada.
-- ============================================================

-- ------------------------------------------------------------
--  Carpetas (árbol: parent_id NULL = en la raíz)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS internal_doc_folders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid REFERENCES internal_doc_folders (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id IS DISTINCT FROM id)
);

-- Sin dos carpetas con el mismo nombre en el mismo sitio (da igual
-- mayúsculas o espacios). La raíz cuenta como un sitio más.
CREATE UNIQUE INDEX IF NOT EXISTS internal_doc_folders_name_uq
  ON internal_doc_folders (
    coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(name))
  );

-- ------------------------------------------------------------
--  Archivos (folder_id NULL = en la raíz)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS internal_doc_files (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id     uuid REFERENCES internal_doc_folders (id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 160),
  kind          text NOT NULL CHECK (kind IN ('html', 'pdf', 'imagen')),
  mime_type     text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0),
  storage_path  text NOT NULL UNIQUE,
  created_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS internal_doc_files_name_uq
  ON internal_doc_files (
    coalesce(folder_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(name))
  );

-- ------------------------------------------------------------
--  Borrar una carpeta con todo lo que contiene.
--  Devuelve las rutas de Storage de los archivos borrados, para
--  que la aplicación los quite también de allí.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION internal_doc_delete_folder(p_id uuid)
RETURNS text[]
LANGUAGE plpgsql
AS $$
DECLARE
  v_paths text[];
BEGIN
  WITH RECURSIVE arbol AS (
    SELECT id FROM internal_doc_folders WHERE id = p_id
    UNION ALL
    SELECT f.id FROM internal_doc_folders f JOIN arbol a ON f.parent_id = a.id
  )
  SELECT coalesce(array_agg(storage_path), '{}')
    INTO v_paths
    FROM internal_doc_files
   WHERE folder_id IN (SELECT id FROM arbol);

  DELETE FROM internal_doc_folders WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CARPETA_NO_EXISTE';
  END IF;

  RETURN v_paths;
END;
$$;

-- ------------------------------------------------------------
--  Mover una carpeta (p_parent NULL = a la raíz). No se puede
--  meter una carpeta dentro de sí misma ni de una de sus hijas.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION internal_doc_move_folder(p_id uuid, p_parent uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_parent IS NOT NULL THEN
    IF EXISTS (
      WITH RECURSIVE arbol AS (
        SELECT id FROM internal_doc_folders WHERE id = p_id
        UNION ALL
        SELECT f.id FROM internal_doc_folders f JOIN arbol a ON f.parent_id = a.id
      )
      SELECT 1 FROM arbol WHERE id = p_parent
    ) THEN
      RAISE EXCEPTION 'CARPETA_DENTRO_DE_SI_MISMA';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM internal_doc_folders WHERE id = p_parent) THEN
      RAISE EXCEPTION 'CARPETA_NO_EXISTE';
    END IF;
  END IF;

  UPDATE internal_doc_folders
     SET parent_id = p_parent, updated_at = now()
   WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CARPETA_NO_EXISTE';
  END IF;
END;
$$;

-- ------------------------------------------------------------
--  Seguridad (mismo criterio que 018)
--
--  La aplicación entra con la clave de servicio, que se salta RLS.
--  Sin políticas, RLS deniega todo lo demás: la API REST de
--  Supabase está publicada en el dominio y estas tablas no deben
--  poder leerse con la clave anónima.
-- ------------------------------------------------------------
ALTER TABLE internal_doc_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_doc_files   ENABLE ROW LEVEL SECURITY;

GRANT ALL ON internal_doc_folders, internal_doc_files
  TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION
  internal_doc_delete_folder(uuid),
  internal_doc_move_folder(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  internal_doc_delete_folder(uuid),
  internal_doc_move_folder(uuid, uuid)
  TO service_role;
