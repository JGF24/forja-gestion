import Anthropic from "@anthropic-ai/sdk";
import { EQUIPO, obtenerUsuario } from "@/lib/auth";
import {
  MAX_CUERPO,
  conversar,
  costeAproximado,
  esquemaPeticion,
  mensajeDeUsuario,
  type Mensaje,
} from "@/lib/asistente/agente";
import { asistenteConfigurado } from "@/lib/asistente/config";
import type { Evento } from "@/lib/asistente/eventos";
import { firmarHistorial, historialFirmado } from "@/lib/asistente/firma";
import { ejecutarHerramienta } from "@/lib/asistente/herramientas";
import { demoActiva } from "@/lib/demo";
import { crearClienteServidor } from "@/lib/supabase/servidor";

/**
 * POST /api/asistente — una pregunta del equipo al asistente de gestión.
 *
 * Recibe { pregunta, historial, firma } y responde con una línea de JSON por evento
 * (ver lib/asistente/eventos.ts). Antes de gastar un solo token comprueba, en
 * este orden: que no es la demo pública, que la petición sale de la propia web,
 * que hay sesión, que es del equipo, que el asistente está configurado, que el
 * cuerpo no es enorme, que tiene buena forma y que la conversación previa lleva
 * la firma que le puso este servidor, de menos de 12 horas (ver lib/asistente/firma.ts).
 */

/** Plazo total de una pregunta, con todas sus vueltas a Claude y a las herramientas. */
const PLAZO_MS = 5 * 60_000;

const rechazo = (error: string, status: number) => Response.json({ error }, { status });

/** La petición tiene que salir de esta misma web, no de una página ajena abierta en otra pestaña. */
function mismoOrigen(request: Request): boolean {
  const sitio = request.headers.get("sec-fetch-site");
  if (sitio && sitio !== "same-origin") return false;
  const origen = request.headers.get("origin");
  if (!origen) return true;
  try {
    return new URL(origen).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * Traduce un fallo de la API a algo que entienda quien está en recepción. Se va
 * del error más concreto al más general. El SDK ya ha reintentado por su cuenta
 * los fallos pasajeros (saturación, cortes de red) antes de llegar aquí.
 */
function mensajeDeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "La clave de Claude no es válida o no tiene permiso. Revisa ANTHROPIC_API_KEY.";
  }
  if (error instanceof Anthropic.PaymentRequiredError) {
    return "La cuenta de Claude se ha quedado sin saldo.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Se han hecho demasiadas preguntas seguidas. Espera un minuto y vuelve a probar.";
  }
  // El de plazo agotado de una llamada es un caso de APIConnectionError: va antes.
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return "Claude ha tardado demasiado en responder. Prueba con una pregunta más concreta.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "No se ha podido conectar con Claude. Comprueba la conexión y vuelve a probar.";
  }
  if (error instanceof Anthropic.BadRequestError) {
    return "Claude no ha aceptado la conversación. Empieza una nueva.";
  }
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500) {
    return "Claude está saturado ahora mismo. Vuelve a probar en un momento.";
  }
  return "El asistente ha fallado. Vuelve a probar en un momento.";
}

