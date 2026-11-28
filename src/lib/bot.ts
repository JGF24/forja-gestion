import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { servicioConfigurado } from "./supabase/servicio";

/**
 * Conexión con el bot de WhatsApp.
 *
 * El bot es otra aplicación. Para reservar no entra en la base de datos: llama
 * a esta web (a /api/bot/...) y se identifica con una clave que solo conocen
 * los dos. Es la forma habitual de conectar dos sistemas: una API con clave.
 */
const CLAVE = process.env.BOT_API_KEY ?? "";

export function botConfigurado(): boolean {
  return CLAVE.length >= 24 && servicioConfigurado();
}

const huella = (texto: string) => createHash("sha256").update(texto).digest();

/** ¿La petición trae la clave correcta? Se espera la cabecera «Authorization: Bearer <clave>». */
export function claveCorrecta(request: Request): boolean {
  const cabecera = request.headers.get("authorization") ?? "";
  if (!cabecera.startsWith("Bearer ")) return false;
  // Se comparan las huellas con una función que tarda siempre lo mismo: así no
  // se puede adivinar la clave midiendo cuánto tarda la respuesta.
  return timingSafeEqual(huella(cabecera.slice(7)), huella(CLAVE));
}

const canal = z.enum(["whatsapp", "messenger", "instagram", "simulador"]);

/** Quién escribe: el canal y su identificador en él (en WhatsApp, el teléfono). */
export const esquemaContacto = z.object({
  canal,
  contacto: z.string().trim().min(4).max(80),
});

export const esquemaReservaBot = esquemaContacto.extend({
  nombre: z.string().trim().min(2).max(60),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  clase: z.string().trim().min(2).max(60),
});

export const esquemaCancelarBot = esquemaContacto.extend({
  sesion: z.coerce.number().int().positive(),
});

const FECHA = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
const HORA = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DIA_SEMANA = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", weekday: "long" });

export type ReservaBot = { sesion: number; clase: string; empieza: string; entrenador: string; tipo: "socio" | "prueba" };

/** Prepara una reserva para enseñarla en el chat: «lunes 30/11», «18:30»... en hora de Madrid. */
export function paraElChat(reserva: ReservaBot) {
  const momento = new Date(reserva.empieza);
  const fecha = FECHA.format(momento); // 2026-11-30
  return {
    id: `ses-${reserva.sesion}`,
    sesion: reserva.sesion,
    clase: reserva.clase,
    entrenador: reserva.entrenador,
    tipo: reserva.tipo,
    fecha,
    hora: HORA.format(momento),
    dia: `${DIA_SEMANA.format(momento)} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`,
  };
}
