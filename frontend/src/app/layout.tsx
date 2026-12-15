import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { isDevelopersHost } from "@/domain/developers-url";
import { MotionProvider } from "@/presentation/components/MotionProvider";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CuandoLlega: Santa Fe y Paraná",
  description: "Horarios y próximos servicios de micros entre Terminal Santa Fe y Terminal Paraná.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

const FOUC_GUARD_SCRIPT = `try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.setAttribute("content",s);}}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const headerStore = await headers();
  const rawHost = headerStore.get("x-forwarded-host") || headerStore.get("host");
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const isDevelopersSurface =
    headerStore.get("x-cl-surface") === "developers" || isDevelopersHost(rawHost);

  return (
    <html lang="es" className={plusJakarta.variable} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: FOUC_GUARD_SCRIPT }} />
      </head>
      <body className="antialiased">
        <div
          className={
            isDevelopersSurface
              ? "min-h-dvh w-full bg-[var(--cl-bg)] text-[var(--cl-text)]"
              : "mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-x-clip overflow-y-clip border-x border-[color:var(--cl-border)]/40 bg-[var(--cl-bg)]"
          }
        >
          <MotionProvider>{children}</MotionProvider>
        </div>
      </body>
    </html>
  );
}
