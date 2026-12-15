"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import * as m from "motion/react-m";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { buildPassengerOrigin } from "@/domain/developers-url";
import { isValidEmailAddress, localizeAuthError } from "@/domain/auth-errors";
import { solvePowChallenge } from "@/domain/pow-challenge";
import { buildDeveloperSecurityHeaders } from "@/domain/device-fingerprint";
import { BrandLogo } from "@/presentation/components/BrandLogo";
import { SupportCornerBadge } from "@/presentation/components/SupportCornerBadge";
import { ThemeToggle } from "@/presentation/components/ThemeToggle";
import { DeveloperConsoleSidebar } from "./docs/DeveloperConsoleSidebar";
import { DeveloperDocsSections, type DocsTab, PUBLIC_ENDPOINTS } from "./docs/DeveloperDocsSections";
import { TurnstileWidget } from "./TurnstileWidget";
import { useDevelopersReturnUrl } from "./DevelopersShell";

const TURNSTILE_SITE_ID = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_ID ?? "").trim();

const DOCS_NAV_ITEMS = [
  { id: "api-key", label: "Mi Cuenta y API Key" },
  { id: "auth", label: "Autenticación" },
  { id: "gps", label: "Tiempos y GPS" },
  { id: "abuse", label: "Cuotas y límites" },
  { id: "best-practices", label: "Recomendaciones" },
] as const;

const ENDPOINT_TITLES: Record<string, string> = {
  arrivals: "Próximos arribos",
  alerts: "Avisos viales",
  corridor: "Trazas y empresas",
};

interface DeveloperAccount {
  id: string;
  email: string;
  displayName: string;
  organization?: string;
  intendedUse?: string;
  acceptedTermsAt?: string;
  strikeCount?: number;
  lastStrikeReason?: string;
  lastStrikeAt?: string | null;
  cooldownUntil?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string;
  createdAt: string;
}

interface DeveloperAPIKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

interface MePayload {
  developer: DeveloperAccount;
  keys: DeveloperAPIKeyItem[];
  maxActiveKeys: number;
  rateLimitPerMin: number;
}

interface ChallengePayload {
  token: string;
  salt: string;
  difficulty: number;
  expiresAt: string;
  turnstileRequired?: boolean;
}

function formatShortDate(iso: string): string {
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

function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-[var(--cl-accent)]">
      *
    </span>
  );
}

