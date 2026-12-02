// Publica la web en Cloudflare Workers (con el adaptador OpenNext).
//
// Uso (desde la carpeta del proyecto, con la sesión de Cloudflare abierta: npx wrangler login):
//   node herramientas/publicar-cloudflare.mjs            # compila, sube y manda los secretos
//   node herramientas/publicar-cloudflare.mjs --secretos # solo vuelve a mandar los secretos
//
// Por qué hace falta un script: el adaptador mete dentro del paquete TODO lo que
// encuentra en los archivos .env. Si compilara con .env.local a la vista, las
// claves secretas (y hasta la contraseña de la base de datos) viajarían dentro
// del código. Por eso, mientras compila:
//   - aparta .env.local,
//   - deja un .env.production solo con los valores públicos,
//   - y las claves secretas las manda después como «secretos» de Cloudflare,
//     que se guardan cifrados y solo las ve la web en marcha.
// Los valores no se imprimen nunca.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exigir, leerEntorno } from "./entorno.mjs";

const ruta = (nombre) => fileURLToPath(new URL(`../${nombre}`, import.meta.url));
const LOCAL = ruta(".env.local");
const APARTE = ruta(".env.local.aparte");
const PRODUCCION = ruta(".env.production");
const RAIZ = ruta("");

// Si una ejecución anterior se cortó a medias, .env.local sigue apartado: se devuelve a su sitio.
if (!existsSync(LOCAL) && existsSync(APARTE)) renameSync(APARTE, LOCAL);

const entorno = leerEntorno();
const PUBLICAS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const SECRETAS = ["SUPABASE_SECRET_KEY", "STRIPE_SECRET_KEY", "BOT_API_KEY"];
exigir(entorno, [...PUBLICAS, ...SECRETAS]);

function ejecutar(orden, opciones = {}) {
  console.log(`\n> ${orden}`);
  const resultado = spawnSync(orden, { cwd: RAIZ, shell: true, stdio: opciones.entrada ? ["pipe", "inherit", "inherit"] : "inherit", input: opciones.entrada });
  if (resultado.status !== 0) throw new Error(`Ha fallado: ${orden}`);
}

function mandarSecretos() {
  const secretos = Object.fromEntries(SECRETAS.map((nombre) => [nombre, entorno[nombre]]));
  // El secreto del aviso de Stripe de la web publicada es distinto del de las pruebas en local.
  if (entorno.STRIPE_WEBHOOK_SECRET_PRODUCCION) secretos.STRIPE_WEBHOOK_SECRET = entorno.STRIPE_WEBHOOK_SECRET_PRODUCCION;
  else console.log("\nAviso: falta STRIPE_WEBHOOK_SECRET_PRODUCCION; los avisos de Stripe no se aceptarán hasta ponerlo.");
  // Van por la entrada del programa, sin pasar por ningún archivo.
  ejecutar("npx wrangler secret bulk", { entrada: JSON.stringify(secretos) });
  console.log(`Secretos enviados: ${Object.keys(secretos).join(", ")}`);
}

if (process.argv.includes("--secretos")) {
  mandarSecretos();
  process.exit(0);
}

const habiaProduccion = existsSync(PRODUCCION);
if (habiaProduccion) throw new Error("Ya existe un .env.production: quítalo antes, este script crea el suyo.");

renameSync(LOCAL, APARTE);
try {
  // Valores que no son secretos y que la web necesita en marcha.
  const ajustes = ["DEMO_PUBLICA=si"];
  // La dirección de la demo web de la app del móvil: a dónde se puede volver después de pagar.
  if (entorno.APP_WEB_ORIGENES) ajustes.push(`APP_WEB_ORIGENES=${entorno.APP_WEB_ORIGENES}`);
  writeFileSync(PRODUCCION, [...PUBLICAS.map((nombre) => `${nombre}=${entorno[nombre]}`), ...ajustes, ""].join("\n"));
  ejecutar("npx opennextjs-cloudflare build");

  // Comprobación de seguridad: en el paquete no puede haber quedado el nombre de ninguna clave secreta.
  const empaquetado = readFileSync(ruta(".open-next/cloudflare/next-env.mjs"), "utf8");
  const coladas = [...SECRETAS, "SUPABASE_DB_PASSWORD", "STRIPE_WEBHOOK_SECRET"].filter((nombre) => empaquetado.includes(nombre));
  if (coladas.length) throw new Error(`No se publica: en el paquete se han colado ${coladas.join(", ")}`);

  ejecutar("npx opennextjs-cloudflare deploy");
} finally {
  rmSync(PRODUCCION, { force: true });
  renameSync(APARTE, LOCAL);
}

mandarSecretos();
console.log("\nPublicada.");
