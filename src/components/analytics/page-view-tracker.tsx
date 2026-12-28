"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const SESSION_KEY = "workvault:visit";

function visitId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID().replace(/-/g, "");
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return "anonymous-visit";
  }
}

/**
 * Sends one first-party page view per route change to WorkVault's own traffic view (Super
 * Admin → Traffic). Only the path (IDs are stripped server-side), the referrer and a random
 * per-tab visit id are sent. Vercel Analytics runs alongside for deployment-level metrics.
 */
export function PageViewTracker() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname === last.current) return;
    const referrer = last.current === null ? document.referrer : undefined;
    last.current = pathname;
    fetch("/api/v1/telemetry/page-view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ path: pathname, referrer: referrer || undefined, sessionId: visitId() }),
    })
      // Read the (tiny) body so the request completes instead of lingering as an open stream.
      .then((res) => res.text())
      .catch(() => undefined);
  }, [pathname]);

  return null;
}
