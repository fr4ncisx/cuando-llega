"use client";

import { Moon, Sun } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useState } from "react";

export type ResolvedTheme = "light" | "dark";

function readMetaScheme(): string {
  if (typeof document === "undefined") return "light dark";
  return document.querySelector('meta[name="color-scheme"]')?.getAttribute("content") ?? "light dark";
}

function resolveCurrentTheme(): ResolvedTheme {
  const meta = readMetaScheme();
  if (meta === "light" || meta === "dark") return meta;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function applyMetaScheme(content: "light dark" | "light" | "dark"): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", content);
}

export function ThemeToggle({ onThemeChange }: { onThemeChange?: (theme: ResolvedTheme) => void }) {
  const [rendered, setRendered] = useState<ResolvedTheme>("light");

  useEffect(() => {
    setRendered(resolveCurrentTheme());

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== "color-scheme") return;
      const next = event.newValue === "light" || event.newValue === "dark" ? event.newValue : "light dark";
      applyMetaScheme(next);
      setRendered(resolveCurrentTheme());
    };

    const media =
      typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    const handleMediaChange = () => {
      if (readMetaScheme() === "light dark") {
        setRendered(resolveCurrentTheme());
      }
    };

    window.addEventListener("storage", handleStorage);
    media?.addEventListener("change", handleMediaChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      media?.removeEventListener("change", handleMediaChange);
    };
  }, []);

  const handleToggle = () => {
    const current = resolveCurrentTheme();
    const target: ResolvedTheme = current === "dark" ? "light" : "dark";
    const systemPrefersDark =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const systemTheme: ResolvedTheme = systemPrefersDark ? "dark" : "light";

    try {
      if (target === systemTheme) {
        window.localStorage.removeItem("color-scheme");
        applyMetaScheme("light dark");
      } else {
        window.localStorage.setItem("color-scheme", target);
        applyMetaScheme(target);
      }
    } catch {
      applyMetaScheme(target);
    }
    setRendered(target);
    onThemeChange?.(target);
  };

  return (
    <m.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={handleToggle}
      aria-label={rendered === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={rendered === "dark" ? "Modo claro" : "Modo oscuro"}
      className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--cl-border)]/35 bg-[var(--cl-surface)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
    >
      {rendered === "dark" ? (
        <Sun aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
      ) : (
        <Moon aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
      )}
    </m.button>
  );
}
