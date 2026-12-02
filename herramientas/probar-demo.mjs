// Prueba la demo pública: que las cuentas de demostración entran sin contraseña
// y que solo ven datos inventados, nunca los de una persona real.
// Crea una persona «real» temporal con una reserva y una clase de prueba, y
// comprueba que la cuenta de demostración no la ve por ningún lado. Lo borra todo.
//
// Uso (con la web arrancada en http://localhost:3000 y DEMO_PUBLICA=si):
//   node herramientas/probar-demo.mjs
// Antes hay que haber creado las cuentas: node herramientas/socios-ejemplo.mjs

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]);

const WEB = entorno.WEB_URL ?? "http://localhost:3000";
const DOMINIO = "privado.forjagym.test";
const NOMBRE_REAL = "Persona Realdeverdad";
const CONTACTO_REAL = "34699000111";
const DIA = 86_400_000;
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, opciones);
const nuevoCliente = () => createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opciones);

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

async function limpiar() {
  const { data } = await servicio.from("perfiles").select("id").like("email", `%@${DOMINIO}`);
  for (const { id } of data ?? []) await servicio.auth.admin.deleteUser(id);
  await servicio.from("sesiones").delete().gt("empieza", new Date(Date.now() + 300 * DIA).toISOString());
}

/** Entra como lo hace la web: enlace de un solo uso pedido con la clave secreta. */
async function entrarSinClave(email) {
  const enlace = await servicio.auth.admin.generateLink({ type: "magiclink", email });
  if (enlace.error) throw enlace.error;
  const cliente = nuevoCliente();
  const entrada = await cliente.auth.verifyOtp({ token_hash: enlace.data.properties.hashed_token, type: "magiclink" });
  if (entrada.error) throw entrada.error;
  return { id: entrada.data.user.id, cliente };
}

async function usuarioTemporal(nombre, cambios) {
  const email = `${nombre.toLowerCase().replace(/ +/g, ".")}@${DOMINIO}`;
  const password = randomBytes(18).toString("base64url");
  const alta = await servicio.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre } });
  if (alta.error) throw alta.error;
  const id = alta.data.user.id;
  const cambio = await servicio.from("perfiles").update(cambios).eq("id", id);
  if (cambio.error) throw cambio.error;
  const cliente = nuevoCliente();
  const entrada = await cliente.auth.signInWithPassword({ email, password });
  if (entrada.error) throw entrada.error;
  return { id, cliente };
}

/** Pulsa un botón de «Entrar como…» del login, como un navegador sin JavaScript. */
async function entrarPorLaWeb(cuenta) {
  const pagina = await (await fetch(`${WEB}/login`)).text();
  const formulario = pagina.match(/<form[^>]*id="demo"[\s\S]*?<\/form>/)?.[0] ?? "";
  const datos = new FormData();
  for (const [campo] of formulario.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const nombre = campo.match(/name="([^"]*)"/)?.[1];
    const valor = campo.match(/value="([^"]*)"/)?.[1] ?? "";
    if (nombre) datos.append(nombre, valor.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  }
  datos.append("cuenta", cuenta);
  const respuesta = await fetch(`${WEB}/login`, { method: "POST", body: datos, redirect: "manual", headers: { origin: WEB } });
  const cookies = respuesta.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
  return { hayFormulario: formulario !== "", status: respuesta.status, destino: respuesta.headers.get("location") ?? "", cookies };
}

const verPagina = async (ruta, cookies) => {
  const respuesta = await fetch(`${WEB}${ruta}`, { headers: { cookie: cookies }, redirect: "manual" });
  return { status: respuesta.status, texto: await respuesta.text() };
};

