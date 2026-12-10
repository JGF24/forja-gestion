import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Herramientas del asistente: lo ÚNICO que Claude puede hacer en el gimnasio.
 *
 * Tres decisiones de diseño, que son las que pregunta el examen:
 *  1. Solo lectura. Ninguna herramienta escribe, cobra ni envía nada.
 *  2. Consultas cerradas. Claude no escribe SQL: elige una herramienta y rellena
 *     unos pocos parámetros. Así no puede pedir nada que no hayamos previsto.
 *  3. Con los permisos de quien pregunta. Cada consulta usa la sesión de Supabase
 *     del usuario, así que las reglas de la base de datos (RLS) deciden qué ve.
 *     Con una excepción: resumen_gimnasio usa estadisticas_panel, una función SECURITY
 *     DEFINER que se salta la RLS, y las clases (clases_proximas, asistentes_sesion)
 *     leen la vista sesiones_con_plazas, que también va con los permisos de su dueño.
 *     Por eso una cuenta de demostración ve ahí los totales de TODO el gimnasio, no
 *     solo filas de demostración. Son cifras sumadas (aforos, plazas ocupadas, ingresos
 *     y socios por plan), sin datos personales. El resto de consultas van por las
 *     tablas con la sesión del usuario y sí respetan la RLS.
 */

type Herramienta = Anthropic.Beta.BetaTool;

// `strict: true` obliga a Claude a respetar el esquema al pie de la letra (nada de
// campos inventados ni tipos cambiados). A cambio el esquema tiene que ser sencillo:
// todos los objetos con `additionalProperties: false` y sin mínimos, máximos ni
// longitudes. Esos límites se comprueban después, aquí, con zod.
export const HERRAMIENTAS: Herramienta[] = [
  {
    name: "resumen_gimnasio",
    description:
      "Cifras generales del gimnasio ahora mismo: socios activos, pausados y de baja; ingresos previstos al mes y lo cobrado en el mes en curso (euros); socios por plan; altas de cada uno de los últimos 6 meses; plazas reservadas por día en los últimos 14 días, separando web y bot; ocupación de cada tipo de clase en los últimos 30 días; y clases de prueba pedidas este mes. Úsala para preguntas de conjunto, como «¿cómo va el mes?» o «¿qué clase se llena más?».",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "buscar_socios",
    description:
      "Busca personas del gimnasio por nombre o email y devuelve una lista corta (como mucho 25) con su socio_id, nombre, rol, estado, plan y fecha de alta, además del total de coincidencias. No devuelve datos de contacto: para eso está ficha_socio. Úsala siempre antes de ficha_socio para conseguir el socio_id, y para listados como «socios en pausa» o «qué entrenadores hay».",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        busqueda: {
          type: "string",
          description: "Parte del nombre o del email. Cadena vacía para no filtrar por texto.",
        },
        estado: {
          type: "string",
          enum: ["todos", "activo", "pausado", "baja"],
          description: "Estado de la cuota. «todos» para no filtrar.",
        },
        rol: {
          type: "string",
          enum: ["todos", "socio", "entrenador", "admin"],
          description: "Tipo de cuenta. «todos» para no filtrar.",
        },
      },
      required: ["busqueda", "estado", "rol"],
      additionalProperties: false,
    },
  },
  {
    name: "ficha_socio",
    description:
      "Ficha completa de una persona: nombre, email, teléfono, rol, estado, plan y precio, fecha de alta, suscripción de pago (estado, fin del periodo, si se cancela al acabar), sus últimos 6 cobros, sus próximas clases reservadas y cuántas clases reservó en los últimos 30 días. Necesita el socio_id que devuelve buscar_socios.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        socio_id: { type: "string", description: "Identificador de la persona (UUID), tal como lo devuelve buscar_socios." },
      },
      required: ["socio_id"],
      additionalProperties: false,
    },
  },
  {
    name: "clases_proximas",
    description:
      "Sesiones de clase desde este momento hasta dentro de los días indicados, en orden: sesion_id, clase, cuándo empieza (hora peninsular española), duración, entrenador, aforo, plazas ocupadas y libres, y si está cancelada. Úsala para «¿qué hay mañana?», «¿queda sitio en Yoga?» o «¿qué clases van flojas esta semana?».",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        dias: { type: "integer", description: "Cuántos días mirar hacia delante, de 1 a 14. Para «hoy y mañana» usa 2." },
        clase: { type: "string", description: "Parte del nombre de la clase (por ejemplo «yoga»). Cadena vacía para todas." },
      },
      required: ["dias", "clase"],
      additionalProperties: false,
    },
  },
  {
    name: "asistentes_sesion",
    description:
      "Quién va a una sesión concreta: datos de la sesión, los socios con reserva confirmada (socio_id y nombre) y las personas apuntadas a una clase de prueba (nombre y canal por el que llegaron). Necesita el sesion_id que devuelve clases_proximas.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        sesion_id: { type: "integer", description: "Identificador de la sesión, tal como lo devuelve clases_proximas." },
      },
      required: ["sesion_id"],
      additionalProperties: false,
    },
  },
  {
    name: "cobros",
    description:
      "Cobros de cuotas de los últimos días: total cobrado, total pendiente y la lista de los 40 más recientes (fecha, importe, estado, nombre y socio_id). Los estados vienen de la pasarela de pago: «paid» es cobrado, «open» es pendiente o fallido, «void» anulado y «uncollectible» incobrable. Úsala para «¿quién tiene un pago pendiente?» o «¿cuánto hemos cobrado esta semana?».",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        dias: { type: "integer", description: "Cuántos días mirar hacia atrás, de 1 a 90." },
        estado: {
          type: "string",
          enum: ["todos", "cobrados", "pendientes"],
          description: "«cobrados» son los «paid»; «pendientes», los «open».",
        },
      },
      required: ["dias", "estado"],
      additionalProperties: false,
    },
  },
  {
    name: "planes",
    description:
      "Las tarifas del gimnasio: nombre, precio al mes en euros, descripción, si incluyen clases colectivas y si siguen a la venta.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
];

