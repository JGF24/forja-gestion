import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

type Llamada = [string, ...unknown[]];
let llamadas: Llamada[] = [];
let respuestas: { data: unknown[] | null; error: { message: string } | null }[] = [];

/** Consulta falsa: registra cada llamada y, al esperarla, devuelve la siguiente respuesta. */
function consultaFalsa() {
  const c: Record<string, unknown> = {};
  for (const metodo of ["select", "order", "range", "or", "eq", "limit"]) {
    c[metodo] = (...args: unknown[]) => {
      llamadas.push([metodo, ...args]);
      return c;
    };
  }
  c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
    Promise.resolve(respuestas.shift() ?? { data: [], error: null }).then(ok, ko);
  return c;
}

vi.mock("@/lib/supabase/servidor", () => ({
  crearClienteServidor: async () => ({ from: () => consultaFalsa() }),
}));
vi.mock("../src/lib/supabase/servidor", () => ({
  crearClienteServidor: async () => ({ from: () => consultaFalsa() }),
}));

import { listarSocios, listarSociosParaExportar } from "../src/lib/datos";

const filas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
const de = (metodo: string) => llamadas.filter((l) => l[0] === metodo);

beforeEach(() => {
  llamadas = [];
  respuestas = [];
});

describe("listarSociosParaExportar", () => {
  it("pagina hasta una página incompleta", async () => {
    respuestas = [
      { data: filas(1000), error: null },
      { data: filas(1000), error: null },
      { data: filas(5), error: null },
    ];
    const r = await listarSociosParaExportar({});
    expect(r).toHaveLength(2005);
    expect(de("range").map((l) => l.slice(1))).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("una sola página incompleta termina en una consulta", async () => {
    respuestas = [{ data: filas(3), error: null }];
    expect(await listarSociosParaExportar({})).toHaveLength(3);
    expect(de("range")).toHaveLength(1);
  });

  it("sin socios devuelve lista vacía; data null también", async () => {
    respuestas = [{ data: null, error: null }];
    expect(await listarSociosParaExportar({})).toEqual([]);
  });

  it("si Supabase devuelve error, lanza", async () => {
    respuestas = [{ data: null, error: { message: "caída" } }];
    await expect(listarSociosParaExportar({})).rejects.toThrow(/caída/);
  });

  it("si falla en la segunda página, lanza (no devuelve lista a medias)", async () => {
    respuestas = [
      { data: filas(1000), error: null },
      { data: null, error: { message: "corte" } },
    ];
    await expect(listarSociosParaExportar({})).rejects.toThrow(/corte/);
  });

  it("aplica el filtro en cada página", async () => {
    respuestas = [
      { data: filas(1000), error: null },
      { data: filas(1), error: null },
    ];
    await listarSociosParaExportar({ busqueda: "ana", estado: "baja" });
    expect(de("or")).toHaveLength(2);
    expect(de("eq")).toEqual([
      ["eq", "estado", "baja"],
      ["eq", "estado", "baja"],
    ]);
  });
});

describe("filtro de socios (vía listarSocios y listarSociosParaExportar)", () => {
  it("limpia la búsqueda: quita símbolos y corta a 60", async () => {
    await listarSocios({ busqueda: "  an,a(%) López@x.es  " });
    expect(de("or")).toEqual([["or", "nombre.ilike.%ana López@x.es%,email.ilike.%ana López@x.es%"]]);

    llamadas = [];
    await listarSocios({ busqueda: "a".repeat(100) });
    expect(de("or")[0][1]).toBe(`nombre.ilike.%${"a".repeat(60)}%,email.ilike.%${"a".repeat(60)}%`);
  });

  it("búsqueda vacía o solo símbolos no añade filtro", async () => {
    await listarSocios({ busqueda: ",,()%" });
    await listarSociosParaExportar({ busqueda: "   " });
    expect(de("or")).toHaveLength(0);
  });

  it("estado desconocido se ignora; los válidos se aplican", async () => {
    await listarSocios({ estado: "borrado" });
    await listarSociosParaExportar({ estado: "" });
    expect(de("eq")).toHaveLength(0);
    for (const e of ["activo", "pausado", "baja"]) {
      llamadas = [];
      await listarSocios({ estado: e });
      expect(de("eq")).toEqual([["eq", "estado", e]]);
    }
  });

  it("listarSocios mantiene el límite de 200", async () => {
    await listarSocios({});
    expect(de("limit")).toEqual([["limit", 200]]);
  });
});
