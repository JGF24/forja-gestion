"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { cambiarEstadoSesion, cambiarReserva, generarSesiones } from "@/app/acciones/clases";
import type { EstadoFormulario } from "@/lib/tipos";
import { ESTILO_BOTON } from "./ui";

const INICIAL: EstadoFormulario = {};

function Boton({ texto, enviando, estilo }: { texto: string; enviando: string; estilo: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={estilo}>
      {pending ? enviando : texto}
    </button>
  );
}

function Mensaje({ estado }: { estado: EstadoFormulario }) {
  if (!estado.mensaje) return null;
  return (
    <p role={estado.ok ? "status" : "alert"} className={`text-sm ${estado.ok ? "text-bien" : "text-mal"}`}>
      {estado.mensaje}
    </p>
  );
}

type PropsReserva = {
  sesionId: number;
  reservada: boolean;
  completa: boolean;
  /** Si el usuario no puede reservar, el motivo (por ejemplo, su plan). */
  bloqueo?: string;
};

/** Botón de una sesión: reservar, cancelar la reserva o el motivo por el que no se puede. */
export function BotonReserva({ sesionId, reservada, completa, bloqueo }: PropsReserva) {
  const [estado, accion] = useActionState(cambiarReserva, INICIAL);
  const noDisponible = !reservada && (completa || Boolean(bloqueo));

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      {noDisponible ? (
        <span className="rounded-lg border border-borde px-4 py-2.5 text-sm font-semibold text-suave">
          {completa ? "Completa" : "No disponible"}
        </span>
      ) : (
        <form action={accion}>
          <input type="hidden" name="sesion" value={sesionId} />
          <input type="hidden" name="operacion" value={reservada ? "cancelar" : "reservar"} />
          {reservada ? (
            <Boton texto="Cancelar reserva" enviando="Cancelando…" estilo={ESTILO_BOTON.secundario} />
          ) : (
            <Boton texto="Reservar" enviando="Reservando…" estilo={ESTILO_BOTON.principal} />
          )}
        </form>
      )}
      <Mensaje estado={estado} />
    </div>
  );
}

/** Para el administrador: cancelar una clase entera o volver a activarla. */
export function BotonEstadoSesion({ sesionId, cancelada }: { sesionId: number; cancelada: boolean }) {
  const [estado, accion] = useActionState(cambiarEstadoSesion, INICIAL);
  return (
    <div className="space-y-2">
      <form action={accion}>
        <input type="hidden" name="sesion" value={sesionId} />
        <input type="hidden" name="cancelar" value={cancelada ? "no" : "si"} />
        <Boton
          texto={cancelada ? "Reactivar la clase" : "Cancelar la clase"}
          enviando="Guardando…"
          estilo={cancelada ? ESTILO_BOTON.principal : ESTILO_BOTON.secundario}
        />
      </form>
      <Mensaje estado={estado} />
    </div>
  );
}

/** Para el administrador: crear las sesiones que falten en el horario. */
export function BotonGenerarSesiones() {
  const [estado, accion] = useActionState(generarSesiones, INICIAL);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <form action={accion}>
        <Boton texto="Completar el horario" enviando="Creando sesiones…" estilo={ESTILO_BOTON.secundario} />
      </form>
      <Mensaje estado={estado} />
    </div>
  );
}