// ---------------------------------------------------------------------------
// Validación de lo que pide Claude
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sinDatos = z.object({}).strict();

export const ENTRADAS = {
  resumen_gimnasio: sinDatos,
  buscar_socios: z
    .object({
      busqueda: z.string().max(80),
      estado: z.enum(["todos", "activo", "pausado", "baja"]),
      rol: z.enum(["todos", "socio", "entrenador", "admin"]),
    })
    .strict(),
  ficha_socio: z.object({ socio_id: z.string().regex(UUID, "socio_id no es un identificador válido") }).strict(),
  clases_proximas: z
    .object({
      dias: z.number().int().min(1, "dias va de 1 a 14").max(14, "dias va de 1 a 14"),
      clase: z.string().max(60),
    })
    .strict(),
  asistentes_sesion: z.object({ sesion_id: z.number().int().positive() }).strict(),
  cobros: z
    .object({
      dias: z.number().int().min(1, "dias va de 1 a 90").max(90, "dias va de 1 a 90"),
      estado: z.enum(["todos", "cobrados", "pendientes"]),
    })
    .strict(),
  planes: sinDatos,
} as const;

export type NombreHerramienta = keyof typeof ENTRADAS;

// ---------------------------------------------------------------------------
// Ejecución
// ---------------------------------------------------------------------------

// El proyecto no tiene tipos generados de la base de datos, así que las filas
// llegan sin tipo y se leen campo a campo.
type Fila = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Datos = SupabaseClient;

const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_SOCIOS = 25;
const MAX_SESIONES = 120;
const MAX_COBROS_LISTA = 40;
const MAX_COBROS_SUMA = 1000;
/** Tope del texto que vuelve a Claude: todo lo que devuelve una herramienta se paga en tokens. */
const MAX_CARACTERES = 30_000;

const CUANDO = new Intl.DateTimeFormat("es-ES", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});
const SOLO_DIA = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" });

/**
 * Las fechas se le dan a Claude ya escritas en hora del gimnasio. Si le llegaran
 * en UTC tendría que restar horas él, y ahí es donde un modelo se equivoca.
 */
