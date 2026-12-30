-- ============================================================
--  Migración: carpetas de Conocimiento predeterminadas
--
--  Hasta ahora la carpeta de un documento era lo que cada uno
--  escribía a mano en "Compañía" (o "Área"), así que "AXA",
--  "Axa " y "AXA Seguros" acababan en tres carpetas. A partir de
--  aquí se elige de una lista que se gestiona en Administración →
--  Carpetas.
--
--  `documents.company` sigue guardando el NOMBRE de la carpeta: es
--  lo que lee el agente y lo que usa la búsqueda. Esta tabla dice
--  qué carpetas hay. Sin clave foránea: los contactos y las
--  lecciones de cursos también viven en `documents` y no van en
--  carpetas.
--
--  Se puede ejecutar más de una vez.
-- ============================================================

-- Nombre comparable: sin mayúsculas, tildes ni espacios de más. Debe
-- coincidir con folderKey() de lib/folders.ts.
CREATE OR REPLACE FUNCTION knowledge_folder_key(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT lower(btrim(regexp_replace(
    translate(coalesce(p_name, ''),
      'ÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÑÇáéíóúàèìòùäëïöüâêîôûñç',
      'AEIOUAEIOUAEIOUAEIOUNCaeiouaeiouaeiouaeiounc'),
    '\s+', ' ', 'g')));
$$;

CREATE TABLE IF NOT EXISTS knowledge_folders (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope      text NOT NULL CHECK (scope IN ('seguros', 'procedimientos')),
  name       text NOT NULL CHECK (btrim(name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS knowledge_folders_name_uq
  ON knowledge_folders (scope, knowledge_folder_key(name));

-- ------------------------------------------------------------
--  Semilla: las carpetas que ya se ven hoy, más "General".
--  De cada grupo de variantes se queda la escritura más usada.
--  Los contactos se excluyen siempre: su `company` la gobierna la
--  agenda (lib/contacts.ts) y no se puede tocar desde aquí.
-- ------------------------------------------------------------
INSERT INTO knowledge_folders (scope, name)
SELECT DISTINCT ON (scope, knowledge_folder_key(nombre)) scope, nombre
  FROM (
    SELECT scope,
           btrim(regexp_replace(company, '\s+', ' ', 'g')) AS nombre,
           count(*) AS total
      FROM documents
     WHERE category IS DISTINCT FROM 'contactos'
       AND knowledge_folder_key(company) <> ''
     GROUP BY 1, 2
  ) v
 ORDER BY scope, knowledge_folder_key(nombre), total DESC, nombre
ON CONFLICT DO NOTHING;

INSERT INTO knowledge_folders (scope, name)
VALUES ('seguros', 'General'), ('procedimientos', 'General')
ON CONFLICT DO NOTHING;

-- Todos los documentos de una carpeta, con el nombre escrito igual.
UPDATE documents d
   SET company = f.name
  FROM knowledge_folders f
 WHERE f.scope = d.scope
   AND knowledge_folder_key(f.name) = knowledge_folder_key(d.company)
   AND d.category IS DISTINCT FROM 'contactos'
   AND d.company IS DISTINCT FROM f.name;

-- ------------------------------------------------------------
--  Cuánto hay en cada carpeta (lo mira el panel antes de borrar)
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW knowledge_folder_usage AS
SELECT f.id AS folder_id, count(d.id)::int AS total
  FROM knowledge_folders f
  LEFT JOIN documents d
    ON d.scope = f.scope
   AND knowledge_folder_key(d.company) = knowledge_folder_key(f.name)
   AND d.category IS DISTINCT FROM 'contactos'
 GROUP BY f.id;

-- ------------------------------------------------------------
--  Pasa el contenido de un nombre de carpeta a otro. Corrige también
--  la cabecera "Compañía: X" del primer fragmento indexado, que es
--  texto que lee el agente.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION knowledge_folder_move_docs(
  p_scope text, p_from text, p_to text
) RETURNS int
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total int;
BEGIN
  UPDATE document_chunks c
     SET content = overlay(
           c.content
           PLACING 'Compañía: ' || p_to
           FROM position('Compañía: ' || d.company IN c.content)
           FOR char_length('Compañía: ' || d.company))
    FROM documents d
   WHERE d.id = c.document_id
     AND c.chunk_index = 0
     AND d.scope = p_scope
     AND knowledge_folder_key(d.company) = knowledge_folder_key(p_from)
     AND d.category IS DISTINCT FROM 'contactos'
     AND position('Compañía: ' || d.company IN c.content) > 0;

  UPDATE documents
     SET company = p_to
   WHERE scope = p_scope
     AND knowledge_folder_key(company) = knowledge_folder_key(p_from)
     AND category IS DISTINCT FROM 'contactos';
  GET DIAGNOSTICS v_total = ROW_COUNT;
  RETURN v_total;
END;
$$;

-- Cambia el nombre y se lleva detrás todo su contenido.
CREATE OR REPLACE FUNCTION knowledge_folder_rename(p_id uuid, p_name text)
RETURNS int
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_folder knowledge_folders%ROWTYPE;
BEGIN
  SELECT * INTO v_folder FROM knowledge_folders WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esa carpeta ya no existe.';
  END IF;
  -- Si el nombre ya lo tiene otra, salta el índice único y no cambia nada.
  UPDATE knowledge_folders SET name = p_name WHERE id = p_id;
  RETURN knowledge_folder_move_docs(v_folder.scope, v_folder.name, p_name);
END;
$$;

-- Borra una carpeta. Si tiene contenido hay que decir a cuál se pasa:
-- borrar una carpeta nunca borra documentos.
CREATE OR REPLACE FUNCTION knowledge_folder_delete(
  p_id uuid, p_target uuid DEFAULT NULL
) RETURNS int
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_folder knowledge_folders%ROWTYPE;
  v_target knowledge_folders%ROWTYPE;
  v_total  int := 0;
BEGIN
  SELECT * INTO v_folder FROM knowledge_folders WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esa carpeta ya no existe.';
  END IF;

  IF p_target IS NOT NULL THEN
    SELECT * INTO v_target FROM knowledge_folders WHERE id = p_target FOR UPDATE;
    IF NOT FOUND OR v_target.id = v_folder.id OR v_target.scope <> v_folder.scope THEN
      RAISE EXCEPTION 'La carpeta de destino no es válida.';
    END IF;
    v_total := knowledge_folder_move_docs(v_folder.scope, v_folder.name, v_target.name);
  ELSIF EXISTS (
    SELECT 1 FROM documents
     WHERE scope = v_folder.scope
       AND knowledge_folder_key(company) = knowledge_folder_key(v_folder.name)
       AND category IS DISTINCT FROM 'contactos'
  ) THEN
    RAISE EXCEPTION 'La carpeta tiene contenido: elige a qué carpeta se pasa.';
  END IF;

  DELETE FROM knowledge_folders WHERE id = p_id;
  RETURN v_total;
END;
$$;

-- ------------------------------------------------------------
--  Permisos: solo entra la aplicación con la clave de servicio
--  (mismo criterio que las migraciones 014 y 021).
-- ------------------------------------------------------------
ALTER TABLE knowledge_folders ENABLE ROW LEVEL SECURITY;
GRANT ALL ON knowledge_folders TO anon, authenticated, service_role;

ALTER VIEW knowledge_folder_usage SET (security_invoker = on);
REVOKE ALL ON knowledge_folder_usage FROM anon, authenticated;
GRANT SELECT ON knowledge_folder_usage TO service_role;

REVOKE EXECUTE ON FUNCTION
  knowledge_folder_move_docs(text, text, text),
  knowledge_folder_rename(uuid, text),
  knowledge_folder_delete(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  knowledge_folder_key(text),
  knowledge_folder_move_docs(text, text, text),
  knowledge_folder_rename(uuid, text),
  knowledge_folder_delete(uuid, uuid)
  TO service_role;

-- Que la API vea la tabla y las funciones sin reiniciar nada.
NOTIFY pgrst, 'reload schema';
