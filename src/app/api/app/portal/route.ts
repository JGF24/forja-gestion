import type { NextRequest } from "next/server";
import { z } from "zod";
import { preflight, responder, usuarioDeApp, vueltaPermitida } from "@/lib/app";
import { enlaceDelPortal } from "@/lib/pagos";

/** La app pide aquí el portal de Stripe: cambiar de plan, de tarjeta o cancelar. */
const esquema = z.object({ vuelta: z.string() });

export const OPTIONS = preflight;

export async function POST(request: NextRequest) {
  const usuario = await usuarioDeApp(request);
  if (!usuario) return responder({ error: "Tu sesión ha caducado. Vuelve a entrar." }, 401);

  const revisado = esquema.safeParse(await request.json().catch(() => ({})));
  if (!revisado.success || !vueltaPermitida(revisado.data.vuelta)) return responder({ error: "Datos no válidos." }, 400);

  const volverA = `${request.nextUrl.origin}/api/app/vuelta?aviso=actualizado&a=${encodeURIComponent(revisado.data.vuelta)}`;
  const enlace = await enlaceDelPortal(usuario.id, volverA);

  if ("error" in enlace) return responder({ error: enlace.error }, enlace.codigo === "sin_cliente" ? 409 : 503);
  return responder({ url: enlace.url });
}
