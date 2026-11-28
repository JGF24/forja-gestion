import type Stripe from "stripe";
import { tratarAviso } from "@/lib/pagos";
import { pagosConfigurados, SECRETO_WEBHOOK, stripe } from "@/lib/stripe";

/**
 * Avisos automáticos de Stripe (webhook). Stripe llama a esta dirección cada
 * vez que pasa algo: un pago, una renovación, una cancelación, una tarjeta
 * que falla... Es la única forma de enterarse de lo que ocurre cuando el
 * socio no está en la web (por ejemplo, la renovación de cada mes).
 *
 * Cualquiera puede llamar a una dirección pública, así que lo primero es
 * comprobar la firma: solo Stripe conoce el secreto con el que se firma.
 */
export async function POST(request: Request) {
  if (!pagosConfigurados() || !SECRETO_WEBHOOK) {
    return new Response("Pagos sin configurar", { status: 503 });
  }

  const firma = request.headers.get("stripe-signature");
  // La firma se calcula sobre el texto exacto recibido: no se puede leer como JSON antes.
  const cuerpo = await request.text();

  let aviso: Stripe.Event;
  try {
    aviso = await stripe().webhooks.constructEventAsync(cuerpo, firma ?? "", SECRETO_WEBHOOK);
  } catch {
    return new Response("Firma no válida", { status: 400 });
  }

  try {
    const tratado = await tratarAviso(aviso);
    return Response.json({ recibido: true, tratado });
  } catch (error) {
    console.error(`Stripe (webhook ${aviso.type}):`, error);
    // Con un 500 Stripe lo vuelve a intentar más tarde.
    return new Response("Error al tratar el aviso", { status: 500 });
  }
}
