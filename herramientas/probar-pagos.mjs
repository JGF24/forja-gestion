// Prueba el circuito de pagos de punta a punta, en modo prueba de Stripe:
// crea un socio temporal y suscripciones de verdad (con tarjetas de prueba),
// manda a la web los avisos firmados como los mandaría Stripe y comprueba que
// la base de datos queda como debe. Al terminar lo borra todo.
//
// Uso (con la web arrancada en http://localhost:3000):
//   node herramientas/probar-pagos.mjs
// Necesita en .env.local: STRIPE_SECRET_KEY (sk_test_...), STRIPE_WEBHOOK_SECRET y SUPABASE_SECRET_KEY.

import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]);

const WEB = entorno.WEB_URL ?? "http://localhost:3000";
const DOMINIO = "pagos.forjagym.test";
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const stripe = new Stripe(entorno.STRIPE_SECRET_KEY);
const servicio = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, opciones);

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

/** Manda a la web un aviso firmado, igual que haría Stripe. */
async function avisar(tipo, objeto, { firma } = {}) {
  const cuerpo = JSON.stringify({
    id: `evt_prueba_${randomBytes(8).toString("hex")}`,
    object: "event",
    api_version: "2026-11-18.endive",
    created: Math.floor(Date.now() / 1000),
    type: tipo,
    data: { object: objeto },
  });
  const cabecera = firma ?? stripe.webhooks.generateTestHeaderString({ payload: cuerpo, secret: entorno.STRIPE_WEBHOOK_SECRET });
  const respuesta = await fetch(`${WEB}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cabecera ? { "stripe-signature": cabecera } : {}) },
    body: cuerpo,
  });
  return respuesta.status;
}

async function usuario(nombre) {
  const email = `${nombre}@${DOMINIO}`;
  const password = randomBytes(18).toString("base64url");
  const alta = await servicio.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre } });
  if (alta.error) throw alta.error;
  const cliente = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opciones);
  const entrada = await cliente.auth.signInWithPassword({ email, password });
  if (entrada.error) throw entrada.error;
  return { id: alta.data.user.id, email, cliente };
}

const estadoEnBD = async (socio) => {
  const [{ data: suscripcion }, { data: perfil }] = await Promise.all([
    servicio.from("suscripciones").select("stripe_subscription_id, estado, plan_id, periodo_fin, cancela_al_final").eq("socio_id", socio).maybeSingle(),
    servicio.from("perfiles").select("plan_id").eq("id", socio).single(),
  ]);
  return { suscripcion, plan: perfil.plan_id };
};

async function limpiar() {
  const { data } = await servicio.from("perfiles").select("id, stripe_customer_id").like("email", `%@${DOMINIO}`);
  for (const perfil of data ?? []) {
    if (perfil.stripe_customer_id) await stripe.customers.del(perfil.stripe_customer_id).catch(() => {});
    await servicio.auth.admin.deleteUser(perfil.id);
  }
}

const viva = await fetch(`${WEB}/login`).then((r) => r.ok).catch(() => false);
if (!viva) {
  console.error(`La web no responde en ${WEB}. Arráncala antes con: npm run dev`);
  process.exit(1);
}

let clienteStripe = null;
try {
  await limpiar();

  const { data: planes } = await servicio.from("planes").select("id, nombre, stripe_price_id");
  const plan = Object.fromEntries(planes.map((p) => [p.nombre, p]));
  if (!plan["Premium"]?.stripe_price_id || !plan["Élite"]?.stripe_price_id) {
    console.error("Los planes no están conectados con Stripe. Ejecuta antes: node herramientas/stripe-preparar.mjs");
    process.exit(1);
  }

  const [socio, otro] = await Promise.all([usuario("socio"), usuario("otro")]);
  clienteStripe = await stripe.customers.create({ email: socio.email, name: "Socio de pruebas", metadata: { socio_id: socio.id } });
  await servicio.from("perfiles").update({ stripe_customer_id: clienteStripe.id }).eq("id", socio.id);

  console.log("Seguridad del webhook:");
  comprobar("un aviso sin firma se rechaza", (await avisar("invoice.paid", { id: "in_falso" }, { firma: "" })) === 400);
  comprobar("un aviso con firma falsa se rechaza", (await avisar("invoice.paid", { id: "in_falso" }, { firma: "t=1,v1=abc" })) === 400);
  comprobar("un aviso de un tipo que no interesa se acepta sin hacer nada", (await avisar("customer.created", { id: clienteStripe.id })) === 200);

  console.log("Tarjeta que falla:");
  const tarjetaMala = await stripe.paymentMethods.attach("pm_card_chargeCustomerFail", { customer: clienteStripe.id });
  const fallida = await stripe.subscriptions.create({
    customer: clienteStripe.id,
    items: [{ price: plan["Premium"].stripe_price_id }],
    default_payment_method: tarjetaMala.id,
    metadata: { socio_id: socio.id },
  });
  comprobar("el aviso llega bien", (await avisar("customer.subscription.created", { id: fallida.id })) === 200);
  let bd = await estadoEnBD(socio.id);
  comprobar("la suscripción queda a medias y el socio NO recibe el plan", bd.suscripcion?.estado === "incomplete" && bd.plan === null, JSON.stringify(bd));

  console.log("Pago correcto:");
  const tarjeta = await stripe.paymentMethods.attach("pm_card_visa", { customer: clienteStripe.id });
  const buena = await stripe.subscriptions.create({
    customer: clienteStripe.id,
    items: [{ price: plan["Premium"].stripe_price_id }],
    default_payment_method: tarjeta.id,
    metadata: { socio_id: socio.id },
  });
  comprobar("Stripe cobra y activa la suscripción", buena.status === "active", buena.status);
  await avisar("customer.subscription.created", { id: buena.id });
  bd = await estadoEnBD(socio.id);
  const enUnMes = bd.suscripcion?.periodo_fin ? (new Date(bd.suscripcion.periodo_fin) - Date.now()) / 86_400_000 : 0;
  comprobar("el socio recibe el plan Premium", bd.suscripcion?.estado === "active" && bd.plan === plan["Premium"].id, JSON.stringify(bd));
  comprobar("la renovación queda apuntada para dentro de un mes", enUnMes > 27 && enUnMes < 32, String(enUnMes));

  const factura = await stripe.invoices.retrieve(typeof buena.latest_invoice === "string" ? buena.latest_invoice : buena.latest_invoice.id);
  await avisar("invoice.paid", factura);
  await avisar("invoice.paid", factura); // repetido a propósito
  await avisar("customer.subscription.created", { id: buena.id });
  const { data: pagos } = await servicio.from("pagos").select("importe, estado, stripe_invoice_id").eq("socio_id", socio.id).eq("stripe_invoice_id", factura.id);
  comprobar("el pago de 45 € queda en el historial", pagos.length === 1 && Number(pagos[0].importe) === 45 && pagos[0].estado === "paid", JSON.stringify(pagos));
  comprobar("un aviso repetido no duplica nada", pagos.length === 1);

  console.log("Avisos atrasados:");
  await stripe.subscriptions.cancel(fallida.id);
  await avisar("customer.subscription.deleted", { id: fallida.id });
  bd = await estadoEnBD(socio.id);
  comprobar("la cancelación de la suscripción vieja no le quita el plan nuevo", bd.suscripcion?.stripe_subscription_id === buena.id && bd.plan === plan["Premium"].id, JSON.stringify(bd));

  console.log("Lo que puede hacer el socio:");
  const { data: mia } = await socio.cliente.from("suscripciones").select("estado");
  const { data: misPagos } = await socio.cliente.from("pagos").select("importe");
  comprobar("ve su suscripción y sus pagos", mia?.length === 1 && misPagos?.length >= 1);
  const { data: ajena } = await otro.cliente.from("suscripciones").select("estado");
  const { data: pagosAjenos } = await otro.cliente.from("pagos").select("importe");
  comprobar("otro socio no ve nada de eso", ajena?.length === 0 && pagosAjenos?.length === 0);
  const regalo = await otro.cliente.from("suscripciones").insert({ socio_id: otro.id, stripe_subscription_id: "sub_inventada", plan_id: plan["Élite"].id, estado: "active" });
  comprobar("nadie puede regalarse una suscripción", Boolean(regalo.error));
  const funcion = await otro.cliente.rpc("sincronizar_suscripcion", { p_socio: otro.id, p_suscripcion: "sub_inventada", p_precio: plan["Élite"].stripe_price_id, p_estado: "active", p_periodo_fin: null, p_cancela_al_final: false });
  comprobar("ni llamando a la función interna", Boolean(funcion.error));
  const pagoFalso = await otro.cliente.from("pagos").insert({ socio_id: otro.id, stripe_invoice_id: "in_inventada", importe: 1, estado: "paid", fecha: new Date().toISOString() });
  comprobar("ni apuntarse un pago", Boolean(pagoFalso.error));
  const cliente = await socio.cliente.from("perfiles").update({ stripe_customer_id: "cus_de_otro" }).eq("id", socio.id).select("id");
  comprobar("ni cambiar su cliente de Stripe", Boolean(cliente.error));

  const { data: sesiones } = await servicio.from("sesiones_con_plazas").select("id, aforo, ocupadas").gt("empieza", new Date().toISOString()).order("empieza").limit(30);
  const libre = sesiones.find((s) => s.ocupadas < s.aforo);
  const reserva = await socio.cliente.rpc("reservar", { p_sesion: libre.id });
  comprobar("con el plan pagado ya puede reservar clases", reserva.data === "ok", String(reserva.data));
  await socio.cliente.rpc("cancelar_reserva", { p_sesion: libre.id });

  console.log("Cambios en la suscripción:");
  await stripe.subscriptions.update(buena.id, { items: [{ id: buena.items.data[0].id, price: plan["Élite"].stripe_price_id }] });
  await avisar("customer.subscription.updated", { id: buena.id });
  bd = await estadoEnBD(socio.id);
  comprobar("al cambiar a Élite, el socio pasa a Élite", bd.plan === plan["Élite"].id, JSON.stringify(bd));

  await stripe.subscriptions.update(buena.id, { cancel_at_period_end: true });
  await avisar("customer.subscription.updated", { id: buena.id });
  bd = await estadoEnBD(socio.id);
  comprobar("si cancela, conserva el plan hasta final de mes", bd.suscripcion?.cancela_al_final === true && bd.plan === plan["Élite"].id, JSON.stringify(bd));

  await stripe.subscriptions.cancel(buena.id);
  await avisar("customer.subscription.deleted", { id: buena.id });
  bd = await estadoEnBD(socio.id);
  comprobar("al terminar la suscripción se queda sin plan", bd.suscripcion?.estado === "canceled" && bd.plan === null, JSON.stringify(bd));
  const sinPlan = await socio.cliente.rpc("reservar", { p_sesion: libre.id });
  comprobar("y ya no puede reservar clases", sinPlan.data === "plan_sin_clases", String(sinPlan.data));
} finally {
  await limpiar();
}

const { count } = await servicio.from("perfiles").select("*", { count: "exact", head: true }).like("email", `%@${DOMINIO}`);
comprobar("los datos temporales se han borrado (también en Stripe)", count === 0);
console.log(fallos ? `\n${fallos} comprobaciones han fallado` : "\nTodas las comprobaciones han pasado");
process.exit(fallos ? 1 : 0);
