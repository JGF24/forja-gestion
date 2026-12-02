// Prueba las puertas que usa la app del móvil (/api/app/…): que piden la llave
// de acceso, que solo dejan volver a la app, y que el pago y la suscripción
// acaban bien apuntados. Crea un socio temporal y una suscripción de prueba en
// Stripe, y al terminar lo borra todo.
//
// Uso (con la web arrancada en http://localhost:3000):
//   node herramientas/probar-app-api.mjs
// Necesita en .env.local: STRIPE_SECRET_KEY (sk_test_...) y SUPABASE_SECRET_KEY.

import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "STRIPE_SECRET_KEY"]);

const WEB = (entorno.WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const DOMINIO = "app.forjagym.test";
const VUELTA = "forjaapp://plan";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const stripe = new Stripe(entorno.STRIPE_SECRET_KEY);
const servicio = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, opciones);

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

/** Llama a una puerta de la app, con o sin llave. */
async function app(ruta, cuerpo, llave) {
  const respuesta = await fetch(`${WEB}/api/app/${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(llave ? { authorization: `Bearer ${llave}` } : {}) },
    body: JSON.stringify(cuerpo ?? {}),
  });
  return { status: respuesta.status, cors: respuesta.headers.get("access-control-allow-origin"), ...(await respuesta.json().catch(() => ({}))) };
}

async function limpiar() {
  const { data } = await servicio.from("perfiles").select("id, stripe_customer_id").like("email", `%@${DOMINIO}`);
  for (const perfil of data ?? []) {
    if (perfil.stripe_customer_id) await stripe.customers.del(perfil.stripe_customer_id).catch(() => {});
    await servicio.auth.admin.deleteUser(perfil.id);
  }
}

await limpiar();
try {
  // Un socio temporal con su sesión iniciada, como la tendría en la app.
  const email = `socio@${DOMINIO}`;
  const password = randomBytes(18).toString("base64url");
  const alta = await servicio.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre: "Socio de la App" } });
  if (alta.error) throw alta.error;
  const socio = alta.data.user.id;
  const cliente = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opciones);
  const entrada = await cliente.auth.signInWithPassword({ email, password });
  if (entrada.error) throw entrada.error;
  const llave = entrada.data.session.access_token;

  const { data: planes } = await servicio.from("planes").select("id, nombre, stripe_price_id").eq("activo", true);
  const premium = planes.find((p) => p.nombre === "Premium");

  console.log("\nLa llave de acceso");
  comprobar("sin llave no se puede pedir un pago", (await app("pago", { plan: premium.id, vuelta: VUELTA })).status === 401);
  comprobar("con una llave inventada tampoco", (await app("pago", { plan: premium.id, vuelta: VUELTA }, "no-es-una-llave")).status === 401);
  comprobar("ni abrir el portal", (await app("portal", { vuelta: VUELTA })).status === 401);
  comprobar("ni poner al día la suscripción", (await app("sincronizar", {})).status === 401);

  console.log("\nA dónde se vuelve");
  comprobar("no acepta volver a una web cualquiera", (await app("pago", { plan: premium.id, vuelta: "https://ejemplo-malo.com/robar" }, llave)).status === 400);
  comprobar("ni a una dirección rara", (await app("pago", { plan: premium.id, vuelta: "javascript:alert(1)" }, llave)).status === 400);
  const reenviar = async (a, aviso = "pagado") => {
    const r = await fetch(`${WEB}/api/app/vuelta?aviso=${aviso}&a=${encodeURIComponent(a)}`, { redirect: "manual" });
    return { status: r.status, destino: r.headers.get("location") };
  };
  const aLaApp = await reenviar(VUELTA);
  comprobar("la vuelta reenvía a la app con el aviso", aLaApp.status === 302 && aLaApp.destino === "forjaapp://plan?aviso=pagado", JSON.stringify(aLaApp));
  const aExpo = await reenviar("exp://192.168.1.20:8081/--/plan", "cancelado");
  comprobar("y a la app abierta con Expo Go", aExpo.status === 302 && aExpo.destino === "exp://192.168.1.20:8081/--/plan?aviso=cancelado", JSON.stringify(aExpo));
  comprobar("pero no a una web cualquiera", (await reenviar("https://ejemplo-malo.com/")).status === 400);
  comprobar("ni con un aviso inventado", (await reenviar(VUELTA, "<script>")).status === 400);

  console.log("\nPedir el pago");
  comprobar("un plan que no existe se rechaza", (await app("pago", { plan: 999999, vuelta: VUELTA }, llave)).status === 409);
  comprobar("antes de pagar no hay portal que abrir", (await app("portal", { vuelta: VUELTA }, llave)).status === 409);
  const pago = await app("pago", { plan: premium.id, vuelta: VUELTA }, llave);
  comprobar("devuelve la página de pago de Stripe", pago.status === 200 && String(pago.url).startsWith("https://checkout.stripe.com/"), `${pago.status} ${pago.error ?? ""}`);
  comprobar("la respuesta se puede leer desde la versión web de la app (CORS)", pago.cors === "*");

  const { data: perfil } = await servicio.from("perfiles").select("stripe_customer_id").eq("id", socio).single();
  const sesiones = await stripe.checkout.sessions.list({ customer: perfil.stripe_customer_id, limit: 1 });
  const creada = sesiones.data[0];
  comprobar("el pago queda a nombre del socio", creada?.client_reference_id === socio);
  comprobar(
    "al terminar, Stripe vuelve a esta web y de ahí a la app",
    Boolean(creada?.success_url?.startsWith(`${WEB}/api/app/vuelta?aviso=pagado&a=`) && creada?.cancel_url?.includes("aviso=cancelado")),
    creada?.success_url,
  );

  console.log("\nDespués de pagar");
  // Se paga con una tarjeta de prueba, sin pasar por la página (no se puede rellenar desde un script).
  const metodo = await stripe.paymentMethods.attach("pm_card_visa", { customer: perfil.stripe_customer_id });
  await stripe.customers.update(perfil.stripe_customer_id, { invoice_settings: { default_payment_method: metodo.id } });
  await stripe.subscriptions.create({ customer: perfil.stripe_customer_id, items: [{ price: premium.stripe_price_id }], metadata: { socio_id: socio } });

  const alDia = await app("sincronizar", {}, llave);
  comprobar("la app pide poner al día la suscripción", alDia.status === 200 && alDia.ok === true && alDia.cliente === true, JSON.stringify(alDia));
  // El socio lo ve con su propia sesión, como lo vería en la app.
  const { data: suscripcion } = await cliente.from("suscripciones").select("estado, plan_id").eq("socio_id", socio).maybeSingle();
  comprobar("y el socio ve su suscripción activa", suscripcion?.estado === "active" && suscripcion.plan_id === premium.id, JSON.stringify(suscripcion));
  const { data: suyo } = await cliente.from("perfiles").select("plan_id").eq("id", socio).single();
  comprobar("con el plan Premium puesto", suyo?.plan_id === premium.id);
  const { data: pagos } = await cliente.from("pagos").select("importe, estado").eq("socio_id", socio);
  comprobar("y el pago en su historial", pagos?.length === 1 && pagos[0].estado === "paid", JSON.stringify(pagos));

  const otraVez = await app("pago", { plan: premium.id, vuelta: VUELTA }, llave);
  comprobar("con suscripción en marcha no deja suscribirse otra vez", otraVez.status === 409 && /Ya tienes una suscripción/.test(otraVez.error ?? ""), JSON.stringify(otraVez));
  const portal = await app("portal", { vuelta: VUELTA }, llave);
  comprobar("y ahora sí puede abrir el portal de Stripe", portal.status === 200 && String(portal.url).startsWith("https://billing.stripe.com/"), `${portal.status} ${portal.error ?? ""}`);
} finally {
  await limpiar();
}

console.log(fallos === 0 ? "\nTodas las comprobaciones han pasado" : `\nHay ${fallos} comprobaciones que fallan.`);
process.exit(fallos === 0 ? 0 : 1);
