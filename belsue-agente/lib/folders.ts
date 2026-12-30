/**
 * Carpetas de Conocimiento. Viven en la tabla `knowledge_folders` (migración
 * 024) y se administran desde /admin/carpetas; al subir algo solo se elige una.
 *
 * En cada documento se graba el NOMBRE de la carpeta, en `documents.company`,
 * que es lo que leen el agente y la búsqueda.
 *
 * Este módulo es seguro para el cliente: no importa Supabase ni secretos.
 */

import type { AgentScope } from "@/lib/scopes";

export interface KnowledgeFolder {
  id: string;
  scope: AgentScope;
  name: string;
}

export type FoldersByScope = Record<AgentScope, KnowledgeFolder[]>;

export const EMPTY_FOLDERS: FoldersByScope = { seguros: [], procedimientos: [] };

export const MAX_FOLDER_NAME = 80;

/**
 * Nombre comparable: "AXA", "axa " y "Áxa" son la misma carpeta. Debe coincidir
 * con knowledge_folder_key() de la migración 024.
 */
export function folderKey(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function findFolder(
  folders: KnowledgeFolder[],
  name: string | null | undefined,
): KnowledgeFolder | undefined {
  const key = folderKey(name);
  return key ? folders.find((f) => folderKey(f.name) === key) : undefined;
}