await limpiar();
try {
  // --- Lo que hay que esconder: una persona real con su reserva y una clase de prueba real
  const { data: plan } = await servicio.from("planes").select("id").eq("nombre", "Premium").single();
  const { data: clase } = await servicio.from("clases").select("id, duracion_min, aforo").limit(1).single();
  const { data: sesion, error: errorSesion } = await servicio
    .from("sesiones")
    .insert({ clase_id: clase.id, empieza: new Date(Date.now() + 400 * DIA).toISOString(), duracion_min: clase.duracion_min, aforo: clase.aforo })
    .select("id")
    .single();
  if (errorSesion) throw errorSesion;

  const real = await usuarioTemporal(NOMBRE_REAL, { nombre: NOMBRE_REAL, plan_id: plan.id, telefono: "699 000 222" });
  const jefe = await usuarioTemporal("Entrenador Deverdad", { nombre: "Entrenador Deverdad", rol: "entrenador" });
  await servicio.from("reservas").insert({ sesion_id: sesion.id, socio_id: real.id });
  await servicio.from("pruebas").insert({ sesion_id: sesion.id, nombre: NOMBRE_REAL, contacto: CONTACTO_REAL, origen: "whatsapp" });

  console.log("\nLa cuenta de demostración del equipo");
  const demo = await entrarSinClave("entrenador@acceso.forjagym.test");
  const perfiles = await demo.cliente.from("perfiles").select("id, nombre, email, demo");
  comprobar("entra sin contraseña y ve la lista de socios", (perfiles.data?.length ?? 0) > 20, perfiles.error?.message);
  comprobar("todos los perfiles que ve son de demostración", perfiles.data?.every((p) => p.demo) === true);
  comprobar("no ve el perfil de la persona real", !perfiles.data?.some((p) => p.id === real.id));
  const suPerfil = await demo.cliente.from("perfiles").select("id").eq("id", real.id);
  comprobar("tampoco pidiéndolo por su identificador", suPerfil.data?.length === 0);
  const reservas = await demo.cliente.from("reservas").select("id").eq("sesion_id", sesion.id);
  comprobar("no ve la reserva de la persona real", reservas.data?.length === 0);
  const pruebas = await demo.cliente.from("pruebas").select("id, demo").eq("sesion_id", sesion.id);
  comprobar("no ve la clase de prueba real", pruebas.data?.length === 0);
  const todasLasPruebas = await demo.cliente.from("pruebas").select("demo");
  comprobar("sí ve las clases de prueba de ejemplo", (todasLasPruebas.data?.length ?? 0) > 0 && todasLasPruebas.data.every((p) => p.demo));
  const pagos = await demo.cliente.from("pagos").select("socio_id");
  const idsDemo = new Set(perfiles.data?.map((p) => p.id));
  comprobar("solo ve pagos de cuentas de demostración", pagos.error === null && pagos.data.every((p) => idsDemo.has(p.socio_id)));
  const estadisticas = await demo.cliente.rpc("estadisticas_panel");
  comprobar("puede ver las estadísticas", estadisticas.error === null && estadisticas.data?.socios?.activos > 0, estadisticas.error?.message);
  comprobar(
    "en las estadísticas no sale la persona real",
    !JSON.stringify(estadisticas.data ?? {}).includes(NOMBRE_REAL) && !JSON.stringify(estadisticas.data ?? {}).includes(CONTACTO_REAL),
  );
  const cambio = await demo.cliente.from("perfiles").update({ nombre: "Cambiado" }).eq("id", demo.id).select("id");
  comprobar("no puede cambiar sus propios datos", cambio.error !== null || cambio.data?.length === 0);
  const quitarMarca = await demo.cliente.from("perfiles").update({ demo: false }).eq("id", demo.id).select("id");
  comprobar("no puede quitarse la marca de demostración", quitarMarca.error !== null || quitarMarca.data?.length === 0);
  const mantener = await demo.cliente.rpc("demo_mantener");
  comprobar("no puede lanzar el mantenimiento nocturno", mantener.error !== null);

  console.log("\nLa cuenta de demostración del socio");
  const socio = await entrarSinClave("socio@acceso.forjagym.test");
  const loSuyo = await socio.cliente.from("perfiles").select("id");
  comprobar("solo ve su propio perfil", loSuyo.data?.length === 1 && loSuyo.data[0].id === socio.id);
  const cambioSocio = await socio.cliente.from("perfiles").update({ nombre: "Cambiado" }).eq("id", socio.id).select("id");
  comprobar("no puede cambiar sus datos", cambioSocio.error !== null || cambioSocio.data?.length === 0);
  const sinEstadisticas = await socio.cliente.rpc("estadisticas_panel");
  comprobar("no puede ver las estadísticas", sinEstadisticas.error !== null);

  console.log("\nEl equipo de verdad lo sigue viendo todo");
  const visto = await jefe.cliente.from("perfiles").select("id").eq("id", real.id);
  comprobar("un entrenador real ve a la persona real", visto.data?.length === 1);
  const reservaVista = await jefe.cliente.from("reservas").select("id").eq("sesion_id", sesion.id);
  comprobar("y su reserva", reservaVista.data?.length === 1);
  const pruebaVista = await jefe.cliente.from("pruebas").select("id").eq("sesion_id", sesion.id);
  comprobar("y la clase de prueba real", pruebaVista.data?.length === 1);
  const suCambio = await real.cliente.from("perfiles").update({ telefono: "699 000 333" }).eq("id", real.id).select("id");
  comprobar("una persona real sí puede cambiar sus datos", suCambio.error === null && suCambio.data?.length === 1, suCambio.error?.message);

  console.log("\nLos botones del login");
  const comoEntrenador = await entrarPorLaWeb("entrenador");
  comprobar("el login enseña los botones de demostración", comoEntrenador.hayFormulario);
  comprobar("«Entrar como entrenador» abre sesión y lleva al panel", comoEntrenador.status === 303 && comoEntrenador.destino.endsWith("/panel") && comoEntrenador.cookies !== "", `${comoEntrenador.status} ${comoEntrenador.destino}`);
  const socios = await verPagina("/panel/socios", comoEntrenador.cookies);
  comprobar("ve la página de socios con los de ejemplo", socios.status === 200 && socios.texto.includes("Ana López"), String(socios.status));
  comprobar("en esa página no aparece la persona real", !socios.texto.includes(NOMBRE_REAL));
  comprobar("el panel avisa de que es una cuenta de demostración", socios.texto.includes("Cuenta de demostración"));
  const comoSocio = await entrarPorLaWeb("socio");
  comprobar("«Entrar como socio» abre sesión y lleva al panel", comoSocio.status === 303 && comoSocio.destino.endsWith("/panel"), `${comoSocio.status} ${comoSocio.destino}`);
  const vetado = await verPagina("/panel/socios", comoSocio.cookies);
  comprobar("el socio de demostración no entra en la página de socios", vetado.status !== 200 || !vetado.texto.includes("Ana López"));

  // Si un visitante prueba el pago, la cuenta de socio se queda con esa
  // suscripción. Tiene que volver sola a su estado inicial (plan Premium, sin
  // suscripción y sin pagos) para que el siguiente pueda reservar.
  console.log("\nLa cuenta de socio vuelve a su estado inicial");
  const { data: planes } = await servicio.from("planes").select("id, nombre, stripe_price_id");
  const basico = planes.find((plan) => plan.nombre === "Básico");
  const premium = planes.find((plan) => plan.nombre === "Premium");
  const { data: socioDemo } = await servicio.from("perfiles").select("id").eq("email", "socio@acceso.forjagym.test").single();
  const estado = async () => {
    const { data: perfil } = await servicio.from("perfiles").select("plan_id").eq("id", socioDemo.id).single();
    const { data: filas } = await servicio.from("suscripciones").select("socio_id").eq("socio_id", socioDemo.id);
    const { count } = await servicio.from("pagos").select("id", { count: "exact", head: true }).eq("socio_id", socioDemo.id);
    return { plan: perfil.plan_id, suscripciones: filas.length, pagos: count };
  };
  // Como si alguien se hubiera suscrito al plan sin clases (la suscripción no existe en Stripe).
  const suscribir = async (haceMinutos) => {
    await servicio.from("suscripciones").upsert({
      socio_id: socioDemo.id,
      stripe_subscription_id: "sub_prueba_reinicio",
      plan_id: basico.id,
      estado: "active",
      cancela_al_final: false,
      actualizada: new Date(Date.now() - haceMinutos * 60_000).toISOString(),
    });
    await servicio.from("pagos").upsert(
      { socio_id: socioDemo.id, stripe_invoice_id: "in_prueba_reinicio", importe: 29, estado: "paid", fecha: new Date().toISOString() },
      { onConflict: "stripe_invoice_id" },
    );
    await servicio.from("perfiles").update({ plan_id: basico.id }).eq("id", socioDemo.id);
  };
  const entrarComoLaApp = () => fetch(`${WEB}/api/demo/sesion`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cuenta: "socio" }) });

  await suscribir(5);
  await entrarComoLaApp();
  let ahora = await estado();
  comprobar("una suscripción recién hecha no se toca (alguien la está probando)", ahora.plan === basico.id && ahora.suscripciones === 1, JSON.stringify(ahora));

  await suscribir(45);
  await entrarPorLaWeb("entrenador");
  ahora = await estado();
  comprobar("entrar como entrenador no la reinicia", ahora.plan === basico.id && ahora.suscripciones === 1, JSON.stringify(ahora));

  await entrarComoLaApp();
  ahora = await estado();
  comprobar("pasada media hora, al entrar desde la app vuelve a Premium, sin suscripción ni pagos", ahora.plan === premium.id && ahora.suscripciones === 0 && ahora.pagos === 0, JSON.stringify(ahora));

  await suscribir(45);
  await entrarPorLaWeb("socio");
  ahora = await estado();
  comprobar("y lo mismo al entrar desde la web", ahora.plan === premium.id && ahora.suscripciones === 0 && ahora.pagos === 0, JSON.stringify(ahora));

  // El otro camino: el aviso de Stripe de que la suscripción ha terminado.
  const aviso = (estadoDeStripe) =>
    servicio.rpc("sincronizar_suscripcion", {
      p_socio: socioDemo.id,
      p_suscripcion: "sub_prueba_reinicio",
      p_precio: basico.stripe_price_id,
      p_estado: estadoDeStripe,
      p_periodo_fin: new Date(Date.now() + 30 * DIA).toISOString(),
      p_cancela_al_final: false,
    });
  await aviso("active");
  ahora = await estado();
  comprobar("cuando Stripe avisa de una suscripción en marcha, la cuenta pasa a ese plan", ahora.plan === basico.id && ahora.suscripciones === 1, JSON.stringify(ahora));
  await aviso("canceled");
  ahora = await estado();
  comprobar("cuando Stripe avisa de que ha terminado, vuelve a Premium y sin suscripción", ahora.plan === premium.id && ahora.suscripciones === 0, JSON.stringify(ahora));
} finally {
  // Pase lo que pase, la cuenta de socio de la demo se queda en su estado inicial.
  await servicio.rpc("demo_reiniciar_socio");
  await limpiar();
}

console.log(fallos === 0 ? "\nTodo bien." : `\nHay ${fallos} comprobaciones que fallan.`);
process.exit(fallos === 0 ? 0 : 1);
