// Comprueba las reglas de las reservas contra la base de datos de verdad.
// Crea usuarios y sesiones temporales, hace las pruebas y lo borra todo al terminar.
//
// Uso (desde la carpeta del proyecto; necesita SUPABASE_SECRET_KEY en .env.local):
//   node herramientas/probar-reservas.mjs

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
const url = entorno.NEXT_PUBLIC_SUPABASE_URL;
const publica = entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secreta = entorno.SUPABASE_SECRET_KEY;
if (!url || !publica || !secreta) {
  console.error("Faltan datos en .env.local o la variable SUPABASE_SECRET_KEY.");
  process.exit(1);
}

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(url, secreta, opciones);
const DOMINIO = "pruebas.forjagym.test";
const DIA = 86_400_000;

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

async function limpiar() {
  const { data } = await servicio.from("perfiles").select("id").like("email", `%@${DOMINIO}`);
  for (const { id } of data ?? []) await servicio.auth.admin.deleteUser(id);
  await servicio.from("sesiones").delete().gt("empieza", new Date(Date.now() + 300 * DIA).toISOString());
  await servicio.from("sesiones").delete().lt("empieza", "2001-01-01");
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
  const cliente = createClient(url, publica, opciones);
  const entrada = await cliente.auth.signInWithPassword({ email, password });
  if (entrada.error) throw entrada.error;
  return { id, cliente };
}

const reservar = async (u, sesion) => (await u.cliente.rpc("reservar", { p_sesion: sesion })).data;
const cancelar = async (u, sesion) => (await u.cliente.rpc("cancelar_reserva", { p_sesion: sesion })).data;

try {
  await limpiar();

  const { data: planes } = await servicio.from("planes").select("id, nombre");
  const plan = Object.fromEntries(planes.map((p) => [p.nombre, p.id]));
  const { data: clase } = await servicio.from("clases").select("id").limit(1).single();

  // Sesiones temporales: muy lejos en el futuro para no mezclarse con las de verdad.
  const nueva = async (empieza, extra = {}) => {
    const r = await servicio.from("sesiones").insert({ clase_id: clase.id, empieza, duracion_min: 50, aforo: 2, ...extra }).select("id").single();
    if (r.error) throw r.error;
    return r.data.id;
  };
  const sesion = await nueva(new Date(Date.now() + 400 * DIA).toISOString());
  const sesionCancelada = await nueva(new Date(Date.now() + 401 * DIA).toISOString(), { cancelada: true });
  const sesionPasada = await nueva("2000-01-01T10:00:00Z");

  const [ana, luis, eva, basico, pausado, sinPlan] = await Promise.all([
    usuario("ana", { plan_id: plan["Premium"] }),
    usuario("luis", { plan_id: plan["Premium"] }),
    usuario("eva", { plan_id: plan["Élite"] }),
    usuario("basico", { plan_id: plan["Básico"] }),
    usuario("pausado", { plan_id: plan["Premium"], estado: "pausado" }),
    usuario("sinplan", {}),
  ]);

  console.log("Quién puede reservar:");
  comprobar("el plan Básico no incluye clases", (await reservar(basico, sesion)) === "plan_sin_clases");
  comprobar("sin plan no se puede reservar", (await reservar(sinPlan, sesion)) === "plan_sin_clases");
  comprobar("una cuenta en pausa no puede reservar", (await reservar(pausado, sesion)) === "no_activo");
  comprobar("no se reserva una clase cancelada", (await reservar(ana, sesionCancelada)) === "cancelada");
  comprobar("no se reserva una clase que ya empezó", (await reservar(ana, sesionPasada)) === "pasada");
  comprobar("no se reserva una clase que no existe", (await reservar(ana, 999_999_999)) === "no_existe");

  console.log("La última plaza (aforo de 2, tres personas a la vez):");
  const resultados = await Promise.all([reservar(ana, sesion), reservar(luis, sesion), reservar(eva, sesion)]);
  const bien = resultados.filter((r) => r === "ok").length;
  const completa = resultados.filter((r) => r === "completa").length;
  comprobar(`entran 2 y la tercera recibe «completa»`, bien === 2 && completa === 1, resultados.join(", "));

  const { data: vista } = await ana.cliente.from("sesiones_con_plazas").select("ocupadas, aforo").eq("id", sesion).single();
  comprobar("la web ve 2 plazas ocupadas de 2", vista.ocupadas === 2 && vista.aforo === 2, JSON.stringify(vista));

  const personas = [ana, luis, eva];
  const dentro = personas.filter((_, i) => resultados[i] === "ok");
  const fuera = personas.find((_, i) => resultados[i] === "completa");

  console.log("Duplicados y cancelaciones:");
  comprobar("no se puede reservar dos veces la misma clase", (await reservar(dentro[0], sesion)) === "ya_reservada");
  comprobar("quien no tiene plaza no puede cancelar", (await cancelar(fuera, sesion)) === "sin_reserva");
  comprobar("se puede cancelar la propia reserva", (await cancelar(dentro[0], sesion)) === "ok");
  comprobar("la plaza liberada la coge otra persona", (await reservar(fuera, sesion)) === "ok");
  comprobar("y quien canceló ya no cabe", (await reservar(dentro[0], sesion)) === "completa");

  console.log("Privacidad y atajos:");
  const { data: mias } = await dentro[1].cliente.from("reservas").select("socio_id");
  comprobar("un socio solo ve sus propias reservas", mias.length > 0 && mias.every((r) => r.socio_id === dentro[1].id));
  const directo = await basico.cliente.from("reservas").insert({ sesion_id: sesion, socio_id: basico.id });
  comprobar("no se puede crear una reserva saltándose la función", Boolean(directo.error));
  const ajena = await fuera.cliente.from("reservas").update({ estado: "cancelada" }).eq("socio_id", dentro[1].id).select("id");
  comprobar("no se puede cancelar la reserva de otra persona", Boolean(ajena.error) || ajena.data.length === 0);
  const aforo = await ana.cliente.from("sesiones").update({ aforo: 99 }).eq("id", sesion).select("id");
  comprobar("un socio no puede cambiar el aforo", Boolean(aforo.error) || aforo.data.length === 0);
  const generar = await ana.cliente.rpc("generar_sesiones", { p_dias: 14 });
  comprobar("un socio no puede generar sesiones", Boolean(generar.error));
} finally {
  await limpiar();
}

const { count } = await servicio.from("perfiles").select("*", { count: "exact", head: true }).like("email", `%@${DOMINIO}`);
comprobar("los usuarios temporales se han borrado", count === 0);
console.log(fallos ? `\n${fallos} comprobaciones han fallado` : "\nTodas las comprobaciones han pasado");
process.exit(fallos ? 1 : 0);
