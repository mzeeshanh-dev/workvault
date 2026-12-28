/**
 * Landing page theme. The choice is stored under `workvault:theme` ("light" | "dark"); with no
 * stored choice the system preference is used and followed live. The theme is written to
 * `<html data-theme>`, which only the landing page's `.lp` tokens read (the app is dark only).
 */
export type LandingTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "workvault:theme";

/** Theme colours for the browser UI (`<meta name="theme-color">`), matching `--lp-bg`. */
export const THEME_COLOR: Record<LandingTheme, string> = { light: "#F5F1E8", dark: "#0F120F" };

/** Runs before first paint (see the root layout). Kept tiny and dependency-free. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","dark")}})();`;

export function readStoredTheme(): LandingTheme | null {
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch {
    return null;
  }
}

export function systemTheme(): LandingTheme {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(theme: LandingTheme): void {
  document.documentElement.setAttribute("data-theme", theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
}
