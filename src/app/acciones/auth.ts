"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { crearClienteServidor } from "@/lib/supabase/servidor";
import { CUENTAS_DEMO, demoActiva } from "@/lib/demo";
import { reiniciarDemoSiToca } from "@/lib/demo-reinicio";
import { supabaseConfigurado } from "@/lib/supabase/config";
import { crearClienteServicio, servicioConfigurado } from "@/lib/supabase/servicio";
import type { EstadoFormulario } from "@/lib/tipos";
import { erroresPorCampo, esquemaLogin, esquemaRegistro } from "@/lib/validacion";

const SIN_CONFIGURAR: EstadoFormulario = {
  mensaje: "Falta conectar la base de datos. Sigue los pasos del README para configurar Supabase.",
};

export async function iniciarSesion(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  if (!supabaseConfigurado()) return SIN_CONFIGURAR;

  const email = String(datos.get("email") ?? "");
  const revisado = esquemaLogin.safeParse({ email, clave: datos.get("clave") });
  if (!revisado.success) {
    return { errores: erroresPorCampo(revisado.error), valores: { email } };
  }

  const supabase = await crearClienteServidor();
  const { error } = await supabase.auth.signInWithPassword({
    email: revisado.data.email,
    password: revisado.data.clave,
  });

  if (error) {
    const sinConfirmar = error.code === "email_not_confirmed";
    return {
      mensaje: sinConfirmar
        ? "Aún no has confirmado tu email. Abre el enlace que te enviamos al registrarte."
        : "Email o contraseña incorrectos.",
      valores: { email },
    };
  }

  redirect("/panel");
}

export async function registrarse(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  if (!supabaseConfigurado()) return SIN_CONFIGURAR;

  const valores = { nombre: String(datos.get("nombre") ?? ""), email: String(datos.get("email") ?? "") };
  const revisado = esquemaRegistro.safeParse({ ...valores, clave: datos.get("clave") });
  if (!revisado.success) {
    return { errores: erroresPorCampo(revisado.error), valores };
  }

  const origen = (await headers()).get("origin") ?? "";
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.auth.signUp({
    email: revisado.data.email,
    password: revisado.data.clave,
    options: {
      data: { nombre: revisado.data.nombre },
      emailRedirectTo: origen ? `${origen}/auth/confirmar` : undefined,
    },
  });

  if (error) {
    const mensaje =
      error.code === "weak_password"
        ? "Esa contraseña es demasiado fácil. Prueba con otra más larga."
        : error.code === "email_address_not_authorized"
          ? "Esta demostración no envía emails de confirmación a direcciones de fuera. Para probarla, entra con una cuenta de demostración."
        : error.code === "over_email_send_rate_limit"
          ? "Se han enviado demasiados emails seguidos. Espera un poco y vuelve a intentarlo."
          : "No se ha podido crear la cuenta. Inténtalo de nuevo.";
    return { mensaje, valores };
  }

  // Si el proyecto no pide confirmar el email, ya hay sesión y entramos directos.
  if (data.session) redirect("/panel");

  return {
    ok: true,
    mensaje: "Te hemos enviado un email. Abre el enlace que trae para activar tu cuenta.",
  };
}

/**
 * Entra con una cuenta de demostración sin contraseña. El servidor pide un
 * enlace de acceso de un solo uso con la clave secreta y lo canjea él mismo:
 * el visitante solo recibe la sesión ya abierta.
 */
export async function entrarDemo(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const FALLO: EstadoFormulario = { mensaje: "No se ha podido abrir la demostración. Inténtalo de nuevo en un momento." };
  if (!demoActiva() || !servicioConfigurado()) return FALLO;

  const email = datos.get("cuenta") === "entrenador" ? CUENTAS_DEMO.entrenador : CUENTAS_DEMO.socio;
  // Si un visitante anterior dejó la cuenta con una suscripción de prueba, se limpia.
  if (email === CUENTAS_DEMO.socio) await reiniciarDemoSiToca();
  const servicio = crearClienteServicio();
  const supabase = await crearClienteServidor();

  // Si dos visitantes entran a la vez, el enlace del primero deja de valer: se repite una vez.
  let dentro = false;
  for (let intento = 0; intento < 2 && !dentro; intento += 1) {
    const enlace = await servicio.auth.admin.generateLink({ type: "magiclink", email });
    const token = enlace.data?.properties?.hashed_token;
    if (enlace.error || !token) continue;
    const { error } = await supabase.auth.verifyOtp({ token_hash: token, type: "magiclink" });
    dentro = !error;
  }
  if (!dentro) return FALLO;

  redirect("/panel");
}

export async function cerrarSesion() {
  if (supabaseConfigurado()) {
    const supabase = await crearClienteServidor();
    // «local»: cierra solo esta sesión. Sin esto se cerrarían todas las de la
    // cuenta, y la de demostración la usan varias personas a la vez.
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect("/");
}
