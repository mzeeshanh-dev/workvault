import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
import { AuthProvider } from "@/providers/auth-provider";
import { Analytics } from "@vercel/analytics/next";
import { ToastProvider } from "@/components/ui/toast";
import { RippleEffect } from "@/components/ui/ripple-effect";
import { PageViewTracker } from "@/components/analytics/page-view-tracker";
import { THEME_BOOT_SCRIPT } from "@/components/landing/theme";
import { SESSION_HINT_BOOT_SCRIPT } from "@/lib/auth/session-hint";

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "WorkVault — Engineering memory for developers", template: "%s · WorkVault" },
  description: "Open-source work log and project memory for developers: daily notes structured by AI, project docs with versions, document search with citations, and exportable progress reports.",
  applicationName: "WorkVault",
};

export const viewport: Viewport = {
  themeColor: "#101310",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the theme script sets `data-theme` on <html> before React hydrates.
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground antialiased">
        {/* Sets the landing page theme (saved choice, else the system's) before first paint: no flash. */}
        <Script id="theme-boot" strategy="beforeInteractive">
          {THEME_BOOT_SCRIPT}
        </Script>
        {/* Lets public pages show "Go to dashboard" to signed-in visitors before first paint. */}
        <Script id="session-hint-boot" strategy="beforeInteractive">
          {SESSION_HINT_BOOT_SCRIPT}
        </Script>
        <QueryProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </QueryProvider>
        <RippleEffect />
        <PageViewTracker />
        {/* Vercel Web Analytics (cookie-free page views). Only on Vercel, where /_vercel/insights exists;
            elsewhere (self-hosting, local production builds) its script would 404 on every page. */}
        {process.env.VERCEL ? <Analytics /> : null}
      </body>
    </html>
  );
}
