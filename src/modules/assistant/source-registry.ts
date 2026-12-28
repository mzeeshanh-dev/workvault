import type { IChatSource } from "@/infrastructure/database/models/ChatConversation";

export type SourceInput = Omit<IChatSource, "ref">;

/**
 * Every record a tool returns is registered here and given a reference (S1, S2, …). The model
 * can only cite these references; citations to anything else are removed from the answer, so a
 * source shown to the user always points at a real record that was actually retrieved.
 */
export class SourceRegistry {
  private readonly byKey = new Map<string, IChatSource>();
  private readonly byRef = new Map<string, IChatSource>();

  register(key: string, source: SourceInput): string {
    const existing = this.byKey.get(key);
    if (existing) return existing.ref;
    const ref = `S${this.byRef.size + 1}`;
    const entry: IChatSource = { ...source, ref };
    this.byKey.set(key, entry);
    this.byRef.set(ref, entry);
    return ref;
  }

  has(ref: string): boolean {
    return this.byRef.has(ref);
  }

  get size(): number {
    return this.byRef.size;
  }

  /** References cited in `text` that exist, in numeric order. */
  citedIn(text: string): IChatSource[] {
    const refs = new Set(Array.from(text.matchAll(/\[(S\d{1,3})\]/g), (m) => m[1]).filter((r) => this.byRef.has(r)));
    return Array.from(refs)
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
      .map((r) => this.byRef.get(r) as IChatSource);
  }

  /** Removes citation markers that do not refer to a registered source. */
  stripUnknown(text: string): string {
    return text.replace(/\s?\[(S\d{1,4})\]/g, (m, ref: string) => (this.byRef.has(ref) ? m : ""));
  }
}
