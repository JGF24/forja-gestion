import "server-only";
import { CUENTAS_DEMO } from "./demo";
import { pagosConfigurados, stripe } from "./stripe";
import { crearClienteServicio } from "./supabase/servicio";

/**
 * La cuenta de socio de la demo la usa cualquiera. Si un visitante prueba el
 * pago con la tarjeta de prueba, la cuenta se queda con esa suscripción (y si
 * eligió el plan sin clases, el siguiente visitante no podría reservar).
 *
 * Por eso, cada vez que alguien entra en la demo se mira: si la suscripción
 * lleva más de media hora sin tocarse, se cancela en Stripe y la cuenta vuelve
 * a su estado inicial (plan Premium, sin suscripción y sin pagos). Media hora
 * da tiempo de sobra a quien la está probando en ese momento.
 */
const MINUTOS_DE_MARGEN = 30;

export async function reiniciarDemoSiToca(): Promise<void> {
  try {
    const servicio = crearClienteServicio();
    const { data: perfil } = await servicio.from("perfiles").select("id").eq("email", CUENTAS_DEMO.socio).maybeSingle();
    if (!perfil) return;

    const { data: suscripcion } = await servicio
      .from("suscripciones")
      .select("stripe_subscription_id, actualizada")
      .eq("socio_id", perfil.id)
      .maybeSingle();
    if (!suscripcion) return;

    const minutos = (Date.now() - new Date(suscripcion.actualizada as string).getTime()) / 60_000;
    if (minutos < MINUTOS_DE_MARGEN) return;

    // Primero la base de datos: aunque Stripe tarde o falle, la demo ya queda bien.
    const { error } = await servicio.rpc("demo_reiniciar_socio");
    if (error) throw error;

    if (pagosConfigurados()) {
      // Si ya estaba cancelada o no existe, Stripe da un error que no importa.
      await stripe().subscriptions.cancel(suscripcion.stripe_subscription_id as string).catch(() => {});
    }
  } catch (error) {
    // Un fallo aquí no debe impedir entrar en la demo.
    console.error("No se ha podido reiniciar la cuenta de demostración:", error);
  }
}
