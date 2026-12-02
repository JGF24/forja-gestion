import { NextResponse, type NextRequest } from "next/server";
import { conAviso, vueltaPermitida } from "@/lib/app";

/**
 * Aquí vuelve el navegador desde Stripe cuando el pago se hizo desde la app, y
 * de aquí se le manda de vuelta a la app. Existe porque Stripe solo sabe volver
 * a direcciones de internet (https), no a las de una app (forjaapp://…).
 *
 * No hace nada más: quien pone al día la suscripción es la app, llamando a
 * /api/app/sincronizar con su llave de acceso.
 */
const AVISOS = ["pagado", "cancelado", "actualizado"];

export function GET(request: NextRequest) {
  const destino = request.nextUrl.searchParams.get("a");
  const aviso = request.nextUrl.searchParams.get("aviso") ?? "";
  if (!vueltaPermitida(destino) || !AVISOS.includes(aviso)) {
    return new NextResponse("Dirección de vuelta no válida.", { status: 400 });
  }
  return new NextResponse(null, { status: 302, headers: { Location: conAviso(destino, aviso), "Cache-Control": "no-store" } });
}
