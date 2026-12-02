import type { Metadata } from "next";
import { BotonPortal, BotonSuscribirse } from "@/components/botones-pagos";
import { EstadoSuscripcion, TablaPagos, suscripcionEnMarcha } from "@/components/pagos";
import { Tarjeta, Titulo, euros, fecha } from "@/components/ui";
import { exigirUsuario } from "@/lib/auth";
import { listarPagos, listarPlanesDePago, obtenerSuscripcion } from "@/lib/datos";
import { modoPrueba, pagosConfigurados } from "@/lib/stripe";

export const metadata: Metadata = { title: "Mi plan" };

const AVISOS: Record<string, { texto: string; bien: boolean }> = {
  pagado: { texto: "Pago recibido. Tu plan ya está activo.", bien: true },
  actualizado: { texto: "Tu suscripción está al día.", bien: true },
  cancelado: { texto: "Has salido del pago sin terminar. No se te ha cobrado nada.", bien: false },
  error: { texto: "No hemos podido comprobar el pago. Si te han cobrado, recarga esta página en un minuto.", bien: false },
};

export default async function PaginaPlan({ searchParams }: PageProps<"/panel/plan">) {
  const usuario = await exigirUsuario();
  const [{ aviso: claveAviso }, planes, suscripcion, pagos] = await Promise.all([
    searchParams,
    listarPlanesDePago(),
    obtenerSuscripcion(usuario.id),
    listarPagos(usuario.id),
  ]);

  const enMarcha = suscripcionEnMarcha(suscripcion);
  // Cancelar no corta el plan en el momento: deja de renovarse y dura hasta el final del mes pagado.
  const cancelada = enMarcha && Boolean(suscripcion?.cancela_al_final);
  const aviso =
    claveAviso === "actualizado" && cancelada
      ? {
          texto: `Suscripción cancelada. No se te volverá a cobrar${suscripcion?.periodo_fin ? ` y conservas el plan hasta el ${fecha(suscripcion.periodo_fin)}` : ""}.`,
          bien: true,
        }
      : typeof claveAviso === "string"
        ? AVISOS[claveAviso]
        : undefined;
  const configurado = pagosConfigurados();

  return (
    <>
      <Titulo sub="Tu suscripción al gimnasio y tus pagos.">Mi plan</Titulo>

      {aviso ? (
        <p
          role={aviso.bien ? "status" : "alert"}
          className={`mb-4 rounded-lg border px-4 py-3 text-sm ${aviso.bien ? "border-bien/40 bg-bien/10 text-bien" : "border-aviso/40 bg-aviso/10 text-aviso"}`}
        >
          {aviso.texto}
        </p>
      ) : null}

      {!configurado ? (
        <p role="note" className="mb-4 rounded-lg border border-aviso/40 bg-aviso/10 px-4 py-3 text-sm text-aviso">
          Los pagos todavía no están configurados: faltan las claves de Stripe en <code>.env.local</code> (pasos en el README).
        </p>
      ) : modoPrueba() ? (
        <p role="note" className="mb-4 rounded-lg border border-borde bg-panel px-4 py-3 text-sm text-suave">
          <strong className="text-texto">Modo de prueba:</strong> no se cobra dinero real. Para pagar usa la tarjeta{" "}
          <code className="text-texto">4242 4242 4242 4242</code>, con cualquier fecha futura y cualquier CVC.
          {suscripcion ? null : " Cuando te suscribas, aparecerá el botón para cambiar de plan o cancelar."}
        </p>
      ) : null}

      <Tarjeta className="mb-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Tu plan</h2>
        <p className="mt-2 font-titulo text-3xl font-bold uppercase">{usuario.plan?.nombre ?? "Sin plan"}</p>
        {usuario.plan ? <p className="text-forja">{euros(Number(usuario.plan.precio_mensual))} al mes</p> : null}
        <p className="mt-3 text-sm">
          {usuario.plan && !suscripcion ? (
            <span className="text-suave">Este plan te lo activaron en recepción. Si te suscribes aquí, el pago será automático cada mes.</span>
          ) : (
            <EstadoSuscripcion suscripcion={suscripcion} />
          )}
        </p>
        {suscripcion ? (
          <div className="mt-4">
            <BotonPortal />
            <p className="mt-2 text-sm text-suave">
              {cancelada
                ? "Ya está cancelada, por eso ahí no verás el botón de cancelar. Si cambias de idea, desde ahí puedes reactivarla."
                : "Desde ahí puedes cambiar de plan o de tarjeta, y cancelar."}
            </p>
          </div>
        ) : null}
      </Tarjeta>

      {enMarcha ? null : (
        <section aria-labelledby="elegir" className="mb-4">
          <h2 id="elegir" className="mb-3 font-titulo text-xl font-bold uppercase tracking-wide">
            Elige tu plan
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {planes.map((plan) => (
              <Tarjeta key={plan.id} className="flex flex-col">
                <h3 className="font-titulo text-2xl font-bold uppercase">{plan.nombre}</h3>
                <p className="mt-1 text-2xl font-bold text-forja">
                  {euros(plan.precio_mensual)}
                  <span className="text-base font-normal text-suave"> /mes</span>
                </p>
                <p className="mt-2 flex-1 text-sm text-suave">{plan.descripcion}</p>
                <p className={`mt-2 text-sm ${plan.incluye_clases ? "text-bien" : "text-suave"}`}>
                  {plan.incluye_clases ? "Incluye clases colectivas" : "No incluye clases colectivas"}
                </p>
                <div className="mt-4">
                  {plan.se_puede_pagar && configurado ? (
                    <BotonSuscribirse planId={plan.id} destacado={plan.nombre === "Premium"} />
                  ) : (
                    <span className="block rounded-lg border border-borde px-4 py-2.5 text-center text-sm font-semibold text-suave">
                      Solo en recepción
                    </span>
                  )}
                </div>
              </Tarjeta>
            ))}
          </div>
          <p className="mt-3 text-sm text-suave">El pago se hace en una página segura de Stripe. Aquí nunca se guardan los datos de tu tarjeta.</p>
        </section>
      )}

      <Tarjeta>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-suave">Historial de pagos</h2>
        <TablaPagos pagos={pagos} />
      </Tarjeta>
    </>
  );
}
