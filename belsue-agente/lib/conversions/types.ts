/**
 * Contrato común de las conversiones de "Transformar documentos".
 *
 * Cada conversión vive en su propio archivo de esta carpeta y se da de alta en
 * `index.ts`. Todo ocurre en este servidor con librerías locales: ninguna
 * conversión puede llamar a servicios externos ni al agente de IA.
 */

/** Una opción que el usuario elige antes de convertir (p. ej. qué páginas). */
export interface ConversionOption {
  /** Nombre del campo; llega al servidor como `opcion:<name>`. */
  name: string;
  label: string;
  /**
   * "paginas": la pantalla enseña las miniaturas del PDF para ordenar, girar
   * y quitar páginas; el valor es la lista resultante ("3,1,2r,5").
   */
  type: "select" | "text" | "paginas";
  /** Para `select`: valores posibles, en orden. */
  choices?: { value: string; label: string }[];
  default?: string;
  placeholder?: string;
  /** Aclaración bajo el campo. */
  help?: string;
  /** Solo se muestra (y se envía) cuando otra opción tiene este valor. */
  showWhen?: { name: string; value: string };
}

/** Datos de una conversión que la pantalla necesita para pintarse. */
export type ConversionGroup = "convertir" | "organizar" | "seguridad";

export interface ConversionSummary {
  /** Identificador estable; va en la URL de la API. */
  id: string;
  /** Apartado en el que sale en pantalla. */
  group: ConversionGroup;
  /** Nombre corto, p. ej. "PDF → JPG". */
  title: string;
  /** Qué hace, en una frase. */
  description: string;
  /** Extensiones admitidas, en minúsculas y con punto: [".pdf"]. */
  extensions: string[];
  /** Valor para el atributo `accept` del selector de archivos. */
  accept: string;
  /** Tamaño máximo de CADA archivo, en bytes. */
  maxBytes: number;
  /** Cuántos archivos admite: 1/1 para las de un solo archivo. */
  files: { min: number; max: number };
  /** Tamaño máximo de todos los archivos juntos (solo si admite varios). */
  maxTotalBytes: number;
  /** Opciones que se eligen antes de convertir. */
  options: ConversionOption[];
  /** Aclaración que se muestra bajo el selector (límites, formato de salida). */
  hint: string;
  /** Pide una contraseña NUEVA (dos veces) antes de convertir: proteger PDF. */
  newPassword?: boolean;
  /** Puede tardar (OCR): la pantalla lo avisa mientras espera. */
  slow?: boolean;
}

export interface ConversionInput {
  /** Rutas de los archivos subidos, en el orden que eligió el usuario. */
  inputPaths: string[];
  /** Nombre original de cada archivo (solo para mensajes de error). */
  originalNames: string[];
  /** Carpeta temporal de esta conversión: se borra entera al terminar. */
  workDir: string;
  /** Nombre del primer original sin extensión, ya saneado (para la salida). */
  baseName: string;
  /** Opciones elegidas, ya comprobadas contra `options`. */
  options: Record<string, string>;
  /** Contraseña de los PDF, si el usuario la ha escrito ("" si no). No se guarda ni se registra. */
  password: string;
  /** Contraseña nueva para proteger el PDF ("" si no aplica). Tampoco se guarda ni se registra. */
  newPassword: string;
}

export interface ConversionOutput {
  /** Ruta del resultado, dentro de `workDir`. */
  path: string;
  /** Nombre con el que se descarga. */
  fileName: string;
  mimeType: string;
}

export interface Conversion extends ConversionSummary {
  /**
   * Comprueba que el contenido es del tipo esperado mirando sus primeros
   * bytes (no basta con la extensión). Devuelve el mensaje de error para el
   * usuario, o null si es válido. Se llama con cada archivo.
   */
  validate(head: Buffer): string | null;
  convert(input: ConversionInput): Promise<ConversionOutput>;
}

/**
 * Error previsto, con un mensaje que se puede enseñar tal cual al usuario
 * (PDF con contraseña, CSV vacío…). Cualquier otro error se considera un fallo
 * interno y el usuario ve un mensaje genérico.
 */
export class ConversionError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    /** "contrasena": la pantalla debe pedir (o volver a pedir) la contraseña. */
    readonly code?: "contrasena",
  ) {
    super(message);
    this.name = "ConversionError";
  }
}

export const MB = 1024 * 1024;

/** Valores por defecto para las conversiones de un solo archivo y sin opciones. */
export const SINGLE_FILE = {
  files: { min: 1, max: 1 },
  options: [] as ConversionOption[],
};

/** ¿Empieza como un PDF? La cabecera puede ir tras algo de basura, en el primer KB. */
export function looksLikePdf(head: Buffer): boolean {
  return head.subarray(0, 1024).includes("%PDF-");
}

export const NOT_A_PDF =
  "El archivo no es un PDF válido. Comprueba que no sea otro tipo de archivo con la extensión cambiada.";

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** ¿Es un .xlsx? (un zip: empieza por PK). Los .xls antiguos no lo son. */
export function validateXlsx(head: Buffer): string | null {
  if (head.length >= 8 && head.readUInt32BE(0) === 0xd0cf11e0) {
    return "Es un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como .xlsx para poder convertirlo.";
  }
  if (head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b) return null;
  return "El archivo no es un Excel (.xlsx) válido. Comprueba que no sea otro tipo de archivo con la extensión cambiada.";
}

/** exceljs es CommonJS: según quién lo cargue llega con o sin `default`. */
export async function loadExcelJs(): Promise<typeof import("exceljs")> {
  const mod = (await import("exceljs")) as typeof import("exceljs") & { default?: typeof import("exceljs") };
  return mod.default ?? mod;
}
