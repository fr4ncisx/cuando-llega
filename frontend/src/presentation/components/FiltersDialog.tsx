"use client";

import { Check, Search } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import type { CarrierSummary, ServiceModeFilter } from "@/domain/arrivals";
import { ModalDialog } from "./ModalDialog";

interface FiltersDialogProps {
  open: boolean;
  carriers: readonly CarrierSummary[];
  carrierFilter: string;
  modeFilter: ServiceModeFilter;
  showModeSection?: boolean;
  onApply: (nextCarrier: string, nextMode: ServiceModeFilter) => void;
  onClose: () => void;
}

export function FiltersDialog({
  open,
  carriers,
  carrierFilter,
  modeFilter,
  showModeSection = true,
  onApply,
  onClose,
}: FiltersDialogProps) {
  const [draftCarrier, setDraftCarrier] = useState<string>(carrierFilter);
  const [draftMode, setDraftMode] = useState<ServiceModeFilter>(modeFilter);
  const [query, setQuery] = useState("");
  const modeGroupId = useId();
  const carrierGroupId = useId();
  const searchInputId = useId();

  useEffect(() => {
    if (open) {
      setDraftCarrier(carrierFilter);
      setDraftMode(modeFilter);
      setQuery("");
    }
  }, [open, carrierFilter, modeFilter]);

  const filteredCarriers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return carriers;
    return carriers.filter((c) => c.displayName.toLowerCase().includes(q));
  }, [carriers, query]);

  const showSearch = carriers.length > 5;

  const resolveCarrierIconSrc = (carrier: CarrierSummary): string => {
    if (carrier.slug === "etacer") return "/logos/etacer-mark.svg";
    if (carrier.slug === "fluviales") return "/logos/fluviales-mark.svg";
    return carrier.logoPath;
  };

  return (
    <ModalDialog
      open={open}
      title={showModeSection ? "Filtrar salidas" : "Filtrar por empresa"}
      closeLabel="Cerrar filtros"
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setDraftCarrier("all");
              if (showModeSection) {
                setDraftMode("all");
              }
            }}
            className="min-h-[48px] rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] px-4 text-sm font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
          >
            Restablecer
          </button>
          <button
            type="button"
            onClick={() => onApply(draftCarrier, draftMode)}
            className="min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)]"
          >
            Aplicar filtros
          </button>
        </div>
      }
    >
      {showModeSection ? (
        <div role="group" aria-labelledby={modeGroupId} className="flex flex-col gap-3">
          <span id={modeGroupId} className="text-[13px] font-semibold text-[var(--cl-muted)]">
            Tipo de recorrido
          </span>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--cl-border)]/35 bg-[var(--cl-bg)] p-1.5">
            {(
              [
                ["all", "Todos"],
                ["direct", "Directo"],
                ["route", "Recorrido"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={draftMode === value}
                onClick={() => setDraftMode(value)}
                className={`min-h-[44px] whitespace-nowrap rounded-lg px-1.5 text-xs font-semibold ${
                  draftMode === value
                    ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                    : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div role="group" aria-labelledby={carrierGroupId} className="flex flex-col gap-3">
        <span id={carrierGroupId} className="text-[13px] font-semibold text-[var(--cl-muted)]">
          Empresa
        </span>
        {showSearch ? (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cl-muted)]"
            />
            <input
              id={searchInputId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar empresa"
              aria-label="Buscar empresa"
              className="min-h-[44px] w-full rounded-xl border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] pl-10 pr-3.5 text-sm text-[var(--cl-text)]"
            />
          </div>
        ) : null}

        <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--cl-border)]/45 bg-[var(--cl-bg)] divide-y divide-[var(--cl-border)]/30">
          <button
            type="button"
            aria-pressed={draftCarrier === "all"}
            onClick={() => setDraftCarrier("all")}
            className="flex min-h-[44px] w-full items-center justify-between px-4 text-left text-[13px] font-semibold text-[var(--cl-text)]"
          >
            <span>Todas las empresas</span>
            {draftCarrier === "all" ? <Check aria-hidden="true" className="h-4 w-4 text-[var(--cl-accent)]" /> : null}
          </button>
          {filteredCarriers.map((carrier) => (
            <button
              key={carrier.slug}
              type="button"
              aria-pressed={draftCarrier === carrier.slug}
              onClick={() => setDraftCarrier(carrier.slug)}
              className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 text-left text-[13px] font-semibold text-[var(--cl-text)]"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <img
                  src={resolveCarrierIconSrc(carrier)}
                  alt=""
                  width={22}
                  height={22}
                  className="h-[22px] w-[22px] shrink-0 rounded-md object-cover"
                />
                <span className="truncate">{carrier.displayName}</span>
              </span>
              {draftCarrier === carrier.slug ? (
                <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--cl-accent)]" />
              ) : null}
            </button>
          ))}
          {filteredCarriers.length === 0 ? (
            <p className="px-4 py-3.5 text-[13px] text-[var(--cl-muted)]">No encontramos empresas con ese nombre.</p>
          ) : null}
        </div>
      </div>
    </ModalDialog>
  );
}
