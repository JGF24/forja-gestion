import "server-only";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_CLAVE, SUPABASE_URL } from "./supabase/config";

/**
 * Lo común de las «puertas» que usa la app del móvil (src/app/api/app/…).
 *
 * La web sabe quién eres por una cookie. Una app no tiene cookies: manda en
 * cada llamada su «llave de acceso» de Supabase (cabecera Authorization) y
 * aquí se comprueba con Supabase que es buena y de quién es.
 */

// La versión web de la app vive en otra dirección, así que se permite llamar
// desde cualquier origen. No hay riesgo: no se usan cookies, y sin la llave de
// acceso estas puertas no hacen nada.
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export const responder = (cuerpo: unknown, status = 200) =>
  NextResponse.json(cuerpo, { status, headers: { ...CORS, "Cache-Control": "no-store" } });

export const preflight = () => new NextResponse(null, { status: 204, headers: CORS });

export type UsuarioDeApp = { id: string; email: string; nombre: string };

/** Quién llama, según su llave de acceso. null si no trae llave o no vale. */
export async function usuarioDeApp(request: NextRequest): Promise<UsuarioDeApp | null> {
  const llave = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!llave) return null;

  // Cliente que actúa «como ese usuario»: la base de datos le aplica sus reglas.
  const supabase = createClient(SUPABASE_URL, SUPABASE_CLAVE, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${llave}` } },
  });
  const { data, error } = await supabase.auth.getUser(llave);
  if (error || !data.user) return null;

  const { data: perfil } = await supabase.from("perfiles").select("id, email, nombre").eq("id", data.user.id).maybeSingle();
  return perfil ? { id: perfil.id as string, email: perfil.email as string, nombre: perfil.nombre as string } : null;
}

// A dónde puede volver el socio después de pagar: solo a la app.
//  · forjaapp://  la app instalada
//  · exp://       la app abierta con Expo Go, mientras se desarrolla
//  · localhost    la versión web en el ordenador
//  · y las direcciones que se pongan en APP_WEB_ORIGENES (la versión web publicada)
const ORIGENES_WEB = (process.env.APP_WEB_ORIGENES ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);

/**
 * Comprueba que la dirección de vuelta es de la app. Sin esto, alguien podría
 * usar esta web para mandar a la gente a una página suya («redirección abierta»).
 */
export function vueltaPermitida(direccion: unknown): direccion is string {
  if (typeof direccion !== "string" || direccion.length > 500) return false;
  if (/^(forjaapp|exp|exps):\/\/[^\s]*$/.test(direccion)) return true;
  try {
    const url = new URL(direccion);
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return true;
    return url.protocol === "https:" && ORIGENES_WEB.includes(url.origin);
  } catch {
    return false;
  }
}

/** Añade «aviso=…» a la dirección de vuelta, respetando lo que ya traiga. */
export function conAviso(direccion: string, aviso: string): string {
  return `${direccion}${direccion.includes("?") ? "&" : "?"}aviso=${encodeURIComponent(aviso)}`;
}
