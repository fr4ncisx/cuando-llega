"use client";

import { AlertTriangle, Compass, Lock, RefreshCw, ServerCrash, ShieldAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type HttpErrorStatus = "401" | "403" | "404" | "500" | "502" | "503";

export interface ErrorAction {
  label: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
}

export interface StatusErrorViewProps {
  status: HttpErrorStatus;
  title: string;
  description: string;
  primaryAction: ErrorAction;
  secondaryAction?: ErrorAction;
  headingSize?: "lg" | "xl";
  showTechnicalStatus?: boolean;
}

function StatusIcon({ status }: Readonly<{ status: HttpErrorStatus }>) {
  if (status === "401") return <Lock aria-hidden="true" className="h-7 w-7" />;
  if (status === "403") return <ShieldAlert aria-hidden="true" className="h-7 w-7" />;
  if (status === "404") return <Compass aria-hidden="true" className="h-7 w-7" />;
  if (status === "502" || status === "503") return <ServerCrash aria-hidden="true" className="h-7 w-7" />;
  return <AlertTriangle aria-hidden="true" className="h-7 w-7" />;
}

export function StatusErrorView({
  status,
  title,
  description,
  primaryAction,
  secondaryAction,
  headingSize = "xl",
  showTechnicalStatus = false,
}: Readonly<StatusErrorViewProps>) {
  const isDanger = status === "403" || status === "500" || status === "502" || status === "503";
  const headingClass =
    headingSize === "lg"
      ? "font-display text-xl font-bold tracking-tight text-[var(--cl-text)]"
      : "font-display text-2xl font-bold tracking-tight text-[var(--cl-text)]";

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <span
          className={`cl-hero-surface inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-accent)]/40 ${
            isDanger ? "text-[var(--cl-danger)]" : "text-[var(--cl-accent)]"
          }`}
        >
          <StatusIcon status={status} />
        </span>
        {showTechnicalStatus ? (
          <span className="rounded-md border border-[var(--cl-accent)]/35 bg-[var(--cl-accent)]/12 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--cl-accent)]">
            HTTP {status}
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h1 className={headingClass}>{title}</h1>
        <p className="max-w-[360px] text-sm leading-relaxed text-[var(--cl-muted)]">{description}</p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        {primaryAction.href ? (
          <Link
            href={primaryAction.href}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
          >
            {primaryAction.icon}
            <span>{primaryAction.label}</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={primaryAction.onClick}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
          >
            {primaryAction.icon ?? <RefreshCw aria-hidden="true" className="h-4 w-4" />}
            <span>{primaryAction.label}</span>
          </button>
        )}

        {secondaryAction ? (
          secondaryAction.href ? (
            <Link
              href={secondaryAction.href}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
            >
              {secondaryAction.icon}
              <span>{secondaryAction.label}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
            >
              {secondaryAction.icon}
              <span>{secondaryAction.label}</span>
            </button>
          )
        ) : null}
      </div>
    </main>
  );
}
