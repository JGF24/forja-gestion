# Forja Gestión

> **English:** Full web app for a gym (Forja Gym, fictional): a member area and a staff panel with user accounts and three roles (member, trainer and administrator), class bookings with seat limits, monthly fees paid with Stripe, statistics, and bookings that also come in from a WhatsApp bot. Built with Next.js, TypeScript, Supabase and Stripe, and deployed on Cloudflare. Public demo with no sign-up and invented data: https://forja-gestion.julian-dev-es.workers.dev. The rest of this README is in Spanish.

Aplicación web completa para un gimnasio (Forja Gym, negocio ficticio): área de socios y panel de gestión para el equipo, con usuarios, roles y base de datos.

Es el proyecto para aprender lo que piden los encargos grandes: inicio de sesión, permisos, base de datos, panel de administración y pagos.

**Demo pública:** https://forja-gestion.julian-dev-es.workers.dev · se entra sin registro, como socio o como entrenador, y todos los datos son inventados.

## Qué hace (las 4 fases)

- **Registro e inicio de sesión** con email y contraseña.
- **Tres roles:** socio, entrenador y administrador. El primer usuario que se registra es el administrador.
- **Área del socio:** ve su plan y su estado, y cambia su nombre y su teléfono.
- **Panel del equipo:** resumen (socios activos, ingresos previstos, pausas), lista de socios con buscador y filtro, y ficha de cada socio.
- **Solo el administrador** cambia el plan, el estado y el rol de un socio.
- **Clases y reservas:** horario de los próximos 7 días con las plazas que quedan, reservar y cancelar con un clic, y «Mis reservas».
- **Aforo sin fallos:** si varias personas piden la última plaza a la vez, solo entra una. Lo garantiza la base de datos, no la web.
- **Reglas de las reservas:** hace falta una cuenta activa y un plan con clases (el Básico no las incluye); no se reserva dos veces la misma clase, ni una clase cancelada o ya empezada.
- **Para el equipo:** lista de asistentes de cada clase. El administrador puede cancelar una clase y completar el horario.
- **Horario automático:** cada noche se crean solas las sesiones que faltan para tener dos semanas por delante.
- **Pagos de la cuota con Stripe (modo prueba):** el socio elige plan en «Mi plan», paga con tarjeta en la página de Stripe y al volver ya tiene el plan activo. La cuota se cobra sola cada mes.
- **Gestionar la suscripción:** cambiar de plan, cambiar de tarjeta, cancelar y ver las facturas, desde el portal de Stripe.
- **Historial de pagos:** el socio ve los suyos y el equipo ve los de cada socio en su ficha.
- **El plan depende del pago:** si la tarjeta falla no se activa nada; si se cancela, el plan dura hasta el final del mes pagado y luego se quita solo.
- **Estadísticas para el equipo:** cifras principales y cuatro gráficos (altas por mes, socios por plan, plazas reservadas por día según el canal y ocupación de cada clase), con los mismos datos en tabla.
- **Conexión con el bot de WhatsApp:** el bot reserva, lista y cancela a través de esta web. Un socio que escribe por WhatsApp reserva con su cuenta; quien no es socio reserva su clase de prueba, y el gimnasio la ve como un contacto nuevo. El aforo es uno solo para la web y para el bot.
- **Seguridad en la base de datos:** las reglas (RLS) deciden qué filas ve y cambia cada usuario, así que aunque alguien se salte la web no puede leer ni tocar datos ajenos.

## Cómo está hecho

