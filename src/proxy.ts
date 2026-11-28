import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_CLAVE, SUPABASE_URL, supabaseConfigurado } from "@/lib/supabase/config";

/**
 * Se ejecuta antes de cada página. Hace dos cosas:
 *  1. Renueva la sesión de Supabase si está a punto de caducar.
 *  2. Redirige rápido: sin sesión no se entra al panel, y con sesión no se
 *     vuelve a ver el login.
 * Es solo un primer filtro. La comprobación de verdad está en lib/auth.ts y en
 * las reglas de la base de datos.
 */
export async function proxy(request: NextRequest) {
  if (!supabaseConfigurado()) {
    return NextResponse.next();
  }

  let respuesta = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_CLAVE, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(lista) {
        for (const { name, value } of lista) {
          request.cookies.set(name, value);
        }
        respuesta = NextResponse.next({ request });
        for (const { name, value, options } of lista) {
          respuesta.cookies.set(name, value, options);
        }
      },
    },
  });

  // Comprueba la firma de la sesión (y la renueva si hace falta).
  const { data } = await supabase.auth.getClaims();
  const conSesion = Boolean(data?.claims?.sub);
  const ruta = request.nextUrl.pathname;

  if (!conSesion && ruta.startsWith("/panel")) {
    return redirigir(request, respuesta, "/login");
  }
  if (conSesion && (ruta === "/login" || ruta === "/registro")) {
    return redirigir(request, respuesta, "/panel");
  }
  return respuesta;
}

function redirigir(request: NextRequest, origen: NextResponse, destino: string) {
  const url = request.nextUrl.clone();
  url.pathname = destino;
  url.search = "";
  const redireccion = NextResponse.redirect(url);
  // Conserva las cookies de sesión que se hayan renovado en esta petición.
  for (const cookie of origen.cookies.getAll()) {
    redireccion.cookies.set(cookie);
  }
  return redireccion;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
