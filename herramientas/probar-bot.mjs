// Prueba la conexión con el bot de WhatsApp de punta a punta: hace las mismas
// llamadas que haría el bot a /api/bot/reservas y comprueba que la base de
// datos queda como debe. Crea usuarios y sesiones temporales y lo borra todo.
//
// Uso (con la web arrancada en http://localhost:3000):
//   node herramientas/probar-bot.mjs
// Necesita en .env.local: BOT_API_KEY y SUPABASE_SECRET_KEY.

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "BOT_API_KEY"]);

const WEB = entorno.WEB_URL ?? "http://localhost:3000";
const DOMINIO = "bot.forjagym.test";
const DIA = 86_400_000;
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, opciones);

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

/** Llama a la web como lo haría el bot. */
async function bot(metodo, datos, clave = entorno.BOT_API_KEY) {
  const url = new URL("/api/bot/reservas", WEB);
  const peticion = { method: metodo, headers: {} };
  if (clave) peticion.headers.authorization = `Bearer ${clave}`;
  if (metodo === "GET") {
    for (const [nombre, valor] of Object.entries(datos)) url.searchParams.set(nombre, valor);
  } else {
    peticion.headers["content-type"] = "application/json";
    peticion.body = JSON.stringify(datos);
  }
  const respuesta = await fetch(url, peticion);
  return { status: respuesta.status, ...(await respuesta.json().catch(() => ({}))) };
}

const reservar = (contacto, sesion, extra = {}) =>
  bot("POST", { canal: "whatsapp", contacto, nombre: "Persona de prueba", fecha: sesion.fecha, hora: sesion.hora, clase: sesion.clase, ...extra });
const cancelar = (contacto, sesion) => bot("DELETE", { canal: "whatsapp", contacto, sesion: sesion.id });
const listar = (contacto) => bot("GET", { canal: "whatsapp", contacto });

async function limpiar() {
  const { data } = await servicio.from("perfiles").select("id").like("email", `%@${DOMINIO}`);
  for (const { id } of data ?? []) await servicio.auth.admin.deleteUser(id);
  // Al borrar las sesiones temporales se borran con ellas sus reservas y sus clases de prueba.
  await servicio.from("sesiones").delete().gt("empieza", new Date(Date.now() + 300 * DIA).toISOString());
}

/** Crea un usuario temporal y devuelve un cliente con su sesión iniciada. */
async function usuario(nombre, cambios) {
  const email = `${nombre}@${DOMINIO}`;
  const password = randomBytes(18).toString("base64url");
  const alta = await servicio.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre } });
  if (alta.error) throw alta.error;
  const id = alta.data.user.id;
  const cambio = await servicio.from("perfiles").update(cambios).eq("id", id);
  if (cambio.error) throw cambio.error;
  const cliente = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opciones);
  const entrada = await cliente.auth.signInWithPassword({ email, password });
  if (entrada.error) throw entrada.error;
  return { id, cliente };
}

/** Pasa un día y una hora de Madrid al instante exacto (la diferencia con UTC cambia en verano). */
function instanteMadrid(fecha, hora) {
  const leer = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" });
  for (const diferencia of [1, 2]) {
    const momento = new Date(Date.parse(`${fecha}T${hora}:00Z`) - diferencia * 3_600_000);
    if (leer.format(momento) === `${fecha} ${hora}`) return momento.toISOString();
  }
  throw new Error(`No se puede calcular ${fecha} ${hora} en Madrid`);
}

