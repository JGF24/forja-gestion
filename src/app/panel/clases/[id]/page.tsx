import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BotonEstadoSesion } from "@/components/botones-clases";
import { Tarjeta, Titulo, dia, fecha, hora } from "@/components/ui";
import { EQUIPO, exigirRol } from "@/lib/auth";
import { listarAsistentes, listarPruebas, obtenerSesion } from "@/lib/datos";
import { NOMBRE_ORIGEN } from "@/lib/tipos";

export const metadata: Metadata = { title: "Asistentes" };

export default async function PaginaSesion({ params }: PageProps<"/panel/clases/[id]">) {
  const usuario = await exigirRol(EQUIPO);
  const { id } = await params;

  const sesion = await obtenerSesion(Number(id));
  if (!sesion) notFound();
  // Socios con reserva y, aparte, quien viene a su clase de prueba (reservada por el bot).
  const [asistentes, pruebas] = await Promise.all([listarAsistentes(sesion.id), listarPruebas(sesion.id)]);
  const ocupadas = asistentes.length + pruebas.length;

  return (
    <>
      <Link href="/panel/clases" className="mb-4 inline-block text-sm font-semibold text-forja hover:underline">
        ← Volver a clases
      </Link>
      <Titulo sub={`${dia(sesion.empieza)}, a las ${hora(sesion.empieza)} · ${sesion.duracion_min} min${sesion.entrenador ? ` · con ${sesion.entrenador}` : ""}`}>
        {sesion.clase}
      </Titulo>

      {sesion.cancelada ? (
        <p role="note" className="mb-4 rounded-lg border border-mal/40 bg-mal/10 px-4 py-3 text-sm text-mal">
          Esta clase está cancelada. Las personas apuntadas la ven como cancelada en sus reservas.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Tarjeta className="!p-0">
          <h2 className="border-b border-borde px-5 py-3 text-sm font-semibold uppercase tracking-wider text-suave">
            Asistentes · {ocupadas} de {sesion.aforo}
          </h2>
          {ocupadas === 0 ? (
            <p className="px-5 py-4 text-suave">Todavía no se ha apuntado nadie.</p>
          ) : (
            <ol className="divide-y divide-borde">
              {asistentes.map((asistente, i) => (
                <li key={asistente.id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      <span className="mr-2 text-suave tabular-nums">{i + 1}.</span>
                      {asistente.socio?.nombre || "(sin nombre)"}
                      {asistente.origen !== "web" ? (
                        <span className="ml-2 rounded-full bg-panel-2 px-2 py-0.5 text-xs font-medium text-suave">Por {NOMBRE_ORIGEN[asistente.origen]}</span>
                      ) : null}
                    </p>
                    <p className="truncate text-suave">
                      {asistente.socio?.email}
                      {asistente.socio?.telefono ? ` · ${asistente.socio.telefono}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-suave">Reservó el {fecha(asistente.creada)}</p>
                </li>
              ))}
              {pruebas.map((prueba, i) => (
                <li key={`prueba-${prueba.id}`} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      <span className="mr-2 text-suave tabular-nums">{asistentes.length + i + 1}.</span>
                      {prueba.nombre}
                      <span className="ml-2 rounded-full bg-aviso/15 px-2 py-0.5 text-xs font-medium text-aviso">Clase de prueba</span>
                    </p>
                    <p className="truncate text-suave">
                      Aún no es socio · {prueba.origen === "whatsapp" ? `WhatsApp +${prueba.contacto}` : NOMBRE_ORIGEN[prueba.origen]}
                    </p>
                  </div>
                  <p className="shrink-0 text-suave">Reservó el {fecha(prueba.creada)}</p>
                </li>
              ))}
            </ol>
          )}
        </Tarjeta>

        <Tarjeta>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-suave">Gestión</h2>
          {usuario.rol === "admin" ? (
            <BotonEstadoSesion sesionId={sesion.id} cancelada={sesion.cancelada} />
          ) : (
            <p className="text-sm text-suave">Solo un administrador puede cancelar una clase.</p>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
