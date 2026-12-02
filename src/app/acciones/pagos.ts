"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { enlaceDelPortal, enlaceDePago } from "@/lib/pagos";
import type { EstadoFormulario } from "@/lib/tipos";
import { esquemaPlan } from "@/lib/validacion";

async function origen(): Promise<string> {
  const cabeceras = await headers();
  return cabeceras.get("origin") ?? `http://${cabeceras.get("host") ?? "localhost:3000"}`;
}

/** Lleva al socio a la página de pago de Stripe para suscribirse a un plan. */
export async function suscribirse(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const usuario = await exigirUsuario();
  const revisado = esquemaPlan.safeParse({ plan: datos.get("plan") });
  if (!revisado.success) return { mensaje: "Ese plan no existe." };

  const base = await origen();
  const enlace = await enlaceDePago(usuario, revisado.data.plan, {
    pagado: `${base}/api/stripe/retorno?pago={CHECKOUT_SESSION_ID}`,
    cancelado: `${base}/panel/plan?aviso=cancelado`,
  });
  if ("error" in enlace) return { mensaje: enlace.error };
  redirect(enlace.url);
}

/** Lleva al socio al portal de Stripe: cambiar de plan, de tarjeta o cancelar. */
export async function abrirPortal(): Promise<EstadoFormulario> {
  const usuario = await exigirUsuario();
  const enlace = await enlaceDelPortal(usuario.id, `${await origen()}/api/stripe/retorno`);
  if ("error" in enlace) return { mensaje: enlace.error };
  redirect(enlace.url);
}
