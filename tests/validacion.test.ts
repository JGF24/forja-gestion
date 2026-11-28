import { describe, expect, it } from "vitest";
import { erroresPorCampo, esquemaLogin, esquemaPerfil, esquemaRegistro, esquemaSocio } from "../src/lib/validacion";

const ID = "3f2b1c9e-8a47-4d5e-9b61-0c2d7e4f5a6b";

describe("registro", () => {
  it("acepta datos correctos y limpia el email", () => {
    const r = esquemaRegistro.parse({ nombre: "  Ana López ", email: " ANA@Ejemplo.com ", clave: "secreta123" });
    expect(r).toEqual({ nombre: "Ana López", email: "ana@ejemplo.com", clave: "secreta123" });
  });

  it("rechaza contraseñas cortas y emails mal escritos, con un mensaje por campo", () => {
    const r = esquemaRegistro.safeParse({ nombre: "A", email: "no-es-email", clave: "123" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errores = erroresPorCampo(r.error);
      expect(Object.keys(errores).sort()).toEqual(["clave", "email", "nombre"]);
      expect(errores.clave).toBe("Mínimo 8 caracteres");
    }
  });
});

describe("login", () => {
  it("pide la contraseña", () => {
    expect(esquemaLogin.safeParse({ email: "ana@ejemplo.com", clave: "" }).success).toBe(false);
  });
});

describe("perfil", () => {
  it("acepta el teléfono vacío o con prefijo", () => {
    expect(esquemaPerfil.safeParse({ nombre: "Ana", telefono: "" }).success).toBe(true);
    expect(esquemaPerfil.safeParse({ nombre: "Ana", telefono: "+34 600 123 456" }).success).toBe(true);
  });

  it("rechaza letras en el teléfono", () => {
    expect(esquemaPerfil.safeParse({ nombre: "Ana", telefono: "llámame" }).success).toBe(false);
  });
});

describe("socio (formulario del administrador)", () => {
  it("convierte el plan vacío en null y el número en entero", () => {
    expect(esquemaSocio.parse({ id: ID, rol: "socio", estado: "activo", plan_id: "" }).plan_id).toBeNull();
    expect(esquemaSocio.parse({ id: ID, rol: "socio", estado: "activo", plan_id: "2" }).plan_id).toBe(2);
  });

  it("rechaza roles, estados o ids que no existen", () => {
    expect(esquemaSocio.safeParse({ id: ID, rol: "jefe", estado: "activo", plan_id: "" }).success).toBe(false);
    expect(esquemaSocio.safeParse({ id: ID, rol: "socio", estado: "borrado", plan_id: "" }).success).toBe(false);
    expect(esquemaSocio.safeParse({ id: "1; drop table", rol: "socio", estado: "activo", plan_id: "" }).success).toBe(false);
    expect(esquemaSocio.safeParse({ id: ID, rol: "socio", estado: "activo", plan_id: "-1" }).success).toBe(false);
  });
});
