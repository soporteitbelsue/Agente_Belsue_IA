import { supabaseServer } from "@/lib/supabase";
import { isAgentScope, type AgentScope } from "@/lib/scopes";
import {
  findFolder,
  folderKey,
  type FoldersByScope,
  type KnowledgeFolder,
} from "@/lib/folders";

export const FOLDER_FIELDS = "id, scope, name";

/** Todas las carpetas, por portal y en orden alfabético. */
export async function loadFolders(): Promise<FoldersByScope> {
  const { data, error } = await supabaseServer()
    .from("knowledge_folders")
    .select(FOLDER_FIELDS);
  if (error) throw new Error(error.message);

  const byScope: FoldersByScope = { seguros: [], procedimientos: [] };
  for (const row of (data ?? []) as KnowledgeFolder[]) {
    if (isAgentScope(row.scope)) byScope[row.scope].push(row);
  }
  for (const list of Object.values(byScope)) {
    list.sort((a, b) => a.name.localeCompare(b.name, "es"));
  }
  return byScope;
}

/**
 * Comprueba la carpeta que llega en una petición y devuelve su nombre tal y
 * como está en la lista. El desplegable ya solo ofrece carpetas válidas; esto
 * impide que se cuele otra por una pestaña antigua o un script.
 *
 * - Sin carpeta → null (las lecciones de cursos no llevan).
 * - `current`: la que ya tenía el documento. Se respeta aunque no esté en la
 *   lista, para poder corregir otro dato sin que falle el guardado.
 */
export async function resolveFolder(
  name: string | null | undefined,
  scope: AgentScope,
  current?: string | null,
): Promise<{ name: string | null } | { error: string }> {
  if (!folderKey(name)) return { name: null };

  let folders: FoldersByScope;
  try {
    folders = await loadFolders();
  } catch (err) {
    console.error("[carpetas] Error al comprobar la carpeta:", err);
    return { error: "No se han podido comprobar las carpetas. Inténtalo de nuevo." };
  }

  const folder = findFolder(folders[scope], name);
  if (folder) return { name: folder.name };
  if (current && folderKey(current) === folderKey(name)) return { name: current };
  return {
    error: `La carpeta "${name}" no existe. Elige una de la lista o pide a administración que la cree.`,
  };
}
