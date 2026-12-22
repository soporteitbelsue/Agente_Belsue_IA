/**
 * Contrato común de las conversiones de "Transformar documentos".
 *
 * Cada conversión vive en su propio archivo de esta carpeta y se da de alta en
 * `index.ts`. Todo ocurre en este servidor con librerías locales: ninguna
 * conversión puede llamar a servicios externos ni al agente de IA.
 */

/** Datos de una conversión que la pantalla necesita para pintarse. */
export interface ConversionSummary {
  /** Identificador estable; va en la URL de la API. */
  id: string;
  /** Nombre corto, p. ej. "PDF → JPG". */
  title: string;
  /** Qué hace, en una frase. */
  description: string;
  /** Extensiones admitidas, en minúsculas y con punto: [".pdf"]. */
  extensions: string[];
  /** Valor para el atributo `accept` del selector de archivos. */
  accept: string;
  /** Tamaño máximo del archivo de entrada, en bytes. */
  maxBytes: number;
  /** Aclaración que se muestra bajo el selector (límites, formato de salida). */
  hint: string;
}

export interface ConversionInput {
  /** Ruta del archivo subido, ya escrito en la carpeta temporal. */
  inputPath: string;
  /** Carpeta temporal de esta conversión: se borra entera al terminar. */
  workDir: string;
  /** Nombre del original sin extensión, ya saneado (para nombrar la salida). */
  baseName: string;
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
   * usuario, o null si es válido.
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
  ) {
    super(message);
    this.name = "ConversionError";
  }
}

export const MB = 1024 * 1024;
