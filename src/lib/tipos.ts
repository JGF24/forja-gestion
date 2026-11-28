export const ROLES = ["socio", "entrenador", "admin"] as const;
export type Rol = (typeof ROLES)[number];

export const ESTADOS = ["activo", "pausado", "baja"] as const;
export type Estado = (typeof ESTADOS)[number];

export type Plan = {
  id: number;
  nombre: string;
  precio_mensual: number;
  descripcion: string;
  activo: boolean;
};

/** Plan tal como se enseña en «Mi plan»: con si incluye clases y si ya se puede pagar. */
export type PlanDePago = Plan & { incluye_clases: boolean; se_puede_pagar: boolean };

/** Copia local de la suscripción de Stripe de un socio. */
export type Suscripcion = {
  /** Estado tal como lo da Stripe: active, past_due, canceled... */
  estado: string;
  periodo_fin: string | null;
  cancela_al_final: boolean;
  plan_id: number | null;
  plan: Pick<Plan, "nombre" | "precio_mensual"> | null;
};

export type Pago = {
  id: number;
  importe: number;
  moneda: string;
  /** paid, open, void o uncollectible */
  estado: string;
  fecha: string;
  url_factura: string | null;
};

/** Una clase concreta, un día y a una hora, con sus plazas. */
export type Sesion = {
  id: number;
  empieza: string;
  duracion_min: number;
  aforo: number;
  cancelada: boolean;
  clase: string;
  descripcion: string;
  entrenador: string;
  entrenador_id: string | null;
  ocupadas: number;
  /** true si quien consulta tiene una reserva confirmada en esta sesión */
  reservada: boolean;
};

/** Por dónde se hizo una reserva: la web de socios o un canal del bot. */
export type Origen = "web" | "whatsapp" | "messenger" | "instagram" | "simulador";

export const NOMBRE_ORIGEN: Record<Origen, string> = {
  web: "Web",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  instagram: "Instagram",
  simulador: "Demo del bot",
};

export type Asistente = {
  id: number;
  creada: string;
  origen: Origen;
  socio: Pick<Perfil, "id" | "nombre" | "email" | "telefono"> | null;
};

/** Clase de prueba: la plaza de alguien que aún no es socio y reservó por el bot. */
export type Prueba = {
  id: number;
  nombre: string;
  contacto: string;
  origen: Origen;
  estado: "confirmada" | "cancelada";
  creada: string;
};

/** Lo que devuelve la función «estadisticas_panel» de la base de datos. */
export type Estadisticas = {
  socios: { activos: number; pausados: number; bajas: number };
  ingresos_previstos: number;
  cobrado_mes: number;
  por_plan: { plan: string; socios: number }[];
  /** Los últimos 6 meses, con «mes» como «2026-11». */
  altas: { mes: string; altas: number }[];
  /** Los últimos 14 días, con «dia» como «2026-11-28». */
  plazas_dia: { dia: string; web: number; bot: number }[];
  /** Por tipo de clase, en los últimos 30 días. */
  ocupacion: { clase: string; sesiones: number; plazas: number; ocupadas: number }[];
  pruebas_mes: number;
  /** «pasada» no viene de la base de datos: se calcula al leerlas. */
  pruebas_recientes: (Prueba & { clase: string; empieza: string; pasada: boolean })[];
};

export type ReservaPasada = {
  id: number;
  estado: "confirmada" | "cancelada";
  sesion: { empieza: string; cancelada: boolean; clase: { nombre: string } | null } | null;
};

export type Perfil = {
  id: string;
  nombre: string;
  email: string;
  telefono: string;
  rol: Rol;
  estado: Estado;
  plan_id: number | null;
  fecha_alta: string;
  /** Cuenta de demostración: solo ve datos inventados y no puede cambiar los suyos. */
  demo: boolean;
  plan: (Pick<Plan, "nombre" | "precio_mensual"> & { incluye_clases: boolean }) | null;
};

export const NOMBRE_ROL: Record<Rol, string> = {
  socio: "Socio",
  entrenador: "Entrenador",
  admin: "Administrador",
};

export const NOMBRE_ESTADO: Record<Estado, string> = {
  activo: "Activo",
  pausado: "En pausa",
  baja: "De baja",
};

/** Estado que devuelven las acciones de los formularios. */
export type EstadoFormulario = {
  ok?: boolean;
  mensaje?: string;
  errores?: Record<string, string>;
  valores?: Record<string, string>;
};
