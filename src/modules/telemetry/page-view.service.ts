import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { DeviceType, PageView } from "@/infrastructure/database/models/PageView";

export const pageViewSchema = z.object({
  path: z.string().trim().min(1).max(500),
  referrer: z.string().trim().max(1000).optional(),
  /** Random per-tab value from sessionStorage; groups views into visits. */
  sessionId: z.string().trim().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export type PageViewInput = z.infer<typeof pageViewSchema>;

/**
 * App paths with record IDs and query strings removed, so the traffic view groups
 * `/progress/6b31…` as `/progress/:id` and never stores search terms.
 */
export function normalisePath(path: string): string | null {
  const clean = path.split(/[?#]/)[0];
  if (!clean.startsWith("/") || clean.startsWith("/api/") || clean.startsWith("/_next/")) return null;
  return (
    clean
      .split("/")
      .map((seg) => (/^[a-f0-9]{24}$/i.test(seg) || /^[0-9a-f-]{32,36}$/i.test(seg) || /^\d+$/.test(seg) ? ":id" : seg.slice(0, 60)))
      .join("/")
      .replace(/\/+$/, "") || "/"
  ).slice(0, 200);
}

export function deviceFrom(userAgent: string): DeviceType {
  if (/bot|crawler|spider|crawling|headless/i.test(userAgent)) return "bot";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(userAgent)) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(userAgent)) return "mobile";
  return "desktop";
}

export function browserFrom(userAgent: string): string {
  if (/edg\//i.test(userAgent)) return "Edge";
  if (/opr\/|opera/i.test(userAgent)) return "Opera";
  if (/firefox\//i.test(userAgent)) return "Firefox";
  if (/chrome\//i.test(userAgent)) return "Chrome";
  if (/safari\//i.test(userAgent)) return "Safari";
  return "Other";
}

function referrerHost(referrer: string | undefined, ownHost: string | null): string | undefined {
  if (!referrer) return undefined;
  try {
    const host = new URL(referrer).host;
    return host && host !== ownHost ? host.slice(0, 120) : undefined;
  } catch {
    return undefined;
  }
}

export class PageViewService {
  /** Records a view; returns false when the path is not an app page (ignored). */
  async record(input: PageViewInput, meta: { userAgent: string; host: string | null; country?: string | null; userId?: string | null }): Promise<boolean> {
    const path = normalisePath(input.path);
    if (!path) return false;
    await PageView.create({
      path,
      sessionId: input.sessionId,
      userId: meta.userId && mongoose.Types.ObjectId.isValid(meta.userId) ? new mongoose.Types.ObjectId(meta.userId) : undefined,
      referrerHost: referrerHost(input.referrer, meta.host),
      device: deviceFrom(meta.userAgent),
      browser: browserFrom(meta.userAgent),
      country: meta.country && /^[A-Z]{2}$/.test(meta.country) ? meta.country : undefined,
    });
    return true;
  }
}

export const pageViewService = new PageViewService();
