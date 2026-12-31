"use client";

import { Check, Copy, KeyRound, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatDeveloperShortDate } from "@/domain/developer-validation";
import type { DeveloperAccount, DeveloperAPIKeyItem } from "@/infrastructure/developer-api";
import { FieldError, RequiredMark } from "./DeveloperFormPrimitives";

interface DeveloperKeysSectionProps {
  developer: DeveloperAccount;
  keys: readonly DeveloperAPIKeyItem[];
  activeKeyCount: number;
  maxActiveKeys: number;
  createdPlaintext: string | null;
  copiedSecret: boolean;
  newKeyName: string;
  createKeyBlocked: boolean;
  createKeyButtonText: string;
  fieldError?: string;
  statusMessage?: string | null;
  onCopy: (text: string) => void;
  onNewKeyNameChange: (value: string) => void;
  onCreateKey: (event: FormEvent<HTMLFormElement>) => void;
  onRevokeKey: (id: string) => void;
}

export function DeveloperKeysSection({
  developer,
  keys,
  activeKeyCount,
  maxActiveKeys,
  createdPlaintext,
  copiedSecret,
  newKeyName,
  createKeyBlocked,
  createKeyButtonText,
  fieldError,
  statusMessage,
  onCopy,
  onNewKeyNameChange,
  onCreateKey,
  onRevokeKey,
}: Readonly<DeveloperKeysSectionProps>) {
  const [confirmingRevokeId, setConfirmingRevokeId] = useState<string | null>(null);
  return (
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
            Cuenta suspendida por abuso
          </h2>
          <p className="text-xs leading-relaxed text-[var(--cl-text)]">
            {developer.suspensionReason ||
              "Se detectó reincidencia de abuso automático. Tus claves API fueron revocadas y tu acceso quedó bloqueado."}
          </p>
        </div>
      ) : developer.strikeCount === 1 ? (
        <div
          role="status"
          className="flex flex-col gap-1.5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] p-4"
        >
          <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--cl-accent)]">
            Advertencia activa
          </h2>
          <p className="text-xs leading-relaxed text-[var(--cl-text)]">
            {developer.lastStrikeReason || "Se detectó tráfico anómalo reciente en tu clave API."}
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
            onClick={() => onCopy(createdPlaintext)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--cl-accent)] px-4 text-xs font-bold text-[var(--cl-accent-fg)]"
          >
            {copiedSecret ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
            <span>{copiedSecret ? "Key copiada" : "Copiar API Key"}</span>
          </button>
        </div>
      ) : null}

      <form noValidate onSubmit={onCreateKey} className="flex flex-col gap-2.5">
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
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? "new-api-key-name-error" : undefined}
            onChange={(e) => onNewKeyNameChange(e.target.value)}
            className={`min-h-[44px] flex-1 rounded-xl border bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)] disabled:opacity-60 ${
              fieldError ? "border-[var(--cl-danger)]" : "border-[var(--cl-border)]"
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
        <FieldError id="new-api-key-name-error" message={fieldError} />
      </form>

      {statusMessage ? (
        <p
          role="status"
          className="rounded-xl border border-[var(--cl-live)]/50 bg-[var(--cl-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cl-text)]"
        >
          {statusMessage}
        </p>
      ) : null}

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
                    <span>{formatDeveloperShortDate(key.createdAt)}</span>
                  </div>
                </div>
                {!isRevoked ? (
                  confirmingRevokeId === key.id ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingRevokeId(null);
                          onRevokeKey(key.id);
                        }}
                        aria-label={`Confirmar revocación de ${key.name}`}
                        className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--cl-danger)] px-3 text-xs font-bold text-[var(--cl-danger-fg)]"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingRevokeId(null)}
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-2.5 text-xs font-semibold text-[var(--cl-text)]"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingRevokeId(key.id)}
                      aria-label={`Revocar ${key.name}`}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-2.5 text-xs font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Revocar</span>
                    </button>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