| Archivo o carpeta | Para qué sirve |
|---|---|
| `supabase/migrations/` | Las tablas, los roles y las reglas de seguridad de la base de datos. |
| `src/proxy.ts` | Se ejecuta antes de cada página: renueva la sesión y hace las redirecciones rápidas. |
| `src/lib/auth.ts` | Quién ha iniciado sesión y qué rol tiene (`exigirUsuario`, `exigirRol`). |
| `src/lib/datos.ts` | Las consultas a la base de datos. |
| `src/lib/stripe.ts` | La conexión con Stripe y si los pagos están configurados. |
| `src/lib/pagos.ts` | Copia en la base de datos lo que dice Stripe: suscripciones y pagos. |
| `src/app/api/stripe/` | `webhook` recibe los avisos de Stripe; `retorno` es adonde vuelve el socio después de pagar. |
| `src/lib/app.ts` | Lo común de las puertas de la app del móvil: quién llama (por su llave de acceso) y a dónde puede volver. |
| `src/app/api/app/` | Las puertas de la app del móvil: `pago`, `portal`, `sincronizar` y `vuelta`. |
| `src/app/api/demo/sesion/` | Entrega a la app la sesión de la cuenta de demostración. |
| `src/lib/bot.ts` | La clave del bot y qué datos se le aceptan. |
| `src/app/api/bot/reservas/` | La puerta por la que el bot de WhatsApp reserva, lista y cancela. |
| `src/lib/validacion.ts` | Qué datos se aceptan en cada formulario. |
| `src/app/acciones/` | Lo que pasa al enviar un formulario (entrar, registrarse, guardar cambios). |
| `src/app/(acceso)/` | Páginas de login y registro. |
| `src/app/panel/` | El área privada: inicio, clases, mis reservas, mi plan, mis datos, socios, fichas y estadísticas. |
| `src/components/` | Piezas de la interfaz: formularios, menú, tarjetas, etiquetas y gráficos (`graficos.tsx`, sin librerías). |
| `tests/` | Pruebas de la validación de los formularios. |
| `herramientas/socios-ejemplo.mjs` | Crea socios, entrenadores, reservas, cuatro semanas de historial y clases de prueba de ejemplo. |
| `herramientas/probar-reservas.mjs` | Comprueba las reglas de las reservas contra la base de datos real (19 comprobaciones). |
| `herramientas/stripe-preparar.mjs` | Crea los planes y el portal del cliente en Stripe y los conecta con la base de datos. |
| `herramientas/probar-pagos.mjs` | Prueba los pagos de punta a punta con tarjetas de prueba (23 comprobaciones). |
| `herramientas/probar-app-api.mjs` | Prueba las puertas de la app del móvil, con un pago de prueba de verdad (22 comprobaciones). |
| `herramientas/probar-bot.mjs` | Prueba la conexión con el bot haciendo sus mismas llamadas (30 comprobaciones). |
| `herramientas/publicar-cloudflare.mjs` | Compila y publica la web en Cloudflare sin meter las claves en el paquete. |
| `herramientas/stripe-webhook.mjs` | Crea en Stripe el aviso que apunta a la web publicada. |
| `herramientas/probar-demo.mjs` | Comprueba que las cuentas de demostración entran sin contraseña y no ven datos reales (33 comprobaciones). |
| `src/lib/demo.ts` | Las cuentas de demostración y el interruptor de la demo pública. |

Tecnologías: Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4, Supabase (PostgreSQL y autenticación), Stripe y Zod.

## Ponerlo en marcha

