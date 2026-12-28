/**
 * A display-only memory of "this browser is signed in", so public pages can show the right header
 * button before first paint instead of flashing "Sign in" while `/auth/me` loads.
 *
 * It grants nothing: it holds no token or identity, and every page and API call is still checked
 * against the HttpOnly session cookies. A stale value is corrected as soon as `/auth/me` answers.
 */
export type SessionHint = "user" | "admin";

export const SESSION_HINT_KEY = "workvault:signed-in";

/** Runs before first paint (root layout): copies the stored hint to `<html data-auth>`. */
export const SESSION_HINT_BOOT_SCRIPT = `(function(){try{var v=localStorage.getItem("${SESSION_HINT_KEY}");if(v==="user"||v==="admin"){document.documentElement.setAttribute("data-auth",v)}}catch(e){}})();`;

export function rememberSession(hint: SessionHint | null): void {
  if (hint) document.documentElement.setAttribute("data-auth", hint);
  else document.documentElement.removeAttribute("data-auth");
  try {
    if (hint) localStorage.setItem(SESSION_HINT_KEY, hint);
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Storage unavailable: the header simply updates once `/auth/me` answers.
  }
}
