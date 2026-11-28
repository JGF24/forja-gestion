import { z } from "zod";
import { ESTADOS, ROLES } from "./tipos";

const email = z.string().trim().toLowerCase().email("Escribe un email válido").max(120);
const nombre = z.string().trim().min(2, "Escribe tu nombre").max(80, "Máximo 80 caracteres");
const telefono = z
  .string()
  .trim()
  .max(20, "Máximo 20 caracteres")
  .regex(/^[0-9 +()-]*$/, "Solo números, espacios y + ( ) -");

export const esquemaLogin = z.object({
  email,
  clave: z.string().min(1, "Escribe tu contraseña").max(72),
});

export const esquemaRegistro = z.object({
  nombre,
  email,
  clave: z.string().min(8, "Mínimo 8 caracteres").max(72, "Máximo 72 caracteres"),
});

export const esquemaPerfil = z.object({ nombre, telefono });

export const esquemaSocio = z.object({
  id: z.string().uuid(),
  rol: z.enum(ROLES),
  estado: z.enum(ESTADOS),
  // "" significa «sin plan»
  plan_id: z.union([z.literal("").transform(() => null), z.coerce.number().int().positive()]),
});

export const esquemaPlan = z.object({ plan: z.coerce.number().int().positive() });

export const esquemaSesion = z.object({ sesion: z.coerce.number().int().positive() });

/** Convierte los errores de zod en { campo: "mensaje" } para pintarlos en el formulario. */
export function erroresPorCampo(error: z.ZodError): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const fallo of error.issues) {
    const campo = String(fallo.path[0] ?? "");
    if (campo && !salida[campo]) salida[campo] = fallo.message;
  }
  return salida;
}
