"use server";

import { refresh } from "next/cache";
import { exigirRol, exigirUsuario, SOLO_ADMIN } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/servidor";
import type { EstadoFormulario } from "@/lib/tipos";
import { erroresPorCampo, esquemaPerfil, esquemaSocio } from "@/lib/validacion";

/** Cada usuario cambia su propio nombre y teléfono. */
export async function actualizarPerfil(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  const usuario = await exigirUsuario();

  const valores = { nombre: String(datos.get("nombre") ?? ""), telefono: String(datos.get("telefono") ?? "") };
  // La base de datos también lo impide; aquí solo se da un mensaje claro.
  if (usuario.demo && usuario.rol !== "admin") {
    return { mensaje: "En la cuenta de demostración no se pueden cambiar los datos.", valores };
  }
  const revisado = esquemaPerfil.safeParse(valores);
  if (!revisado.success) {
    return { errores: erroresPorCampo(revisado.error), valores };
  }

  const supabase = await crearClienteServidor();
  const { error } = await supabase.from("perfiles").update(revisado.data).eq("id", usuario.id);
  if (error) {
    return { mensaje: "No se han podido guardar los cambios.", valores };
  }

  refresh();
  return { ok: true, mensaje: "Cambios guardados." };
}

/** El administrador cambia el rol, el estado y el plan de un socio. */
export async function actualizarSocio(_previo: EstadoFormulario, datos: FormData): Promise<EstadoFormulario> {
  // Se vuelve a comprobar aquí, en el servidor: ocultar el formulario no protege nada.
  const admin = await exigirRol(SOLO_ADMIN);

  const revisado = esquemaSocio.safeParse({
    id: datos.get("id"),
    rol: datos.get("rol"),
    estado: datos.get("estado"),
    plan_id: datos.get("plan_id") ?? "",
  });
  if (!revisado.success) {
    return { errores: erroresPorCampo(revisado.error), mensaje: "Revisa los datos del formulario." };
  }

  const { id, ...cambios } = revisado.data;
  if (id === admin.id && cambios.rol !== "admin") {
    return { mensaje: "No puedes quitarte a ti mismo el rol de administrador." };
  }

  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.from("perfiles").update(cambios).eq("id", id).select("id");
  if (error || !data?.length) {
    return { mensaje: "No se han podido guardar los cambios." };
  }

  refresh();
  return { ok: true, mensaje: "Cambios guardados." };
}
