/**
 * The two separate areas of the app:
 *
 * - **Workspace app** (dashboard, progress, projects, documents, reports, notes, Ask AI…) for
 *   normal users: their own data, scoped to their workspace.
 * - **Admin console** for Super Admins: platform metadata only. A Super Admin account is used
 *   for administration, so it lands on `/admin` and is kept out of the workspace pages.
 *
 * This is navigation only. Authorisation is enforced by every API route on the server
 * (`authedRoute` access levels and workspace scoping), whatever the UI shows.
 */
export type SystemRole = "SUPER_ADMIN" | "USER";

export const ADMIN_HOME = "/admin";
export const USER_HOME = "/dashboard";

/** Pages a Super Admin may open: the console and their own account settings (e.g. Groq keys for the ops assistant). */
const ADMIN_PATHS = ["/admin", "/settings"];

export function homePathFor(role: SystemRole | undefined | null): string {
  return role === "SUPER_ADMIN" ? ADMIN_HOME : USER_HOME;
}

export function isAllowedFor(role: SystemRole | undefined | null, pathname: string): boolean {
  const inAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  if (role === "SUPER_ADMIN") return ADMIN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  return !inAdmin;
}

/** Pages anyone can open without a session; an expired session never redirects away from them. */
const PUBLIC_PATHS = ["/", "/login", "/register"];
export function isPublicPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PUBLIC_PATHS.some((p) => pathname === p || (p !== "/" && pathname.startsWith(`${p}/`)));
}
