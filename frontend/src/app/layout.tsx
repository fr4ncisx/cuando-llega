import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { isDevelopersHost, resolveTrustedRequestHost } from "@/domain/developers-url";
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
  const rawHost = resolveTrustedRequestHost(
    headerStore.get("x-forwarded-host"),
    headerStore.get("host"),
    "localhost",
    [process.env.NEXT_PUBLIC_APP_URL, process.env.CORS_ALLOWED_ORIGIN],
  );
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const surfaceHeader = headerStore.get("x-cl-surface");
  const isDevelopersSurface = surfaceHeader === "developers" || isDevelopersHost(rawHost);
  const isAdminSurface = surfaceHeader === "admin";
  const shellClassName = isDevelopersSurface
    ? "cl-ambient-shell min-h-dvh w-full text-[var(--cl-text)]"
    : isAdminSurface
      ? "cl-ambient-shell mx-auto flex min-h-dvh w-full max-w-4xl flex-col text-[var(--cl-text)]"
      : "cl-ambient-shell mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-x-clip overflow-y-clip min-[480px]:border-x border-[color:var(--cl-accent)]/25";

  return (
    <html lang="es" className={plusJakarta.variable} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: FOUC_GUARD_SCRIPT }} />
      </head>
      <body className="antialiased">
        <div className={shellClassName}>
          <MotionProvider>{children}</MotionProvider>
        </div>
      </body>
    </html>
  );
}
