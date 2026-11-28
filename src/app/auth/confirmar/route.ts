import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/servidor";

/**
 * Destino del enlace del email de confirmación. Supabase puede mandar un
 * `code` (lo normal) o un `token_hash` (si se personaliza la plantilla del
 * email); se aceptan los dos. Si todo va bien, deja la sesión iniciada.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const tipo = searchParams.get("type") as EmailOtpType | null;

  const supabase = await crearClienteServidor();
  let correcto = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    correcto = !error;
  } else if (tokenHash && tipo) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
    correcto = !error;
  }

  if (correcto) return NextResponse.redirect(`${origin}/panel`);

  // Con `code`, Supabase ya ha confirmado el email antes de traernos aquí. Si
  // falla el canje es casi siempre porque el enlace se abrió en otro navegador
  // o dispositivo: la cuenta está activa y solo falta iniciar sesión.
  return NextResponse.redirect(`${origin}/login?aviso=${code ? "confirmado" : "enlace"}`);
}
