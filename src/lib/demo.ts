import "server-only";

/**
 * Demo pública: quien visita la web puede entrar con una cuenta de demostración
 * sin registrarse. Se activa con DEMO_PUBLICA=si (ver .env.example).
 *
 * Esas cuentas no tienen contraseña conocida: el servidor abre la sesión por
 * ellas. Así nadie puede cambiársela y dejar fuera al siguiente visitante.
 */
export const CUENTAS_DEMO = {
  socio: "socio@acceso.forjagym.test",
  entrenador: "entrenador@acceso.forjagym.test",
} as const;

export type CuentaDemo = keyof typeof CUENTAS_DEMO;

/** Solo decide si se enseñan los botones; no mira ninguna clave, para poder compilar sin secretos. */
export function demoActiva(): boolean {
  return process.env.DEMO_PUBLICA === "si";
}
