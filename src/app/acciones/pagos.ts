"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { obtenerOCrearCliente } from "@/lib/pagos";
import { EN_MARCHA, pagosConfigurados, stripe } from "@/lib/stripe";
import { crearClienteServidor } from "@/lib/supabase/servidor";
import type { EstadoFormulario } from "@/lib/tipos";
import { esquemaPlan } from "@/lib/validacion";

const SIN_CONFIGURAR: EstadoFormulario = {
  mensaje: "Los pagos todavía no están configurados. Faltan las claves de Stripe en .env.local.",
};
const ERROR_GENERAL = "No se ha podido conectar con el sistema de pagos. Inténtalo de nuevo.";

async function origen(): Promise<string> {
  const cabeceras = await headers();
  return cabeceras.get("origin") ?? `http://${cabeceras.get("host") ?? "localhost:3000"}`;
}

/** Lleva al socio a la página de pago de Stripe para suscribirse a un plan. */
export async function suscribirse(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const usuario = await exigirUsuario();
  if (!pagosConfigurados()) return SIN_CONFIGURAR;

  const revisado = esquemaPlan.safeParse({ plan: datos.get("plan") });
  if (!revisado.success) return { mensaje: "Ese plan no existe." };

  const supabase = await crearClienteServidor();
  const [{ data: plan }, { data: actual }] = await Promise.all([
    supabase.from("planes").select("id, nombre, stripe_price_id").eq("id", revisado.data.plan).eq("activo", true).maybeSingle(),
    supabase.from("suscripciones").select("estado").eq("socio_id", usuario.id).maybeSingle(),
  ]);
  if (!plan?.stripe_price_id) return { mensaje: "Ese plan todavía no se puede pagar por aquí." };
  // Nunca dos suscripciones a la vez: quien ya tiene una la cambia desde «Gestionar suscripción».
  if (actual && EN_MARCHA.includes(actual.estado)) {
    return { mensaje: "Ya tienes una suscripción. Usa «Gestionar suscripción» para cambiar de plan." };
  }

  let url: string | null = null;
  try {
    const cliente = await obtenerOCrearCliente(usuario);
    const base = await origen();
    const pago = await stripe().checkout.sessions.create({
      mode: "subscription",
      customer: cliente,
      client_reference_id: usuario.id,
      line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
      subscription_data: { metadata: { socio_id: usuario.id } },
      locale: "es",
      success_url: `${base}/api/stripe/retorno?pago={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/panel/plan?aviso=cancelado`,
    });
    url = pago.url;
  } catch (error) {
    console.error("Stripe (suscribirse):", error);
    return { mensaje: ERROR_GENERAL };
  }

  if (!url) return { mensaje: ERROR_GENERAL };
  redirect(url);
}

/** Lleva al socio al portal de Stripe: cambiar de plan, de tarjeta o cancelar. */
export async function abrirPortal(): Promise<EstadoFormulario> {
  const usuario = await exigirUsuario();
  if (!pagosConfigurados()) return SIN_CONFIGURAR;

  const supabase = await crearClienteServidor();
  const { data: perfil } = await supabase.from("perfiles").select("stripe_customer_id").eq("id", usuario.id).single();
  if (!perfil?.stripe_customer_id) return { mensaje: "Todavía no tienes ninguna suscripción que gestionar." };

  let url: string | null = null;
  try {
    // La configuración del portal la crea herramientas/stripe-preparar.mjs.
    const configuraciones = await stripe().billingPortal.configurations.list({ active: true, limit: 20 });
    const propia = configuraciones.data.find((c) => c.metadata?.app === "forja-gestion");
    const portal = await stripe().billingPortal.sessions.create({
      customer: perfil.stripe_customer_id,
      configuration: propia?.id,
      locale: "es",
      return_url: `${await origen()}/api/stripe/retorno`,
    });
    url = portal.url;
  } catch (error) {
    console.error("Stripe (portal):", error);
    return { mensaje: ERROR_GENERAL };
  }

  if (!url) return { mensaje: ERROR_GENERAL };
  redirect(url);
}
