import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { SUPABASE_CLAVE, SUPABASE_URL, supabaseConfigurado } from "./supabase/config";
import { crearClienteServidor } from "./supabase/servidor";
import {
  ESTADOS,
  type Asistente,
  type Estadisticas,
  type Estado,
  type Pago,
  type Perfil,
  type Plan,
  type PlanDePago,
  type Prueba,
  type ReservaPasada,
  type Sesion,
  type Suscripcion,
} from "./tipos";

const PLANES_DE_EJEMPLO: Plan[] = [
  { id: 1, nombre: "Básico", precio_mensual: 29, descripcion: "Sala de 6:00 a 23:00", activo: true },
  { id: 2, nombre: "Premium", precio_mensual: 45, descripcion: "Acceso 24/7, clases colectivas y wellness", activo: true },
  { id: 3, nombre: "Élite", precio_mensual: 79, descripcion: "Todo lo de Premium, entrenador personal y nutrición", activo: true },
];

/**
 * Planes activos. Lo usa el panel, que ya depende de la sesión: consulta la
 * base en cada visita y no pasa por la caché de Cloudflare (es de solo lectura).
 */
export async function obtenerPlanes(): Promise<Plan[]> {
  return consultarPlanes();
}

/**
 * Los mismos planes, dejados escritos en la portada al compilar.
 *
 * No pueden caducar por tiempo. En Cloudflare la caché incremental es de solo
 * lectura (los archivos estáticos; sin R2 ni Durable Objects). Con una caducidad
 * —antes, `cacheLife("hours")`, que revalida a la hora y expira al día— `/` se
 * sirve bien hasta que esa entrada caduca; la siguiente visita intenta
 * reescribir la caché, la escritura falla y la petición se queda colgada sin
 * devolver nada. Sin caducidad, la portada responde como `/login`. Los precios
 * nuevos entran al volver a publicar.
 */
export async function planesDePortada(): Promise<Plan[]> {
  "use cache";
  cacheLife({ revalidate: Infinity, expire: Infinity });
  cacheTag("planes");
  return consultarPlanes();
}

async function consultarPlanes(): Promise<Plan[]> {
  if (!supabaseConfigurado()) return PLANES_DE_EJEMPLO;

  // Cliente sin sesión: dentro de una función en caché no se pueden leer cookies.
  const supabase = createClient(SUPABASE_URL, SUPABASE_CLAVE, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from("planes")
    .select("id, nombre, precio_mensual, descripcion, activo")
    .eq("activo", true)
    .order("precio_mensual");

  if (error || !data?.length) return PLANES_DE_EJEMPLO;
  return data.map((plan) => ({ ...plan, precio_mensual: Number(plan.precio_mensual) }));
}

const CAMPOS_SOCIO =
  "id, nombre, email, telefono, rol, estado, plan_id, fecha_alta, demo, plan:planes(nombre, precio_mensual, incluye_clases)";

export type FiltroSocios = { busqueda?: string; estado?: string };

/** Lo mínimo que hace falta del constructor de consultas de Supabase para filtrar socios. */
type ConsultaFiltrable<T> = {
  or(filtros: string): T;
  eq(columna: "estado", valor: Estado): T;
};

/**
 * Los filtros de la lista de socios, compartidos por la pantalla y por la
 * exportación para que no se separen: la misma limpieza y los mismos criterios.
 */
function aplicarFiltroSocios<T extends ConsultaFiltrable<T>>(consulta: T, { busqueda = "", estado = "" }: FiltroSocios): T {
  // Se quitan los símbolos que tienen significado en el filtro (comas, paréntesis, %...).
  const texto = busqueda.replace(/[^\p{L}\p{N} @._-]/gu, "").trim().slice(0, 60);
  if (texto) {
    consulta = consulta.or(`nombre.ilike.%${texto}%,email.ilike.%${texto}%`);
  }
  if ((ESTADOS as readonly string[]).includes(estado)) {
    consulta = consulta.eq("estado", estado as Estado);
  }
  return consulta;
}

/** Lista de socios para el equipo. La base de datos solo la devuelve a entrenadores y admin. */
export async function listarSocios(filtro: FiltroSocios): Promise<Perfil[]> {
  const supabase = await crearClienteServidor();
  const consulta = supabase.from("perfiles").select(CAMPOS_SOCIO).order("fecha_alta", { ascending: false }).limit(200);

  const { data } = await aplicarFiltroSocios(consulta, filtro);
  return (data as Perfil[] | null) ?? [];
}

const TAMANO_PAGINA = 1000;

/**
 * Todos los socios que coinciden con el filtro, sin el límite de la pantalla,
 * leídos de 1000 en 1000. Si la base de datos falla lanza el error: es mejor
 * no descargar nada que descargar una lista a medias.
 */
export async function listarSociosParaExportar(filtro: FiltroSocios): Promise<Perfil[]> {
  const supabase = await crearClienteServidor();
  const socios: Perfil[] = [];

  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const consulta = supabase
      .from("perfiles")
      .select(CAMPOS_SOCIO)
      .order("fecha_alta", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, desde + TAMANO_PAGINA - 1);

    const { data, error } = await aplicarFiltroSocios(consulta, filtro);
    if (error) throw new Error(`No se pudo leer la lista de socios: ${error.message}`);

    const pagina = (data as unknown as Perfil[] | null) ?? [];
    socios.push(...pagina);
    if (pagina.length < TAMANO_PAGINA) return socios;
  }
}

