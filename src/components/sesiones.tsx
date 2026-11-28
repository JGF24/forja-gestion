import Link from "next/link";
import type { ReactNode } from "react";
import type { Perfil, Sesion } from "@/lib/tipos";
import { BotonReserva } from "./botones-clases";
import { dia, hora } from "./ui";

/** Motivo por el que este usuario no puede reservar clases, o "" si puede. */
export function motivoDeBloqueo(usuario: Perfil): string {
  if (usuario.estado !== "activo") {
    return "Tu cuenta no está activa, así que no puedes reservar. Pasa por recepción para reactivarla.";
  }
  if (usuario.rol === "socio" && !usuario.plan) {
    return "Todavía no tienes un plan. Pasa por recepción para elegir uno con clases.";
  }
  if (usuario.rol === "socio" && !usuario.plan?.incluye_clases) {
    return `Tu plan ${usuario.plan?.nombre} no incluye clases colectivas. Pásate a Premium o Élite para reservar.`;
  }
  return "";
}

/** Agrupa las sesiones por día, en el orden en que vienen. */
export function porDias(sesiones: Sesion[]): { dia: string; sesiones: Sesion[] }[] {
  const grupos: { dia: string; sesiones: Sesion[] }[] = [];
  for (const sesion of sesiones) {
    const nombre = dia(sesion.empieza);
    const ultimo = grupos.at(-1);
    if (ultimo?.dia === nombre) ultimo.sesiones.push(sesion);
    else grupos.push({ dia: nombre, sesiones: [sesion] });
  }
  return grupos;
}

function Plazas({ sesion }: { sesion: Sesion }) {
  const libres = Math.max(sesion.aforo - sesion.ocupadas, 0);
  if (sesion.cancelada) return <span className="font-semibold text-mal">Clase cancelada</span>;
  if (libres === 0) return <span className="font-semibold text-mal">Completa</span>;
  return (
    <span className={libres <= 3 ? "font-semibold text-aviso" : "text-suave"}>
      {libres === 1 ? "Queda 1 plaza" : `Quedan ${libres} plazas`} de {sesion.aforo}
    </span>
  );
}

type PropsFila = { sesion: Sesion; bloqueo: string; esEquipo: boolean; extra?: ReactNode };

/** Una sesión del horario: hora, clase, plazas y su botón. */
export function FilaSesion({ sesion, bloqueo, esEquipo, extra }: PropsFila) {
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-4">
        <p className="w-14 shrink-0 font-titulo text-2xl font-bold tabular-nums text-forja">{hora(sesion.empieza)}</p>
        <div className="min-w-0">
          <p className="font-semibold">
            {sesion.clase}
            {sesion.reservada ? (
              <span className="ml-2 rounded-full bg-bien/15 px-2 py-0.5 text-xs font-semibold text-bien">Tienes plaza</span>
            ) : null}
          </p>
          <p className="text-sm text-suave">
            {sesion.duracion_min} min{sesion.entrenador ? ` · con ${sesion.entrenador}` : ""}
          </p>
          <p className="mt-1 text-sm">
            <Plazas sesion={sesion} />
            {esEquipo ? (
              <>
                {" · "}
                <Link href={`/panel/clases/${sesion.id}`} className="font-semibold text-forja hover:underline">
                  Ver asistentes ({sesion.ocupadas})
                </Link>
              </>
            ) : null}
          </p>
          {extra}
        </div>
      </div>
      {sesion.cancelada ? null : (
        <BotonReserva
          sesionId={sesion.id}
          reservada={sesion.reservada}
          completa={sesion.ocupadas >= sesion.aforo}
          bloqueo={bloqueo || undefined}
        />
      )}
    </li>
  );
}