1. Crea una cuenta gratis en [supabase.com](https://supabase.com) y un proyecto nuevo.
2. Ejecuta los archivos de `supabase/migrations/` en la base de datos (con `npx supabase db push`, o pegándolo en el SQL Editor de Supabase).
3. Copia `.env.example` como `.env.local` y rellena la dirección del proyecto y la clave pública. Para los pagos, rellena también las tres claves del apartado «Pagos» (ver más abajo).
4. Instala y arranca:

```powershell
npm install
npm run dev
```

5. Abre http://localhost:3000 y regístrate: el primer usuario será el administrador.
6. Opcional: `node herramientas/socios-ejemplo.mjs` crea 2 entrenadores y 20 socios ficticios para que el panel tenga contenido (instrucciones dentro del archivo). Con `--borrar` los quita.

## Comprobaciones

```powershell
npm test          # pruebas de validación
npm run typecheck # tipos de TypeScript (antes: npx next typegen)
npm run lint      # revisor de código
npm run build     # compilación de producción
```

Las reglas de las reservas se prueban contra la base de datos de verdad, con usuarios temporales que se borran al terminar. Hace falta la clave secreta del proyecto (Supabase → Project Settings → API keys) en `.env.local`, como `SUPABASE_SECRET_KEY`:

```powershell
node herramientas/probar-reservas.mjs
```

Los pagos se prueban igual, con la web arrancada en otra ventana (`npm run dev`):

```powershell
node herramientas/probar-pagos.mjs
```

Crea un socio temporal, le cobra con las tarjetas de prueba de Stripe, manda a la web los avisos firmados y comprueba que la base de datos queda como debe. Al terminar lo borra todo, también en Stripe. Solo funciona con una clave de pruebas (`sk_test_`).

Y la conexión con el bot, también con la web arrancada:

```powershell
node herramientas/probar-bot.mjs
```

## Cómo se evita pasarse del aforo

La reserva no la hace la web con un «miro cuántas plazas quedan y, si hay, guardo». Entre el mirar y el guardar se podría colar otra persona. La hace una función de la base de datos (`reservar`, en `supabase/migrations/`) que bloquea la fila de la sesión con `for update`, cuenta las plazas y guarda la reserva, todo en un solo paso. Quien llega a la vez espera su turno y se encuentra la clase ya completa.

## Pagos con Stripe

### Prepararlo (una sola vez)

1. Crea una cuenta en [stripe.com](https://stripe.com). No hace falta activarla: el modo prueba funciona desde el primer momento y no mueve dinero real.
2. En [dashboard.stripe.com/test/apikeys](https://dashboard.stripe.com/test/apikeys) copia la **clave secreta** (empieza por `sk_test_`, no la `pk_test_`) y pégala en `.env.local` detrás de `STRIPE_SECRET_KEY=`.
3. En `STRIPE_WEBHOOK_SECRET=` pon cualquier texto largo que empiece por `whsec_`. En tu ordenador solo lo usa la prueba automática.
4. Ejecuta `node herramientas/stripe-preparar.mjs`. Crea en Stripe un producto por cada plan y configura el portal del cliente. Se puede repetir sin duplicar nada; si cambias el precio de un plan, vuelve a ejecutarlo.

### Probarlo a mano

En «Mi plan», pulsa «Suscribirme» y paga con una tarjeta de prueba, con cualquier fecha futura y cualquier CVC:

| Tarjeta | Qué pasa |
|---|---|
| `4242 4242 4242 4242` | El pago funciona. |
| `4000 0000 0000 0002` | La tarjeta se rechaza. |
| `4000 0025 0000 3155` | Pide la confirmación del banco (3D Secure). |

### Cómo funciona

- La web nunca ve la tarjeta. El socio paga en una página de Stripe (Checkout) y gestiona su suscripción en otra (el portal del cliente).
- Stripe es quien manda. La base de datos solo guarda una copia de la suscripción y de los pagos, y esa copia solo la puede escribir el servidor, con la función `sincronizar_suscripcion`. Un socio no puede regalarse un plan aunque se salte la web.
- La copia se actualiza por dos caminos: cuando el socio vuelve de Stripe (`/api/stripe/retorno`) y cuando Stripe avisa por su cuenta (`/api/stripe/webhook`), por ejemplo en la renovación de cada mes o si falla una tarjeta.
- Cada aviso lleva una firma, y los que no la traen bien se rechazan. Ante un aviso, la web no se fía de lo que trae: vuelve a preguntar a Stripe cómo está la suscripción. Así da igual que los avisos lleguen repetidos o desordenados.

### Al publicarlo en internet

En tu ordenador los avisos de Stripe no llegan, porque Stripe no puede llamar a `localhost`; por eso existe el camino de vuelta. En una web publicada hay que:

1. En Stripe → Desarrolladores → Webhooks, añadir la dirección `https://tu-dominio/api/stripe/webhook` con estos eventos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` e `invoice.payment_failed`.
2. Copiar el secreto que da Stripe para esa dirección (`whsec_...`) en la variable `STRIPE_WEBHOOK_SECRET` del servidor.
3. Para cobrar de verdad, activar la cuenta de Stripe y cambiar la clave de pruebas por la real (`sk_live_`).

## Conexión con el bot de WhatsApp

El bot es otra aplicación (`Desktop\Freelance\plantillas\whatsapp-bot`). No entra en la base de datos: llama a esta web y se identifica con una clave que solo conocen los dos. Es la forma habitual de conectar dos sistemas.

### Prepararlo

1. En `.env.local` de esta web, pon una clave larga y al azar en `BOT_API_KEY` (mínimo 24 caracteres).
2. En `.env.local` del bot, pon `FORJA_API_URL=http://localhost:3000` y esa misma clave en `FORJA_API_KEY`.
3. Arranca las dos: esta web con `npm run dev` (puerto 3000) y el bot con `npm run dev -- -p 3001`.
4. Abre http://localhost:3001 y reserva una clase en el simulador. Aparecerá en la lista de asistentes de esa clase y en «Estadísticas».

### Las llamadas que acepta

Todas van a `/api/bot/reservas` con la cabecera `Authorization: Bearer <clave>`.

| Llamada | Para qué | Datos |
|---|---|---|
| `GET` | Próximas reservas de quien escribe | `canal`, `contacto` |
| `POST` | Reservar | `canal`, `contacto`, `nombre`, `fecha`, `hora`, `clase` |
| `DELETE` | Cancelar | `canal`, `contacto`, `sesion` |

La respuesta trae un código: `ok`, `completa`, `ya_reservada`, `prueba_usada`, `plan_sin_clases`, `no_activo`, `no_existe`... El bot lo traduce a un mensaje.

### Cómo funciona

- **Una sola regla, dos puertas.** La reserva de un socio la hace la misma función de la base de datos (`reservar_socio`) venga de la web o del bot. Por eso el aforo y las normas no pueden ser distintos en un sitio y en otro.
- **Quién es socio.** En WhatsApp el teléfono lo garantiza Meta. Si coincide con el de la ficha de un socio, la reserva va a su cuenta. Los teléfonos se comparan solo por sus cifras, así que da igual que estén escritos con espacios o con +34. Si el mismo número está en dos fichas, no se asigna a ninguna.
- **Quién no es socio.** Reserva una clase de prueba (tabla `pruebas`), una por persona. Ocupa plaza como cualquier otra reserva.
- **El simulador web del bot** siempre reserva como clase de prueba: desde una página pública nadie puede hacerse pasar por un socio.
- **Lo que no puede hacer nadie más.** Las funciones del bot solo las puede llamar el servidor con la clave secreta de Supabase; un socio con su sesión no puede usarlas ni ver las clases de prueba.

## Estadísticas

La página «Estadísticas» (solo para el equipo) no descarga las tablas para sumarlas: llama a la función `estadisticas_panel` de la base de datos, que hace las cuentas y devuelve solo los totales.

Los gráficos están hechos con HTML y CSS, sin librerías. Al pasar el ratón o al llegar con el teclado sale el dato exacto, y debajo de cada uno están los mismos datos en una tabla. Los dos colores de las series se han comprobado para que se distingan también con daltonismo.

Para tener algo que ver, `node herramientas/socios-ejemplo.mjs` crea cuatro semanas de clases ya dadas con sus reservas y unas cuantas clases de prueba.

## La app del móvil

Los socios tienen también una app (`Desktop\Proyectos\forja-app`). Lee y reserva directamente en la base de datos, con las mismas reglas que la web. Para lo que necesita un servidor, llama a estas puertas:

| Puerta | Para qué |
|---|---|
| `POST /api/demo/sesion` | Entrar con la cuenta de demostración (solo con la demo activa). |
| `POST /api/app/pago` | Pedir la página de pago de Stripe para suscribirse a un plan. |
| `POST /api/app/portal` | Pedir el portal de Stripe (cambiar de plan o de tarjeta, cancelar). |
| `POST /api/app/sincronizar` | Poner al día la suscripción al volver de Stripe. |
| `GET /api/app/vuelta` | Reenviar a la app al volver de Stripe. |

- **Sin cookies.** La app manda en cada llamada su llave de acceso de Supabase (cabecera `Authorization`), y `src/lib/app.ts` comprueba con Supabase que es buena y de quién es.
- **Volver solo a la app.** La dirección de vuelta tiene que ser de la app (`forjaapp://`, Expo Go, `localhost` o las que se pongan en `APP_WEB_ORIGENES`). Sin esa comprobación, alguien podría usar esta web para mandar a la gente a una página suya.
- **El mismo código de pago.** La web y la app crean el pago con las mismas funciones (`enlaceDePago` y `enlaceDelPortal`, en `src/lib/pagos.ts`); solo cambia a dónde se vuelve al terminar.

Se prueban con la web arrancada: `node herramientas/probar-app-api.mjs`.

### La cuenta de la demo se limpia sola

La cuenta de socio de la demo la usa cualquiera. Si un visitante prueba el pago y elige el plan Básico (sin clases), el siguiente no podría reservar. Por eso, al entrar alguien en la demo, si la suscripción de prueba lleva más de media hora sin tocarse, se cancela en Stripe y la cuenta vuelve a su estado inicial: plan Premium, sin suscripción y sin pagos (`src/lib/demo-reinicio.ts` y la función `demo_reiniciar_socio` de la base de datos).

## Demo pública

La web publicada deja entrar sin registrarse, con dos botones del login: «Entrar como socio» y «Entrar como entrenador». Se activa con `DEMO_PUBLICA=si`.

Abrir una aplicación al público obliga a pensar tres cosas que en local no importan:

- **Sin contraseña que se pueda cambiar.** Las cuentas de demostración no tienen contraseña conocida. Al pulsar el botón, el servidor pide a Supabase un enlace de acceso de un solo uso con la clave secreta y lo canjea él mismo; el visitante solo recibe la sesión abierta. Si hubiera una contraseña pública, el primer gracioso la cambiaría y dejaría fuera a los demás.
- **Solo datos inventados.** Los perfiles y las clases de prueba tienen una marca `demo`. Las reglas de la base de datos hacen que una cuenta de demostración del equipo solo vea filas con esa marca: nunca el perfil, las reservas ni los pagos de una persona real, aunque llame a la base de datos por su cuenta. El equipo de verdad lo sigue viendo todo.
- **Que no se estropee ni envejezca.** Una cuenta de demostración no puede cambiar sus datos. Y cada noche la función `demo_mantener` (programada con pg_cron) cancela las reservas que dejaron los visitantes, hace que los socios de ejemplo reserven las clases del día siguiente y, algunas noches, apunta una clase de prueba. Sin eso los gráficos se quedarían vacíos a las dos semanas.

Las cuentas las crea `node herramientas/socios-ejemplo.mjs`, y todo esto se comprueba con la web arrancada:

```powershell
node herramientas/probar-demo.mjs
```

Registrarse con un email propio no funciona en la demo: el correo de Supabase sin configurar solo envía a los miembros del proyecto. Para un cliente real se conecta un servicio de correo (Resend, por ejemplo) en Supabase → Authentication → SMTP.

## Publicación

- **Código:** repositorio privado en GitHub.
- **Web:** Cloudflare Workers, con el adaptador OpenNext (`@opennextjs/cloudflare`). La configuración está en `wrangler.jsonc` y `open-next.config.ts`. Entra en el plan gratuito.
- **Avisos de Stripe:** `node herramientas/stripe-webhook.mjs https://la-direccion` crea en Stripe el aviso que apunta a la web publicada y guarda su secreto en `.env.local` (`STRIPE_WEBHOOK_SECRET_PRODUCCION`).

Para publicar una versión nueva, desde la carpeta del proyecto:

```powershell
git add -A
git commit -m "Qué has cambiado"
git push
node herramientas/publicar-cloudflare.mjs
```

### Las claves no viajan dentro del código

El adaptador de Cloudflare mete en el paquete todo lo que encuentra en los archivos `.env`. Si se compilara con `.env.local` a la vista, las claves secretas irían dentro del código publicado. Por eso `publicar-cloudflare.mjs` aparta `.env.local` mientras compila, deja solo los valores públicos y, antes de subir nada, comprueba que en el paquete no se ha colado el nombre de ninguna clave. Las claves secretas se mandan después como «secretos» de Cloudflare, que se guardan cifrados.

### Lo que hay que saber de Cloudflare con Next.js

- Al compilar salen dos avisos: el filtro de sesión (`proxy.ts`) y los «Cache Components» tienen soporte experimental en Cloudflare. Con esta aplicación funcionan: se comprobó pasando todas las pruebas (`probar-demo`, `probar-bot`, `probar-pagos`) contra la web publicada, con `WEB_URL=https://la-direccion` delante.
- El adaptador avisa de que en Windows no garantiza el resultado. Aquí compila y funciona; si un día falla, la alternativa es compilar desde WSL.
- Antes de subir a una versión nueva de Next.js, conviene mirar que el adaptador ya la admite.
- La otra opción habitual es Vercel, que es quien hace Next.js y lo soporta todo sin adaptador. No se usó porque en noviembre de 2026 las cuentas nuevas no podían crear el plan gratuito.

### Un fallo que solo apareció al publicar

En local Stripe no puede mandar avisos, así que las pruebas los imitaban de uno en uno. Con la web publicada, Stripe manda varios casi a la vez, y dos que se atienden al mismo tiempo pueden cruzarse: el que leyó antes escribe después y deja guardado un estado viejo (por ejemplo, un plan que ya estaba cancelado). Se corrigió en `sincronizarSuscripcion`: después de escribir vuelve a preguntar a Stripe y, si ya dice otra cosa, repite.

## Equipo de agentes de Claude Code

El proyecto trae un equipo de cuatro agentes en `.claude/agents/`, como el del curso de agentes de MoureDev:

| Agente | Qué hace | Puede | Modelo |
|---|---|---|---|
| `orquestador` | Jefe de equipo: planifica, reparte y comprueba. No escribe código. | Leer y buscar; llamar a Explore, implementador, tester y revisor | Opus |
| `implementador` | Hace el cambio de código que se le encarga, y nada más. | Todo (leer, editar, ejecutar) | Sonnet |
| `tester` | Escribe y ejecuta pruebas. Si el fallo está en la app, lo explica en vez de arreglarlo. | Escribir solo en `tests/` y `herramientas/probar-*.mjs` | Sonnet |
| `revisor` | Revisa con contexto limpio y responde `APTO` o `NO APTO`. | Solo leer y buscar | Opus |

Cada agente empieza con el contexto vacío: solo sabe lo que le pasa quien lo llama, y al terminar devuelve un resumen. Así la conversación principal no se llena y el revisor no se deja llevar por lo que pensó el implementador.

**Cómo se usa:**

- Un agente suelto, desde cualquier sesión de Claude Code: escribe `@` y elígelo (por ejemplo, `@revisor revisa src/lib/datos.ts`), o pídelo con palabras («pásale el revisor»).
- El equipo entero, desde una terminal en esta carpeta: `claude --agent orquestador`. A partir de ahí solo hablas con el orquestador y él llama a los demás en orden (implementador → tester → revisor), con dos vueltas de corrección como mucho.

**Lo que no depende de las instrucciones:**

- `.claude/hooks/solo-pruebas.mjs` bloquea al tester si intenta escribir fuera de sus carpetas, aunque se le olvide la regla.
- `.claude/hooks/solo-comandos-de-prueba.mjs` hace lo mismo con Bash: el tester solo puede ejecutar los comandos de `comandos-tester.json` (pruebas, `node herramientas/probar-*.mjs`, git de consulta) y no puede redirigir a archivos, usar `$(...)` ni heredoc. Se prueba a mano con `echo {"tool_input":{"file_path":"src/lib/datos.ts"}} | node .claude/hooks/solo-pruebas.mjs` (sale con el código 2).
- `.claude/settings.json` prohíbe a cualquier agente leer o cambiar `.env.local` y hacer `git push`, y obliga a preguntar antes de aplicar migraciones, publicar, tocar Stripe o cambiar los datos de ejemplo.

Las prohibiciones se aplican siempre. El hook del tester y los comandos que se dejan sin preguntar (`npm test`, `git diff`…) solo funcionan cuando Claude Code confía en la carpeta: la primera vez que abras `claude` aquí, acepta el aviso de confianza.

## Nota sobre Next.js 16

Esta versión cambia cosas respecto a las anteriores (por ejemplo, `middleware.ts` ahora es `proxy.ts`, y las páginas que leen la sesión van dentro de `<Suspense>`). Antes de tocar algo que no conozcas, mira la guía en `node_modules/next/dist/docs/`.
