// Crea socios y entrenadores de ejemplo para que el panel tenga contenido.
//
// Uso (desde la carpeta del proyecto; necesita SUPABASE_SECRET_KEY en .env.local):
//   node herramientas/socios-ejemplo.mjs
//   node herramientas/socios-ejemplo.mjs --borrar   # quita todos los de ejemplo
//
// Los usuarios de ejemplo tienen correos que no
// existen (@demo.forjagym.test) y no tienen contraseña, así que no pueden entrar.
//
// También crea las dos cuentas con las que entran los visitantes de la demo
// pública (@acceso.forjagym.test). Tampoco tienen contraseña: la web abre la
// sesión por ellas (ver src/lib/demo.ts).

import { createClient } from "@supabase/supabase-js";
import { leerEntorno } from "./entorno.mjs";

const DOMINIO = "demo.forjagym.test";
const DOMINIO_ACCESO = "acceso.forjagym.test";

// email, nombre, rol, plan
const CUENTAS_ACCESO = [
  [`socio@${DOMINIO_ACCESO}`, "Visitante (socio)", "socio", "Premium"],
  [`entrenador@${DOMINIO_ACCESO}`, "Visitante (entrenador)", "entrenador", null],
];

const entorno = leerEntorno();
const url = entorno.NEXT_PUBLIC_SUPABASE_URL;
const clave = entorno.SUPABASE_SECRET_KEY;
if (!url || !clave) {
  console.error("Falta NEXT_PUBLIC_SUPABASE_URL en .env.local o la variable SUPABASE_SECRET_KEY.");
  process.exit(1);
}

const supabase = createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });

// nombre, rol, plan (o null), estado, hace cuántos días se dio de alta
const PERSONAS = [
  ["David Ruiz", "entrenador", null, "activo", 540],
  ["Sara Gómez", "entrenador", null, "activo", 500],
  ["Ana López", "socio", "Premium", "activo", 410],
  ["Carlos Méndez", "socio", "Básico", "activo", 395],
  ["Lucía Fernández", "socio", "Élite", "activo", 360],
  ["Pablo Iglesias", "socio", "Premium", "activo", 330],
  ["Marta Vázquez", "socio", "Básico", "pausado", 300],
  ["Javier Castro", "socio", "Premium", "activo", 280],
  ["Noelia Rey", "socio", "Básico", "activo", 250],
  ["Hugo Pena", "socio", "Élite", "activo", 220],
  ["Carmen Otero", "socio", "Premium", "baja", 205],
  ["Iván Souto", "socio", "Básico", "activo", 180],
  ["Laura Blanco", "socio", "Premium", "activo", 150],
  ["Diego Varela", "socio", "Básico", "activo", 130],
  ["Elena Rivas", "socio", "Élite", "pausado", 110],
  ["Sergio Lago", "socio", "Premium", "activo", 90],
  ["Paula Neira", "socio", "Básico", "activo", 70],
  ["Adrián Seoane", "socio", "Básico", "baja", 60],
  ["Irene Couto", "socio", "Premium", "activo", 45],
  ["Óscar Barreiro", "socio", "Premium", "pausado", 30],
  ["Nuria Freire", "socio", null, "activo", 12],
  ["Manuel Doval", "socio", null, "activo", 4],
];

// Las clases de prueba de ejemplo usan teléfonos inventados que empiezan así.
const PREFIJO_PRUEBAS = "346005551";
const PRUEBAS = ["Raquel Soto", "Tomás Vidal", "Inés Prado", "Bruno Lema", "Alba Mariño", "Gael Rial", "Vera Nogueira", "Mateo Paz", "Lola Quintela", "Izan Bouzas", "Noa Carballo", "Xoel Formoso"];
const DIA_MS = 86_400_000;

/** Pasa un día y una hora de Madrid al instante exacto (la diferencia con UTC cambia en verano). */
function instanteMadrid(fecha, hora) {
  const leer = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" });
  for (const diferencia of [1, 2]) {
    const momento = new Date(Date.parse(`${fecha}T${hora}:00Z`) - diferencia * 3_600_000);
    if (leer.format(momento) === `${fecha} ${hora}`) return momento.toISOString();
  }
  throw new Error(`No se puede calcular ${fecha} ${hora} en Madrid`);
}

const sinTildes = (texto) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "");
const emailDe = (nombre) => `${sinTildes(nombre).toLowerCase().replace(/ +/g, ".")}@${DOMINIO}`;

