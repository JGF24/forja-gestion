import "server-only";
import type Stripe from "stripe";
import { EN_MARCHA, pagosConfigurados, stripe } from "./stripe";
import { crearClienteServicio } from "./supabase/servicio";

/**
 * Todo lo que escribe en la base de datos a partir de Stripe pasa por aquí.
 * Lo usan dos caminos distintos, que hacen lo mismo:
 *  · el aviso automático de Stripe (webhook), y
 *  · la vuelta del usuario a la web después de pagar.
 * Las funciones se pueden repetir sin problema: guardar dos veces lo mismo
 * deja el mismo resultado.
 */

const idDe = (valor: string | { id: string } | null | undefined): string | null =>
  !valor ? null : typeof valor === "string" ? valor : valor.id;

const fechaDe = (segundos: number | null | undefined): string | null =>
  segundos ? new Date(segundos * 1000).toISOString() : null;

/** A qué socio pertenece un cliente de Stripe. */
async function socioDeCliente(clienteId: string | null, respaldo?: string | null): Promise<string | null> {
  if (clienteId) {
    const { data } = await crearClienteServicio().from("perfiles").select("id").eq("stripe_customer_id", clienteId).maybeSingle();
    if (data) return data.id as string;
  }
  return respaldo ?? null;
}

/** Devuelve el cliente de Stripe del socio; si no tiene, lo crea y lo guarda. */
export async function obtenerOCrearCliente(usuario: { id: string; email: string; nombre: string }): Promise<string> {
  const servicio = crearClienteServicio();
  const { data: perfil } = await servicio.from("perfiles").select("stripe_customer_id").eq("id", usuario.id).single();
  if (perfil?.stripe_customer_id) return perfil.stripe_customer_id as string;

  const cliente = await stripe().customers.create(
    { email: usuario.email, name: usuario.nombre || undefined, metadata: { socio_id: usuario.id } },
    // Si se pulsa dos veces muy seguido, Stripe devuelve el mismo cliente en vez de crear dos.
    { idempotencyKey: `cliente-${usuario.id}` },
  );
  const { error } = await servicio.from("perfiles").update({ stripe_customer_id: cliente.id }).eq("id", usuario.id);
  if (error) throw error;
  return cliente.id;
}

/** Un enlace de Stripe al que mandar al socio, o el motivo por el que no se puede. */
export type Enlace = { url: string } | { error: string; codigo: "sin_configurar" | "plan" | "ya_suscrito" | "sin_cliente" | "stripe" };

const SIN_CONFIGURAR: Enlace = { codigo: "sin_configurar", error: "Los pagos todavía no están configurados. Faltan las claves de Stripe en .env.local." };
const FALLO_DE_STRIPE: Enlace = { codigo: "stripe", error: "No se ha podido conectar con el sistema de pagos. Inténtalo de nuevo." };

/**
 * Crea en Stripe la página de pago para suscribirse a un plan y devuelve su dirección.
 * La usan la web (con un formulario) y la app del móvil (con su API): cambia solo
 * a dónde vuelve el socio al terminar.
 *
 * Quien llama tiene que haber comprobado ya quién es «usuario».
 */
export async function enlaceDePago(
  usuario: { id: string; email: string; nombre: string },
  planId: number,
  vuelta: { pagado: string; cancelado: string },
): Promise<Enlace> {
  if (!pagosConfigurados()) return SIN_CONFIGURAR;

  const servicio = crearClienteServicio();
  const [{ data: plan }, { data: actual }] = await Promise.all([
    servicio.from("planes").select("id, nombre, stripe_price_id").eq("id", planId).eq("activo", true).maybeSingle(),
    servicio.from("suscripciones").select("estado").eq("socio_id", usuario.id).maybeSingle(),
  ]);
  if (!plan) return { codigo: "plan", error: "Ese plan no existe." };
  if (!plan.stripe_price_id) return { codigo: "plan", error: "Ese plan todavía no se puede pagar por aquí." };
  // Nunca dos suscripciones a la vez: quien ya tiene una la cambia desde «Gestionar suscripción».
  if (actual && EN_MARCHA.includes(actual.estado)) {
    return { codigo: "ya_suscrito", error: "Ya tienes una suscripción. Usa «Gestionar suscripción» para cambiar de plan." };
  }

  try {
    const cliente = await obtenerOCrearCliente(usuario);
    const pago = await stripe().checkout.sessions.create({
      mode: "subscription",
      customer: cliente,
      client_reference_id: usuario.id,
      line_items: [{ price: plan.stripe_price_id as string, quantity: 1 }],
      subscription_data: { metadata: { socio_id: usuario.id } },
      locale: "es",
      success_url: vuelta.pagado,
      cancel_url: vuelta.cancelado,
    });
    return pago.url ? { url: pago.url } : FALLO_DE_STRIPE;
  } catch (error) {
    console.error("Stripe (pago):", error);
    return FALLO_DE_STRIPE;
  }
}

/** Dirección del portal de Stripe del socio: cambiar de plan, de tarjeta o cancelar. */
export async function enlaceDelPortal(usuarioId: string, volverA: string): Promise<Enlace> {
  if (!pagosConfigurados()) return SIN_CONFIGURAR;

  const { data: perfil } = await crearClienteServicio().from("perfiles").select("stripe_customer_id").eq("id", usuarioId).single();
  if (!perfil?.stripe_customer_id) return { codigo: "sin_cliente", error: "Todavía no tienes ninguna suscripción que gestionar." };

  try {
    // La configuración del portal la crea herramientas/stripe-preparar.mjs.
    const configuraciones = await stripe().billingPortal.configurations.list({ active: true, limit: 20 });
    const propia = configuraciones.data.find((c) => c.metadata?.app === "forja-gestion");
    const portal = await stripe().billingPortal.sessions.create({
      customer: perfil.stripe_customer_id as string,
      configuration: propia?.id,
      locale: "es",
      return_url: volverA,
    });
    return portal.url ? { url: portal.url } : FALLO_DE_STRIPE;
  } catch (error) {
    console.error("Stripe (portal):", error);
    return FALLO_DE_STRIPE;
  }
}