export function cuando(iso: string | null | undefined): string | null {
  return iso ? CUANDO.format(new Date(iso)) : null;
}
function soloDia(iso: string | null | undefined): string | null {
  return iso ? SOLO_DIA.format(new Date(iso)) : null;
}

/** Quita todo lo que tenga significado dentro de un filtro de PostgREST (comas, paréntesis, comodines). */
function textoSeguro(texto: string): string {
  return texto.replace(/[^\p{L}\p{N} @._-]/gu, "").trim();
}

/** Error que se le puede contar a Claude tal cual. Los demás se quedan en el registro del servidor. */
class Aviso extends Error {}

function comprobar(error: { message: string } | null, que: string) {
  if (error) throw new Error(`${que}: ${error.message}`);
}

const EJECUTORES: { [N in NombreHerramienta]: (db: Datos, entrada: z.infer<(typeof ENTRADAS)[N]>) => Promise<unknown> } = {
  async resumen_gimnasio(db) {
    const { data, error } = await db.rpc("estadisticas_panel");
    comprobar(error, "estadisticas_panel");
    const datos = (data ?? {}) as Fila;
    // Las pruebas recientes traen el teléfono de la persona: no hace falta para un resumen.
    const { pruebas_recientes: _fuera, ...resumen } = datos;
    void _fuera;
    return resumen;
  },

  async buscar_socios(db, { busqueda, estado, rol }) {
    let consulta = db
      .from("perfiles")
      .select("id, nombre, rol, estado, fecha_alta, plan:planes(nombre)", { count: "exact" })
      .order("nombre")
      .limit(MAX_SOCIOS);
    if (estado !== "todos") consulta = consulta.eq("estado", estado);
    if (rol !== "todos") consulta = consulta.eq("rol", rol);
    const texto = textoSeguro(busqueda);
    if (texto) consulta = consulta.or(`nombre.ilike.%${texto}%,email.ilike.%${texto}%`);

    const { data, count, error } = await consulta;
    comprobar(error, "perfiles");
    const filas = (data ?? []) as Fila[];
    const total = count ?? filas.length;
    return {
      total,
      mostrados: filas.length,
      ...(total > filas.length ? { nota: `Hay más coincidencias de las que se muestran. Acota la búsqueda.` } : {}),
      personas: filas.map((p) => ({
        socio_id: p.id,
        nombre: p.nombre,
        rol: p.rol,
        estado: p.estado,
        plan: p.plan?.nombre ?? null,
        alta: soloDia(p.fecha_alta),
      })),
    };
  },

  async ficha_socio(db, { socio_id }) {
    const ahora = Date.now();
    const [perfil, suscripcion, pagos, reservas] = await Promise.all([
      db
        .from("perfiles")
        .select("id, nombre, email, telefono, rol, estado, fecha_alta, plan:planes(nombre, precio_mensual, incluye_clases)")
        .eq("id", socio_id)
        .maybeSingle(),
      db.from("suscripciones").select("estado, periodo_fin, cancela_al_final").eq("socio_id", socio_id).maybeSingle(),
      db.from("pagos").select("importe, moneda, estado, fecha").eq("socio_id", socio_id).order("fecha", { ascending: false }).limit(6),
      db
        .from("reservas")
        .select("sesiones!inner(id, empieza, cancelada, clases(nombre))")
        .eq("socio_id", socio_id)
        .eq("estado", "confirmada")
        .gte("sesiones.empieza", new Date(ahora - 30 * DIA_MS).toISOString())
        .limit(100),
    ]);
    comprobar(perfil.error, "perfiles");
    comprobar(suscripcion.error, "suscripciones");
    comprobar(pagos.error, "pagos");
    comprobar(reservas.error, "reservas");

    const p = perfil.data as Fila | null;
    if (!p) throw new Aviso("No hay ninguna persona con ese socio_id, o no tienes permiso para verla. Búscala antes con buscar_socios.");

    const sesiones = ((reservas.data ?? []) as Fila[])
      .map((r) => r.sesiones as Fila)
      .filter((s) => s && !s.cancelada)
      .sort((a, b) => String(a.empieza).localeCompare(String(b.empieza)));
    const proximas = sesiones.filter((s) => new Date(s.empieza).getTime() >= ahora);
    const s = suscripcion.data as Fila | null;

    return {
      socio_id: p.id,
      nombre: p.nombre,
      email: p.email,
      telefono: p.telefono || null,
      rol: p.rol,
      estado: p.estado,
      alta: soloDia(p.fecha_alta),
      plan: p.plan ? { nombre: p.plan.nombre, precio_mensual: p.plan.precio_mensual, incluye_clases: p.plan.incluye_clases } : null,
      suscripcion: s ? { estado: s.estado, periodo_fin: soloDia(s.periodo_fin), cancela_al_final: s.cancela_al_final } : null,
      ultimos_cobros: ((pagos.data ?? []) as Fila[]).map((g) => ({
        fecha: soloDia(g.fecha),
        importe: g.importe,
        moneda: g.moneda,
        estado: g.estado,
      })),
      clases_reservadas_ultimos_30_dias: sesiones.length - proximas.length,
      proximas_clases: proximas.slice(0, 10).map((x) => ({ sesion_id: x.id, clase: x.clases?.nombre ?? null, empieza: cuando(x.empieza) })),
    };
  },

  async clases_proximas(db, { dias, clase }) {
    const ahora = Date.now();
    let consulta = db
      .from("sesiones_con_plazas")
      .select("id, empieza, duracion_min, aforo, cancelada, clase, entrenador, ocupadas")
      .gte("empieza", new Date(ahora).toISOString())
      .lt("empieza", new Date(ahora + dias * DIA_MS).toISOString())
      .order("empieza")
      .limit(MAX_SESIONES);
    const texto = textoSeguro(clase);
    if (texto) consulta = consulta.ilike("clase", `%${texto}%`);

    const { data, error } = await consulta;
    comprobar(error, "sesiones_con_plazas");
    const filas = (data ?? []) as Fila[];
    return {
      sesiones: filas.map(sesionParaClaude),
      ...(filas.length === MAX_SESIONES ? { nota: "Hay más sesiones de las que se muestran. Pide menos días o filtra por clase." } : {}),
    };
  },

  async asistentes_sesion(db, { sesion_id }) {
    const [sesion, reservas, pruebas] = await Promise.all([
      db
        .from("sesiones_con_plazas")
        .select("id, empieza, duracion_min, aforo, cancelada, clase, entrenador, ocupadas")
        .eq("id", sesion_id)
        .maybeSingle(),
      db.from("reservas").select("socio:perfiles(id, nombre)").eq("sesion_id", sesion_id).eq("estado", "confirmada"),
      db.from("pruebas").select("nombre, origen").eq("sesion_id", sesion_id).eq("estado", "confirmada"),
    ]);
    comprobar(sesion.error, "sesiones_con_plazas");
    comprobar(reservas.error, "reservas");
    comprobar(pruebas.error, "pruebas");
    if (!sesion.data) throw new Aviso("No hay ninguna sesión con ese sesion_id. Consíguelo con clases_proximas.");

    return {
      sesion: sesionParaClaude(sesion.data as Fila),
      socios: ((reservas.data ?? []) as Fila[])
        .filter((r) => r.socio)
        .map((r) => ({ socio_id: r.socio.id, nombre: r.socio.nombre }))
        .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es")),
      pruebas: ((pruebas.data ?? []) as Fila[]).map((x) => ({ nombre: x.nombre, canal: x.origen })),
    };
  },

  async cobros(db, { dias, estado }) {
    let consulta = db
      .from("pagos")
      .select("importe, moneda, estado, fecha, socio:perfiles(id, nombre)")
      .gte("fecha", new Date(Date.now() - dias * DIA_MS).toISOString())
      .order("fecha", { ascending: false })
      .limit(MAX_COBROS_SUMA);
    if (estado === "cobrados") consulta = consulta.eq("estado", "paid");
    if (estado === "pendientes") consulta = consulta.eq("estado", "open");

    const { data, error } = await consulta;
    comprobar(error, "pagos");
    const filas = (data ?? []) as Fila[];
    // Se suma en céntimos enteros (sin errores de coma flotante) y se pasa a euros al final.
    const suma = (cual: string) =>
      filas.filter((g) => g.estado === cual).reduce((total, g) => total + Math.round(Number(g.importe) * 100), 0) / 100;
    return {
      dias,
      cobros_en_total: filas.length,
      // Con un filtro, el total del otro estado no se calcula: se omite en vez de decir 0.
      ...(estado !== "pendientes" ? { total_cobrado: suma("paid") } : {}),
      ...(estado !== "cobrados" ? { total_pendiente: suma("open") } : {}),
      ...(filas.length === MAX_COBROS_SUMA ? { nota: "Hay más cobros de los que se han sumado. Pide menos días." } : {}),
      mas_recientes: filas.slice(0, MAX_COBROS_LISTA).map((g) => ({
        fecha: soloDia(g.fecha),
        importe: g.importe,
        moneda: g.moneda,
        estado: g.estado,
        socio_id: g.socio?.id ?? null,
        nombre: g.socio?.nombre ?? null,
      })),
    };
  },

  async planes(db) {
    const { data, error } = await db
      .from("planes")
      .select("nombre, precio_mensual, descripcion, incluye_clases, activo")
      .order("precio_mensual");
    comprobar(error, "planes");
    return { planes: data ?? [] };
  },
};