export async function obtenerSocio(id: string): Promise<Perfil | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await crearClienteServidor();
  const { data } = await supabase.from("perfiles").select(CAMPOS_SOCIO).eq("id", id).maybeSingle();
  return (data as Perfil | null) ?? null;
}

export type Resumen = { total: number; activos: number; pausados: number; bajas: number; sinPlan: number; ingresos: number };

/** Números del panel del equipo. */
export async function resumenSocios(): Promise<Resumen> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase.from("perfiles").select("estado, plan_id, plan:planes(precio_mensual)").eq("rol", "socio");

  const filas = (data as { estado: Estado; plan_id: number | null; plan: { precio_mensual: number } | null }[] | null) ?? [];
  const resumen: Resumen = { total: filas.length, activos: 0, pausados: 0, bajas: 0, sinPlan: 0, ingresos: 0 };
  for (const fila of filas) {
    if (fila.estado === "activo") {
      resumen.activos += 1;
      resumen.ingresos += Number(fila.plan?.precio_mensual ?? 0);
      if (fila.plan_id === null) resumen.sinPlan += 1;
    } else if (fila.estado === "pausado") {
      resumen.pausados += 1;
    } else {
      resumen.bajas += 1;
    }
  }
  return resumen;
}

// ---------------------------------------------------------------------------
// Clases y reservas
// ---------------------------------------------------------------------------

const CAMPOS_SESION =
  "id, empieza, duracion_min, aforo, cancelada, clase, descripcion, entrenador, entrenador_id, ocupadas, reservada";
const DIA_MS = 86_400_000;

/** Sesiones desde ahora hasta dentro de `dias` días, con sus plazas ocupadas. */
export async function listarSesiones(dias = 7): Promise<Sesion[]> {
  const supabase = await crearClienteServidor();
  const ahora = Date.now();
  const { data } = await supabase
    .from("sesiones_con_plazas")
    .select(CAMPOS_SESION)
    .gte("empieza", new Date(ahora).toISOString())
    .lt("empieza", new Date(ahora + dias * DIA_MS).toISOString())
    .order("empieza");
  return (data as Sesion[] | null) ?? [];
}

export async function obtenerSesion(id: number): Promise<Sesion | null> {
  if (!Number.isInteger(id) || id < 1) return null;
  const supabase = await crearClienteServidor();
  const { data } = await supabase.from("sesiones_con_plazas").select(CAMPOS_SESION).eq("id", id).maybeSingle();
  return (data as Sesion | null) ?? null;
}