function FieldError({ id, message }: Readonly<{ id: string; message?: string }>) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="flex items-center gap-1.5 text-[11px] font-medium leading-snug text-[var(--cl-danger)]">
      <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function DeveloperPortalClient({ mode = "portal" }: Readonly<{ mode?: "portal" | "docs" }>) {
  const [loading, setLoading] = useState(mode !== "docs");
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);
  const [developer, setDeveloper] = useState<DeveloperAccount | null>(null);
  const [keys, setKeys] = useState<DeveloperAPIKeyItem[]>([]);
  const [maxActiveKeys, setMaxActiveKeys] = useState(1);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60);

  const [displayName, setDisplayName] = useState("");
  const [organization, setOrganization] = useState("");
  const [email, setEmail] = useState("");
  const [intendedUse, setIntendedUse] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [websiteTrap, setWebsiteTrap] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");

  const [challengeStatus, setChallengeStatus] = useState<"idle" | "solving" | "ready" | "error">("idle");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeNonce, setChallengeNonce] = useState("");
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetTick, setTurnstileResetTick] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdPlaintext, setCreatedPlaintext] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [activeEndpointSlug, setActiveEndpointSlug] = useState<string>(PUBLIC_ENDPOINTS[0]?.slug ?? "arrivals");
  const [docsTab, setDocsTab] = useState<DocsTab>("quickstart");
  const [consoleApiKey, setConsoleApiKey] = useState("");
  const [originUrl, setOriginUrl] = useState("http://localhost:3000");
  const [passengerHref, setPassengerHref] = useState("/");
  const returnHref = useDevelopersReturnUrl(passengerHref);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOriginUrl(window.location.origin);
      setPassengerHref(buildPassengerOrigin(window.location.origin));
    }
    const hash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
    if (PUBLIC_ENDPOINTS.some((e) => e.slug === hash)) {
      setActiveEndpointSlug(hash);
    }
  }, []);

  const passwordChecks = useMemo(
    () => [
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
    ],
    [password, confirmPassword],
  );

  const allPasswordChecksMet = useMemo(
    () => passwordChecks.every((c) => c.met),
    [passwordChecks],
  );

  const loadChallenge = useCallback(async () => {
    setChallengeStatus("solving");
    setChallengeToken("");
    setChallengeNonce("");
    try {
      const res = await fetch("/api/developer/challenge", { cache: "no-store" });
      if (!res.ok) {
        setChallengeStatus("error");
        return;
      }
      const data = (await res.json()) as ChallengePayload;
      setTurnstileRequired(Boolean(data.turnstileRequired));
      const nonce = await solvePowChallenge(data.salt, data.difficulty);
      setChallengeToken(data.token);
      setChallengeNonce(nonce);
      setChallengeStatus("ready");
    } catch {
      setChallengeStatus("error");
    }
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/developer/me", { cache: "no-store" });
      if (!res.ok) {
        setDeveloper(null);
        setKeys([]);
        return;
      }
      const data = (await res.json()) as MePayload;
      setDeveloper(data.developer);
      setKeys(Array.isArray(data.keys) ? data.keys : []);
      if (typeof data.maxActiveKeys === "number") setMaxActiveKeys(data.maxActiveKeys);
      if (typeof data.rateLimitPerMin === "number") setRateLimitPerMin(data.rateLimitPerMin);
    } catch {
      setDeveloper(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "docs") return;
    void loadSession();
  }, [loadSession, mode]);

  useEffect(() => {
    if (mode !== "docs" && !loading && !developer && authTab === "register" && challengeStatus === "idle") {
      void loadChallenge();
    }
  }, [mode, loading, developer, authTab, challengeStatus, loadChallenge]);

  const activeKeyCount = useMemo(
    () => keys.filter((k) => !k.revokedAt).length,
    [keys],
  );

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validateRegisterStepOne = (): Record<string, string> => {
    const nextErrors: Record<string, string> = {};
    if (displayName.trim().length < 2) {
      nextErrors.displayName = "Ingresá tu nombre o equipo con al menos 2 caracteres.";
    }
    if (!email.trim()) {
      nextErrors.email = "Ingresá tu dirección de correo electrónico.";
    } else if (!isValidEmailAddress(email)) {
      nextErrors.email = "Ingresá un correo válido con formato nombre@dominio.com.";
    }
    if (!password) {
      nextErrors.password = "Ingresá tu contraseña.";
    } else if (!allPasswordChecksMet) {
      nextErrors.password = "La contraseña debe cumplir todos los requisitos de seguridad.";
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = "Confirmá tu contraseña.";
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = "Las contraseñas no coinciden.";
    }
    return nextErrors;
  };

  const focusFirstFieldError = (nextErrors: Record<string, string>) => {
    const focusOrder: ReadonlyArray<[string, string]> = [
      ["displayName", "dev-name"],
      ["email", "dev-email"],
      ["password", "dev-password"],
      ["confirmPassword", "dev-confirm-password"],
      ["organization", "dev-organization"],
      ["intendedUse", "dev-intended-use"],
      ["acceptedTerms", "dev-accept-terms"],
    ];
    const firstMatch = focusOrder.find(([key]) => key in nextErrors);
    if (firstMatch) {
      document.getElementById(firstMatch[1])?.focus();
    }
  };

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);

    if (authTab === "register" && registerStep === 1) {
      const stepOneErrors = validateRegisterStepOne();
      if (Object.keys(stepOneErrors).length > 0) {
        setFieldErrors(stepOneErrors);
        focusFirstFieldError(stepOneErrors);
        return;
      }
      setFieldErrors({});
      setRegisterStep(2);
      return;
    }

    const nextErrors: Record<string, string> = {};
    if (authTab === "register") {
      Object.assign(nextErrors, validateRegisterStepOne());
      if (organization.trim().length < 2) {
        nextErrors.organization = "Indicá tu organización o proyecto con al menos 2 caracteres.";
      }
      if (intendedUse.trim().length < 15) {
        nextErrors.intendedUse = "Describí el motivo de uso con al menos 15 caracteres.";
      }
      if (!acceptedTerms) {
        nextErrors.acceptedTerms = "Debés aceptar los términos de uso para continuar.";
      }
    } else {
      if (!email.trim()) {
        nextErrors.email = "Ingresá tu dirección de correo electrónico.";
      } else if (!isValidEmailAddress(email)) {
        nextErrors.email = "Ingresá un correo válido con formato nombre@dominio.com.";
      }
      if (!password) {
        nextErrors.password = "Ingresá tu contraseña.";
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstFieldError(nextErrors);
      return;
    }

    setFieldErrors({});

    if (authTab === "register") {
      if (challengeStatus !== "ready" || !challengeToken || !challengeNonce) {
        setErrorMsg("Esperá un instante a que finalice la verificación anti-bots e intentá nuevamente.");
        return;
      }
      if ((TURNSTILE_SITE_ID !== "" || turnstileRequired) && !turnstileToken) {
        setErrorMsg(
          TURNSTILE_SITE_ID === ""
            ? "Falta configurar NEXT_PUBLIC_TURNSTILE_SITE_ID para completar Cloudflare Turnstile."
            : "Completá el captcha de Cloudflare Turnstile antes de registrarte.",
        );
        return;
      }
    }

    setSubmitting(true);
    const endpoint = authTab === "register" ? "/api/developer/register" : "/api/developer/auth/login";
    const body =
      authTab === "register"
        ? {
            email,
            displayName,
            organization,
            intendedUse,
            acceptedTerms,
            password,
            confirmPassword,
            challengeToken,
            challengeNonce,
            turnstileToken,
            website: websiteTrap,
          }
        : { email, password };

    try {
      const securityHeaders = await buildDeveloperSecurityHeaders();
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...securityHeaders },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(localizeAuthError(errBody?.error, "No se pudo completar la autenticación."));
        if (authTab === "register") {
          void loadChallenge();
          setTurnstileToken("");
          setTurnstileResetTick((v) => v + 1);
        }
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setTurnstileToken("");
      setCreatedPlaintext(null);
      await loadSession();
    } catch {
      setErrorMsg("Error de conexión al intentar autenticar.");
      if (authTab === "register") {
        void loadChallenge();
        setTurnstileToken("");
        setTurnstileResetTick((v) => v + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    if (newKeyName.trim().length < 2) {
      setFieldErrors((prev) => ({
        ...prev,
        newKeyName: "Ingresá un nombre para la API key con al menos 2 caracteres.",
      }));
      document.getElementById("new-api-key-name")?.focus();
      return;
    }
    clearFieldError("newKeyName");
    setSubmitting(true);
    try {
      const securityHeaders = await buildDeveloperSecurityHeaders();
      const res = await fetch("/api/developer/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...securityHeaders },
        body: JSON.stringify({ name: newKeyName }),
      });
      const payload = (await res.json().catch(() => null)) as {
        error?: string;
        plaintextKey?: string;
      } | null;
      if (!res.ok) {
        setErrorMsg(localizeAuthError(payload?.error, "No se pudo crear la API Key."));
        return;
      }
      setNewKeyName("");
      const nextPlain = payload?.plaintextKey ?? null;
      setCreatedPlaintext(nextPlain);
      if (nextPlain) {
        setConsoleApiKey(nextPlain);
      }
      setCopiedSecret(false);
      await loadSession();
    } catch {
      setErrorMsg("Error de red al crear la API Key.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/developer/keys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(localizeAuthError(payload?.error, "No se pudo revocar la API Key."));
        return;
      }
      await loadSession();
    } catch {
      setErrorMsg("Error de red al revocar la API Key.");
    }
  };

  const handleLogout = async () => {
    setErrorMsg(null);
    setCreatedPlaintext(null);
    setChallengeStatus("idle");
    await fetch("/api/developer/auth/logout", { method: "POST" }).catch(() => null);
    setDeveloper(null);
    setKeys([]);
  };

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      setErrorMsg("No se pudo copiar al portapapeles.");
    }
  };

  const registerClipboardGuard = useMemo(() => {
    if (authTab !== "register") return {};
    const prevent = (event: { preventDefault: () => void }) => {
      event.preventDefault();
    };
    return {
      onCopy: prevent,
      onCut: prevent,
      onPaste: prevent,
      onDrop: prevent,
      onBeforeInput: (event: FormEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const native = event.nativeEvent as InputEvent;
        if (native.inputType === "insertFromPaste" || native.inputType === "insertFromDrop") {
          event.preventDefault();
        }
      },
    };
  }, [authTab]);

  const createKeyBlocked = submitting || Boolean(developer?.suspendedAt) || activeKeyCount >= maxActiveKeys;
  let createKeyButtonText = "Generar nueva API Key";
  if (developer?.suspendedAt) {
    createKeyButtonText = "Cuenta suspendida";
  } else if (activeKeyCount >= maxActiveKeys) {
    createKeyButtonText = `Límite de ${maxActiveKeys} ${maxActiveKeys === 1 ? "key activa" : "keys activas"} alcanzado`;
  } else if (submitting) {
    createKeyButtonText = "Generando...";
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-5 lg:px-8 lg:py-6">
      <header className="cl-header-band flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--cl-accent)]/25 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <a
            href={passengerHref}
            aria-label="Ir a horarios de CuandoLlega"
            title="Ir a horarios de CuandoLlega"
            className="shrink-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cl-accent)]"
          >
            <BrandLogo className="h-9 w-9" />
          </a>
          <div className="min-w-0">
            <h1 className="font-display truncate text-xl font-bold tracking-tight text-[var(--cl-text)]">
              API Pública v1
            </h1>
            <p className="text-xs text-[var(--cl-muted)]">Portal para desarrolladores</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <nav aria-label="Secciones del portal" className="flex items-center gap-1 rounded-xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] p-1">
            <Link
              href="/docs"
              aria-current={mode === "docs" ? "page" : undefined}
              className={`inline-flex min-h-[36px] items-center rounded-lg px-3 text-xs font-bold transition-colors ${
                mode === "docs"
                  ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                  : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              Referencia API
            </Link>
            <Link
              href="/"
              aria-current={mode === "portal" ? "page" : undefined}
              className={`inline-flex min-h-[36px] items-center rounded-lg px-3 text-xs font-bold transition-colors ${
                mode === "portal"
                  ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                  : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              Acceso y claves
            </Link>
          </nav>
          {developer ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-3 text-xs font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
            >
              <LogOut aria-hidden="true" className="h-4 w-4" />
              <span>Salir</span>
            </button>
          ) : null}
          <ThemeToggle />
        </div>
      </header>

      <nav aria-label="Breadcrumb" className="flex items-center">
        <button
          type="button"
          onClick={() => {
            window.location.assign(returnHref);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cl-muted)] transition-colors hover:text-[var(--cl-text)]"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Volver</span>
        </button>
      </nav>

      {mode === "docs" ? (
        <m.div
          key="docs-workspace"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)_400px]"
        >
          <nav
            aria-label="Navegación documentación API"
            className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-4 lg:sticky lg:top-6"
          >
            <div className="flex flex-col gap-1">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Guía</p>
              {DOCS_NAV_ITEMS.filter((item) => item.id !== "api-key").map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={() => setDocsTab(item.id === "auth" ? "quickstart" : "rules")}
                  className="flex min-h-[40px] items-center rounded-lg px-2.5 text-xs font-medium text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                >
                  {item.label}
                </a>
              ))}
            </div>

            <div className="flex flex-col gap-1 border-t border-[var(--cl-border)]/40 pt-3">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Endpoints</p>
              {PUBLIC_ENDPOINTS.map((ep) => {
                const selected = ep.slug === activeEndpointSlug && docsTab === "endpoints";
                return (
                  <a
                    key={ep.slug}
                    href={`#${ep.slug}`}
                    onClick={() => {
                      setActiveEndpointSlug(ep.slug);
                      setDocsTab("endpoints");
                    }}
                    className={`flex min-h-[44px] flex-col justify-center rounded-lg px-2.5 py-1.5 ${
                      selected
                        ? "bg-[var(--cl-bg)] font-bold text-[var(--cl-text)]"
                        : "text-[var(--cl-muted)] hover:bg-[var(--cl-bg)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    <span className="text-xs font-semibold text-[var(--cl-text)]">
                      {ENDPOINT_TITLES[ep.slug] ?? ep.slug}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--cl-muted)]">GET {ep.path}</span>
                  </a>
                );
              })}
            </div>
          </nav>

          <div className="min-w-0">
            <DeveloperDocsSections
              activeEndpointSlug={activeEndpointSlug}
              onSelectEndpoint={(slug) => {
                setActiveEndpointSlug(slug);
                setDocsTab("endpoints");
              }}
              rateLimitPerMin={rateLimitPerMin}
              activeTab={docsTab}
              onTabChange={setDocsTab}
              showConsoleAction
            />
          </div>

          <DeveloperConsoleSidebar
            activeEndpointSlug={activeEndpointSlug}
            onSelectEndpoint={(slug) => {
              setActiveEndpointSlug(slug);
              setDocsTab("endpoints");
            }}
            apiKey={consoleApiKey}
            onApiKeyChange={setConsoleApiKey}
            origin={originUrl}
            showAccountHint
          />
        </m.div>
      ) : loading ? (
        <section className="mx-auto w-full max-w-md rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-6 text-xs text-[var(--cl-muted)]">
          Verificando sesión de desarrollador...
        </section>
      ) : developer ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[230px_minmax(0,1fr)_420px]">
          <nav
            aria-label="Navegación documentación API"
            className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-4 lg:sticky lg:top-6"
          >
            <div className="flex flex-col gap-1">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Guía</p>
              {DOCS_NAV_ITEMS.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={() => setDocsTab(item.id === "auth" ? "quickstart" : "rules")}
                  className="flex min-h-[40px] items-center rounded-lg px-2.5 text-xs font-medium text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                >
                  {item.label}
                </a>
              ))}
            </div>

            <div className="flex flex-col gap-1 border-t border-[var(--cl-border)]/40 pt-3">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Endpoints</p>
              {PUBLIC_ENDPOINTS.map((ep) => {
                const selected = ep.slug === activeEndpointSlug;
                return (
                  <a
                    key={ep.slug}
                    href={`#${ep.slug}`}
                    onClick={() => {
                      setActiveEndpointSlug(ep.slug);
                      setDocsTab("endpoints");
                    }}
                    className={`flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 font-mono text-xs ${
                      selected
                        ? "bg-[var(--cl-bg)] font-bold text-[var(--cl-accent)]"
                        : "text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                    }`}
                  >
                    <span className="text-[10px] font-bold text-[var(--cl-muted)]">GET</span>
                    <span className="truncate">{ep.slug}</span>
                  </a>
                );
              })}
            </div>
          </nav>

          <div className="flex min-w-0 flex-col gap-6">
            {errorMsg ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[var(--cl-danger)]/60 bg-[var(--cl-danger)]/10 px-4 py-3 text-xs font-medium text-[var(--cl-text)]"
              >
                <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-danger)]" />
                <span>{errorMsg}</span>
              </div>
            ) : null}
            <section
              id="api-key"
              className="scroll-mt-6 flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-[var(--cl-text)]">{developer.displayName}</p>
                  {developer.organization ? (
                    <p className="truncate text-xs text-[var(--cl-muted)]">{developer.organization}</p>
                  ) : null}
                  <p className="truncate text-xs text-[var(--cl-muted)]">{developer.email}</p>
                </div>
                <span className="rounded-full border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] px-3 py-1 text-xs font-medium text-[var(--cl-muted)]">
                  {activeKeyCount}/{maxActiveKeys} activas
                </span>
              </div>

              {developer.suspendedAt ? (
                <div
                  role="alert"
                  className="flex flex-col gap-1.5 rounded-xl border-2 border-[var(--cl-danger)] bg-[var(--cl-bg)] p-4"
                >
                  <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--cl-danger)]">
                    Cuenta suspendida por abuso (Strike 2)
                  </h2>
                  <p className="text-xs leading-relaxed text-[var(--cl-text)]">
                    {developer.suspensionReason ||
                      "Se detectó reincidencia de abuso automático. Tus API keys fueron revocadas y tu acceso quedó bloqueado."}
                  </p>
                </div>
              ) : developer.strikeCount === 1 ? (
                <div
                  role="status"
                  className="flex flex-col gap-1.5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] p-4"
                >
                  <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--cl-accent)]">
                    Advertencia activa (Strike 1 de 2)
                  </h2>
                  <p className="text-xs leading-relaxed text-[var(--cl-text)]">
                    {developer.lastStrikeReason || "Se detectó tráfico anómalo reciente en tu API key."}
                  </p>
                  <p className="text-[11px] text-[var(--cl-muted)]">
                    Una reincidencia suspenderá la cuenta de forma automática y bloqueará tu IP y dispositivo.
                  </p>
                </div>
              ) : null}

              {createdPlaintext ? (
                <div
                  aria-live="polite"
                  className="flex flex-col gap-2.5 rounded-xl border-2 border-[var(--cl-accent)] bg-[var(--cl-bg)] p-4"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--cl-accent)]">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>Guardá tu nueva API Key ahora; no vuelve a mostrarse</span>
                  </div>
                  <code className="break-all rounded-lg border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-2.5 font-mono text-xs text-[var(--cl-text)]">
                    {createdPlaintext}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(createdPlaintext)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--cl-accent)] px-4 text-xs font-bold text-[var(--cl-accent-fg)]"
                  >
                    {copiedSecret ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                    <span>{copiedSecret ? "Key copiada" : "Copiar API Key"}</span>
                  </button>
                </div>
              ) : null}

              <form noValidate onSubmit={handleCreateKey} className="flex flex-col gap-2.5">
                <label htmlFor="new-api-key-name" className="text-xs font-semibold text-[var(--cl-text)]">
                  Nombre de aplicación o proyecto
                  <RequiredMark />
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="new-api-key-name"
                    name="keyName"
                    type="text"
                    maxLength={64}
                    disabled={createKeyBlocked}
                    placeholder="Ej. Tablero municipal"
                    value={newKeyName}
                    aria-invalid={Boolean(fieldErrors.newKeyName)}
                    aria-describedby={fieldErrors.newKeyName ? "new-api-key-name-error" : undefined}
                    onChange={(e) => {
                      setNewKeyName(e.target.value);
                      clearFieldError("newKeyName");
                    }}
                    className={`min-h-[44px] flex-1 rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] disabled:opacity-60 ${
                      fieldErrors.newKeyName ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={createKeyBlocked}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--cl-accent)] px-4 text-xs font-bold text-[var(--cl-accent-fg)] disabled:opacity-50"
                  >
                    <Plus aria-hidden="true" className="h-4 w-4" />
                    <span>{createKeyButtonText}</span>
                  </button>
                </div>
                <FieldError id="new-api-key-name-error" message={fieldErrors.newKeyName} />
              </form>

              {keys.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--cl-border)]/70 px-3 py-3 text-center text-xs text-[var(--cl-muted)]">
                  Todavía no generaste ninguna API Key.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {keys.map((key) => {
                    const isRevoked = Boolean(key.revokedAt);
                    return (
                      <li
                        key={key.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <KeyRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--cl-accent)]" />
                            <span className="truncate text-xs font-bold text-[var(--cl-text)]">{key.name}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--cl-muted)]">
                            <span>{key.keyPrefix}…</span>
                            <span>{isRevoked ? "Revocada" : "Activa"}</span>
                            <span>{formatShortDate(key.createdAt)}</span>
                          </div>
                        </div>
                        {!isRevoked ? (
                          <button
                            type="button"
                            onClick={() => void handleRevokeKey(key.id)}
                            aria-label={`Revocar ${key.name}`}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-2.5 text-xs font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
                          >
                            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>Revocar</span>
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <DeveloperDocsSections
              activeEndpointSlug={activeEndpointSlug}
              onSelectEndpoint={(slug) => {
                setActiveEndpointSlug(slug);
                setDocsTab("endpoints");
              }}
              rateLimitPerMin={rateLimitPerMin}
              activeTab={docsTab}
              onTabChange={setDocsTab}
              showConsoleAction
            />
          </div>

          <DeveloperConsoleSidebar
            activeEndpointSlug={activeEndpointSlug}
            onSelectEndpoint={setActiveEndpointSlug}
            apiKey={consoleApiKey}
            onApiKeyChange={setConsoleApiKey}
            origin={originUrl}
          />
        </div>
      ) : (
        <m.div
          key="portal-entry"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto my-auto grid w-full max-w-5xl grid-cols-1 items-center gap-8 py-4 lg:grid-cols-[minmax(0,1fr)_520px] lg:gap-10"
        >
          <section aria-label="Resumen de la API" className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="w-fit rounded-lg border border-[var(--cl-accent)]/40 bg-[var(--cl-accent)]/12 px-2.5 py-1 font-mono text-[11px] font-bold text-[var(--cl-accent)]">
                API REST v1
              </span>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--cl-text)] lg:text-3xl">
                Integrá arribos y alertas del corredor en tus sistemas
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-[var(--cl-muted)]">
                Consultá próximos servicios con telemetría GPS o grilla programada, trazas del corredor y avisos en vivo mediante claves autenticadas.
              </p>
            </div>

            <ul className="flex flex-col gap-3">
              <li className="flex items-start gap-2.5">
                <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-live)]" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-bold text-[var(--cl-text)]">Datos en tiempo real</p>
                  <p className="text-xs text-[var(--cl-muted)]">
                    Estimaciones por terminal, posición en ruta y alertas operativas.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-live)]" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-bold text-[var(--cl-text)]">Cuota gratuita y simple</p>
                  <p className="text-xs text-[var(--cl-muted)]">
                    {rateLimitPerMin} solicitudes por minuto con X-API-Key o Bearer token.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-live)]" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-bold text-[var(--cl-text)]">Lista para producción</p>
                  <p className="text-xs text-[var(--cl-muted)]">
                    Respuestas JSON tipadas con CORS abierto para tableros y apps.
                  </p>
                </div>
              </li>
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/docs"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-4 text-xs font-bold text-[var(--cl-text)] transition-colors hover:border-[var(--cl-accent)]"
              >
                <span>Explorar documentación de la API</span>
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>

          <section className="cl-hero-surface flex w-full flex-col gap-4 rounded-2xl border border-[var(--cl-accent)]/35 p-6 shadow-sm">
          <div
            role="tablist"
            aria-label="Acceso desarrolladores"
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--cl-bg)] p-1"
          >
            {(
              [
                ["login", "Iniciar sesión"],
                ["register", "Crear cuenta"],
              ] as const
            ).map(([tab, label]) => {
              const selected = authTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setErrorMsg(null);
                    setFieldErrors({});
                    setAuthTab(tab);
                    if (tab === "register") setRegisterStep(1);
                  }}
                  className={`min-h-[44px] rounded-lg px-3 text-xs font-bold transition-transform duration-150 active:scale-[0.98] ${
                    selected
                      ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)] shadow-xs"
                      : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <p className="text-[var(--cl-muted)]">
                <span aria-hidden="true" className="font-bold text-[var(--cl-accent)]">
                  *
                </span>{" "}
                Campos obligatorios
              </p>
              {authTab === "register" ? (
                <span className="font-semibold text-[var(--cl-text)]">Paso {registerStep} de 2</span>
              ) : null}
            </div>
            {authTab === "register" ? (
              <div className="grid grid-cols-2 gap-1.5" aria-hidden="true">
                <span className="h-1 rounded-full bg-[var(--cl-accent)]" />
                <span
                  className={`h-1 rounded-full transition-colors duration-200 ${
                    registerStep === 2 ? "bg-[var(--cl-accent)]" : "bg-[var(--cl-border)]/45"
                  }`}
                />
              </div>
            ) : null}
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--cl-danger)]/60 bg-[var(--cl-danger)]/10 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[var(--cl-text)]"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cl-danger)]" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <m.form
            key={authTab === "register" ? `register-step-${registerStep}` : "login"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            noValidate
            onSubmit={handleAuthSubmit}
            className="flex flex-col gap-3.5"
          >
            {authTab === "register" ? (
              <div className="hidden" aria-hidden="true">
                <label htmlFor="dev-website">Sitio web</label>
                <input
                  id="dev-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteTrap}
                  onChange={(e) => setWebsiteTrap(e.target.value)}
                />
              </div>
            ) : null}

            {authTab === "login" || registerStep === 1 ? (
              <fieldset className="flex flex-col gap-3.5">
                {authTab === "register" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="dev-name" className="text-xs font-semibold text-[var(--cl-text)]">
                        Nombre o equipo
                        <RequiredMark />
                      </label>
                      <input
                        id="dev-name"
                        name="displayName"
                        type="text"
                        autoComplete="name"
                        maxLength={80}
                        placeholder="Ej. Equipo Movilidad Santa Fe"
                        value={displayName}
                        aria-invalid={Boolean(fieldErrors.displayName)}
                        aria-describedby={fieldErrors.displayName ? "dev-name-error" : undefined}
                        onChange={(e) => {
                          setDisplayName(e.target.value);
                          clearFieldError("displayName");
                        }}
                        {...registerClipboardGuard}
                        className={`min-h-[44px] w-full rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                          fieldErrors.displayName ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                        }`}
                      />
                      <FieldError id="dev-name-error" message={fieldErrors.displayName} />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="dev-email" className="text-xs font-semibold text-[var(--cl-text)]">
                        Email
                        <RequiredMark />
                      </label>
                      <input
                        id="dev-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="nombre@organismo.gob.ar"
                        value={email}
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? "dev-email-error" : undefined}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearFieldError("email");
                        }}
                        {...registerClipboardGuard}
                        className={`min-h-[44px] w-full rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                          fieldErrors.email ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                        }`}
                      />
                      <FieldError id="dev-email-error" message={fieldErrors.email} />
                      <p className="text-[11px] text-[var(--cl-muted)]">
                        Solo correos permanentes, sin dominios temporales.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="dev-email" className="text-xs font-semibold text-[var(--cl-text)]">
                      Email
                      <RequiredMark />
                    </label>
                    <input
                      id="dev-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="nombre@organismo.gob.ar"
                      value={email}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? "dev-email-error" : undefined}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError("email");
                      }}
                      className={`min-h-[44px] w-full rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                        fieldErrors.email ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                      }`}
                    />
                    <FieldError id="dev-email-error" message={fieldErrors.email} />
                  </div>
                )}

                <div className={authTab === "register" ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "flex flex-col gap-1.5"}>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="dev-password" className="text-xs font-semibold text-[var(--cl-text)]">
                      Contraseña
                      <RequiredMark />
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="dev-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete={authTab === "register" ? "new-password" : "current-password"}
                        maxLength={128}
                        placeholder={authTab === "register" ? "Mínimo 12 caracteres" : "Ingresá tu contraseña"}
                        value={password}
                        aria-invalid={Boolean(fieldErrors.password)}
                        aria-describedby={fieldErrors.password ? "dev-password-error" : undefined}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearFieldError("password");
                        }}
                        {...registerClipboardGuard}
                        className={`min-h-[44px] w-full rounded-xl border bg-[var(--cl-bg)] pl-3 pr-12 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                          fieldErrors.password ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                        className="absolute right-0.5 inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                      >
                        {showPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
                      </button>
                    </div>
                    <FieldError id="dev-password-error" message={fieldErrors.password} />
                  </div>

                  {authTab === "register" ? (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="dev-confirm-password" className="text-xs font-semibold text-[var(--cl-text)]">
                        Confirmar contraseña
                        <RequiredMark />
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="dev-confirm-password"
                          name="confirmPassword"
                          type={showConfirmPassword ? "text" : "password"}
                          autoComplete="new-password"
                          maxLength={128}
                          placeholder="Repetí tu contraseña"
                          value={confirmPassword}
                          aria-invalid={Boolean(fieldErrors.confirmPassword)}
                          aria-describedby={fieldErrors.confirmPassword ? "dev-confirm-password-error" : undefined}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            clearFieldError("confirmPassword");
                          }}
                          {...registerClipboardGuard}
                          className={`min-h-[44px] w-full rounded-xl border bg-[var(--cl-bg)] pl-3 pr-12 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                            fieldErrors.confirmPassword ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          aria-label={showConfirmPassword ? "Ocultar confirmación" : "Mostrar confirmación"}
                          className="absolute right-0.5 inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                        >
                          {showConfirmPassword ? (
                            <EyeOff aria-hidden="true" className="h-4 w-4" />
                          ) : (
                            <Eye aria-hidden="true" className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <FieldError id="dev-confirm-password-error" message={fieldErrors.confirmPassword} />
                    </div>
                  ) : null}
                </div>

                {authTab === "register" ? (
                  <div className="flex flex-col gap-1.5" aria-live="polite">
                    <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                      {passwordChecks.slice(0, 4).map((rule) => (
                        <span
                          key={rule.id}
                          className={`h-1 rounded-full transition-colors ${
                            rule.met ? "bg-[var(--cl-live)]" : "bg-[var(--cl-border)]/45"
                          }`}
                        />
                      ))}
                    </div>
                    <p
                      className={`text-[11px] ${
                        passwordChecks.slice(0, 4).every((r) => r.met)
                          ? "font-medium text-[var(--cl-live)]"
                          : "text-[var(--cl-muted)]"
                      }`}
                    >
                      Mínimo 12 caracteres con mayúscula, minúscula, número y símbolo.
                    </p>
                  </div>
                ) : null}
              </fieldset>
            ) : (
              <fieldset className="flex flex-col gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="dev-organization" className="text-xs font-semibold text-[var(--cl-text)]">
                    Organización o proyecto
                    <RequiredMark />
                  </label>
                  <input
                    id="dev-organization"
                    name="organization"
                    type="text"
                    autoComplete="organization"
                    maxLength={100}
                    placeholder="Ej. Observatorio Movilidad Santa Fe"
                    value={organization}
                    aria-invalid={Boolean(fieldErrors.organization)}
                    aria-describedby={fieldErrors.organization ? "dev-organization-error" : undefined}
                    onChange={(e) => {
                      setOrganization(e.target.value);
                      clearFieldError("organization");
                    }}
                    {...registerClipboardGuard}
                    className={`min-h-[44px] rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                      fieldErrors.organization ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                    }`}
                  />
                  <FieldError id="dev-organization-error" message={fieldErrors.organization} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="dev-intended-use" className="text-xs font-semibold text-[var(--cl-text)]">
                      Motivo de uso
                      <RequiredMark />
                    </label>
                    <span className="font-mono text-[11px] text-[var(--cl-muted)]">
                      {intendedUse.trim().length}/240
                    </span>
                  </div>
                  <textarea
                    id="dev-intended-use"
                    name="intendedUse"
                    maxLength={240}
                    rows={2}
                    placeholder="Ej. Pantallas con próximos arribos cada 3 minutos en estación"
                    value={intendedUse}
                    aria-invalid={Boolean(fieldErrors.intendedUse)}
                    aria-describedby={fieldErrors.intendedUse ? "dev-intended-use-error" : undefined}
                    onChange={(e) => {
                      setIntendedUse(e.target.value);
                      clearFieldError("intendedUse");
                    }}
                    {...registerClipboardGuard}
                    className={`min-h-[64px] rounded-xl border bg-[var(--cl-bg)] px-3 py-2 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] ${
                      fieldErrors.intendedUse ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
                    }`}
                  />
                  <FieldError id="dev-intended-use-error" message={fieldErrors.intendedUse} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="dev-accept-terms"
                    className={`flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-xl px-1 py-1.5 text-xs text-[var(--cl-text)] ${
                      fieldErrors.acceptedTerms ? "text-[var(--cl-danger)]" : ""
                    }`}
                  >
                    <input
                      id="dev-accept-terms"
                      name="acceptedTerms"
                      type="checkbox"
                      checked={acceptedTerms}
                      aria-invalid={Boolean(fieldErrors.acceptedTerms)}
                      aria-describedby={fieldErrors.acceptedTerms ? "dev-accept-terms-error" : undefined}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        clearFieldError("acceptedTerms");
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--cl-accent)]"
                    />
                    <span className="leading-relaxed">
                      Acepto la cuota gratuita de {rateLimitPerMin} req/min con hasta {maxActiveKeys}{" "}
                      {maxActiveKeys === 1 ? "API key activa" : "API keys activas"} y no redistribuir tráfico automatizado.
                      <RequiredMark />
                    </span>
                  </label>
                  <FieldError id="dev-accept-terms-error" message={fieldErrors.acceptedTerms} />
                </div>

                <TurnstileWidget
                  siteKey={TURNSTILE_SITE_ID}
                  resetCounter={turnstileResetTick}
                  onTokenChange={setTurnstileToken}
                />

                <div
                  aria-live="polite"
                  className="flex items-center justify-between gap-2 px-1 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 font-medium text-[var(--cl-text)]">
                    <ShieldCheck
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 shrink-0 ${
                        challengeStatus === "ready" ? "text-[var(--cl-live)]" : "text-[var(--cl-muted)]"
                      }`}
                    />
                    <span>
                      {challengeStatus === "ready"
                        ? "Protección anti-bots verificada"
                        : challengeStatus === "error"
                          ? "No pudimos validar el navegador"
                          : "Validando protección anti-bots..."}
                    </span>
                  </div>
                  {challengeStatus === "error" ? (
                    <button
                      type="button"
                      onClick={() => void loadChallenge()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--cl-border)] px-2.5 text-[11px] font-semibold text-[var(--cl-text)]"
                    >
                      <RefreshCw aria-hidden="true" className="h-3 w-3" />
                      <span>Reintentar</span>
                    </button>
                  ) : null}
                </div>
              </fieldset>
            )}

            {authTab === "register" && registerStep === 2 ? (
              <div className="mt-1 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setFieldErrors({});
                    setRegisterStep(1);
                  }}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] px-4 text-xs font-bold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
                >
                  Atrás
                </button>
                <button
                  type="submit"
                  disabled={submitting || challengeStatus !== "ready"}
                  className="min-h-[48px] flex-1 rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)] disabled:opacity-60"
                >
                  {submitting ? "Procesando..." : "Crear cuenta"}
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="mt-1 min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)] disabled:opacity-60"
              >
                {submitting
                  ? "Procesando..."
                  : authTab === "register"
                    ? "Continuar"
                    : "Iniciar sesión"}
              </button>
            )}
          </m.form>
        </section>
        </m.div>
      )}

      <footer className="mt-auto flex items-center justify-end border-t border-[var(--cl-border)]/35 pt-4">
        <SupportCornerBadge variant="corner" />
      </footer>
    </main>
  );
}
