import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioSocio } from "@/components/formularios-panel";
import { EstadoSuscripcion, TablaPagos } from "@/components/pagos";
import { EtiquetaEstado, EtiquetaRol, Tarjeta, Titulo, euros, fecha } from "@/components/ui";
import { EQUIPO, exigirRol } from "@/lib/auth";
import { listarPagos, obtenerPlanes, obtenerSocio, obtenerSuscripcion } from "@/lib/datos";

export const metadata: Metadata = { title: "Ficha de socio" };

export default async function PaginaSocio({ params }: PageProps<"/panel/socios/[id]">) {
  const usuario = await exigirRol(EQUIPO);
  const { id } = await params;

  const [socio, planes] = await Promise.all([obtenerSocio(id), obtenerPlanes()]);
  if (!socio) notFound();
  const [suscripcion, pagos] = await Promise.all([obtenerSuscripcion(socio.id), listarPagos(socio.id, 6)]);

  return (
    <>
      <Link href="/panel/socios" className="mb-4 inline-block text-sm font-semibold text-forja hover:underline">
        ← Volver a socios
      </Link>
      <Titulo sub={socio.email}>{socio.nombre || "(sin nombre)"}</Titulo>

      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Tarjeta>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Ficha</h2>
          <dl className="mt-3 space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Plan</dt>
              <dd>{socio.plan ? `${socio.plan.nombre} · ${euros(Number(socio.plan.precio_mensual))}` : "Sin plan"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Estado</dt>
              <dd><EtiquetaEstado estado={socio.estado} /></dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Rol</dt>
              <dd><EtiquetaRol rol={socio.rol} /></dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Teléfono</dt>
              <dd>{socio.telefono || "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Alta</dt>
              <dd>{fecha(socio.fecha_alta)}</dd>
            </div>
          </dl>
        </Tarjeta>

        <Tarjeta>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-suave">Plan, estado y rol</h2>
          {usuario.rol === "admin" ? (
            <FormularioSocio
              socio={{ id: socio.id, rol: socio.rol, estado: socio.estado, plan_id: socio.plan_id }}
              planes={planes.map(({ id, nombre, precio_mensual }) => ({ id, nombre, precio_mensual }))}
              esElMismo={socio.id === usuario.id}
            />
          ) : (
            <p className="text-suave">Solo un administrador puede cambiar el plan, el estado o el rol de un socio.</p>
          )}
          {suscripcion ? (
            <p className="mt-4 text-sm text-suave">
              Este socio paga con suscripción: si le cambias el plan a mano, se volverá a poner el de su suscripción en el próximo aviso de Stripe.
            </p>
          ) : null}
        </Tarjeta>
      </div>

      <Tarjeta className="mt-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Suscripción y pagos</h2>
        <p className="mb-4 mt-2 text-sm">
          <EstadoSuscripcion suscripcion={suscripcion} />
        </p>
        <TablaPagos pagos={pagos} />
      </Tarjeta>
    </>
  );
}