/** Próximas clases en las que el usuario tiene plaza. */
export async function misProximasReservas(): Promise<Sesion[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("sesiones_con_plazas")
    .select(CAMPOS_SESION)
    .eq("reservada", true)
    .gte("empieza", new Date().toISOString())
    .order("empieza");
  return (data as Sesion[] | null) ?? [];
}

/** Últimas reservas del usuario cuya clase ya pasó, o que canceló. */
export async function misReservasAnteriores(usuarioId: string): Promise<ReservaPasada[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("reservas")
    .select("id, estado, sesion:sesiones(empieza, cancelada, clase:clases(nombre))")
    .eq("socio_id", usuarioId)
    .order("creada", { ascending: false })
    .limit(40);

  const ahora = Date.now();
  return ((data as ReservaPasada[] | null) ?? [])
    .filter((r) => r.sesion && (r.estado === "cancelada" || new Date(r.sesion.empieza).getTime() < ahora))
    .slice(0, 10);
}

/** Quién tiene plaza en una sesión. La base de datos solo se lo deja ver al equipo. */
export async function listarAsistentes(sesionId: number): Promise<Asistente[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("reservas")
    .select("id, creada, origen, socio:perfiles(id, nombre, email, telefono)")
    .eq("sesion_id", sesionId)
    .eq("estado", "confirmada")
    .order("creada");
  return (data as Asistente[] | null) ?? [];
}

/** Clases de prueba con plaza en una sesión (gente que reservó por el bot sin ser socia). Solo para el equipo. */
export async function listarPruebas(sesionId: number): Promise<Prueba[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("pruebas")
    .select("id, nombre, contacto, origen, estado, creada")
    .eq("sesion_id", sesionId)
    .eq("estado", "confirmada")
    .order("creada");
  return (data as Prueba[] | null) ?? [];
}

/**
 * Los números de la página de estadísticas. Las sumas las hace la base de datos
 * (función «estadisticas_panel»), que además solo se las da al equipo.
 */
export async function obtenerEstadisticas(): Promise<Estadisticas | null> {
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.rpc("estadisticas_panel");
  if (error) {
    console.error("Estadísticas:", error.message);
    return null;
  }
  const estadisticas = data as Estadisticas;
  const ahora = Date.now();
  for (const prueba of estadisticas.pruebas_recientes) prueba.pasada = new Date(prueba.empieza).getTime() < ahora;
  return estadisticas;
}

// ---------------------------------------------------------------------------
// Suscripciones y pagos
// ---------------------------------------------------------------------------

/** Planes para la página de pago. Sin caché: tiene que verse al momento si un plan ya se puede pagar. */
export async function listarPlanesDePago(): Promise<PlanDePago[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("planes")
    .select("id, nombre, precio_mensual, descripcion, activo, incluye_clases, stripe_price_id")
    .eq("activo", true)
    .order("precio_mensual");

  return (data ?? []).map(({ stripe_price_id, ...plan }) => ({
    ...plan,
    precio_mensual: Number(plan.precio_mensual),
    se_puede_pagar: Boolean(stripe_price_id),
  }));
}

/** Suscripción de un socio. La base de datos solo se la deja ver a él y al equipo. */
export async function obtenerSuscripcion(socioId: string): Promise<Suscripcion | null> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("suscripciones")
    .select("estado, periodo_fin, cancela_al_final, plan_id, plan:planes(nombre, precio_mensual)")
    .eq("socio_id", socioId)
    .maybeSingle();
  return (data as Suscripcion | null) ?? null;
}

export async function listarPagos(socioId: string, limite = 12): Promise<Pago[]> {
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("pagos")
    .select("id, importe, moneda, estado, fecha, url_factura")
    .eq("socio_id", socioId)
    .order("fecha", { ascending: false })
    .limit(limite);
  return ((data as Pago[] | null) ?? []).map((pago) => ({ ...pago, importe: Number(pago.importe) }));
}