async function borrar() {
  const { data, error } = await supabase.from("perfiles").select("id").or(`email.like.%@${DOMINIO},email.like.%@${DOMINIO_ACCESO}`);
  if (error) throw error;
  for (const { id } of data) {
    const r = await supabase.auth.admin.deleteUser(id);
    if (r.error) throw r.error;
  }
  await supabase.from("pruebas").delete().like("contacto", `${PREFIJO_PRUEBAS}%`);
  console.log(`Borrados ${data.length} usuarios de ejemplo y sus clases de prueba.`);
}

async function crear() {
  const { data: planes, error } = await supabase.from("planes").select("id, nombre");
  if (error) throw error;
  const idPlan = Object.fromEntries(planes.map((plan) => [plan.nombre, plan.id]));

  let creados = 0;
  let yaEstaban = 0;
  for (const [i, [nombre, rol, plan, estado, dias]] of PERSONAS.entries()) {
    const email = emailDe(nombre);
    const alta = await supabase.auth.admin.createUser({ email, email_confirm: true, user_metadata: { nombre } });

    let id = alta.data?.user?.id;
    if (alta.error) {
      const existente = await supabase.from("perfiles").select("id").eq("email", email).maybeSingle();
      if (!existente.data) throw alta.error;
      id = existente.data.id;
      yaEstaban += 1;
    } else {
      creados += 1;
    }

    const cambio = await supabase
      .from("perfiles")
      .update({
        nombre,
        rol,
        estado,
        plan_id: plan ? idPlan[plan] : null,
        telefono: `600 555 0${String(i + 10)}`,
        fecha_alta: new Date(Date.now() - dias * 86_400_000).toISOString(),
        demo: true,
      })
      .eq("id", id);
    if (cambio.error) throw cambio.error;
  }
  console.log(`Creados ${creados}; ya existían ${yaEstaban}. Total de ejemplo: ${PERSONAS.length}.`);

  // Las cuentas de los visitantes: se dejan siempre como al principio.
  for (const [email, nombre, rol, plan] of CUENTAS_ACCESO) {
    const alta = await supabase.auth.admin.createUser({ email, email_confirm: true, user_metadata: { nombre } });
    let id = alta.data?.user?.id;
    if (alta.error) {
      const existente = await supabase.from("perfiles").select("id").eq("email", email).maybeSingle();
      if (!existente.data) throw alta.error;
      id = existente.data.id;
    }
    const cambio = await supabase
      .from("perfiles")
      .update({ nombre, rol, estado: "activo", plan_id: plan ? idPlan[plan] : null, telefono: "", demo: true })
      .eq("id", id);
    if (cambio.error) throw cambio.error;
  }
  console.log(`Cuentas para la demo pública: ${CUENTAS_ACCESO.length}.`);
}

// Reparte las clases entre los dos entrenadores de ejemplo y apunta a los socios
// de ejemplo en algunas sesiones, para que el horario no salga vacío.
async function clases() {
  const { data: equipo } = await supabase.from("perfiles").select("id").eq("rol", "entrenador").like("email", `%@${DOMINIO}`).order("nombre");
  if (!equipo?.length) return;

  const { data: horario } = await supabase.from("horario_semanal").select("id, clase_id").order("id");
  const entrenadorDe = new Map();
  for (const [i, hueco] of horario.entries()) {
    const entrenador = equipo[i % equipo.length].id;
    if (!entrenadorDe.has(hueco.clase_id)) entrenadorDe.set(hueco.clase_id, entrenador);
    await supabase.from("horario_semanal").update({ entrenador_id: entrenadorDe.get(hueco.clase_id) }).eq("id", hueco.id);
  }
  for (const [claseId, entrenador] of entrenadorDe) {
    await supabase.from("sesiones").update({ entrenador_id: entrenador }).eq("clase_id", claseId).is("entrenador_id", null);
  }

  // Socios de ejemplo que pueden reservar: activos y con un plan que incluya clases.
  const { data: socios } = await supabase
    .from("perfiles")
    .select("id, plan:planes(incluye_clases)")
    .eq("rol", "socio")
    .eq("estado", "activo")
    .like("email", `%@${DOMINIO}`)
    .order("nombre");
  const conClases = socios.filter((socio) => socio.plan?.incluye_clases).map((socio) => socio.id);

  const { data: sesiones } = await supabase
    .from("sesiones")
    .select("id, aforo, empieza")
    .gt("empieza", new Date().toISOString())
    .order("empieza")
    .limit(19);
  await supabase.from("reservas").delete().in("socio_id", conClases);

  // Cada sesión recibe un número distinto de reservas. Las clases pequeñas
  // (Boxeo, Powerlifting) quedan casi llenas, para poder probar la última plaza.
  // Una de cada cuatro figura como hecha por WhatsApp.
  const filas = [];
  for (const [i, sesion] of sesiones.entries()) {
    const cuantos = sesion.aforo <= 10 ? Math.min(sesion.aforo - 1, conClases.length) : (i * 3) % 6;
    for (let k = 0; k < cuantos; k += 1) {
      filas.push({ sesion_id: sesion.id, socio_id: conClases[(i + k) % conClases.length], origen: (i + k) % 4 === 0 ? "whatsapp" : "web" });
    }
  }
  const { error } = await supabase.from("reservas").insert(filas);
  if (error) throw error;
  console.log(`Clases: ${horario.length} huecos del horario con entrenador y ${filas.length} reservas de ejemplo.`);

  await historial(conClases, sesiones);
}

