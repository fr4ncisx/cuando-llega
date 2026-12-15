export interface PasswordCheckItem {
  id: string;
  label: string;
  met: boolean;
}

export function evaluatePasswordChecks(password: string, confirmPassword: string): PasswordCheckItem[] {
  return [
    { id: "len", label: "Al menos 12 caracteres", met: password.length >= 12 },
    {
      id: "case",
      label: "Mayúscula y minúscula",
      met: /[A-ZÁÉÍÓÚÑ]/.test(password) && /[a-záéíóúñ]/.test(password),
    },
    { id: "digit", label: "Al menos un número del 0 al 9", met: /\d/.test(password) },
    { id: "sym", label: "Un símbolo como ! @ # $ %", met: /[^A-Za-z0-9\s]/.test(password) },
    {
      id: "match",
      label: "Las contraseñas coinciden",
      met: password.length > 0 && password === confirmPassword,
    },
  ];
}

export function formatDeveloperShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
