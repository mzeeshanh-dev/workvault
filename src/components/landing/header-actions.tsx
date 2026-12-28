"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { homePathFor } from "@/lib/auth/areas";
import { cn } from "@/lib/utils";
import { NAV_LINKS, REPO_URL } from "@/components/landing/content";
import { ThemeToggle } from "@/components/landing/theme-toggle";
import { ButtonLink, GitHubMark } from "@/components/landing/ui";

/** The main call to action: start for visitors, back into the app for signed-in users. */
export function useMainAction(): { href: string; label: string; signedIn: boolean } {
  const { user } = useAuth();
  if (user) return { href: homePathFor(user.systemRole), label: user.systemRole === "SUPER_ADMIN" ? "Open admin console" : "Open your dashboard", signedIn: true };
  return { href: "/register", label: "Start your work log", signedIn: false };
}

export function MainActionLink({ className, tone = "primary", withArrow }: { className?: string; tone?: "primary" | "secondary"; withArrow?: boolean }) {
  const action = useMainAction();
  return (
    <ButtonLink href={action.href} tone={tone} className={className} data-testid="main-cta">
      {action.label}
      {withArrow && <ArrowRight className="h-4 w-4" aria-hidden />}
    </ButtonLink>
  );
}

/** Header links; the one for the section in view is marked current. */
export function NavLinks() {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    // Every anchored section is watched, so the mark clears in sections the header does not link to.
    const sections = Array.from(document.querySelectorAll<HTMLElement>("main section[id]"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    sections.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  return (
    <ul className="hidden items-center gap-1 md:flex">
      {NAV_LINKS.map((l) => {
        const current = "external" in l ? false : active === l.href.slice(1);
        const cls = cn("relative flex h-11 items-center rounded-md px-3 text-sm transition-colors", current ? "text-lp-ink" : "text-lp-muted hover:text-lp-ink");
        return (
          <li key={l.href}>
            {"external" in l ? (
              <a href={l.href} target="_blank" rel="noopener noreferrer" className={cls}>
                {l.label}
              </a>
            ) : (
              <a href={l.href} className={cls} aria-current={current ? "true" : undefined}>
                {l.label}
                <span className={cn("absolute inset-x-3 bottom-1.5 h-px bg-lp-accent transition-transform duration-300", current ? "scale-x-100" : "scale-x-0")} aria-hidden />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Right side of the header: sign in, theme, GitHub, main action; a menu button on phones. */
export function HeaderActions() {
  const { user } = useAuth();
  return (
    <div className="flex items-center gap-2">
      {!user && (
        <Link href="/login" className="hidden h-11 items-center rounded-md px-3 text-sm text-lp-muted transition-colors hover:text-lp-ink lg:flex">
          Sign in
        </Link>
      )}
      <a href={REPO_URL} target="_blank" rel="noopener noreferrer" aria-label="WorkVault on GitHub" className="lp-btn hidden h-11 w-11 items-center justify-center rounded-md border border-lp-line text-lp-muted hover:border-lp-ink/30 hover:text-lp-ink sm:flex">
        <GitHubMark />
      </a>
      <ThemeToggle className="hidden sm:flex" />
      <MainActionLink className="hidden h-10 sm:inline-flex" />
      <MobileMenu />
    </div>
  );
}

/** Full-screen menu on phones: a modal dialog with Escape to close, focus return and scroll lock. */
function MobileMenu() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();

  useEffect(() => {
    if (!open) return;
    const trigger = buttonRef.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && panelRef.current) {
        // Keep focus inside the dialog.
        const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>("a, button"));
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const close = () => setOpen(false);
    window.addEventListener("resize", close);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="lp-mobile-menu"
        aria-label="Open menu"
        data-no-ripple
        className="flex h-11 w-11 items-center justify-center rounded-md border border-lp-line text-lp-ink md:hidden"
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      {open &&
        createPortal(
        <div ref={panelRef} id="lp-mobile-menu" role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-50 flex flex-col bg-lp-bg md:hidden">
          <div className="flex h-16 items-center justify-between border-b border-lp-line px-5">
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-lp-subtle">Menu</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" data-no-ripple className="flex h-11 w-11 items-center justify-center rounded-md border border-lp-line text-lp-ink">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-5 py-6">
            <ul className="divide-y divide-lp-line border-y border-lp-line">
              {NAV_LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    onClick={() => setOpen(false)}
                    {...("external" in l ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className="flex h-14 items-center justify-between font-display text-2xl text-lp-ink"
                  >
                    {l.label}
                    <ArrowRight className="h-4 w-4 text-lp-subtle" aria-hidden />
                  </a>
                </li>
              ))}
              {!user && (
                <li>
                  <Link href="/login" onClick={() => setOpen(false)} className="flex h-14 items-center justify-between font-display text-2xl text-lp-ink">
                    Sign in
                    <ArrowRight className="h-4 w-4 text-lp-subtle" aria-hidden />
                  </Link>
                </li>
              )}
            </ul>
            <div className="mt-6 flex items-center gap-3">
              <ThemeToggle />
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="lp-btn flex h-11 flex-1 items-center justify-center gap-2 rounded-md border border-lp-line text-sm text-lp-ink">
                <GitHubMark /> View on GitHub
              </a>
            </div>
          </nav>
          <div className="border-t border-lp-line p-5">
            <MainActionLink className="w-full" withArrow />
          </div>
        </div>,
          // Rendered at the page root: the header's backdrop blur would otherwise clip a fixed child.
          document.querySelector(".lp") ?? document.body
        )}
    </>
  );
}
