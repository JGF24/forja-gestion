import { NextResponse, type NextRequest } from "next/server";
import { obtenerUsuario } from "@/lib/auth";
import { sincronizarCliente } from "@/lib/pagos";
import { pagosConfigurados, stripe } from "@/lib/stripe";
import { crearClienteServicio } from "@/lib/supabase/servicio";

/**
 * Aquí vuelve el usuario desde Stripe, después de pagar o de salir del portal.
 * Se pone al día su suscripción preguntándole a Stripe y se le lleva a «Mi plan».
 *
 * El aviso automático de Stripe (webhook) hace lo mismo, pero puede tardar unos
 * segundos o no estar configurado en local: con esto el socio ve su plan al momento.
 */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const destino = (aviso: string) => NextResponse.redirect(`${origin}/panel/plan?aviso=${aviso}`);

  const usuario = await obtenerUsuario();
  if (!usuario) return NextResponse.redirect(`${origin}/login`);
  if (!pagosConfigurados()) return destino("error");

  try {
    const pago = searchParams.get("pago");
    if (pago) {
      // Vuelve de pagar. Se comprueba que ese pago es suyo y no de otra persona.
      const sesion = await stripe().checkout.sessions.retrieve(pago);
      if (sesion.client_reference_id !== usuario.id) return destino("error");
    }

    const { data: perfil } = await crearClienteServicio()
      .from("perfiles")
      .select("stripe_customer_id")
      .eq("id", usuario.id)
      .single();
    if (perfil?.stripe_customer_id) await sincronizarCliente(perfil.stripe_customer_id);

    return destino(pago ? "pagado" : "actualizado");
  } catch (error) {
    console.error("Stripe (retorno):", error);
    return destino("error");
  }
}
