"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { THEME_STORAGE_KEY, applyTheme, readStoredTheme, systemTheme, type LandingTheme } from "@/components/landing/theme";

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => unknown };

/**
 * Light/dark switch for the landing page. The new theme is revealed as a circle growing from the
 * button (View Transitions API); browsers without it, and reduced motion, switch instantly.
 * The choice persists; until the visitor chooses, the page follows the system setting live.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<LandingTheme | null>(null);

  useEffect(() => {
    const current = (document.documentElement.getAttribute("data-theme") as LandingTheme | null) ?? systemTheme();
    setTheme(current);
    applyTheme(current);
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      if (readStoredTheme()) return;
      const next = systemTheme();
      applyTheme(next);
      setTheme(next);
    };
    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
      // Leaving the landing page: the app is dark, so restore its browser colour.
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#101310");
    };
  }, []);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next: LandingTheme = theme === "light" ? "dark" : "light";
    const commit = () => {
      applyTheme(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Storage unavailable (private mode): the theme still changes for this visit.
      }
    };
    setTheme(next);

    const doc = document as ViewTransitionDoc;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce) return commit();

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement.style;
    root.setProperty("--wipe-x", `${x}px`);
    root.setProperty("--wipe-y", `${y}px`);
    root.setProperty("--wipe-r", `${radius}px`);
    doc.startViewTransition(commit);
  };

  const isDark = theme !== "light";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme ? `Switch to ${isDark ? "light" : "dark"} theme` : "Switch colour theme"}
      title={theme ? `Switch to ${isDark ? "light" : "dark"} theme` : undefined}
      data-testid="theme-toggle"
      data-theme-state={theme ?? undefined}
      data-no-ripple
      className={cn("lp-btn relative flex h-11 w-11 items-center justify-center rounded-md border border-lp-line text-lp-muted hover:border-lp-ink/30 hover:text-lp-ink", className)}
    >
      <Sun className="lp-swap absolute h-4 w-4" data-on={theme === null ? undefined : String(isDark)} aria-hidden />
      <Moon className="lp-swap absolute h-4 w-4" data-on={theme === null ? "false" : String(!isDark)} aria-hidden />
    </button>
  );
}
