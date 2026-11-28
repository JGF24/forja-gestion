import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./config";

const CLAVE_SECRETA = process.env.SUPABASE_SECRET_KEY ?? "";

export function servicioConfigurado(): boolean {
  return CLAVE_SECRETA.length > 20;
}

/**
 * Cliente de Supabase con la clave secreta: se salta las reglas de seguridad.
 * Solo para el servidor y solo para lo que ningún usuario puede hacer por sí
 * mismo: apuntar lo que Stripe confirma (suscripciones y pagos).
 * Nunca debe llegar al navegador; por eso este archivo es "server-only" y la
 * variable no empieza por NEXT_PUBLIC_.
 */
export function crearClienteServicio() {
  if (!servicioConfigurado()) {
    throw new Error("Falta SUPABASE_SECRET_KEY en .env.local");
  }
  return createClient(SUPABASE_URL, CLAVE_SECRETA, { auth: { persistSession: false, autoRefreshToken: false } });
}
