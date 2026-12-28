import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";

export const metadata = { title: "Page not found" };

/** 404 for any unknown URL: says what happened and offers the two useful ways out. */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="w-full max-w-md">
        <LogoMark className="h-10 w-10" />
        <p className="mt-8 font-mono text-xs uppercase tracking-[0.14em] text-foreground-subtle">Error 404</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">There is no page at this address.</h1>
        <p className="mt-3 text-sm leading-relaxed text-foreground-muted">The link may be old, or the record it pointed to was deleted. Nothing in your vault was changed.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/dashboard" className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-medium text-white hover:bg-primary-hover">
            Open your dashboard
          </Link>
          <Link href="/" className="inline-flex h-11 items-center rounded-md border border-border px-5 text-sm text-foreground hover:bg-surface-elevated">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
