import "server-only";
import type Stripe from "stripe";
import { EN_MARCHA, stripe } from "./stripe";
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