/** Pone al día todo lo del socio preguntándole a Stripe. Devuelve false si aún no es cliente. */
export async function sincronizarSocio(usuarioId: string): Promise<boolean> {
  const { data: perfil } = await crearClienteServicio().from("perfiles").select("stripe_customer_id").eq("id", usuarioId).single();
  if (!perfil?.stripe_customer_id) return false;
  await sincronizarCliente(perfil.stripe_customer_id as string);
  return true;
}

/** Lo que importa de una suscripción, en una línea, para saber si ha cambiado. */
const huella = (s: Stripe.Subscription): string =>
  [s.status, s.items.data[0]?.price.id, s.items.data[0]?.current_period_end, s.cancel_at_period_end, s.cancel_at].join("|");

/** Copia a la base de datos el estado actual de una suscripción de Stripe. */
export async function sincronizarSuscripcion(suscripcionId: string): Promise<boolean> {
  // Se le pregunta siempre a Stripe el estado de ahora mismo: así da igual en
  // qué orden lleguen los avisos.
  let suscripcion = await stripe().subscriptions.retrieve(suscripcionId);
  const socio = await socioDeCliente(idDe(suscripcion.customer), suscripcion.metadata?.socio_id);
  if (!socio) return false;

  // Stripe puede mandar dos avisos casi a la vez (por ejemplo «cambiada» y
  // «terminada»). Si los dos se atienden al mismo tiempo, el que leyó antes
  // puede escribir después y dejar guardado un estado viejo. Por eso, después
  // de escribir se vuelve a preguntar: si Stripe ya dice otra cosa, se repite.
  for (let intento = 0; intento < 3; intento += 1) {
    const linea = suscripcion.items.data[0];
    const { error } = await crearClienteServicio().rpc("sincronizar_suscripcion", {
      p_socio: socio,
      p_suscripcion: suscripcion.id,
      p_precio: linea?.price.id ?? "",
      p_estado: suscripcion.status,
      p_periodo_fin: fechaDe(linea?.current_period_end),
      p_cancela_al_final: suscripcion.cancel_at_period_end || Boolean(suscripcion.cancel_at),
    });
    // 23503: el socio_id no está en perfiles (cuenta borrada, o un aviso de una
    // prueba cuyo id no existe en esta base). Un 500 haría que Stripe lo
    // reintente; no hay nada que guardar.
    if (error?.code === "23503") {
      console.error(`Stripe (suscripción ${suscripcion.id}): el socio ${socio} no existe, no se guarda.`);
      return false;
    }
    if (error) throw error;

    const ahora = await stripe().subscriptions.retrieve(suscripcionId);
    if (huella(ahora) === huella(suscripcion)) break;
    suscripcion = ahora;
  }
  return true;
}

/** Guarda (o actualiza) una factura de Stripe en el historial de pagos. */
export async function guardarPago(factura: Stripe.Invoice): Promise<boolean> {
  if (!factura.id) return false;
  const socio = await socioDeCliente(idDe(factura.customer), factura.parent?.subscription_details?.metadata?.socio_id);
  if (!socio) return false;

  const pagada = factura.status === "paid";
  const { error } = await crearClienteServicio()
    .from("pagos")
    .upsert(
      {
        socio_id: socio,
        stripe_invoice_id: factura.id,
        importe: (pagada ? factura.amount_paid : factura.amount_due) / 100,
        moneda: factura.currency,
        estado: factura.status ?? "open",
        fecha: fechaDe(factura.status_transitions?.paid_at) ?? fechaDe(factura.created) ?? new Date().toISOString(),
        url_factura: factura.hosted_invoice_url ?? null,
      },
      { onConflict: "stripe_invoice_id" },
    );
  if (error) throw error;
  return true;
}

/**
 * Pone al día todo lo de un cliente: su suscripción más reciente y sus
 * últimas facturas. Se usa cuando el usuario vuelve de pagar o del portal.
 */
export async function sincronizarCliente(clienteId: string): Promise<void> {
  const [suscripciones, facturas] = await Promise.all([
    stripe().subscriptions.list({ customer: clienteId, status: "all", limit: 10 }),
    stripe().invoices.list({ customer: clienteId, limit: 12 }),
  ]);

  // Primero las terminadas y al final la que está en marcha, para que sea la que quede.
  const orden = [...suscripciones.data].sort((a, b) => a.created - b.created);
  const enMarcha = orden.filter((s) => EN_MARCHA.includes(s.status));
  const elegida = enMarcha.at(-1) ?? orden.at(-1);
  if (elegida) await sincronizarSuscripcion(elegida.id);

  for (const factura of facturas.data) {
    if (factura.status && factura.status !== "draft") await guardarPago(factura);
  }
}

/** Qué hacer con cada aviso que manda Stripe. Devuelve si se ha tratado. */
export async function tratarAviso(aviso: Stripe.Event): Promise<boolean> {
  switch (aviso.type) {
    case "checkout.session.completed": {
      const suscripcion = idDe(aviso.data.object.subscription);
      return suscripcion ? sincronizarSuscripcion(suscripcion) : false;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return sincronizarSuscripcion(aviso.data.object.id);
    case "invoice.paid":
    case "invoice.payment_failed":
      return guardarPago(aviso.data.object);
    default:
      return false;
  }
}
