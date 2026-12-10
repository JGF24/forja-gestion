import "server-only";

/**
 * Firma de la conversación.
 *
 * El navegador guarda la conversación y la reenvía entera en cada pregunta, y hay
 * que devolverla a Claude byte a byte (la API comprueba las firmas de sus bloques
 * de razonamiento). Eso significa que no se puede reconstruir ni «limpiar» en el
 * servidor. Para que nadie pueda inventarse mensajes de Claude ni resultados de
 * herramientas, el servidor FIRMA lo que envía al terminar cada pregunta y solo
 * acepta de vuelta una conversación con su firma.
 *
 * Qué se firma: el id de quien pregunta, la fecha de emisión (milisegundos) y el
 * JSON de la conversación, separados por saltos de línea. Como el id va dentro, la
 * conversación de una persona no vale para otra; y como va la fecha, una firma no
 * vale para siempre: caduca a las 12 horas. La firma es un HMAC-SHA256 hecho con Web
 * Crypto (esto corre en Cloudflare Workers, donde no está `node:crypto`).
 *
 * Lo que viaja al navegador es un solo texto: «emitido.hex», por ejemplo
 * «1767225600000.9f2c…». Así el navegador no tiene que entender nada: lo guarda y lo
 * devuelve tal cual.
 */

/** Cuánto vale una conversación firmada. */
export const VALIDEZ_MS = 12 * 60 * 60_000;
/** Margen para relojes que no van del todo a la par (una firma «del futuro»). */
export const MARGEN_FUTURO_MS = 5 * 60_000;

/** Etiqueta fija: de la clave de la API sale una clave distinta para cada uso. */
const ETIQUETA = "forja-asistente-historial-v1";

const codificador = new TextEncoder();

// La clave derivada se calcula una vez por clave de la API y se reutiliza.
let guardada: { api: string; clave: Promise<CryptoKey> } | undefined;

function claveDeFirma(claveApi: string | undefined): Promise<CryptoKey> {
  if (!claveApi) throw new Error("Falta ANTHROPIC_API_KEY para firmar la conversación");
  if (guardada?.api === claveApi) return guardada.clave;
  const clave = (async () => {
    // Paso 1: HMAC(clave de la API, etiqueta) da el material de la clave de firma.
    const base = await crypto.subtle.importKey("raw", codificador.encode(claveApi), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const material = await crypto.subtle.sign("HMAC", base, codificador.encode(ETIQUETA));
    // Paso 2: ese material es la clave con la que se firman y comprueban las conversaciones.
    return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  })();
  guardada = { api: claveApi, clave };
  // Si falla, no se queda guardado el fallo.
  clave.catch(() => {
    if (guardada?.clave === clave) guardada = undefined;
  });
  return clave;
}

/** Lo que se firma. Solo depende del usuario, de la fecha de emisión y de la propia conversación. */
function mensajeAFirmar(usuarioId: string, emitido: number, historialJson: string): Uint8Array<ArrayBuffer> {
  return codificador.encode(`${usuarioId}\n${emitido}\n${historialJson}`);
}

function aHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function deHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/**
 * Firma la conversación que se manda al navegador. Se firma exactamente el texto
 * `JSON.stringify(historial)`, que es el que el navegador devolverá sin cambios.
 * Devuelve «emitido.hex», con `emitido` en milisegundos (`ahora` solo se cambia en pruebas).
 */
export async function firmarHistorial(
  usuarioId: string,
  historial: unknown[],
  claveApi = process.env.ANTHROPIC_API_KEY,
  ahora = Date.now(),
): Promise<string> {
  const clave = await claveDeFirma(claveApi);
  const emitido = Math.trunc(ahora);
  const firma = await crypto.subtle.sign("HMAC", clave, mensajeAFirmar(usuarioId, emitido, JSON.stringify(historial)));
  return `${emitido}.${aHex(firma)}`;
}

/**
 * Comprueba la firma de la conversación que devuelve el navegador, en tiempo
 * constante (`verify` de Web Crypto no se para en el primer byte distinto), y que
 * no haya caducado (más de 12 horas) ni venga del futuro (más de 5 minutos).
 * Una conversación vacía no lleva firma y no pasa por aquí.
 */
export async function historialFirmado(
  usuarioId: string,
  historial: unknown[],
  firma: string | undefined,
  claveApi = process.env.ANTHROPIC_API_KEY,
  ahora = Date.now(),
): Promise<boolean> {
  if (typeof firma !== "string") return false;
  const partes = /^(\d{1,15})\.([0-9a-f]+)$/i.exec(firma);
  if (!partes) return false;
  const emitido = Number(partes[1]);
  // Una sola forma de escribir cada fecha (sin ceros delante): lo firmado es el número.
  if (String(emitido) !== partes[1]) return false;
  if (ahora - emitido > VALIDEZ_MS || emitido - ahora > MARGEN_FUTURO_MS) return false;
  const esperada = deHex(partes[2]);
  if (!esperada) return false;
  const clave = await claveDeFirma(claveApi);
  return crypto.subtle.verify("HMAC", clave, esperada, mensajeAFirmar(usuarioId, emitido, JSON.stringify(historial)));
}
