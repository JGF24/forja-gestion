import type { NextRequest } from "next/server";
import { obtenerUsuario } from "@/lib/auth";
import { sociosACsv } from "@/lib/csv";
import { listarSociosParaExportar } from "@/lib/datos";

/** Fecha de hoy en Madrid como «2026-12-10», para el nombre del archivo. */
const HOY = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Madrid" });

function texto(mensaje: string, estado: number) {
  return new Response(mensaje, {
    status: estado,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Descarga la lista de socios en CSV. Solo el admin. El proxy no protege /api,
 * así que la sesión y el rol se comprueban aquí.
 */
export async function GET(request: NextRequest) {
  const usuario = await obtenerUsuario();
  if (!usuario) return texto("Inicia sesión para descargar la lista.", 401);
  if (usuario.rol !== "admin") return texto("No tienes permiso para descargar la lista.", 403);

  const busqueda = request.nextUrl.searchParams.get("q") ?? "";
  const estado = request.nextUrl.searchParams.get("estado") ?? "";

  try {
    const socios = await listarSociosParaExportar({ busqueda, estado });
    return new Response(sociosACsv(socios), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="socios-${HOY.format(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Exportar socios:", error);
    return texto("No se pudo generar la lista. Inténtalo de nuevo.", 500);
  }
}
