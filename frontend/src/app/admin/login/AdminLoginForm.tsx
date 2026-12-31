"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { localizeAuthError } from "@/domain/auth-errors";
import { ThemeToggle } from "@/presentation/components/ThemeToggle";

export function AdminLoginForm({ isDevMode }: { isDevMode: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (step === "otp") {
      document.getElementById("otp-input")?.focus();
    }
  }, [step]);

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    const nextErrors: Record<string, string> = {};
    if (username.trim().length < 3) {
      nextErrors.username = "Ingresá tu usuario con al menos 3 caracteres.";
    }
    if (password.length < 8) {
      nextErrors.password = "Ingresá tu contraseña con al menos 8 caracteres.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setErrorMsg(localizeAuthError(body?.message, "Credenciales inválidas."));
        return;
      }
      setPassword("");
      setStep("otp");
    } catch {
      setErrorMsg("No fue posible contactar al servidor de autenticación.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otpCode)) {
      setFieldErrors({ otp: "Ingresá los 6 dígitos del código de verificación." });
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otpCode }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setErrorMsg(localizeAuthError(body?.message, "Código de verificación inválido o expirado."));
        return;
      }
      router.push("/admin/telemetry");
      router.refresh();
    } catch {
      setErrorMsg("Error de red verificando el código.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6">
      <div className="cl-header-band flex items-center justify-between rounded-2xl border border-[var(--cl-accent)]/25 px-4 py-3.5">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-display text-2xl font-bold tracking-tight">Acceso Admin</h1>
          <p className="text-xs text-[var(--cl-muted)]">Métricas de demanda</p>
        </div>
        <ThemeToggle />
      </div>

      {isDevMode ? (
        <p className="rounded-xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)] px-3 py-2 text-xs text-[var(--cl-muted)]">
          Entorno de desarrollo: verificación simulada activa.
        </p>
      ) : null}

      {errorMsg ? (
        <p role="alert" className="rounded-xl border border-[var(--cl-danger)] bg-[var(--cl-surface)] px-3 py-2 text-xs">
          {errorMsg}
        </p>
      ) : null}

      {step === "credentials" ? (
        <form noValidate onSubmit={handleCredentialsSubmit} className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)] p-6">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="admin-username" className="text-xs font-semibold">
              Usuario
            </label>
            <input
              id="admin-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? "admin-username-error" : undefined}
              onChange={(e) => {
                setUsername(e.target.value);
                setFieldErrors((prev) => ({ ...prev, username: "" }));
              }}
              className={`min-h-[44px] rounded-xl border bg-[var(--cl-bg)] px-3 text-base text-[var(--cl-text)] ${
                fieldErrors.username ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]/65"
              }`}
            />
            {fieldErrors.username ? (
              <p id="admin-username-error" role="alert" className="text-[11px] font-medium text-[var(--cl-danger)]">
                {fieldErrors.username}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="admin-password" className="text-xs font-semibold">
              Contraseña
            </label>
            <input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "admin-password-error" : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErrors((prev) => ({ ...prev, password: "" }));
              }}
              className={`min-h-[44px] rounded-xl border bg-[var(--cl-bg)] px-3 text-base text-[var(--cl-text)] ${
                fieldErrors.password ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]/65"
              }`}
            />
            {fieldErrors.password ? (
              <p id="admin-password-error" role="alert" className="text-[11px] font-medium text-[var(--cl-danger)]">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-semibold text-[var(--cl-accent-fg)] disabled:opacity-60"
          >
            {submitting ? "Verificando..." : "Continuar"}
          </button>
        </form>
      ) : (
        <form noValidate onSubmit={handleOtpSubmit} className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)] p-6">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="otp-input" className="text-xs font-semibold">
              Código de verificación
            </label>
            <p id="otp-format-hint" className="text-xs text-[var(--cl-muted)]">
              {isDevMode
                ? "Ingresá el PIN de 6 dígitos configurado en desarrollo."
                : "Ingresá el código de 6 dígitos de tu aplicación autenticadora."}
            </p>
            <input
              id="otp-input"
              name="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              aria-invalid={Boolean(fieldErrors.otp)}
              aria-describedby={fieldErrors.otp ? "otp-format-hint otp-input-error" : "otp-format-hint"}
              value={otpCode}
              onChange={(e) => {
                setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                setFieldErrors((prev) => ({ ...prev, otp: "" }));
              }}
              className={`min-h-[48px] rounded-xl border bg-[var(--cl-bg)] px-3 text-xl tracking-[0.35em] text-[var(--cl-text)] ${
                fieldErrors.otp ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]/65"
              }`}
            />
            {fieldErrors.otp ? (
              <p id="otp-input-error" role="alert" className="text-[11px] font-medium text-[var(--cl-danger)]">
                {fieldErrors.otp}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-semibold text-[var(--cl-accent-fg)] disabled:opacity-60"
            >
              {submitting ? "Validando..." : "Verificar código"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setStep("credentials");
                setOtpCode("");
                setErrorMsg(null);
                setFieldErrors({});
                setTimeout(() => document.getElementById("admin-username")?.focus(), 0);
              }}
              className="min-h-[48px] rounded-xl border border-[var(--cl-border)]/65 bg-[var(--cl-bg)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)] disabled:opacity-60"
            >
              Volver a credenciales
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
