import type { Metadata } from "next";
import Link from "next/link";
import { FilaSesion, porDias } from "@/components/sesiones";
import { ESTILO_BOTON, Tarjeta, Titulo, dia, hora } from "@/components/ui";
import { exigirUsuario } from "@/lib/auth";
import { misProximasReservas, misReservasAnteriores } from "@/lib/datos";

export const metadata: Metadata = { title: "Mis reservas" };

export default async function PaginaReservas() {
  const usuario = await exigirUsuario();
  const [proximas, anteriores] = await Promise.all([misProximasReservas(), misReservasAnteriores(usuario.id)]);

  return (
    <>
      <Titulo sub="Las clases en las que tienes plaza.">Mis reservas</Titulo>

      {proximas.length === 0 ? (
        <Tarjeta>
          <p className="text-suave">No tienes ninguna clase reservada.</p>
          <Link href="/panel/clases" className={`${ESTILO_BOTON.principal} mt-4`}>
            Ver el horario de clases
          </Link>
        </Tarjeta>
      ) : (
        <div className="space-y-6">
          {porDias(proximas).map((grupo) => (
            <section key={grupo.dia} aria-label={grupo.dia}>
              <h2 className="mb-2 font-titulo text-xl font-bold uppercase tracking-wide">{grupo.dia}</h2>
              <Tarjeta className="!p-0">
                <ul className="divide-y divide-borde">
                  {grupo.sesiones.map((sesion) => (
                    <FilaSesion key={sesion.id} sesion={sesion} bloqueo="" esEquipo={false} />
                  ))}
                </ul>
              </Tarjeta>
            </section>
          ))}
        </div>
      )}

      {anteriores.length > 0 ? (
        <section aria-labelledby="anteriores" className="mt-10">
          <h2 id="anteriores" className="mb-2 font-titulo text-xl font-bold uppercase tracking-wide">
            Anteriores
          </h2>
          <Tarjeta className="!p-0">
            <ul className="divide-y divide-borde text-sm">
              {anteriores.map((reserva) => (
                <li key={reserva.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <span>
                    <span className="font-semibold">{reserva.sesion?.clase?.nombre ?? "Clase"}</span>
                    <span className="text-suave">
                      {" · "}
                      {reserva.sesion ? `${dia(reserva.sesion.empieza)}, ${hora(reserva.sesion.empieza)}` : ""}
                    </span>
                  </span>
                  <span className={reserva.estado === "cancelada" || reserva.sesion?.cancelada ? "text-suave" : "text-bien"}>
                    {reserva.estado === "cancelada"
                      ? "Cancelaste la reserva"
                      : reserva.sesion?.cancelada
                        ? "Clase cancelada"
                        : "Tenías plaza"}
                  </span>
                </li>
              ))}
            </ul>
          </Tarjeta>
        </section>
      ) : null}
    </>
  );
}
