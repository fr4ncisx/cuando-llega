"use client";

import { Bell, Clock, Ellipsis, MapPinned } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";

export type BoardTab = "arrivals" | "map" | "alerts" | "info";

interface PassengerBottomNavProps {
  activeTab: BoardTab;
  unreadAlertsCount: number;
  onSelectTab: (tab: BoardTab) => void;
}

export function PassengerBottomNav({
  activeTab,
  unreadAlertsCount,
  onSelectTab,
}: Readonly<PassengerBottomNavProps>) {
  const tabs = [
    { id: "arrivals", href: "/", label: "Horarios", ariaLabel: "Horarios", icon: Clock },
    { id: "map", href: "/map", label: "Mapa", ariaLabel: "Mapa", icon: MapPinned },
    {
      id: "alerts",
      href: "/alerts",
      label: "Avisos",
      ariaLabel: unreadAlertsCount > 0 ? `Avisos: ${unreadAlertsCount} sin leer` : "Avisos",
      icon: Bell,
    },
    { id: "info", href: "/info", label: "Más", ariaLabel: "Más", icon: Ellipsis },
  ] as const;

  return (
    <nav
      aria-label="Navegación principal"
      className="grid shrink-0 grid-cols-4 gap-1 rounded-2xl border border-[var(--cl-accent)]/25 bg-[var(--cl-surface)]/95 p-1"
    >
      {tabs.map((tab) => {
        const isCurrent = activeTab === tab.id;
        const Icon = tab.icon;
        const showBadge = tab.id === "alerts" && unreadAlertsCount > 0;

        return (
          <Link
            key={tab.id}
            href={tab.href}
            onClick={() => onSelectTab(tab.id)}
            aria-current={isCurrent ? "page" : undefined}
            aria-label={tab.ariaLabel}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-semibold transition-transform active:scale-[0.96] ${
              isCurrent ? "text-[var(--cl-accent)]" : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
            }`}
          >
            {isCurrent ? (
              <m.span
                layoutId="nav-active-pill"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="absolute inset-0 rounded-xl border border-[var(--cl-accent)]/35 bg-[var(--cl-accent)]/12"
              />
            ) : null}
            <span className="relative z-10 inline-flex">
              <Icon aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.1} />
              <AnimatePresence initial={false}>
                {showBadge ? (
                  <m.span
                    key="alerts-badge"
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.5, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="absolute -right-2 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--cl-accent)] px-1 text-[10px] font-bold leading-none text-[var(--cl-accent-fg)]"
                  >
                    {unreadAlertsCount}
                  </m.span>
                ) : null}
              </AnimatePresence>
            </span>
            <span className="relative z-10">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
