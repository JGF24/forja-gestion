"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useSearchParams } from "next/navigation";
import { entrarDemo, iniciarSesion, registrarse } from "@/app/acciones/auth";
import type { EstadoFormulario } from "@/lib/tipos";
import { Aviso, BotonEnviar, Campo } from "./formulario";
import { ESTILO_BOTON } from "./ui";

const INICIAL: EstadoFormulario = {};

export function FormularioLogin() {
  const [estado, accion] = useActionState(iniciarSesion, INICIAL);
  return (
    <form action={accion} className="space-y-4" noValidate>
      <Aviso estado={estado} />
      <Campo
        etiqueta="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={estado.valores?.email}
        error={estado.errores?.email}
      />
      <Campo
        etiqueta="Contraseña"
        name="clave"
        type="password"
        autoComplete="current-password"
        required
        error={estado.errores?.clave}
      />
      <BotonEnviar enviando="Entrando…">Entrar</BotonEnviar>
    </form>
  );
}

export function FormularioRegistro() {
  const [estado, accion] = useActionState(registrarse, INICIAL);

  if (estado.ok) {
    return <Aviso estado={estado} />;
  }
  return (
    <form action={accion} className="space-y-4" noValidate>
      <Aviso estado={estado} />
      <Campo
        etiqueta="Nombre y apellidos"
        name="nombre"
        autoComplete="name"
        required
        maxLength={80}
        defaultValue={estado.valores?.nombre}
        error={estado.errores?.nombre}
      />
      <Campo
        etiqueta="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={estado.valores?.email}
        error={estado.errores?.email}
      />
      <Campo
        etiqueta="Contraseña"
        name="clave"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        ayuda="Mínimo 8 caracteres."
        error={estado.errores?.clave}
      />
      <BotonEnviar enviando="Creando tu cuenta…">Crear cuenta</BotonEnviar>
    </form>
  );
}

/** Entrada sin registro: dos botones que abren una cuenta de demostración. */
export function EntradaDemo() {
  const [estado, accion] = useActionState(entrarDemo, INICIAL);
  return (
    <form action={accion} id="demo" className="rounded-lg border border-forja/40 bg-forja/5 p-4">
      <h2 className="font-semibold">¿Solo quieres probarla?</h2>
      <p className="mt-1 text-sm text-suave">Entra con una cuenta de demostración, sin registrarte. Todos los datos son inventados.</p>
      {estado.mensaje ? (
        <div className="mt-3">
          <Aviso estado={estado} />
        </div>
      ) : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <BotonDemo cuenta="socio">Entrar como socio</BotonDemo>
        <BotonDemo cuenta="entrenador">Entrar como entrenador</BotonDemo>
      </div>
      <p className="mt-3 text-sm text-suave">
        El socio reserva clases y paga su cuota con una tarjeta de prueba. El entrenador ve los socios, los asistentes y las estadísticas.
      </p>
    </form>
  );
}

function BotonDemo({ cuenta, children }: { cuenta: "socio" | "entrenador"; children: ReactNode }) {
  const { pending, data } = useFormStatus();
  const esEste = pending && data?.get("cuenta") === cuenta;
  return (
    <button type="submit" name="cuenta" value={cuenta} disabled={pending} className={`${ESTILO_BOTON.secundario} w-full bg-panel`}>
      {esEste ? "Entrando…" : children}
    </button>
  );
}

/** Aviso que llega en la dirección, por ejemplo /login?aviso=enlace */
export function AvisoDeEnlace() {
  const aviso = useSearchParams().get("aviso");
  if (aviso === "confirmado") {
    return <Aviso estado={{ ok: true, mensaje: "Email confirmado. Ya puedes entrar con tu email y tu contraseña." }} />;
  }
  if (aviso === "enlace") {
    return <Aviso estado={{ mensaje: "El enlace de confirmación no es válido o ha caducado. Inicia sesión o regístrate de nuevo." }} />;
  }
  return null;
}
