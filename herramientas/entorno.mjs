// Lee .env.local para los scripts de esta carpeta (los valores no se imprimen nunca).
import { readFileSync } from "node:fs";

export function leerEntorno() {
  const texto = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const entorno = Object.fromEntries(
    texto
      .split(/\r?\n/)
      .filter((linea) => linea.includes("=") && !linea.trim().startsWith("#"))
      .map((linea) => [linea.slice(0, linea.indexOf("=")).trim(), linea.slice(linea.indexOf("=") + 1).trim()]),
  );
  // Lo que venga del terminal tiene prioridad sobre el archivo.
  return { ...entorno, ...process.env };
}

/** Comprueba que estén las claves que hacen falta y que Stripe esté en modo prueba. */
export function exigir(entorno, nombres) {
  const faltan = nombres.filter((nombre) => !entorno[nombre]);
  if (faltan.length) {
    console.error(`Faltan en .env.local: ${faltan.join(", ")}`);
    process.exit(1);
  }
  if (nombres.includes("STRIPE_SECRET_KEY") && !entorno.STRIPE_SECRET_KEY.startsWith("sk_test_")) {
    console.error("Este script solo funciona con una clave de pruebas de Stripe (sk_test_...). No se usa nunca con dinero real.");
    process.exit(1);
  }
}
