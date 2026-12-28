import "server-only";
import { GroqRotationCursor } from "@/infrastructure/database/models/GroqRotationCursor";
import type { CredentialState, Id } from "@/modules/groq/groq.types";

export interface RotationCandidate {
  id: string;
  isActive: boolean;
  isValid: boolean;
  cooldownUntil?: Date;
  /** Status of the key's quota group (keys from one Groq organization share quota). */
  groupStatus: "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN";
  groupResumeAt?: Date;
}

/** Why a key is not eligible right now (or ACTIVE when it is). */
export function candidateState(c: RotationCandidate, now: Date): CredentialState {
  if (!c.isActive) return "DISABLED";
  if (!c.isValid) return "INVALID";
  if (c.cooldownUntil && c.cooldownUntil > now) return "COOLDOWN";
  if (c.groupStatus !== "ACTIVE" && (!c.groupResumeAt || c.groupResumeAt > now)) return c.groupStatus;
  return "ACTIVE";
}

/** Earliest time any ineligible-but-recoverable key becomes usable again. */
export function earliestRecovery(candidates: RotationCandidate[], now: Date): Date | undefined {
  const times = candidates
    .filter((c) => c.isActive && c.isValid)
    .flatMap((c) => [c.cooldownUntil, c.groupStatus !== "ACTIVE" ? c.groupResumeAt : undefined])
    .filter((d): d is Date => !!d && d > now)
    .map((d) => d.getTime());
  return times.length ? new Date(Math.min(...times)) : undefined;
}

/**
 * Round-robin order for one request. `candidates` must be in a stable order (creation order).
 * Turn N starts at key `(N - 1) mod n` and continues around the ring, skipping ineligible keys,
 * so with four healthy keys requests go 1 → 2 → 3 → 4 → 1 …, and a key that is cooling down is
 * passed over without stalling the rotation on its neighbour.
 */
export function rotationOrder<T extends RotationCandidate>(candidates: T[], turn: number, now: Date): T[] {
  const n = candidates.length;
  if (n === 0) return [];
  const start = (((turn - 1) % n) + n) % n;
  const ordered: T[] = [];
  for (let i = 0; i < n; i++) {
    const c = candidates[(start + i) % n];
    if (candidateState(c, now) === "ACTIVE") ordered.push(c);
  }
  return ordered;
}

/** Persistent, atomic rotation counter: safe across concurrent requests and serverless instances. */
export class KeyRotator {
  /** Returns this request's turn number (1, 2, 3, …) for the user. */
  async nextTurn(userId: Id): Promise<number> {
    const increment = () =>
      GroqRotationCursor.findOneAndUpdate({ userId }, { $inc: { counter: 1 } }, { upsert: true, returnDocument: "after" }).lean();
    try {
      return (await increment())?.counter ?? 1;
    } catch (err) {
      // Two first-ever requests can race on the upsert; the loser retries against the winner's document.
      if ((err as { code?: number }).code === 11000) return (await increment())?.counter ?? 1;
      throw err;
    }
  }
}

export const keyRotator = new KeyRotator();
