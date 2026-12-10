// Prueba las herramientas del asistente contra la base de datos de verdad, sin
// llamar a Claude (no gasta nada). Entra con las cuentas de demostración y lanza
// cada consulta tal como lo haría el agente:
//   - como entrenador: todas tienen que devolver datos;
//   - como socio: la base de datos no debe darle nada del resto del gimnasio,
//     aunque alguien consiguiera saltarse la comprobación de rol de la web.
//
// Uso:  node herramientas/probar-asistente.mjs
// Antes hay que haber creado las cuentas: node herramientas/socios-ejemplo.mjs

import { createClient } from "@supabase/supabase-js";
import { exigir, leerEntorno } from "./entorno.mjs";
// Node ejecuta TypeScript directamente (quita los tipos al vuelo).
import { HERRAMIENTAS, ejecutarHerramienta } from "../src/lib/asistente/herramientas.ts";

const entorno = leerEntorno();
exigir(entorno, ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]);

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const servicio = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.SUPABASE_SECRET_KEY, opciones);

let fallos = 0;
function comprobar(texto, ok, detalle = "") {
  if (!ok) fallos += 1;
  console.log(`${ok ? "  bien " : "  MAL  "} ${texto}${ok || !detalle ? "" : ` → ${detalle}`}`);
}

/** Entra como lo hace la web: enlace de un solo uso pedido con la clave secreta. */
async function entrarSinClave(email) {
  const enlace = await servicio.auth.admin.generateLink({ type: "magiclink", email });
  if (enlace.error) throw enlace.error;
  const cliente = createClient(entorno.NEXT_PUBLIC_SUPABASE_URL, entorno.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, opciones);
  const entrada = await cliente.auth.verifyOtp({ token_hash: enlace.data.properties.hashed_token, type: "magiclink" });
  if (entrada.error) throw entrada.error;
  return cliente;
}

/** Lanza una herramienta y enseña cuánto ocupa lo que le volvería a Claude. */
async function usar(cliente, nombre, entrada) {
  const resultado = await ejecutarHerramienta(cliente, nombre, entrada);
  const datos = resultado.error ? null : JSON.parse(resultado.contenido);
  const tokens = Math.round(resultado.contenido.length / 3.5);
  return { ...resultado, datos, tokens };
}

// Los errores internos de las herramientas se escriben con console.error; aquí se
// guardan para enseñarlos solo si la prueba falla.
const internos = [];
console.error = (linea) => internos.push(String(linea));

console.log("\nComo entrenador de demostración (debe poder consultarlo todo):");
const entrenador = await entrarSinClave("entrenador@acceso.forjagym.test");

const resumen = await usar(entrenador, "resumen_gimnasio", {});
comprobar(`resumen_gimnasio (~${resumen.tokens} tokens)`, !resumen.error && resumen.datos.socios?.activos >= 0, resumen.contenido);
comprobar("  no incluye teléfonos de las clases de prueba", !resumen.contenido.includes("contacto"));

const socios = await usar(entrenador, "buscar_socios", { busqueda: "", estado: "activo", rol: "socio" });
comprobar(`buscar_socios (~${socios.tokens} tokens, ${socios.datos?.total ?? "?"} en total)`, !socios.error && socios.datos.personas.length > 0, socios.contenido);
comprobar("  la lista no lleva email ni teléfono", !/email|telefono/.test(socios.contenido));

const primero = socios.datos?.personas[0];
const porNombre = await usar(entrenador, "buscar_socios", { busqueda: (primero?.nombre ?? "").split(" ")[0], estado: "todos", rol: "todos" });
comprobar("buscar_socios por nombre encuentra a la persona", !porNombre.error && porNombre.datos.personas.some((p) => p.socio_id === primero?.socio_id), porNombre.contenido);

const ficha = await usar(entrenador, "ficha_socio", { socio_id: primero?.socio_id ?? "" });
comprobar(`ficha_socio (~${ficha.tokens} tokens)`, !ficha.error && ficha.datos.socio_id === primero?.socio_id && Array.isArray(ficha.datos.ultimos_cobros), ficha.contenido);

const nadie = await usar(entrenador, "ficha_socio", { socio_id: "00000000-0000-4000-8000-000000000000" });
comprobar("ficha_socio de alguien que no existe avisa, no revienta", nadie.error && nadie.contenido.includes("buscar_socios"), nadie.contenido);

const clases = await usar(entrenador, "clases_proximas", { dias: 7, clase: "" });
comprobar(`clases_proximas (~${clases.tokens} tokens, ${clases.datos?.sesiones.length ?? "?"} sesiones)`, !clases.error && clases.datos.sesiones.length > 0, clases.contenido);

const yoga = await usar(entrenador, "clases_proximas", { dias: 14, clase: "yoga" });
comprobar("clases_proximas filtra por nombre de clase", !yoga.error && yoga.datos.sesiones.every((s) => /yoga/i.test(s.clase)), yoga.contenido);

