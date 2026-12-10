// Hook del agente tester: solo le deja crear o editar archivos de pruebas.
//
// Claude Code lo ejecuta antes de cada Edit, Write, MultiEdit o NotebookEdit
// del tester (está declarado en .claude/agents/tester.md) y le pasa por la
// entrada estándar un JSON con la herramienta y la ruta del archivo.
//
// Zonas permitidas:
//   tests/                       pruebas de vitest
//   herramientas/probar-*.mjs    pruebas contra la base de datos y la web
//
// Para bloquear se sale con el código 2: Claude Code cancela la edición y le
// enseña al tester el mensaje de la salida de errores. Con el código 0 sigue.
//
// Probarlo a mano:
//   echo {"tool_input":{"file_path":"src/lib/datos.ts"}} | node .claude/hooks/solo-pruebas.mjs
import path from "node:path";

const PERMITIDAS = [/^tests\//, /^herramientas\/probar-[^/]+\.mjs$/];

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
      "El tester solo puede escribir en tests/ y en herramientas/probar-*.mjs. " +
      "Si el fallo está en el código de la aplicación, explícalo en tu respuesta en vez de arreglarlo.\n",
  );
  process.exit(2);
}

let datos;
try {
  datos = JSON.parse(await leerEntrada());
} catch {
  bloquear("no se ha podido leer qué archivo se quiere tocar");
}

const ruta = datos?.tool_input?.file_path ?? datos?.tool_input?.notebook_path;
if (!ruta) bloquear("la edición no dice qué archivo toca");

const proyecto = path.resolve(process.env.CLAUDE_PROJECT_DIR || datos.cwd || process.cwd());
const absoluta = path.resolve(proyecto, ruta);
const relativa = path.relative(proyecto, absoluta).replaceAll("\\", "/");

// Fuera del proyecto (empieza por ../) o en otra unidad (ruta absoluta).
if (relativa.startsWith("../") || path.isAbsolute(relativa)) {
  bloquear(`${ruta} está fuera del proyecto`);
}

// En Windows las mayúsculas no distinguen rutas: TESTS/ es la misma carpeta.
const comparar = process.platform === "win32" ? relativa.toLowerCase() : relativa;
if (!PERMITIDAS.some((zona) => zona.test(comparar))) {
  bloquear(`ha intentado escribir en ${relativa}`);
}

process.exit(0);
