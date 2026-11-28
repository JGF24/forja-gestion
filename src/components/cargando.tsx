import { Esqueleto, Tarjeta } from "./ui";

/** Lo que se ve mientras llegan los datos de una página del panel. */
export function Cargando() {
  return (
    <div role="status" aria-label="Cargando">
      <div className="mb-6 h-10 w-56 animate-pulse rounded-lg bg-panel-2" aria-hidden="true" />
      <Tarjeta>
        <Esqueleto lineas={4} />
      </Tarjeta>
    </div>
  );
}
