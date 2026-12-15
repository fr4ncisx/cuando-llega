import { describe, expect, test } from "vitest";
import { localizeAuthError } from "./auth-errors";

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

  test("preserves existing Spanish backend messages and uses fallback when empty", () => {
    expect(localizeAuthError("las contraseñas no coinciden")).toBe("las contraseñas no coinciden");
    expect(localizeAuthError("", "Error por defecto")).toBe("Error por defecto");
  });
});
