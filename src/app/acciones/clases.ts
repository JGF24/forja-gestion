"use server";

import { refresh } from "next/cache";
import { exigirRol, exigirUsuario, SOLO_ADMIN } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/servidor";
import type { EstadoFormulario } from "@/lib/tipos";
import { esquemaSesion } from "@/lib/validacion";

// La base de datos responde con un código; aquí se traduce a un mensaje para el usuario.
const MENSAJES: Record<string, string> = {
  sin_sesion: "Tu sesión ha caducado. Vuelve a entrar.",
  no_activo: "Tu cuenta no está activa. Pasa por recepción para reactivarla.",
  plan_sin_clases: "Tu plan no incluye clases colectivas.",
  no_existe: "Esa clase ya no existe.",
  cancelada: "Esta clase se ha cancelado.",
  pasada: "Esta clase ya ha empezado.",
  ya_reservada: "Ya tenías plaza en esta clase.",
  completa: "Se acaba de ocupar la última plaza. La clase está completa.",
  sin_reserva: "No tenías reserva en esta clase.",
};
const ERROR_GENERAL = "No se ha podido completar. Inténtalo de nuevo.";

function idDeSesion(datos: FormData): number | null {
  const revisado = esquemaSesion.safeParse({ sesion: datos.get("sesion") });
  return revisado.success ? revisado.data.sesion : null;
}

/** Llama a una de las funciones de la base de datos que reservan o cancelan. */
async function llamar(funcion: "reservar" | "cancelar_reserva", datos: FormData, exito: string): Promise<EstadoFormulario> {
  await exigirUsuario();
  const sesion = idDeSesion(datos);
  if (!sesion) return { mensaje: ERROR_GENERAL };

  const supabase = await crearClienteServidor();
  const { data: codigo, error } = await supabase.rpc(funcion, { p_sesion: sesion });

  // Pase lo que pase se refresca la página: si la clase se llenó mientras
  // mirabas, verás las plazas reales.
  refresh();
  if (error) return { mensaje: ERROR_GENERAL };
  if (codigo !== "ok") return { mensaje: MENSAJES[String(codigo)] ?? ERROR_GENERAL };
  return { ok: true, mensaje: exito };
}

/** Reserva una plaza o cancela la reserva, según el campo «operacion» del formulario. */
export async function cambiarReserva(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  return datos.get("operacion") === "cancelar"
    ? llamar("cancelar_reserva", datos, "Reserva cancelada.")
    : llamar("reservar", datos, "Plaza reservada.");
}

/** El administrador cancela una clase o la vuelve a activar. */
export async function cambiarEstadoSesion(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  await exigirRol(SOLO_ADMIN);
  const sesion = idDeSesion(datos);
  if (!sesion) return { mensaje: ERROR_GENERAL };
  const cancelar = datos.get("cancelar") === "si";

  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.from("sesiones").update({ cancelada: cancelar }).eq("id", sesion).select("id");
  if (error || !data?.length) return { mensaje: ERROR_GENERAL };

  refresh();
  return { ok: true, mensaje: cancelar ? "Clase cancelada." : "Clase reactivada." };
}

/** El administrador crea las sesiones que falten para las dos próximas semanas. */
export async function generarSesiones(): Promise<EstadoFormulario> {
  await exigirRol(SOLO_ADMIN);
  const supabase = await crearClienteServidor();
  const { data: creadas, error } = await supabase.rpc("generar_sesiones", { p_dias: 14 });
  if (error) return { mensaje: ERROR_GENERAL };

  refresh();
  const n = Number(creadas ?? 0);
  return {
    ok: true,
    mensaje: n === 0 ? "El horario ya estaba al día." : `${n} ${n === 1 ? "sesión creada" : "sesiones creadas"}.`,
  };
}
