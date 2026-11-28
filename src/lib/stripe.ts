import "server-only";
import Stripe from "stripe";
import { servicioConfigurado } from "./supabase/servicio";

const CLAVE = process.env.STRIPE_SECRET_KEY ?? "";
export const SECRETO_WEBHOOK = process.env.STRIPE_WEBHOOK_SECRET ?? "";

/** Los pagos funcionan si están la clave de Stripe y la clave secreta de Supabase. */
export function pagosConfigurados(): boolean {
  return CLAVE.startsWith("sk_") && servicioConfigurado();
}

/** true si la clave es de pruebas: no se mueve dinero real. */
export function modoPrueba(): boolean {
  return CLAVE.startsWith("sk_test_");
}

let cliente: Stripe | null = null;

/** Cliente de Stripe para el servidor. La clave secreta nunca sale de aquí. */
export function stripe(): Stripe {
  if (!CLAVE.startsWith("sk_")) {
    throw new Error("Falta STRIPE_SECRET_KEY en .env.local");
  }
  cliente ??= new Stripe(CLAVE);
  return cliente;
}

/** Estados de Stripe en los que la suscripción sigue en marcha. */
export const EN_MARCHA = ["active", "trialing", "past_due"];
