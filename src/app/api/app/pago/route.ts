import type { NextRequest } from "next/server";
import { z } from "zod";
import { preflight, responder, usuarioDeApp, vueltaPermitida } from "@/lib/app";
import { enlaceDePago } from "@/lib/pagos";

/**
 * La app pide aquí la página de pago de Stripe para suscribirse a un plan.
 * Devuelve la dirección; la app la abre en su navegador.
 */
const esquema = z.object({ plan: z.coerce.number().int().positive(), vuelta: z.string() });

export const OPTIONS = preflight;

export async function POST(request: NextRequest) {
  const usuario = await usuarioDeApp(request);
  if (!usuario) return responder({ error: "Tu sesión ha caducado. Vuelve a entrar." }, 401);

  const revisado = esquema.safeParse(await request.json().catch(() => ({})));
  if (!revisado.success || !vueltaPermitida(revisado.data.vuelta)) return responder({ error: "Datos no válidos." }, 400);

  // Stripe solo acepta direcciones de internet (https) para volver, no las de una
  // app. Por eso vuelve primero a esta web, que reenvía a la app (/api/app/vuelta).
  const paso = (aviso: string) => `${request.nextUrl.origin}/api/app/vuelta?aviso=${aviso}&a=${encodeURIComponent(revisado.data.vuelta)}`;
  const enlace = await enlaceDePago(usuario, revisado.data.plan, { pagado: paso("pagado"), cancelado: paso("cancelado") });

  if ("error" in enlace) return responder({ error: enlace.error }, enlace.codigo === "stripe" || enlace.codigo === "sin_configurar" ? 503 : 409);
  return responder({ url: enlace.url });
}
