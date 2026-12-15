"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { resolveDevelopersReturnUrl } from "@/domain/developers-url";

const DevelopersReturnContext = createContext<string | null>(null);

export function DevelopersShell({ children }: Readonly<{ children: ReactNode }>) {
  const [returnHref, setReturnHref] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const currentUrl = new URL(window.location.href);
    const fromParam = currentUrl.searchParams.get("from");
    setReturnHref((prev) => {
      if (prev) return prev;
      return resolveDevelopersReturnUrl(window.location.origin, document.referrer, fromParam);
    });
    if (fromParam !== null) {
      currentUrl.searchParams.delete("from");
      const cleanUrl = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
      window.history.replaceState(null, "", cleanUrl || "/");
    }
  }, []);

  return (
    <DevelopersReturnContext.Provider value={returnHref}>
      <div className="flex min-h-dvh w-full flex-col">{children}</div>
    </DevelopersReturnContext.Provider>
  );
}

export function useDevelopersReturnUrl(fallbackOrigin: string): string {
  const ctxHref = useContext(DevelopersReturnContext);
  if (ctxHref) return ctxHref;
  if (typeof window !== "undefined") {
    return resolveDevelopersReturnUrl(window.location.origin, document.referrer);
  }
  return fallbackOrigin;
}
