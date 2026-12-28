import type { Metadata, Viewport } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
import { AuthProvider } from "@/providers/auth-provider";
import { Analytics } from "@vercel/analytics/next";
import { ToastProvider } from "@/components/ui/toast";
import { RippleEffect } from "@/components/ui/ripple-effect";
import { PageViewTracker } from "@/components/analytics/page-view-tracker";

export const metadata: Metadata = {
  title: "WorkVault — Engineering Work Documentation",
  description: "Engineering project documentation with AI-assisted writing.",
};

export const viewport: Viewport = {
  themeColor: "#101310",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <QueryProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </QueryProvider>
        <RippleEffect />
        <PageViewTracker />
        {/* Vercel Web Analytics: page views and visitors, cookie-free; active once deployed on Vercel. */}
        <Analytics />
      </body>
    </html>
  );
}
