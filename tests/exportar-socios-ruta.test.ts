import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const obtenerUsuario = vi.fn();
const listarSociosParaExportar = vi.fn();
vi.mock("@/lib/auth", () => ({ obtenerUsuario: () => obtenerUsuario() }));
vi.mock("@/lib/datos", () => ({ listarSociosParaExportar: (f: unknown) => listarSociosParaExportar(f) }));

import { GET } from "../src/app/api/socios/exportar/route";

function peticion(consulta = "") {
  const url = new URL(`http://localhost:3000/api/socios/exportar${consulta}`);
  return { nextUrl: url } as unknown as Parameters<typeof GET>[0];
}

const SOCIO = {
  id: "1",
  nombre: "Ana",
  email: "ana@ejemplo.com",
  telefono: "600",
  rol: "socio",
  estado: "activo",
  plan_id: null,
  fecha_alta: "2026-03-15T10:00:00Z",
  demo: false,
  plan: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/socios/exportar", () => {
  it("sin sesión: 401 y no consulta socios", async () => {
    obtenerUsuario.mockResolvedValue(null);
    const r = await GET(peticion());
    expect(r.status).toBe(401);
    expect(listarSociosParaExportar).not.toHaveBeenCalled();
    expect(await r.text()).not.toContain("ana@ejemplo.com");
  });

  it.each(["socio", "entrenador"])("rol %s: 403 y no consulta socios", async (rol) => {
    obtenerUsuario.mockResolvedValue({ id: "u", rol });
    const r = await GET(peticion());
    expect(r.status).toBe(403);
    expect(listarSociosParaExportar).not.toHaveBeenCalled();
    expect(r.headers.get("Content-Type")).not.toContain("text/csv");
    expect(await r.text()).not.toContain("Nombre;Email");
  });

  it("admin: 200 con cabeceras y CSV", async () => {
    obtenerUsuario.mockResolvedValue({ id: "u", rol: "admin" });
    listarSociosParaExportar.mockResolvedValue([SOCIO]);
    const r = await GET(peticion());
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("Content-Disposition")).toMatch(/^attachment; filename="socios-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    // text() descarta el BOM al decodificar, así que se mira en los bytes.
    const bytes = new Uint8Array(await r.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const cuerpo = await r.text();
    expect(cuerpo.startsWith("Nombre;Email;Teléfono;Plan;Estado;Rol;Fecha de alta\r\n")).toBe(true);
    expect(cuerpo).toContain('Ana;ana@ejemplo.com;"=""600""";;Activo;Socio;15/03/2026');
  });

  it("admin: el nombre del archivo lleva la fecha de hoy en Madrid", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-31T23:30:00Z"));
    try {
      obtenerUsuario.mockResolvedValue({ id: "u", rol: "admin" });
      listarSociosParaExportar.mockResolvedValue([]);
      const r = await GET(peticion());
      expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="socios-2026-04-01.csv"');
    } finally {
      vi.useRealTimers();
    }
  });

  it("q y estado llegan a listarSociosParaExportar", async () => {
    obtenerUsuario.mockResolvedValue({ id: "u", rol: "admin" });
    listarSociosParaExportar.mockResolvedValue([]);
    await GET(peticion("?q=ana&estado=pausado"));
    expect(listarSociosParaExportar).toHaveBeenCalledWith({ busqueda: "ana", estado: "pausado" });
  });

  it("sin parámetros llegan vacíos", async () => {
    obtenerUsuario.mockResolvedValue({ id: "u", rol: "admin" });
    listarSociosParaExportar.mockResolvedValue([]);
    await GET(peticion());
    expect(listarSociosParaExportar).toHaveBeenCalledWith({ busqueda: "", estado: "" });
  });

  it("si la consulta falla: 500 sin datos", async () => {
    obtenerUsuario.mockResolvedValue({ id: "u", rol: "admin" });
    listarSociosParaExportar.mockRejectedValue(new Error("boom secreto"));
    const r = await GET(peticion());
    expect(r.status).toBe(500);
    expect(r.headers.get("Content-Type")).not.toContain("text/csv");
    const cuerpo = await r.text();
    expect(cuerpo).not.toContain("Nombre;Email");
    expect(cuerpo).not.toContain("boom secreto");
  });
});
