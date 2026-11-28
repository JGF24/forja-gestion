import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseConfigurado } from "./supabase/config";
import { crearClienteServidor } from "./supabase/servidor";
import type { Perfil, Rol } from "./tipos";

const CAMPOS_PERFIL =
  "id, nombre, email, telefono, rol, estado, plan_id, fecha_alta, demo, plan:planes(nombre, precio_mensual, incluye_clases)";

/**
 * Usuario que tiene la sesión iniciada, con su perfil, o null si no hay sesión.
 * `cache` hace que en una misma página solo se consulte una vez, aunque lo
 * pidan varios componentes.
 */
export const obtenerUsuario = cache(async (): Promise<Perfil | null> => {
  if (!supabaseConfigurado()) return null;
  const supabase = await crearClienteServidor();

  const { data: sesion } = await supabase.auth.getClaims();
  const id = sesion?.claims?.sub;
  if (!id) return null;

  const { data } = await supabase.from("perfiles").select(CAMPOS_PERFIL).eq("id", id).maybeSingle();
  return (data as Perfil | null) ?? null;
});

/** Para páginas y acciones privadas: si no hay sesión, manda al login. */
export async function exigirUsuario(): Promise<Perfil> {
  const usuario = await obtenerUsuario();
  if (!usuario) redirect("/login");
  return usuario;
}

/** Igual que exigirUsuario, pero además pide uno de los roles indicados. */
export async function exigirRol(roles: readonly Rol[]): Promise<Perfil> {
  const usuario = await exigirUsuario();
  if (!roles.includes(usuario.rol)) redirect("/panel");
  return usuario;
}

export const EQUIPO: readonly Rol[] = ["entrenador", "admin"];
export const SOLO_ADMIN: readonly Rol[] = ["admin"];