const conGente = clases.datos?.sesiones.find((s) => s.ocupadas > 0) ?? clases.datos?.sesiones[0];
const asistentes = await usar(entrenador, "asistentes_sesion", { sesion_id: conGente?.sesion_id ?? 0 });
// `ocupadas` sale de una vista security definer que cuenta TODAS las reservas del
// gimnasio, mientras que socios y pruebas pasan por RLS (el entrenador de demo solo
// ve lo de demo). Por eso con datos reales puede haber más ocupadas que personas
// visibles: lo que sí debe cumplirse es que nunca haya más visibles que ocupadas.
const visibles = (asistentes.datos?.socios.length ?? 0) + (asistentes.datos?.pruebas.length ?? 0);
comprobar(
  `asistentes_sesion (~${asistentes.tokens} tokens, ${visibles} visibles de ${conGente?.ocupadas ?? "?"} ocupadas)`,
  !asistentes.error && visibles <= (conGente?.ocupadas ?? -1) && asistentes.datos.sesion?.sesion_id === conGente?.sesion_id,
  asistentes.contenido,
);
comprobar("  la lista de asistentes no lleva email ni teléfono", !/email|telefono|contacto/.test(asistentes.contenido));

// La ficha tiene que enseñar las reservas de quien las tiene (es la consulta más
// enrevesada: reservas → sesiones → clases). Se mira a todo el mundo hasta dar con alguien.
const todos = await usar(entrenador, "buscar_socios", { busqueda: "", estado: "todos", rol: "socio" });
let conReservas = false;
for (const persona of todos.datos?.personas ?? []) {
  const suya = await usar(entrenador, "ficha_socio", { socio_id: persona.socio_id });
  if (suya.error) {
    comprobar(`ficha_socio de ${persona.socio_id}`, false, suya.contenido);
    break;
  }
  if (suya.datos.clases_reservadas_ultimos_30_dias > 0 || suya.datos.proximas_clases.length > 0) {
    conReservas = true;
    break;
  }
}
comprobar("ficha_socio enseña las reservas de quien las tiene", conReservas);

const cobros = await usar(entrenador, "cobros", { dias: 90, estado: "todos" });
comprobar(`cobros (~${cobros.tokens} tokens, ${cobros.datos?.cobros_en_total ?? "?"} cobros)`, !cobros.error && Array.isArray(cobros.datos.mas_recientes), cobros.contenido);

comprobar("  la lista de cobros no lleva email ni teléfono", !/email|telefono|contacto/.test(cobros.contenido));

// Un socio que NO es de demo: el entrenador de demo no debe poder verlo con ficha_socio.
const ajeno = await servicio.from("perfiles").select("id").eq("demo", false).eq("rol", "socio").limit(1).maybeSingle();
if (ajeno.error) {
  comprobar("buscar un socio que no sea de demo", false, ajeno.error.message);
} else if (!ajeno.data) {
  console.log("  (sin comprobar) no hay ningún socio que no sea de demo en la base de datos");
} else {
  const fichaNoDemo = await usar(entrenador, "ficha_socio", { socio_id: ajeno.data.id });
  comprobar("ficha_socio de un socio que no es de demo: el entrenador de demo no lo ve", fichaNoDemo.error && !fichaNoDemo.contenido.includes(ajeno.data.id), fichaNoDemo.contenido);
}

const planes = await usar(entrenador, "planes", {});
comprobar(`planes (~${planes.tokens} tokens)`, !planes.error && planes.datos.planes.length > 0, planes.contenido);

console.log("\nComo socio de demostración (la base de datos no debe darle lo de los demás):");
const socio = await entrarSinClave("socio@acceso.forjagym.test");

const resumenSocio = await usar(socio, "resumen_gimnasio", {});
comprobar("resumen_gimnasio le da error", resumenSocio.error, resumenSocio.contenido);
comprobar("  y el error no cuenta detalles internos", !/exception|estadisticas_panel/i.test(resumenSocio.contenido), resumenSocio.contenido);

const sociosSocio = await usar(socio, "buscar_socios", { busqueda: "", estado: "todos", rol: "todos" });
comprobar("buscar_socios solo le devuelve su propia ficha", !sociosSocio.error && sociosSocio.datos.total === 1, sociosSocio.contenido);

const fichaAjena = await usar(socio, "ficha_socio", { socio_id: primero?.socio_id ?? "" });
comprobar("ficha_socio de otra persona no le devuelve nada", fichaAjena.error, fichaAjena.contenido);

const cobrosSocio = await usar(socio, "cobros", { dias: 90, estado: "todos" });
const idSocio = sociosSocio.datos?.personas[0]?.socio_id;
const cobrosDelSocio = cobrosSocio.datos?.mas_recientes ?? [];
if (cobrosSocio.error) {
  comprobar("cobros solo le devuelve los suyos", false, cobrosSocio.contenido);
} else if (cobrosDelSocio.length === 0) {
  // `every` sobre una lista vacía da true sin comprobar nada: se dice claramente.
  console.log("  ----  cobros solo le devuelve los suyos (sin comprobar: sin pagos)");
} else {
  comprobar(`cobros solo le devuelve los suyos (${cobrosDelSocio.length} pagos)`, !!idSocio && cobrosDelSocio.every((g) => g.socio_id === idSocio), cobrosSocio.contenido);
}

const definicion = Math.round(JSON.stringify(HERRAMIENTAS).length / 3.5);
console.log(`\nLas ${HERRAMIENTAS.length} definiciones de herramientas ocupan ~${definicion} tokens en cada llamada (van en caché).`);

if (fallos) {
  if (internos.length) console.log(`\nErrores internos registrados:\n${internos.join("\n")}`);
  console.log(`\n${fallos} comprobación(es) han fallado.`);
  process.exit(1);
}
console.log("\nTodo bien.");
