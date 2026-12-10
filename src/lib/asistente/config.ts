import "server-only";

/**
 * El asistente solo funciona si el servidor tiene una clave de la API de Claude.
 * La clave vive en ANTHROPIC_API_KEY (sin NEXT_PUBLIC_, así que nunca llega al
 * navegador) y el SDK la lee él solo: el código no la toca en ningún sitio.
 */
export function asistenteConfigurado(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}
