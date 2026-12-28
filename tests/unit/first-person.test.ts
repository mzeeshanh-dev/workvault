import { describe, expect, it } from "vitest";
import { firstPersonInsights, toFirstPerson } from "@/lib/text/first-person";
import { insightsSchema } from "@/modules/progress/progress-entry.schemas";

describe("toFirstPerson", () => {
  it("rewrites the author as I / my / me", () => {
    expect(toFirstPerson("The developer fixed the webhook retry bug.")).toBe("I fixed the webhook retry bug.");
    expect(toFirstPerson("The developer has added an index and the developer's tests pass.")).toBe("I have added an index and my tests pass.");
    expect(toFirstPerson("Fixed login. The developer is still investigating the refund case.")).toBe("Fixed login. I am still investigating the refund case.");
    expect(toFirstPerson("QA asked the developer to retest.")).toBe("QA asked me to retest.");
    expect(toFirstPerson("Merged the PR and the developer deployed it.")).toBe("Merged the PR and I deployed it.");
  });

  it("leaves app users, compound nouns and first-person text alone", () => {
    expect(toFirstPerson("Added validation so the user cannot submit twice.")).toBe("Added validation so the user cannot submit twice.");
    expect(toFirstPerson("Opened the developer portal and rotated the developer keys.")).toBe("Opened the developer portal and rotated the developer keys.");
    expect(toFirstPerson("I fixed the cron job.")).toBe("I fixed the cron job.");
  });

  it("applies to every text field of insights, including work items", () => {
    const out = firstPersonInsights({ summary: "The developer shipped sync.", workItems: [{ text: "The developer added retries", status: "implemented" }], pendingWork: ["The developer's backfill"], keywords: ["sync"] });
    expect(out).toEqual({ summary: "I shipped sync.", workItems: [{ text: "I added retries", status: "implemented" }], pendingWork: ["My backfill"], keywords: ["sync"] });
  });

  it("normalises model output during validation", () => {
    const parsed = insightsSchema.parse({ summary: "The developer moved the idempotency check before the write.", workItems: [] });
    expect(parsed.summary).toBe("I moved the idempotency check before the write.");
  });
});
