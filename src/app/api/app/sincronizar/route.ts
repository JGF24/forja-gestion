import type { NextRequest } from "next/server";
import { preflight, responder, usuarioDeApp } from "@/lib/app";
import { sincronizarSocio } from "@/lib/pagos";
import { pagosConfigurados } from "@/lib/stripe";

/**
 * La app llama aquí al volver de Stripe (de pagar o del portal): se le pregunta
 * a Stripe cómo está la suscripción del socio y se apunta en la base de datos.
 *
 * El aviso automático de Stripe (webhook) hace lo mismo, pero puede tardar unos
 * segundos: con esto el socio ve su plan al momento.
 */
export const OPTIONS = preflight;

export async function POST(request: NextRequest) {
  const usuario = await usuarioDeApp(request);
  if (!usuario) return responder({ error: "Tu sesión ha caducado. Vuelve a entrar." }, 401);
  if (!pagosConfigurados()) return responder({ error: "Los pagos no están configurados." }, 503);

  try {
    return responder({ ok: true, cliente: await sincronizarSocio(usuario.id) });
  } catch (error) {
    console.error("Stripe (sincronizar desde la app):", error);
    return responder({ error: "No se ha podido comprobar el pago. Inténtalo de nuevo en un momento." }, 503);
  }
}
