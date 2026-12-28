"use client";

/**
 * Browser API client. Authentication lives entirely in HttpOnly cookies; nothing token-related
 * is ever readable from JavaScript or stored in localStorage.
 *
 * When the 10-minute access token has expired, the first failing request triggers a single
 * shared refresh (concurrent requests wait on the same promise), then every request is retried
 * once. If the refresh fails the session is over and `workvault:session-expired` is dispatched.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  pagination: Pagination;
}

export const SESSION_EXPIRED_EVENT = "workvault:session-expired";

const REFRESHABLE_CODES = new Set(["TOKEN_EXPIRED", "UNAUTHENTICATED", "INVALID_TOKEN"]);

let refreshPromise: Promise<boolean> | null = null;

/** Rotates the session once, sharing the in-flight request between all callers. */
export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin" })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        // Allow a later refresh once this one has settled.
        setTimeout(() => (refreshPromise = null), 0);
      });
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  return fetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    keepalive: options.keepalive,
    cache: "no-store",
  });
}

async function toError(res: Response): Promise<ApiError> {
  let body: { error?: { message?: string; code?: string; details?: unknown } } | undefined;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  return new ApiError(
    body?.error?.message || `Request failed (HTTP ${res.status})`,
    res.status,
    body?.error?.code || "HTTP_ERROR",
    body?.error?.details
  );
}

function notifySessionExpired(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  let res: Response;
  try {
    res = await send(path, options);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError("Network error — check your connection and try again.", 0, "NETWORK_ERROR");
  }

  if (res.status === 401) {
    const error = await toError(res.clone());
    if (REFRESHABLE_CODES.has(error.code)) {
      if (await refreshSession()) {
        res = await send(path, options);
        if (res.status !== 401) return res;
      }
      notifySessionExpired();
    } else if (error.code === "SESSION_REVOKED") {
      notifySessionExpired();
    }
  }
  return res;
}

/** Performs a request and returns the `data` field of a successful response. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await request(path, options);
  if (!res.ok) throw await toError(res);
  const json = await res.json();
  return json.data as T;
}

/** Same as `api` for list endpoints that return `{ data, pagination }`. */
export async function apiPage<T>(path: string, options: RequestOptions = {}): Promise<Page<T>> {
  const res = await request(path, options);
  if (!res.ok) throw await toError(res);
  const json = await res.json();
  return { data: json.data as T[], pagination: json.pagination as Pagination };
}

/** The whole JSON body (for endpoints that return extra fields next to `data`). */
export async function apiRaw<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await request(path, options);
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

export function errorMessage(err: unknown, fallback = "Something went wrong"): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Filename from a Content-Disposition header (RFC 5987 `filename*` preferred). */
function filenameFrom(disposition: string | null, fallback: string): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  if (star) return decodeURIComponent(star);
  return /filename="([^"]+)"/i.exec(disposition ?? "")?.[1] ?? fallback;
}

/**
 * Downloads a file from an authenticated endpoint (refreshing the session if needed) and saves
 * it in the browser. Errors are thrown as ApiError instead of navigating to a JSON error page.
 */
export async function downloadFile(path: string, fallbackName = "download"): Promise<string> {
  const res = await request(path);
  if (!res.ok) throw await toError(res);
  const blob = await res.blob();
  const name = filenameFrom(res.headers.get("Content-Disposition"), fallbackName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
