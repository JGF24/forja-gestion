// Hook del agente tester para Bash: solo le deja ejecutar comandos de pruebas
// y de consulta, para que no pueda escribir archivos por esa vía.
//
// El hook solo-pruebas.mjs vigila Edit y Write, pero un comando de Bash puede
// escribir donde quiera (>, tee, sed -i, python - <<EOF...). Este cierra ese
// hueco con una lista de lo permitido: todo lo que no esté en la lista se
// bloquea, aunque sea inofensivo. Mejor un falso bloqueo que un archivo tocado.
//
// Los comandos permitidos están en comandos-tester.json, junto a este archivo.
// Cada trozo del comando (separado por &&, ||, ; o |) tiene que coincidir con
// uno de ellos. Además se bloquea siempre:
//   - redirigir la salida a un archivo (> o >>), salvo a /dev/null o 2>&1;
//   - ejecutar un comando dentro de otro: $( ... ) o `...`;
//   - los heredoc (<<), que sirven para pasar un script entero.
//
// Para bloquear se sale con el código 2 y el motivo en la salida de errores.
//
// Probarlo a mano (desde la carpeta del proyecto):
//   echo {"tool_input":{"command":"npm test"}} | node .claude/hooks/solo-comandos-de-prueba.mjs
import { readFileSync } from "node:fs";

function leerEntrada() {
  return new Promise((resolver) => {
    let texto = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (trozo) => (texto += trozo));
    process.stdin.on("end", () => resolver(texto));
  });
}

function bloquear(motivo) {
  process.stderr.write(
    `Bloqueado por el hook: ${motivo}\n` +
      "Con Bash, el tester solo puede ejecutar pruebas y comandos de consulta (ver .claude/hooks/comandos-tester.json). " +
      "Para crear o cambiar archivos de pruebas usa Edit o Write. Si necesitas otro comando, explica en tu respuesta para qué.\n",
  );
  process.exit(2);
}

// Si la configuración falta o está mal, se bloquea todo: mejor parar que dejar pasar.
let permitidos;
try {
  const config = JSON.parse(readFileSync(new URL("./comandos-tester.json", import.meta.url), "utf8"));
  permitidos = config.comandos.map((comando) => new RegExp(comando));
  if (!permitidos.length) throw new Error("sin comandos");
} catch {
  bloquear("no se ha podido leer .claude/hooks/comandos-tester.json");
}

let datos;
try {
  datos = JSON.parse(await leerEntrada());
} catch {
  bloquear("no se ha podido leer qué comando se quiere ejecutar");
}

const comando = datos?.tool_input?.command;
if (typeof comando !== "string" || !comando.trim()) bloquear("no llega ningún comando");

if (/\$\(|`/.test(comando)) bloquear("no se puede ejecutar un comando dentro de otro ($(...) o `...`)");
if (/<</.test(comando)) bloquear("no se pueden usar heredoc (<<) para pasar scripts");
// Opciones que hacen que un comando permitido escriba un archivo (git diff --output, vitest --outputFile, pytest --junitxml).
if (/--(output|junitxml)/i.test(comando)) bloquear("no se pueden usar opciones que escriben archivos (--output…, --junitxml)");

// Redirecciones: solo se permite tirar la salida (/dev/null, nul, $null) o juntar errores (2>&1).
for (const [, destino] of comando.matchAll(/\d*>>?\s*([^\s;&|]+|&\d)/g)) {
  if (!/^(&\d|\/dev\/null|nul|\$null)$/i.test(destino)) bloquear(`no se puede escribir la salida en un archivo (> ${destino})`);
}

// Cada trozo separado por &&, ||, ; o | (también por saltos de línea) tiene que estar en la lista.
const trozos = comando
  .split(/&&|\|\||[;|\n]/)
  .map((trozo) => trozo.replace(/\d*>>?\s*(&\d|\S+)/g, "").trim())
  // Las variables delante del comando (CI=1 npm test) no cuentan.
  .map((trozo) => trozo.replace(/^(\w+=\S*\s+)+/, ""))
  .filter(Boolean);

for (const trozo of trozos) {
  if (!permitidos.some((permitido) => permitido.test(trozo))) bloquear(`«${trozo}» no está en la lista de comandos permitidos`);
}

process.exit(0);