function sesionParaClaude(s: Fila) {
  return {
    sesion_id: s.id,
    clase: s.clase,
    empieza: cuando(s.empieza),
    duracion_min: s.duracion_min,
    entrenador: s.entrenador || null,
    aforo: s.aforo,
    ocupadas: s.ocupadas,
    libres: Math.max(0, s.aforo - s.ocupadas),
    cancelada: s.cancelada,
  };
}

export interface ResultadoHerramienta {
  /** Texto que se le devuelve a Claude (JSON con los datos, o la explicación del fallo). */
  contenido: string;
  /** Si es true viaja con `is_error`: Claude sabe que falló y puede corregir o contarlo. */
  error: boolean;
}

/**
 * Ejecuta una herramienta pedida por Claude. No lanza nunca: un fallo se convierte
 * en un resultado de error, porque Claude tiene que recibir SIEMPRE una respuesta
 * por cada llamada que hace (si falta una, la API rechaza la conversación).
 */
export async function ejecutarHerramienta(db: Datos, nombre: string, entrada: unknown): Promise<ResultadoHerramienta> {
  if (!Object.hasOwn(ENTRADAS, nombre)) {
    return { contenido: `No existe la herramienta «${nombre}».`, error: true };
  }
  const clave = nombre as NombreHerramienta;

  // Aunque `strict` garantiza la forma, los rangos (días, longitudes) se comprueban aquí.
  const leida = ENTRADAS[clave].safeParse(entrada);
  if (!leida.success) {
    const fallos = leida.error.issues.map((f) => `${f.path.join(".") || "entrada"}: ${f.message}`).join("; ");
    return { contenido: `Parámetros no válidos (${fallos}).`, error: true };
  }

  try {
    const ejecutar = EJECUTORES[clave] as (db: Datos, entrada: unknown) => Promise<unknown>;
    const contenido = JSON.stringify(await ejecutar(db, leida.data));
    if (contenido.length > MAX_CARACTERES) {
      return { contenido: "El resultado es demasiado grande. Repite la consulta con un filtro más concreto.", error: true };
    }
    return { contenido, error: false };
  } catch (error) {
    if (error instanceof Aviso) return { contenido: error.message, error: true };
    // El detalle (nombres de tablas, mensajes de la base de datos) se queda en el servidor.
    console.error(JSON.stringify({ evento: "asistente_herramienta_fallo", herramienta: nombre, detalle: String(error) }));
    return { contenido: "La consulta ha fallado por un problema interno. No se ha obtenido ningún dato.", error: true };
  }
}
