import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { SUPABASE_CLAVE, SUPABASE_URL } from "./config";

/**
 * Cliente de Supabase para el servidor (páginas, acciones y rutas).
 * Lee la sesión de las cookies del visitante, así que cada consulta se hace
 * "como ese usuario" y la base de datos aplica sus reglas de seguridad.
 */
export async function crearClienteServidor() {
  const almacen = await cookies();
  // Supabase mira la hora actual para saber si la sesión ha caducado. Con esto
  // Next.js sabe que el resultado depende de cada visita y no lo prepara antes.
  await connection();

  return createServerClient(SUPABASE_URL, SUPABASE_CLAVE, {
    cookies: {
      getAll() {
        return almacen.getAll();
      },
      setAll(lista) {
        try {
          for (const { name, value, options } of lista) {
            almacen.set(name, value, options);
          }
        } catch {
          // Desde una página no se pueden escribir cookies. No pasa nada:
          // la sesión se renueva en proxy.ts antes de llegar aquí.
        }
      },
    },
  });
}
