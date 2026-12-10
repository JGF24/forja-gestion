/**
 * Lo que el servidor va mandando al navegador mientras atiende una pregunta.
 * Viaja como una línea de JSON por evento, para poder pintar el progreso sin
 * esperar al final. Solo tipos: este archivo lo usan el servidor y la pantalla.
 */
export type Desenlace = "respuesta" | "negativa" | "cortada" | "sin_terminar";

export interface Consumo {
  vueltas: number;
  entrada: number;
  cache_leida: number;
  cache_escrita: number;
  salida: number;
  /** Coste aproximado en dólares. */
  coste: number;
  /** Milisegundos que ha tardado la pregunta entera. */
  ms: number;
  modelo: string;
  respaldo: boolean;
}

export type Evento =
  /** Claude ha decidido usar una herramienta. */
  | { tipo: "paso"; herramienta: string }
  /**
   * Fin de la pregunta, con la conversación que hay que reenviar en la siguiente y
   * su firma. La conversación se guarda sin tocar; la firma, junto a ella. La firma es
   * un solo texto «emitido.hex» (fecha de emisión en milisegundos y HMAC): se devuelve
   * tal cual, y caduca a las 12 horas. Va vacía si la conversación está vacía.
   */
  | { tipo: "fin"; desenlace: Desenlace; texto: string; historial: unknown[]; firma: string; consumo: Consumo }
  | { tipo: "error"; mensaje: string };
