// Prepara Stripe (modo prueba) para Forja Gestión. Se puede ejecutar las veces
// que haga falta: no duplica nada.
//
//   1. Crea en Stripe un producto y un precio mensual por cada plan del gimnasio.
//   2. Apunta en la base de datos qué precio de Stripe corresponde a cada plan.
//   3. Configura el portal del cliente: cambiar de plan, de tarjeta y cancelar.
//
// Uso:  node herramientas/stripe-preparar.mjs
// Necesita en .env.local: STRIPE_SECRET_KEY (sk_test_...) y SUPABASE_SECRET_KEY.

import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "STRIPE_SECRET_KEY"]);

const stripe = new Stripe(entorno.STRIPE_SECRET_KEY);
const supabase = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const APP = "forja-gestion";
const slug = (texto) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_");

const { data: planes, error } = await supabase.from("planes").select("id, nombre, precio_mensual, descripcion").eq("activo", true).order("precio_mensual");
if (error) throw error;

const productos = [];
for (const plan of planes) {
  const clave = `forja_${slug(plan.nombre)}_mensual`;
  const centimos = Math.round(Number(plan.precio_mensual) * 100);

  // El «lookup_key» es un nombre fijo para el precio: permite encontrarlo sin guardar su id.
  const existentes = await stripe.prices.list({ lookup_keys: [clave], active: true, expand: ["data.product"] });
  let precio = existentes.data[0];

  if (precio && precio.unit_amount !== centimos) {
    // El plan ha cambiado de precio: en Stripe un precio no se edita, se crea otro
    // y se le pasa la clave. Quien ya está suscrito sigue con su precio antiguo.
    precio = await stripe.prices.create({
      product: typeof precio.product === "string" ? precio.product : precio.product.id,
      unit_amount: centimos,
      currency: "eur",
      recurring: { interval: "month" },
      lookup_key: clave,
      transfer_lookup_key: true,
    });
    console.log(`  ${plan.nombre}: precio nuevo de ${plan.precio_mensual} €`);
  } else if (!precio) {
    const producto = await stripe.products.create({
      name: `Forja Gym · Plan ${plan.nombre}`,
      description: plan.descripcion || undefined,
      metadata: { app: APP, plan_id: String(plan.id) },
    });
    precio = await stripe.prices.create({
      product: producto.id,
      unit_amount: centimos,
      currency: "eur",
      recurring: { interval: "month" },
      lookup_key: clave,
    });
    console.log(`  ${plan.nombre}: creado en Stripe (${plan.precio_mensual} €/mes)`);
  } else {
    console.log(`  ${plan.nombre}: ya estaba en Stripe`);
  }

  const guardado = await supabase.from("planes").update({ stripe_price_id: precio.id }).eq("id", plan.id);
  if (guardado.error) throw guardado.error;
  productos.push({ product: typeof precio.product === "string" ? precio.product : precio.product.id, prices: [precio.id] });
}

// Portal del cliente: qué puede hacer el socio por su cuenta.
const ajustes = {
  business_profile: { headline: "Forja Gym · Gestiona tu suscripción" },
  features: {
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      proration_behavior: "create_prorations",
      products: productos,
    },
  },
  metadata: { app: APP },
};
const configuraciones = await stripe.billingPortal.configurations.list({ active: true, limit: 20 });
const propia = configuraciones.data.find((c) => c.metadata?.app === APP);
if (propia) {
  await stripe.billingPortal.configurations.update(propia.id, ajustes);
  console.log("  Portal del cliente: actualizado");
} else {
  await stripe.billingPortal.configurations.create(ajustes);
  console.log("  Portal del cliente: creado");
}

console.log(`\nListo: ${planes.length} planes conectados con Stripe en modo prueba.`);