try {
  await limpiar();

  const { data: planes } = await servicio.from("planes").select("id, nombre");
  const plan = Object.fromEntries(planes.map((p) => [p.nombre, p.id]));
  const { data: clase } = await servicio.from("clases").select("id, nombre").limit(1).single();

  // Sesiones temporales, muy lejos en el futuro para no mezclarse con las de verdad.
  const fecha = new Date(Date.now() + 400 * DIA).toISOString().slice(0, 10);
  const nueva = async (hora, extra = {}) => {
    const r = await servicio
      .from("sesiones")
      .insert({ clase_id: clase.id, empieza: instanteMadrid(fecha, hora), duracion_min: 50, aforo: 2, ...extra })
      .select("id")
      .single();
    if (r.error) throw r.error;
    return { id: r.data.id, fecha, hora, clase: clase.nombre };
  };
  const [sesion, otra, cancelada, carrera] = await Promise.all([
    nueva("10:00"),
    nueva("11:00"),
    nueva("12:00", { cancelada: true }),
    nueva("13:00"),
  ]);

  // Los teléfonos se guardan como los escribiría una persona; el bot manda solo cifras con el 34.
  const [socio, , , tercero, entrenador] = await Promise.all([
    usuario("socio", { plan_id: plan["Premium"], telefono: "612 300 401" }),
    usuario("basico", { plan_id: plan["Básico"], telefono: "+34 612 300 402" }),
    usuario("pausado", { plan_id: plan["Premium"], telefono: "0034612300403", estado: "pausado" }),
    usuario("tercero", { plan_id: plan["Élite"] }),
    usuario("entrenador", { rol: "entrenador" }),
    usuario("gemelo1", { plan_id: plan["Premium"], telefono: "612300499" }),
    usuario("gemelo2", { plan_id: plan["Premium"], telefono: "612 300 499" }),
  ]);
  const NUMERO = { socio: "34612300401", basico: "34612300402", pausado: "34612300403", gemelos: "34612300499", nuevo: "34600999001", otro: "34600999002" };

  console.log("La puerta del bot está cerrada con clave:");
  comprobar("sin clave no se entra", (await bot("GET", { canal: "whatsapp", contacto: NUMERO.nuevo }, "")).status === 401);
  comprobar("con una clave falsa tampoco", (await bot("POST", {}, "clave-inventada-0000000000000000")).status === 401);
  comprobar("los datos mal escritos se rechazan", (await bot("POST", { canal: "whatsapp", contacto: NUMERO.nuevo, fecha: "mañana" })).status === 400);

  console.log("Clase de prueba (un número que no es socio):");
  const primera = await reservar(NUMERO.nuevo, sesion);
  comprobar("un número nuevo reserva su clase de prueba", primera.codigo === "ok" && primera.tipo === "prueba", JSON.stringify(primera));
  const lista = await listar(NUMERO.nuevo);
  comprobar("la reserva queda como clase de prueba", lista.reservas?.length === 1 && lista.reservas[0].tipo === "prueba" && lista.reservas[0].id === `ses-${sesion.id}`, JSON.stringify(lista));
  comprobar("la hora se devuelve en hora de Madrid", lista.reservas?.[0]?.hora === "10:00" && lista.reservas?.[0]?.fecha === fecha, JSON.stringify(lista.reservas?.[0]));
  comprobar("no se duplica en la misma clase", (await reservar(NUMERO.nuevo, sesion)).codigo === "ya_reservada");
  comprobar("solo hay una clase de prueba por persona", (await reservar(NUMERO.nuevo, otra)).codigo === "prueba_usada");
  comprobar("una clase que no existe se rechaza", (await reservar(NUMERO.otro, sesion, { clase: "Clase inventada" })).codigo === "no_existe");
  comprobar("una clase cancelada se rechaza", (await reservar(NUMERO.otro, cancelada)).codigo === "cancelada");

  console.log("Un socio que escribe por WhatsApp:");
  const delSocio = await reservar(NUMERO.socio, sesion);
  comprobar("se le reconoce por el teléfono aunque esté escrito con espacios", delSocio.codigo === "ok" && delSocio.tipo === "socio", JSON.stringify(delSocio));
  const { data: fila } = await servicio.from("reservas").select("origen, estado").eq("sesion_id", sesion.id).eq("socio_id", socio.id).maybeSingle();
  comprobar("la reserva queda en su cuenta, apuntada como hecha por WhatsApp", fila?.origen === "whatsapp" && fila?.estado === "confirmada", JSON.stringify(fila));
  const { data: enWeb } = await socio.cliente.from("sesiones_con_plazas").select("reservada, ocupadas, aforo").eq("id", sesion.id).single();
  comprobar("el socio la ve en la web como reservada", enWeb.reservada === true, JSON.stringify(enWeb));
  comprobar("el plan Básico tampoco puede reservar clases por el bot", (await reservar(NUMERO.basico, otra)).codigo === "plan_sin_clases");
  comprobar("una cuenta en pausa tampoco", (await reservar(NUMERO.pausado, otra)).codigo === "no_activo");
  const gemelos = await reservar(NUMERO.gemelos, otra);
  comprobar("un teléfono repetido en dos fichas no se asigna a ninguna", gemelos.tipo === "prueba", JSON.stringify(gemelos));
  const falso = await reservar(NUMERO.socio, otra, { canal: "simulador" });
  comprobar("desde la demo web nadie puede hacerse pasar por un socio", falso.tipo === "prueba", JSON.stringify(falso));

  console.log("El aforo es uno solo para la web y para el bot (2 plazas: una prueba y un socio):");
  comprobar("la web ve 2 plazas ocupadas de 2", enWeb.ocupadas === 2 && enWeb.aforo === 2, JSON.stringify(enWeb));
  comprobar("otro socio ya no cabe desde la web", (await tercero.cliente.rpc("reservar", { p_sesion: sesion.id })).data === "completa");
  comprobar("ni otra persona desde el bot", (await reservar(NUMERO.otro, sesion)).codigo === "completa");

  console.log("La última plaza (aforo de 2, tres números a la vez):");
  const resultados = await Promise.all(["34600999011", "34600999012", "34600999013"].map((numero) => reservar(numero, carrera)));
  const codigos = resultados.map((r) => r.codigo);
  comprobar("entran 2 y el tercero recibe «completa»", codigos.filter((c) => c === "ok").length === 2 && codigos.filter((c) => c === "completa").length === 1, codigos.join(", "));

  console.log("Cancelar desde el chat:");
  comprobar("el socio cancela su reserva", (await cancelar(NUMERO.socio, sesion)).codigo === "ok");
  comprobar("y ya no le sale en «Mis reservas»", (await listar(NUMERO.socio)).reservas?.length === 0);
  comprobar("no se cancela lo que no se tiene", (await cancelar(NUMERO.otro, sesion)).codigo === "sin_reserva");
  comprobar("quien cancela su clase de prueba puede pedir otra", (await cancelar(NUMERO.nuevo, sesion)).codigo === "ok" && (await reservar(NUMERO.nuevo, sesion)).codigo === "ok");

  console.log("Lo que NO puede hacer un socio por su cuenta:");
  const pruebas = await socio.cliente.from("pruebas").select("id");
  comprobar("ver las clases de prueba (son contactos del gimnasio)", (pruebas.data ?? []).length === 0);
  const atajo = await socio.cliente.rpc("bot_reservar", { p_origen: "whatsapp", p_contacto: NUMERO.otro, p_nombre: "Atajo", p_fecha: fecha, p_hora: "11:00", p_clase: clase.nombre });
  comprobar("llamar a las funciones del bot saltándose la clave", Boolean(atajo.error));
  comprobar("ver las estadísticas del gimnasio", Boolean((await socio.cliente.rpc("estadisticas_panel")).error));
  const numeros = await entrenador.cliente.rpc("estadisticas_panel");
  comprobar(
    "el equipo sí las ve, con todos sus apartados",
    !numeros.error && ["socios", "por_plan", "altas", "plazas_dia", "ocupacion", "pruebas_recientes"].every((clave) => clave in (numeros.data ?? {})) && numeros.data.altas.length === 6 && numeros.data.plazas_dia.length === 14,
    numeros.error?.message ?? Object.keys(numeros.data ?? {}).join(", "),
  );
} finally {
  await limpiar();
}

const { count } = await servicio.from("perfiles").select("*", { count: "exact", head: true }).like("email", `%@${DOMINIO}`);
comprobar("los usuarios temporales se han borrado", count === 0);
console.log(fallos ? `\n${fallos} comprobaciones han fallado` : "\nTodas las comprobaciones han pasado");
process.exit(fallos ? 1 : 0);
