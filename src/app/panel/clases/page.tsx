import type { Metadata } from "next";
import { BotonGenerarSesiones } from "@/components/botones-clases";
import { FilaSesion, motivoDeBloqueo, porDias } from "@/components/sesiones";
import { Tarjeta, Titulo } from "@/components/ui";
import { EQUIPO, exigirUsuario } from "@/lib/auth";
import { listarSesiones } from "@/lib/datos";

export const metadata: Metadata = { title: "Clases" };

export default async function PaginaClases() {
  const usuario = await exigirUsuario();
  const sesiones = await listarSesiones(7);
  const bloqueo = motivoDeBloqueo(usuario);
  const esEquipo = EQUIPO.includes(usuario.rol);

  return (
    <>
      <Titulo sub="Las clases de los próximos 7 días. Puedes cancelar tu reserva hasta que empiece la clase.">Clases</Titulo>

      {bloqueo ? (
        <p role="note" className="mb-4 rounded-lg border border-aviso/40 bg-aviso/10 px-4 py-3 text-sm text-aviso">
          {bloqueo}
        </p>
      ) : null}

      {usuario.rol === "admin" ? (
        <div className="mb-4">
          <BotonGenerarSesiones />
        </div>
      ) : null}

      {sesiones.length === 0 ? (
        <Tarjeta>
          <p className="text-suave">No hay clases programadas en los próximos 7 días.</p>
        </Tarjeta>
      ) : (
        <div className="space-y-6">
          {porDias(sesiones).map((grupo) => (
            <section key={grupo.dia} aria-label={grupo.dia}>
              <h2 className="mb-2 font-titulo text-xl font-bold uppercase tracking-wide">{grupo.dia}</h2>
              <Tarjeta className="!p-0">
                <ul className="divide-y divide-borde">
                  {grupo.sesiones.map((sesion) => (
                    <FilaSesion key={sesion.id} sesion={sesion} bloqueo={bloqueo} esEquipo={esEquipo} />
                  ))}
                </ul>
              </Tarjeta>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
