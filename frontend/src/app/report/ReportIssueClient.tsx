"use client";

import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  APP_VERSION,
  type BugReportCategory,
  type BugReportReceipt,
  ensureClientSupportHash,
  readStoredClientHash,
  submitBugReport,
} from "@/domain/client-support";
import { solvePowChallenge } from "@/domain/pow-challenge";
import { ThemeToggle } from "@/presentation/components/ThemeToggle";

const REPORT_CATEGORIES: ReadonlyArray<{ value: BugReportCategory; label: string }> = [
  { value: "schedules", label: "Horarios" },
  { value: "map", label: "Mapa" },
  { value: "alerts", label: "Avisos" },
  { value: "ui", label: "Pantalla" },
  { value: "other", label: "Otro" },
];

export function ReportIssueClient() {
  const router = useRouter();
  const [clientHash, setClientHash] = useState<string | null>(null);
  const [category, setCategory] = useState<BugReportCategory>("schedules");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BugReportReceipt | null>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (receipt) {
      receiptHeadingRef.current?.focus();
    }
  }, [receipt]);

  useEffect(() => {
    let active = true;
    const stored = readStoredClientHash();
    if (stored) setClientHash(stored);
    void ensureClientSupportHash().then((resolved) => {
      if (active && resolved) {
        setClientHash(resolved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const trimmedLen = description.trim().length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (trimmedLen < 10 || trimmedLen > 500) {
      setDescriptionError("Contanos qué pasó usando entre 10 y 500 caracteres.");
      document.getElementById("report-description")?.focus();
      return;
    }
    setDescriptionError(null);

    setSubmitting(true);
    try {
      const resolvedHash = clientHash ?? (await ensureClientSupportHash());
      if (!resolvedHash) {
        setErrorMsg("No pudimos preparar el diagnóstico automático. Recargá e intentá de nuevo.");
        return;
      }
      setClientHash(resolvedHash);

      const challengeRes = await fetch("/api/report/challenge", { cache: "no-store" });
      if (!challengeRes.ok) {
        setErrorMsg("Demasiados intentos seguidos. Esperá unos minutos antes de enviar otro reporte.");
        return;
      }
      const challenge = (await challengeRes.json()) as {
        token: string;
        salt: string;
        difficulty: number;
      };
      const challengeNonce = await solvePowChallenge(challenge.salt, challenge.difficulty);
      const outcome = await submitBugReport({
        clientHash: resolvedHash,
        category,
        description: description.trim(),
        route: "/report",
        challengeToken: challenge.token,
        challengeNonce,
        website,
      });
      if (!outcome.ok) {
        setErrorMsg(outcome.error);
        return;
      }
      setReceipt(outcome.receipt);
      setDescription("");
    } catch {
      setErrorMsg("Ocurrió un error al enviar el reporte. Intentá nuevamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-6 pt-3">
      <header className="cl-header-band flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-[var(--cl-accent)]/25 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => {
            if (window.history.length > 1) {
              router.back();
            } else {
              router.push("/");
            }
          }}
          aria-label="Volver atrás"
          title="Volver atrás"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--cl-border)]/35 bg-[var(--cl-surface)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
        >
          <ArrowLeft aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
        <h1 className="font-display min-w-0 truncate text-lg font-bold tracking-tight text-[var(--cl-text)]">
          Reportar falla
        </h1>
        <ThemeToggle />
      </header>

      {errorMsg ? (
        <p
          role="alert"
          className="rounded-xl border border-[var(--cl-danger)] bg-[var(--cl-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--cl-text)]"
        >
          {errorMsg}
        </p>
      ) : null}

      {receipt ? (
        <section
          aria-label="Confirmación de reporte enviado"
          aria-live="polite"
          className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/50 bg-[var(--cl-surface)] p-5"
        >
          <div className="flex items-center gap-2.5 text-[var(--cl-live)]">
            <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
            <h2 ref={receiptHeadingRef} tabIndex={-1} className="text-base font-bold text-[var(--cl-text)] focus:outline-none">
              Reporte enviado
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-[var(--cl-muted)]">
            Recibimos tu aviso con todos los datos técnicos de {receipt.appVersion} adjuntos automáticamente.
          </p>
          <div className="rounded-xl border border-[var(--cl-border)]/45 bg-[var(--cl-bg)] px-3.5 py-3">
            <p className="text-[11px] font-medium text-[var(--cl-muted)]">Código de seguimiento</p>
            <p className="mt-1 font-mono text-base font-bold tracking-wide text-[var(--cl-text)]">
              {receipt.reportCode}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/"
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)]"
            >
              Volver a horarios
            </Link>
            <button
              type="button"
              onClick={() => setReceipt(null)}
              className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
            >
              Otro reporte
            </button>
          </div>
        </section>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <p className="text-[13px] leading-relaxed text-[var(--cl-muted)]">
            Contanos qué pasó. No hace falta copiar ningún código ni dejar tu correo.
          </p>

          <div className="absolute left-[-9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
            <label htmlFor="report-website">Sitio web</label>
            <input
              id="report-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold text-[var(--cl-text)]">
              ¿Dónde ocurrió el problema? <span className="text-[var(--cl-accent)]">*</span>
            </legend>
            <div role="radiogroup" aria-label="Categoría del problema" className="flex flex-wrap gap-2 pt-1">
              {REPORT_CATEGORIES.map((item, idx) => {
                const selected = category === item.value;
                return (
                  <button
                    key={item.value}
                    id={`report-category-${item.value}`}
                    type="button"
                    role="radio"
                    tabIndex={selected ? 0 : -1}
                    aria-checked={selected}
                    onClick={() => setCategory(item.value)}
                    onKeyDown={(event) => {
                      let nextIdx = idx;
                      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                        nextIdx = (idx + 1) % REPORT_CATEGORIES.length;
                      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                        nextIdx = (idx - 1 + REPORT_CATEGORIES.length) % REPORT_CATEGORIES.length;
                      } else {
                        return;
                      }
                      event.preventDefault();
                      const next = REPORT_CATEGORIES[nextIdx];
                      if (!next) return;
                      setCategory(next.value);
                      document.getElementById(`report-category-${next.value}`)?.focus();
                    }}
                    className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                      selected
                        ? "border-[var(--cl-accent)] bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                        : "border-[var(--cl-border)]/60 bg-[var(--cl-surface)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="report-description" className="text-xs font-semibold text-[var(--cl-text)]">
                Contanos brevemente qué pasó <span className="text-[var(--cl-accent)]">*</span>
              </label>
              <span className="font-tabular font-mono text-[11px] text-[var(--cl-muted)]">{trimmedLen}/500</span>
            </div>
            <textarea
              id="report-description"
              aria-required="true"
              aria-invalid={Boolean(descriptionError)}
              aria-describedby={descriptionError ? "report-description-error" : undefined}
              rows={5}
              maxLength={500}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (descriptionError) setDescriptionError(null);
              }}
              placeholder="Ej. El micro de las 19:15 sigue figurando en camino hace varios minutos sin actualizar."
              className={`rounded-2xl border bg-[var(--cl-surface)] p-3.5 text-sm leading-relaxed text-[var(--cl-text)] placeholder:text-[var(--cl-muted)]/75 focus:outline-none ${
                descriptionError
                  ? "border-[var(--cl-danger)]"
                  : "border-[var(--cl-border)]/60 focus:border-[var(--cl-accent)]"
              }`}
            />
            {descriptionError ? (
              <p id="report-description-error" role="alert" className="text-[11px] font-medium text-[var(--cl-danger)]">
                {descriptionError}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)] disabled:opacity-60"
          >
            {submitting ? "Enviando reporte..." : "Enviar reporte"}
          </button>

          <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[var(--cl-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-[var(--cl-live)]" />
              <span>{clientHash ? "Diagnóstico automático incluido" : "Preparando diagnóstico"}</span>
            </span>
            <span className="font-mono font-medium">{APP_VERSION}</span>
          </div>
        </form>
      )}
    </main>
  );
}
