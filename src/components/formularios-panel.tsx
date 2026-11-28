"use client";

import { useActionState } from "react";
import { actualizarPerfil, actualizarSocio } from "@/app/acciones/socios";
import {
  ESTADOS,
  NOMBRE_ESTADO,
  NOMBRE_ROL,
  ROLES,
  type EstadoFormulario,
  type Perfil,
  type Plan,
} from "@/lib/tipos";
import { Aviso, BotonEnviar, Campo, Selector } from "./formulario";

const INICIAL: EstadoFormulario = {};

export function FormularioPerfil({ perfil }: { perfil: Pick<Perfil, "nombre" | "telefono" | "email"> }) {
  const [estado, accion] = useActionState(actualizarPerfil, INICIAL);
  return (
    <form action={accion} className="space-y-4" noValidate>
      <Aviso estado={estado} />
      <Campo
        etiqueta="Nombre y apellidos"
        name="nombre"
        autoComplete="name"
        required
        maxLength={80}
        defaultValue={estado.valores?.nombre ?? perfil.nombre}
        error={estado.errores?.nombre}
      />
      <Campo
        etiqueta="Teléfono"
        name="telefono"
        type="tel"
        autoComplete="tel"
        maxLength={20}
        defaultValue={estado.valores?.telefono ?? perfil.telefono}
        error={estado.errores?.telefono}
        ayuda="Opcional. Para avisarte de cambios en tus clases."
      />
      <Campo etiqueta="Email" name="email" type="email" value={perfil.email} readOnly disabled ayuda="El email no se puede cambiar desde aquí." />
      <BotonEnviar enviando="Guardando…">Guardar cambios</BotonEnviar>
    </form>
  );
}

type PropsSocio = {
  socio: Pick<Perfil, "id" | "rol" | "estado" | "plan_id">;
  planes: Pick<Plan, "id" | "nombre" | "precio_mensual">[];
  esElMismo: boolean;
};

export function FormularioSocio({ socio, planes, esElMismo }: PropsSocio) {
  const [estado, accion] = useActionState(actualizarSocio, INICIAL);
  return (
    <form action={accion} className="space-y-4">
      <Aviso estado={estado} />
      <input type="hidden" name="id" value={socio.id} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Selector etiqueta="Plan" name="plan_id" defaultValue={socio.plan_id ?? ""} error={estado.errores?.plan_id}>
          <option value="">Sin plan</option>
          {planes.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.nombre} · {plan.precio_mensual} €/mes
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Estado" name="estado" defaultValue={socio.estado} error={estado.errores?.estado}>
          {ESTADOS.map((valor) => (
            <option key={valor} value={valor}>
              {NOMBRE_ESTADO[valor]}
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Rol" name="rol" defaultValue={socio.rol} error={estado.errores?.rol}>
          {ROLES.map((valor) => (
            <option key={valor} value={valor} disabled={esElMismo && valor !== "admin"}>
              {NOMBRE_ROL[valor]}
            </option>
          ))}
        </Selector>
      </div>
      {esElMismo ? <p className="text-sm text-suave">Este es tu usuario: no puedes quitarte el rol de administrador.</p> : null}
      <BotonEnviar enviando="Guardando…">Guardar cambios</BotonEnviar>
    </form>
  );
}