// Cuatro semanas de clases ya dadas, con sus reservas y algunas clases de prueba
// llegadas por WhatsApp, para que las estadísticas tengan algo que enseñar.
async function historial(conClases, proximas) {
  const [{ data: horario }, { data: tipos }] = await Promise.all([
    supabase.from("horario_semanal").select("clase_id, dia_semana, hora, entrenador_id"),
    supabase.from("clases").select("id, duracion_min, aforo"),
  ]);
  const tipo = new Map(tipos.map((clase) => [clase.id, clase]));
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());

  // Las sesiones que falten de hoy y de los últimos 28 días (las que ya existan no se tocan).
  const nuevas = [];
  for (let n = 0; n <= 28; n += 1) {
    const dia = new Date(Date.parse(`${hoy}T12:00:00Z`) - n * DIA_MS);
    const fecha = dia.toISOString().slice(0, 10);
    const diaSemana = dia.getUTCDay() || 7; // 1 = lunes ... 7 = domingo
    for (const hueco of horario.filter((h) => h.dia_semana === diaSemana)) {
      nuevas.push({
        clase_id: hueco.clase_id,
        entrenador_id: hueco.entrenador_id,
        empieza: instanteMadrid(fecha, hueco.hora.slice(0, 5)),
        duracion_min: tipo.get(hueco.clase_id).duracion_min,
        aforo: tipo.get(hueco.clase_id).aforo,
      });
    }
  }
  const creadas = await supabase.from("sesiones").upsert(nuevas, { onConflict: "clase_id,empieza", ignoreDuplicates: true });
  if (creadas.error) throw creadas.error;

  const { data: pasadas } = await supabase
    .from("sesiones")
    .select("id, aforo, empieza")
    .gte("empieza", new Date(Date.now() - 29 * DIA_MS).toISOString())
    .lt("empieza", new Date().toISOString())
    .order("empieza");

  // Entre media clase y casi llena, con más gente en las últimas semanas.
  const reservas = [];
  for (const [i, sesion] of pasadas.entries()) {
    const empuje = 0.45 + 0.4 * (i / pasadas.length) + ((i * 7) % 5) * 0.04;
    const cuantos = Math.min(conClases.length, sesion.aforo, Math.round(sesion.aforo * empuje));
    const creada = new Date(Date.parse(sesion.empieza) - (1 + (i % 3)) * DIA_MS).toISOString();
    for (let k = 0; k < cuantos; k += 1) {
      reservas.push({ sesion_id: sesion.id, socio_id: conClases[(i + k) % conClases.length], origen: (i + 2 * k) % 4 === 0 ? "whatsapp" : "web", creada });
    }
  }
  const guardadas = await supabase.from("reservas").insert(reservas);
  if (guardadas.error) throw guardadas.error;

  // Clases de prueba: diez ya pasadas y dos pendientes, cada una de una persona distinta.
  await supabase.from("pruebas").delete().like("contacto", `${PREFIJO_PRUEBAS}%`);
  const conPrueba = [...pasadas.filter((_, i) => i % Math.ceil(pasadas.length / 10) === 3).slice(0, 10), ...proximas.filter((s) => s.aforo > 10).slice(2, 4)];
  const pruebas = conPrueba.map((sesion, i) => ({
    sesion_id: sesion.id,
    nombre: PRUEBAS[i % PRUEBAS.length],
    contacto: `${PREFIJO_PRUEBAS}${String(i + 10)}`,
    origen: "whatsapp",
    demo: true,
    creada: new Date(Math.min(Date.now(), Date.parse(sesion.empieza ?? new Date().toISOString())) - (1 + (i % 2)) * DIA_MS).toISOString(),
  }));
  const apuntadas = await supabase.from("pruebas").insert(pruebas);
  if (apuntadas.error) throw apuntadas.error;

  console.log(`Historial: ${pasadas.length} clases ya dadas con ${reservas.length} reservas, y ${pruebas.length} clases de prueba por WhatsApp.`);
}

if (process.argv.includes("--borrar")) {
  await borrar();
} else {
  await crear();
  await clases();
}
