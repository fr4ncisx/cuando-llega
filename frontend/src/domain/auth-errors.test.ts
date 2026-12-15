import { describe, expect, test } from "vitest";
import { isValidEmailAddress, localizeAuthError } from "./auth-errors";

describe("isValidEmailAddress", () => {
  test("validates standard email structure without browser native tooltips", () => {
    expect(isValidEmailAddress("equipo@santafe.gob.ar")).toBe(true);
    expect(isValidEmailAddress("asd")).toBe(false);
    expect(isValidEmailAddress("a@b")).toBe(false);
    expect(isValidEmailAddress("a@.com")).toBe(false);
  });
});

describe("localizeAuthError", () => {
  test("translates backend English auth errors to clear Spanish messages", () => {
    expect(localizeAuthError("Invalid credentials")).toBe(
      "El email o la contraseña no son correctos. Verificá los datos e intentá nuevamente.",
    );
    expect(localizeAuthError("developer email already registered")).toBe(
      "Ya existe una cuenta registrada con ese email. Probá iniciar sesión.",
    );
    expect(localizeAuthError("too many login attempts")).toBe(
      "Demasiados intentos de ingreso. Esperá unos minutos antes de volver a intentar.",
    );
  });

  test("preserves known Spanish backend messages and uses safe fallback for unknown errors", () => {
    expect(localizeAuthError("las contraseñas no coinciden")).toBe("las contraseñas no coinciden");
    expect(localizeAuthError("sqlstate 42p01 internal table leak", "Error por defecto")).toBe("Error por defecto");
    expect(localizeAuthError("", "Error por defecto")).toBe("Error por defecto");
  });
});
