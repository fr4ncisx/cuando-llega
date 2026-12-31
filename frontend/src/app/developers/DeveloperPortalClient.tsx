"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import * as m from "motion/react-m";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { buildPassengerOrigin } from "@/domain/developers-url";
import { isValidEmailAddress, localizeAuthError } from "@/domain/auth-errors";
import { evaluatePasswordChecks } from "@/domain/developer-validation";
import {
  createDeveloperKey,
  fetchAndSolveDeveloperChallenge,
  fetchDeveloperSession,
  loginDeveloperAccount,
  logoutDeveloperAccount,
  registerDeveloperAccount,
  revokeDeveloperKey,
  type DeveloperAccount,
  type DeveloperAPIKeyItem,
} from "@/infrastructure/developer-api";
import { BrandLogo } from "@/presentation/components/BrandLogo";
import { SupportCornerBadge } from "@/presentation/components/SupportCornerBadge";
import { ThemeToggle } from "@/presentation/components/ThemeToggle";
import { FieldError, RequiredMark } from "@/presentation/components/developers/DeveloperFormPrimitives";
import { DeveloperKeysSection } from "@/presentation/components/developers/DeveloperKeysSection";
import { DeveloperConsoleSidebar } from "./docs/DeveloperConsoleSidebar";
import {
  DeveloperDocsSections,
  type DocsSectionId,
  PUBLIC_ENDPOINTS,
} from "./docs/DeveloperDocsSections";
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
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdPlaintext, setCreatedPlaintext] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [activeEndpointSlug, setActiveEndpointSlug] = useState<string>(PUBLIC_ENDPOINTS[0]?.slug ?? "arrivals");
  const [activeSection, setActiveSection] = useState<DocsSectionId | "api-key">(
    mode === "docs" ? "auth" : "api-key",
  );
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
    () => evaluatePasswordChecks(password, confirmPassword),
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
      const solved = await fetchAndSolveDeveloperChallenge();
      if (!solved) {
        setChallengeStatus("error");
        return;
      }
      setTurnstileRequired(solved.turnstileRequired);
      setChallengeToken(solved.token);
      setChallengeNonce(solved.nonce);
      setChallengeStatus("ready");
    } catch {
      setChallengeStatus("error");
    }
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDeveloperSession();
      if (!data) {
        setDeveloper(null);
        setKeys([]);
        return;
      }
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
      setTimeout(() => document.getElementById("dev-organization")?.focus(), 0);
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
    try {
      const res =
        authTab === "register"
          ? await registerDeveloperAccount({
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
            })
          : await loginDeveloperAccount(email, password);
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
      const res = await createDeveloperKey(newKeyName);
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
    setStatusMsg(null);
    try {
      const res = await revokeDeveloperKey(id);
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(localizeAuthError(payload?.error, "No se pudo revocar la API Key."));
        return;
      }
      setStatusMsg("API Key revocada correctamente.");
      await loadSession();
    } catch {
      setErrorMsg("Error de red al revocar la API Key.");
    }
  };

  const handleLogout = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setCreatedPlaintext(null);
    setChallengeStatus("idle");
    await logoutDeveloperAccount().catch(() => null);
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

  const createKeyBlocked = submitting || Boolean(developer?.suspendedAt) || activeKeyCount >= maxActiveKeys;
  let createKeyButtonText = "Generar nueva API Key";
  if (developer?.suspendedAt) {
    createKeyButtonText = "Cuenta suspendida";
  } else if (activeKeyCount >= maxActiveKeys) {
    createKeyButtonText = `Límite de ${maxActiveKeys} ${maxActiveKeys === 1 ? "key activa" : "keys activas"} alcanzado`;
  } else if (submitting) {
    createKeyButtonText = "Generando...";
  }

  const handleSelectGuideItem = (itemId: (typeof DOCS_NAV_ITEMS)[number]["id"]) => {
    setActiveSection(itemId);
  };

  const isGuideItemActive = (itemId: (typeof DOCS_NAV_ITEMS)[number]["id"]): boolean => activeSection === itemId;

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
              className={`inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-bold transition-colors ${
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
              className={`inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-bold transition-colors ${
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
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-[var(--cl-muted)] transition-colors hover:text-[var(--cl-text)]"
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
              {DOCS_NAV_ITEMS.filter((item) => item.id !== "api-key").map((item) => {
                const selected = isGuideItemActive(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => handleSelectGuideItem(item.id)}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-2.5 text-left text-xs transition-colors ${
                      selected
                        ? "bg-[var(--cl-accent)]/12 font-bold text-[var(--cl-accent)]"
                        : "font-medium text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1 border-t border-[var(--cl-border)]/40 pt-3">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Endpoints</p>
              {PUBLIC_ENDPOINTS.map((ep) => {
                const selected = ep.slug === activeEndpointSlug && activeSection === "endpoint";
                return (
                  <button
                    key={ep.slug}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => {
                      setActiveEndpointSlug(ep.slug);
                      setActiveSection("endpoint");
                    }}
                    className={`flex min-h-[44px] w-full flex-col justify-center rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? "bg-[var(--cl-accent)]/12 font-bold text-[var(--cl-accent)]"
                        : "text-[var(--cl-muted)] hover:bg-[var(--cl-bg)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    <span className={`text-xs font-semibold ${selected ? "text-[var(--cl-accent)]" : "text-[var(--cl-text)]"}`}>
                      {ENDPOINT_TITLES[ep.slug] ?? ep.slug}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--cl-muted)]">GET {ep.path}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <div className="min-w-0">
            <DeveloperDocsSections
              activeEndpointSlug={activeEndpointSlug}
              rateLimitPerMin={rateLimitPerMin}
              activeSection={activeSection === "api-key" ? "auth" : activeSection}
            />
          </div>

          <DeveloperConsoleSidebar
            activeEndpointSlug={activeEndpointSlug}
            onSelectEndpoint={(slug) => {
              setActiveEndpointSlug(slug);
              setActiveSection("endpoint");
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
              {DOCS_NAV_ITEMS.map((item) => {
                const selected = isGuideItemActive(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => handleSelectGuideItem(item.id)}
                    className={`flex min-h-[44px] w-full items-center rounded-lg px-2.5 text-left text-xs transition-colors ${
                      selected
                        ? "bg-[var(--cl-accent)]/12 font-bold text-[var(--cl-accent)]"
                        : "font-medium text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1 border-t border-[var(--cl-border)]/40 pt-3">
              <p className="px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--cl-muted)]">Endpoints</p>
              {PUBLIC_ENDPOINTS.map((ep) => {
                const selected = ep.slug === activeEndpointSlug && activeSection === "endpoint";
                return (
                  <button
                    key={ep.slug}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => {
                      setActiveEndpointSlug(ep.slug);
                      setActiveSection("endpoint");
                    }}
                    className={`flex min-h-[44px] w-full flex-col justify-center rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? "bg-[var(--cl-accent)]/12 font-bold text-[var(--cl-accent)]"
                        : "text-[var(--cl-muted)] hover:bg-[var(--cl-bg)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    <span className={`text-xs font-semibold ${selected ? "text-[var(--cl-accent)]" : "text-[var(--cl-text)]"}`}>
                      {ENDPOINT_TITLES[ep.slug] ?? ep.slug}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--cl-muted)]">GET {ep.path}</span>
                  </button>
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
            {activeSection === "api-key" ? (
              <DeveloperKeysSection
                developer={developer}
                keys={keys}
                activeKeyCount={activeKeyCount}
                maxActiveKeys={maxActiveKeys}
                createdPlaintext={createdPlaintext}
                copiedSecret={copiedSecret}
                newKeyName={newKeyName}
                createKeyBlocked={createKeyBlocked}
                createKeyButtonText={createKeyButtonText}
                fieldError={fieldErrors.newKeyName}
                statusMessage={statusMsg}
                onCopy={(text) => void handleCopy(text)}
                onNewKeyNameChange={(value) => {
                  setNewKeyName(value);
                  clearFieldError("newKeyName");
                }}
                onCreateKey={handleCreateKey}
                onRevokeKey={(id) => void handleRevokeKey(id)}
              />
            ) : (
              <DeveloperDocsSections
                activeEndpointSlug={activeEndpointSlug}
                rateLimitPerMin={rateLimitPerMin}
                activeSection={activeSection}
              />
            )}
          </div>

          <DeveloperConsoleSidebar
            activeEndpointSlug={activeEndpointSlug}
            onSelectEndpoint={(slug) => {
              setActiveEndpointSlug(slug);
              setActiveSection("endpoint");
            }}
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
            ).map(([tab, label], idx, arr) => {
              const selected = authTab === tab;
              return (
                <button
                  key={tab}
                  id={`dev-auth-tab-${tab}`}
                  type="button"
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-controls="dev-auth-tabpanel"
                  onClick={() => {
                    setErrorMsg(null);
                    setFieldErrors({});
                    setAuthTab(tab);
                    if (tab === "register") setRegisterStep(1);
                  }}
                  onKeyDown={(event) => {
                    let nextIdx = idx;
                    if (event.key === "ArrowRight") nextIdx = (idx + 1) % arr.length;
                    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + arr.length) % arr.length;
                    else if (event.key === "Home") nextIdx = 0;
                    else if (event.key === "End") nextIdx = arr.length - 1;
                    else return;
                    event.preventDefault();
                    const nextTab = arr[nextIdx]?.[0];
                    if (!nextTab) return;
                    setErrorMsg(null);
                    setFieldErrors({});
                    setAuthTab(nextTab);
                    if (nextTab === "register") setRegisterStep(1);
                    document.getElementById(`dev-auth-tab-${nextTab}`)?.focus();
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
            id="dev-auth-tabpanel"
            role="tabpanel"
            aria-labelledby={`dev-auth-tab-${authTab}`}
            key={authTab === "register" ? `register-step-${registerStep}` : "login"}
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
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
                      {passwordChecks.slice(0, 4).every((r) => r.met)
                        ? "Contraseña segura lista."
                        : password.length === 0
                          ? "Mínimo 12 caracteres con mayúscula, minúscula, número y símbolo."
                          : `Falta: ${passwordChecks
                              .slice(0, 4)
                              .filter((r) => !r.met)
                              .map((r) => r.label.toLowerCase())
                              .join(", ")}.`}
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
                    <span className="font-tabular font-mono text-[11px] text-[var(--cl-muted)]">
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
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--cl-border)] px-3 text-xs font-semibold text-[var(--cl-text)]"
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
                    setTimeout(() => document.getElementById("dev-name")?.focus(), 0);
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
