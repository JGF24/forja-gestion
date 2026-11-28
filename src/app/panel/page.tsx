import type { Metadata } from "next";
import Link from "next/link";
import { ESTILO_BOTON, EtiquetaEstado, Tarjeta, Titulo, dia, euros, fecha, hora } from "@/components/ui";
import { EQUIPO, exigirUsuario } from "@/lib/auth";
import { misProximasReservas, resumenSocios } from "@/lib/datos";

export const metadata: Metadata = { title: "Panel" };

export default async function PaginaPanel() {
  const usuario = await exigirUsuario();
  const esEquipo = EQUIPO.includes(usuario.rol);
  const nombre = usuario.nombre.split(" ")[0] || "socio";

  return (
    <>
      <Titulo sub={esEquipo ? "Así va el gimnasio hoy." : "Aquí tienes tu plan y tus datos."}>Hola, {nombre}</Titulo>

      {esEquipo ? <ResumenEquipo /> : null}

      <ProximasClases />

      <div className="grid gap-4 sm:grid-cols-2">
        <Tarjeta>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Tu plan</h2>
          {usuario.plan ? (
            <>
              <p className="mt-2 font-titulo text-3xl font-bold uppercase">{usuario.plan.nombre}</p>
              <p className="text-forja">{euros(Number(usuario.plan.precio_mensual))} al mes</p>
            </>
          ) : (
            <>
              <p className="mt-2 font-titulo text-3xl font-bold uppercase">Sin plan</p>
              <p className="text-suave">Elige uno y empieza hoy.</p>
            </>
          )}
          <Link href="/panel/plan" className={`${ESTILO_BOTON.secundario} mt-5`}>
            {usuario.plan ? "Ver mi plan y mis pagos" : "Elegir un plan"}
          </Link>
        </Tarjeta>

        <Tarjeta>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Tu cuenta</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Estado</dt>
              <dd>
                <EtiquetaEstado estado={usuario.estado} />
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Socio desde</dt>
              <dd>{fecha(usuario.fecha_alta)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-suave">Email</dt>
              <dd className="truncate">{usuario.email}</dd>
            </div>
          </dl>
          <Link href="/panel/perfil" className={`${ESTILO_BOTON.secundario} mt-5`}>
            Cambiar mis datos
          </Link>
        </Tarjeta>
      </div>
    </>
  );
}

async function ProximasClases() {
  const proximas = (await misProximasReservas()).filter((sesion) => !sesion.cancelada).slice(0, 3);

  return (
    <Tarjeta className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-suave">Tus próximas clases</h2>
        <Link href="/panel/clases" className="text-sm font-semibold text-forja hover:underline">
          Ver el horario →
        </Link>
      </div>
      {proximas.length === 0 ? (
        <p className="mt-3 text-suave">No tienes ninguna clase reservada.</p>
      ) : (
        <ul className="mt-3 divide-y divide-borde">
          {proximas.map((sesion) => (
            <li key={sesion.id} className="flex items-baseline justify-between gap-4 py-2.5">
              <span className="font-semibold">{sesion.clase}</span>
              <span className="text-sm text-suave">
                {dia(sesion.empieza)}, {hora(sesion.empieza)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

async function ResumenEquipo() {
  const resumen = await resumenSocios();
  const datos = [
    { etiqueta: "Socios activos", valor: String(resumen.activos) },
    { etiqueta: "Ingresos previstos al mes", valor: euros(resumen.ingresos) },
    { etiqueta: "En pausa", valor: String(resumen.pausados) },
    { etiqueta: "Activos sin plan", valor: String(resumen.sinPlan) },
  ];

  return (
    <section aria-label="Resumen del gimnasio" className="mb-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {datos.map((dato) => (
          <Tarjeta key={dato.etiqueta}>
            <p className="text-sm text-suave">{dato.etiqueta}</p>
            <p className="mt-1 font-titulo text-3xl font-bold tabular-nums">{dato.valor}</p>
          </Tarjeta>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
        <Link href="/panel/socios" className="text-sm font-semibold text-forja hover:underline">
          Ver todos los socios →
        </Link>
        <Link href="/panel/estadisticas" className="text-sm font-semibold text-forja hover:underline">
          Ver las estadísticas →
        </Link>
      </div>
    </section>
  );
}
