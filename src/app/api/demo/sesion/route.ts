import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CUENTAS_DEMO, demoActiva } from "@/lib/demo";
import { reiniciarDemoSiToca } from "@/lib/demo-reinicio";
import { SUPABASE_CLAVE, SUPABASE_URL } from "@/lib/supabase/config";
import { crearClienteServicio, servicioConfigurado } from "@/lib/supabase/servicio";

/**
 * Entrada de demostración para la app del móvil.
 *
 * En la web, el botón «Entrar como socio» deja la sesión en una cookie. Una app
 * no tiene cookies de esta web, así que aquí se le devuelve la sesión (sus dos
 * «llaves»: la de acceso y la de renovación) para que la guarde ella.
 *
 * No da nada que no dé ya el botón de la web: solo funciona con la demo activa
 * y solo abre las cuentas de demostración, que ven datos inventados.
 */

// Cualquier página puede llamar aquí (la versión web de la app vive en otra dirección).
// No hay riesgo: no se usan cookies y la respuesta es la misma para todo el mundo.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

const esquema = z.object({ cuenta: z.enum(["socio", "entrenador"]).default("socio") });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  if (!demoActiva() || !servicioConfigurado()) {
    return NextResponse.json({ error: "La demostración no está activa." }, { status: 404, headers: CORS });
  }
  const revisado = esquema.safeParse(await request.json().catch(() => ({})));
  if (!revisado.success) {
    return NextResponse.json({ error: "Datos no válidos." }, { status: 400, headers: CORS });
  }

  // Si un visitante anterior dejó la cuenta con una suscripción de prueba, se limpia.
  if (revisado.data.cuenta === "socio") await reiniciarDemoSiToca();

  const email = CUENTAS_DEMO[revisado.data.cuenta];
  const servicio = crearClienteServicio();
  // Un cliente sin cookies: la sesión no se guarda aquí, se le entrega a la app.
  const visitante = createClient(SUPABASE_URL, SUPABASE_CLAVE, { auth: { persistSession: false, autoRefreshToken: false } });

  // Si dos personas entran a la vez, el enlace de la primera deja de valer: se repite una vez.
  for (let intento = 0; intento < 2; intento += 1) {
    const enlace = await servicio.auth.admin.generateLink({ type: "magiclink", email });
    const token = enlace.data?.properties?.hashed_token;
    if (enlace.error || !token) continue;
    const { data, error } = await visitante.auth.verifyOtp({ token_hash: token, type: "magiclink" });
    if (!error && data.session) {
      return NextResponse.json(
        { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
        { headers: { ...CORS, "Cache-Control": "no-store" } },
      );
    }
  }
  return NextResponse.json({ error: "No se ha podido abrir la demostración." }, { status: 503, headers: CORS });
}
