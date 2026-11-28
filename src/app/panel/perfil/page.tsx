import type { Metadata } from "next";
import { FormularioPerfil } from "@/components/formularios-panel";
import { Tarjeta, Titulo } from "@/components/ui";
import { exigirUsuario } from "@/lib/auth";

export const metadata: Metadata = { title: "Mis datos" };

export default async function PaginaPerfil() {
  const usuario = await exigirUsuario();
  return (
    <>
      <Titulo sub="Mantén tus datos al día para que podamos avisarte.">Mis datos</Titulo>
      <Tarjeta className="max-w-xl">
        {usuario.demo && usuario.rol !== "admin" ? (
          <p role="note" className="mb-4 rounded-lg border border-borde bg-panel-2 px-3 py-2.5 text-sm text-suave">
            En la cuenta de demostración los datos no se pueden cambiar, porque la comparte todo el que prueba la web. En una cuenta
            normal, aquí cada socio cambia su nombre y su teléfono.
          </p>
        ) : null}
        <FormularioPerfil perfil={{ nombre: usuario.nombre, telefono: usuario.telefono, email: usuario.email }} />
      </Tarjeta>
    </>
  );
}
