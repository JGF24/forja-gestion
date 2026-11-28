// Datos de conexión con Supabase. Salen de .env.local (ver .env.example).
// La clave "publishable" es pública por diseño: lo que protege los datos son
// las reglas de seguridad por filas (RLS) de la base de datos.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_CLAVE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function supabaseConfigurado(): boolean {
  return SUPABASE_URL.startsWith("https://") && SUPABASE_CLAVE.length > 20;
}
