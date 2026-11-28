import type { Pago, Suscripcion } from "@/lib/tipos";
import { euros, fecha } from "./ui";

const EN_MARCHA = ["active", "trialing", "past_due"];

export function suscripcionEnMarcha(suscripcion: Suscripcion | null): boolean {
  return Boolean(suscripcion && EN_MARCHA.includes(suscripcion.estado));
}

/** Frase que explica en qué punto está la suscripción. */
export function EstadoSuscripcion({ suscripcion }: { suscripcion: Suscripcion | null }) {
  if (!suscripcion) return <span className="text-suave">Sin suscripción</span>;

  const hasta = suscripcion.periodo_fin ? fecha(suscripcion.periodo_fin) : "";
  if (suscripcion.estado === "past_due") {
    return <span className="font-semibold text-aviso">El último pago ha fallado. Revisa tu tarjeta para no perder el plan.</span>;
  }
  if (suscripcionEnMarcha(suscripcion)) {
    return suscripcion.cancela_al_final ? (
      <span className="font-semibold text-aviso">Cancelada. No se te volverá a cobrar y conservas el plan hasta el {hasta}.</span>
    ) : (
      <span className="text-bien">Activa. Se renueva el {hasta}.</span>
    );
  }
  if (suscripcion.estado === "incomplete") {
    return <span className="text-aviso">El primer pago está a medias. Termínalo o vuelve a suscribirte.</span>;
  }
  return <span className="text-suave">Terminada. Puedes volver a suscribirte cuando quieras.</span>;
}

const NOMBRE_PAGO: Record<string, { texto: string; color: string }> = {
  paid: { texto: "Pagado", color: "bg-bien/15 text-bien" },
  open: { texto: "Pendiente", color: "bg-aviso/15 text-aviso" },
  uncollectible: { texto: "No cobrado", color: "bg-mal/15 text-mal" },
  void: { texto: "Anulado", color: "bg-panel-2 text-suave" },
};

export function TablaPagos({ pagos }: { pagos: Pago[] }) {
  if (pagos.length === 0) return <p className="text-suave">Todavía no hay ningún pago.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead className="border-b border-borde text-xs uppercase tracking-wider text-suave">
          <tr>
            <th scope="col" className="py-2 pr-4 font-semibold">Fecha</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Importe</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Estado</th>
            <th scope="col" className="py-2 font-semibold">Factura</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {pagos.map((pago) => {
            const estado = NOMBRE_PAGO[pago.estado] ?? { texto: pago.estado, color: "bg-panel-2 text-suave" };
            return (
              <tr key={pago.id}>
                <td className="whitespace-nowrap py-2.5 pr-4">{fecha(pago.fecha)}</td>
                <td className="py-2.5 pr-4 tabular-nums">{euros(pago.importe)}</td>
                <td className="py-2.5 pr-4">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${estado.color}`}>{estado.texto}</span>
                </td>
                <td className="py-2.5">
                  {pago.url_factura ? (
                    <a href={pago.url_factura} target="_blank" rel="noopener noreferrer" className="font-semibold text-forja hover:underline">
                      Ver factura
                    </a>
                  ) : (
                    <span className="text-suave">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
