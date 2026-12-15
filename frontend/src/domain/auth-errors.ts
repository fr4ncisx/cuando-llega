const EXACT_ERROR_MAP: Record<string, string> = {
  "invalid credentials":
    "El email o la contraseña no son correctos. Verificá los datos e intentá nuevamente.",
  "invalid username or password":
    "El usuario o la contraseña no son correctos. Verificá los datos e intentá nuevamente.",
  "invalid or expired otp code":
    "El código de verificación no es válido o expiró. Intentá nuevamente.",
  "missing pre-authentication token":
    "La sesión previa expiró. Volvé a ingresar tus credenciales.",
  "authentication required":
    "Tu sesión expiró. Iniciá sesión nuevamente para continuar.",
  "invalid or expired session":
    "Tu sesión expiró. Iniciá sesión nuevamente para continuar.",
  "too many login attempts":
    "Demasiados intentos de ingreso. Esperá unos minutos antes de volver a intentar.",
  "too many challenge requests":
    "Demasiadas solicitudes de verificación. Esperá un momento e intentá nuevamente.",
  "could not generate anti-bot challenge":
    "No pudimos iniciar la verificación de seguridad. Recargá la página e intentá de nuevo.",
  "invalid login payload":
    "Ingresá un email y contraseña válidos para continuar.",
  "invalid registration payload":
    "Revisá los campos del formulario de registro e intentá nuevamente.",
  "invalid registration request":
    "No pudimos procesar el registro. Revisá los datos e intentá nuevamente.",
  "invalid api key payload":
    "Ingresá un nombre válido para la API key.",
  "developer email already registered":
    "Ya existe una cuenta registrada con ese email. Probá iniciar sesión.",
  "maximum of 1 active api key reached; revoke your existing key first":
    "Alcanzaste el límite de 1 API key activa. Revocá la actual antes de crear otra.",
  "api key not found":
    "No encontramos la API key seleccionada.",
  "forbidden token scope":
    "No tenés permisos para realizar esta acción.",
  "developer portal unavailable":
    "El portal de desarrolladores no está disponible temporalmente. Intentá más tarde.",
  "internal server error":
    "Ocurrió un error interno en el servidor. Intentá nuevamente en unos minutos.",
  "las contraseñas no coinciden": "las contraseñas no coinciden",
  "debés aceptar los términos de uso y el límite de 60 req/min":
    "Debés aceptar los términos de uso y el límite de 60 req/min.",
  "verificación anti-bot inválida o expirada; recargá e intentá nuevamente":
    "Verificación anti-bot inválida o expirada; recargá e intentá nuevamente.",
  "verificación cloudflare turnstile inválida o expirada; completá el captcha e intentá nuevamente":
    "Verificación de seguridad inválida o expirada; completá el control e intentá nuevamente.",
  "no se admiten correos temporales o descartables; usá una dirección permanente":
    "No se admiten correos temporales o descartables; usá una dirección permanente.",
  "demasiados intentos de registro desde tu conexión; esperá unos minutos":
    "Demasiados intentos de registro desde tu conexión; esperá unos minutos.",
  "acceso en pausa temporal tras primer aviso por actividad anómala":
    "Acceso en pausa temporal tras primer aviso por actividad anómala.",
  "cuenta suspendida e ips bloqueadas por reincidencia de abuso":
    "Cuenta suspendida e IPs bloqueadas por reincidencia de abuso.",
  "tu cuenta fue suspendida por reincidencia de abuso en la api":
    "Tu cuenta fue suspendida por reincidencia de abuso en la API.",
};

export function isValidEmailAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254 || /\s/.test(trimmed)) return false;
  const parts = trimmed.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || !domain.includes(".")) return false;
  return domain.split(".").every((segment) => segment.length > 0);
}

export function localizeAuthError(
  rawError: string | null | undefined,
  fallback = "No se pudo completar la operación. Intentá nuevamente.",
): string {
  const trimmed = rawError?.trim();
  if (!trimmed) return fallback;
  const mapped = EXACT_ERROR_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  return fallback;
}
