// Crea en Stripe (modo prueba) el aviso («webhook») que apunta a la web publicada
// y guarda su secreto en .env.local como STRIPE_WEBHOOK_SECRET_PRODUCCION.
// Si ya había un aviso para esa dirección, lo sustituye: Stripe solo enseña el
// secreto en el momento de crearlo.
//
// Uso:  node herramientas/stripe-webhook.mjs https://tu-dominio
// Después: node herramientas/publicar-cloudflare.mjs --secretos

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import Stripe from "stripe";
import { exigir, leerEntorno } from "./entorno.mjs";

const web = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https:\/\//.test(web)) {
  console.error("Indica la dirección de la web publicada, con https://");
  process.exit(1);
}

const entorno = leerEntorno();
exigir(entorno, ["STRIPE_SECRET_KEY"]);
const stripe = new Stripe(entorno.STRIPE_SECRET_KEY);
const url = `${web}/api/stripe/webhook`;

const existentes = await stripe.webhookEndpoints.list({ limit: 100 });
for (const aviso of existentes.data.filter((a) => a.url === url)) {
  await stripe.webhookEndpoints.del(aviso.id);
}

const aviso = await stripe.webhookEndpoints.create({
  url,
  description: "Forja Gestión (web publicada)",
  enabled_events: [
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "invoice.paid",
    "invoice.payment_failed",
  ],
});

// Se guarda sin enseñarlo. Si ya había una línea, se cambia; si no, se añade.
const archivo = new URL("../.env.local", import.meta.url);
const linea = `STRIPE_WEBHOOK_SECRET_PRODUCCION=${aviso.secret}`;
const texto = readFileSync(archivo, "utf8");
if (/^STRIPE_WEBHOOK_SECRET_PRODUCCION=.*$/m.test(texto)) {
  writeFileSync(archivo, texto.replace(/^STRIPE_WEBHOOK_SECRET_PRODUCCION=.*$/m, linea));
} else {
  appendFileSync(archivo, `\n# Secreto del aviso de Stripe de la web publicada (lo crea herramientas/stripe-webhook.mjs).\n${linea}\n`);
}
console.log(`Aviso creado para ${url}. Secreto guardado en .env.local.`);