export async function POST(request: Request) {
  // En la demo pública cualquier visitante tiene una sesión de entrenador: el
  // asistente (que gasta dinero y ve datos) no se ofrece. Se comprueba aquí, en el
  // servidor, antes de leer nada. Fuera de la demo pública, las cuentas de
  // demostración sí pueden usarlo.
  if (demoActiva()) return rechazo("El asistente no está disponible en la demo pública", 403);
  if (!mismoOrigen(request)) return rechazo("Origen no permitido", 403);

  const usuario = await obtenerUsuario();
  if (!usuario) return rechazo("Inicia sesión", 401);
  if (!EQUIPO.includes(usuario.rol)) return rechazo("Solo el equipo puede usar el asistente", 403);
  if (!asistenteConfigurado()) return rechazo("El asistente no está configurado", 503);

  // Primero la cabecera, para no leer un cuerpo enorme; después el texto leído,
  // porque Content-Length puede no venir.
  const declarado = Number(request.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > MAX_CUERPO) {
    return rechazo("La conversación es demasiado larga. Empieza una nueva.", 413);
  }
  let cuerpo: unknown;
  try {
    const texto = await request.text();
    if (texto.length > MAX_CUERPO) return rechazo("La conversación es demasiado larga. Empieza una nueva.", 413);
    cuerpo = JSON.parse(texto);
  } catch {
    return rechazo("Petición no válida", 400);
  }
  const leida = esquemaPeticion.safeParse(cuerpo);
  if (!leida.success) return rechazo(leida.error.issues[0]?.message ?? "Petición no válida", 400);

  // La conversación anterior se reenvía TAL CUAL llegó (no la copia que hace zod):
  // la API comprueba que no ha cambiado ni un carácter desde que Claude la escribió.
  const historial = (cuerpo as { historial: Mensaje[] }).historial;

  // Y solo se acepta si es la que este servidor firmó para esta misma persona. Una
  // conversación vacía no lleva firma.
  if (historial.length > 0 && !(await historialFirmado(usuario.id, historial, leida.data.firma))) {
    return rechazo("La conversación no es válida. Empieza una nueva.", 400);
  }
  const mensajes = [...historial, mensajeDeUsuario(leida.data.pregunta)];

  // Cliente de Supabase con la sesión de quien pregunta: las herramientas verán lo
  // que esa persona puede ver, ni una fila más.
  const supabase = await crearClienteServidor();
  // El plazo de cada llamada es el plazo total: así manda el plazo global (PLAZO_MS) y
  // una respuesta larga no se corta a los dos minutos para pagarse dos veces con un
  // reintento por tiempo. El reintento que se mantiene (uno) es para la saturación.
  const claude = new Anthropic({ timeout: PLAZO_MS, maxRetries: 1 });
  const inicio = Date.now();
  const codificador = new TextEncoder();

  // Corta la pregunta si el navegador se va (cancel) o si pasa el plazo total.
  const cancelacion = new AbortController();
  let plazoAgotado = false;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const senal = AbortSignal.any([cancelacion.signal, request.signal]);

  const flujo = new ReadableStream<Uint8Array>({
    async start(control) {
      const enviar = (evento: Evento) => control.enqueue(codificador.encode(`${JSON.stringify(evento)}\n`));
      // Una línea por pregunta en el registro: es la semilla de las trazas y del
      // control de costes. Lleva números, nunca el texto de la conversación.
      const registrar = (datos: Record<string, unknown>) =>
        console.info(JSON.stringify({ evento: "asistente", usuario: usuario.id, ms: Date.now() - inicio, ...datos }));

      temporizador = setTimeout(() => {
        plazoAgotado = true;
        cancelacion.abort();
      }, PLAZO_MS);

      try {
        const resultado = await conversar({
          crear: (peticion) => claude.beta.messages.create(peticion, { signal: senal }),
          ejecutar: (nombre, entrada) => ejecutarHerramienta(supabase, nombre, entrada),
          mensajes,
          alUsarHerramienta: (herramienta) => enviar({ tipo: "paso", herramienta }),
        });
        const coste = costeAproximado(resultado.uso);
        enviar({
          tipo: "fin",
          desenlace: resultado.desenlace,
          texto: resultado.texto,
          historial: resultado.mensajes,
          // Vacía si la conversación quedó vacía (negativa en la primera pregunta): no hace falta firma.
          firma: resultado.mensajes.length > 0 ? await firmarHistorial(usuario.id, resultado.mensajes) : "",
          consumo: { ...resultado.uso, coste, ms: Date.now() - inicio, modelo: resultado.modelo, respaldo: resultado.respaldo },
        });
        registrar({
          desenlace: resultado.desenlace,
          modelo: resultado.modelo,
          respaldo: resultado.respaldo,
          herramientas: resultado.herramientas,
          ...resultado.uso,
          coste,
        });
      } catch (error) {
        if (plazoAgotado) {
          // Se acabó el tiempo y el navegador sigue esperando: hay que contárselo.
          registrar({ desenlace: "plazo" });
          try {
            enviar({ tipo: "error", mensaje: "La pregunta ha tardado demasiado. Prueba con una pregunta más concreta." });
          } catch {
            // El navegador ya se había ido.
          }
        } else if (senal.aborted) {
          // El navegador se fue: no hay a quién contárselo.
          registrar({ desenlace: "cancelada" });
        } else {
          const api = error instanceof Anthropic.APIError ? { estado: error.status, peticion: error.requestID } : {};
          registrar({ desenlace: "error", clase: error instanceof Error ? error.name : "desconocido", ...api });
          try {
            enviar({ tipo: "error", mensaje: mensajeDeError(error) });
          } catch {
            // El navegador ya se había ido: no hay a quién contárselo.
          }
        }
      } finally {
        clearTimeout(temporizador);
        try {
          control.close();
        } catch {
          // Ya estaba cerrado.
        }
      }
    },
    // El navegador cerró la conexión: se corta la llamada a Claude y deja de costar.
    cancel() {
      clearTimeout(temporizador);
      cancelacion.abort();
    },
  });

  return new Response(flujo, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
