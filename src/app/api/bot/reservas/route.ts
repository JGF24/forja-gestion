import { botConfigurado, claveCorrecta, esquemaCancelarBot, esquemaContacto, esquemaReservaBot, paraElChat, type ReservaBot } from "@/lib/bot";
import { crearClienteServicio } from "@/lib/supabase/servicio";

/**
 * La puerta por la que el bot de WhatsApp gestiona reservas:
 *
 *   GET     /api/bot/reservas?canal=whatsapp&contacto=34612345678   → sus próximas reservas
 *   POST    /api/bot/reservas   { canal, contacto, nombre, fecha, hora, clase }   → reservar
 *   DELETE  /api/bot/reservas   { canal, contacto, sesion }                       → cancelar
 *
 * Todas piden la clave del bot. Las reglas (aforo, plan, duplicados, una clase
 * de prueba por persona) no están aquí: las aplica la base de datos, las
 * mismas que para la web.
 */

/** Devuelve la respuesta de error si la petición no puede seguir, o null si todo está bien. */
function rechazo(request: Request): Response | null {
  if (!botConfigurado()) return Response.json({ error: "La conexión con el bot no está configurada" }, { status: 503 });
  if (!claveCorrecta(request)) return Response.json({ error: "Clave no válida" }, { status: 401 });
  return null;
}

async function cuerpo(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const datosNoValidos = () => Response.json({ error: "Datos no válidos" }, { status: 400 });
const errorInterno = () => Response.json({ error: "No se ha podido completar" }, { status: 500 });

export async function GET(request: Request) {
  const no = rechazo(request);
  if (no) return no;

  const parametros = new URL(request.url).searchParams;
  const datos = esquemaContacto.safeParse({ canal: parametros.get("canal"), contacto: parametros.get("contacto") });
  if (!datos.success) return datosNoValidos();

  const { data, error } = await crearClienteServicio().rpc("bot_reservas", {
    p_origen: datos.data.canal,
    p_contacto: datos.data.contacto,
  });
  if (error) {
    console.error("Bot (listar):", error.message);
    return errorInterno();
  }
  return Response.json({ reservas: ((data as ReservaBot[] | null) ?? []).map(paraElChat) });
}

export async function POST(request: Request) {
  const no = rechazo(request);
  if (no) return no;

  const datos = esquemaReservaBot.safeParse(await cuerpo(request));
  if (!datos.success) return datosNoValidos();

  const { data, error } = await crearClienteServicio().rpc("bot_reservar", {
    p_origen: datos.data.canal,
    p_contacto: datos.data.contacto,
    p_nombre: datos.data.nombre,
    p_fecha: datos.data.fecha,
    p_hora: datos.data.hora,
    p_clase: datos.data.clase,
  });
  if (error) {
    console.error("Bot (reservar):", error.message);
    return errorInterno();
  }
  // { codigo: "ok" | "completa" | "ya_reservada" | "prueba_usada" | ..., tipo: "socio" | "prueba" }
  return Response.json(data);
}

export async function DELETE(request: Request) {
  const no = rechazo(request);
  if (no) return no;

  const datos = esquemaCancelarBot.safeParse(await cuerpo(request));
  if (!datos.success) return datosNoValidos();

  const { data, error } = await crearClienteServicio().rpc("bot_cancelar", {
    p_origen: datos.data.canal,
    p_contacto: datos.data.contacto,
    p_sesion: datos.data.sesion,
  });
  if (error) {
    console.error("Bot (cancelar):", error.message);
    return errorInterno();
  }
  return Response.json({ codigo: data });
}
