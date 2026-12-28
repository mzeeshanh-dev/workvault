/**
 * Regression tests for same-day merging, model selection, report columns, periods, traffic
 * path normalisation and admin metadata filtering (pure functions, no database).
 */
import { describe, it, expect } from "vitest";
import { mergeNotes, splitStatements } from "@/modules/progress/progress-merge";
import { bestAvailableModel, isCapabilityError, isWeakModel, selectModel, sortModelsForDisplay } from "@/modules/groq/model-catalog";
import { DEFAULT_REPORT_COLUMNS, normaliseReportColumns, reportCellLines, type ReportRowData } from "@/lib/reports/report-columns";
import { relativeDayLabel, reportPeriods } from "@/lib/time/periods";
import { browserFrom, deviceFrom, normalisePath } from "@/modules/telemetry/page-view.service";
import { summariseMetadata, fillDays } from "@/modules/admin/admin-analytics.service";
import { coverLetterParagraphs } from "@/modules/reports/report-export";
import type { ReportData } from "@/modules/reports/report.service";

describe("Same-day merge", () => {
  const existing = "Fixed the dashboard graphs.\nMigrated login to the new frontend.";

  it("adds only statements the existing note does not contain, keeping the original text intact", () => {
    const r = mergeNotes(existing, "Fixed the dashboard graphs. Verified crop water requirement outputs.");
    expect(r.text.startsWith(existing)).toBe(true);
    expect(r.added).toEqual(["Verified crop water requirement outputs."]);
    expect(r.duplicates).toBe(1);
    expect(r.text).toContain("Verified crop water requirement outputs.");
  });

  it("treats case, punctuation and small rewording as duplicates", () => {
    const r = mergeNotes(existing, "fixed the Dashboard graphs!!\n- migrated login to new frontend");
    expect(r.added).toEqual([]);
    expect(r.text).toBe(existing);
  });

  it("is idempotent: merging the same note twice changes nothing the second time", () => {
    const once = mergeNotes(existing, "Added CSV export for reports.\nReviewed the auth flow.");
    const twice = mergeNotes(once.text, "Added CSV export for reports.\nReviewed the auth flow.");
    expect(once.added).toHaveLength(2);
    expect(twice.added).toHaveLength(0);
    expect(twice.text).toBe(once.text);
    // Several new statements are appended as a list.
    expect(once.text).toContain("\n\n- Added CSV export for reports.\n- Reviewed the auth flow.");
  });

  it("handles Roman Urdu and bullets", () => {
    const r = mergeNotes("aaj UI fix kiya", "- aaj UI fix kiya\n- graphs ka issue resolve kiya");
    expect(r.added).toEqual(["graphs ka issue resolve kiya"]);
    expect(splitStatements("1. one\n2) two\n* three")).toEqual(["one", "two", "three"]);
  });
});

describe("Model selection", () => {
  const available = ["allam-2-7b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3-32b"];

  it("routes JSON and tool requests away from weak models to the best one the key has", () => {
    expect(isWeakModel("allam-2-7b")).toBe(true);
    expect(selectModel("allam-2-7b", available, ["json"])).toBe("openai/gpt-oss-120b");
    expect(selectModel("allam-2-7b", available, ["tools"])).toBe("openai/gpt-oss-120b");
    // Plain text keeps the user's choice; strong choices are always kept.
    expect(selectModel("allam-2-7b", available, [])).toBe("allam-2-7b");
    expect(selectModel("qwen/qwen3-32b", available, ["tools"])).toBe("qwen/qwen3-32b");
    // Nothing better available: keep the preferred model.
    expect(selectModel("allam-2-7b", ["allam-2-7b"], ["json"])).toBe("allam-2-7b");
  });

  it("picks and orders recommended models", () => {
    expect(bestAvailableModel(available)).toBe("openai/gpt-oss-120b");
    expect(bestAvailableModel(["allam-2-7b", "some-new-model"])).toBe("some-new-model");
    expect(sortModelsForDisplay(available)[0]).toBe("openai/gpt-oss-120b");
    expect(sortModelsForDisplay(available).at(-1)).toBe("allam-2-7b");
  });

  it("recognises Groq's capability errors", () => {
    expect(isCapabilityError("`tool calling` is not supported with this model")).toBe(true);
    expect(isCapabilityError("json mode is not supported for this model")).toBe(true);
    expect(isCapabilityError("Rate limit reached")).toBe(false);
  });
});

describe("Report columns", () => {
  const row: ReportRowData = {
    entryId: "1",
    date: "2026-12-24",
    project: "P",
    module: "",
    summary: "S",
    description: "D",
    workItems: [{ text: "Login", status: "implemented" }],
    accomplishments: ["A1"],
    issues: [],
    solutions: [],
    technologies: ["Next.js"],
    modules: [],
    pending: ["Next step"],
    tags: ["ui"],
    original: "orig",
    aiEnriched: true,
  };

  it("always keeps date and summary, de-duplicates and orders columns", () => {
    expect(normaliseReportColumns(["pending", "pending", "bogus"])).toEqual(["date", "summary", "pending"]);
    expect(normaliseReportColumns(undefined)).toEqual(DEFAULT_REPORT_COLUMNS);
  });

  it("moves lists without their own column into the details cell, so nothing is lost", () => {
    const withoutTech = reportCellLines(row, "details", ["date", "summary", "details"]);
    expect(withoutTech).toContain("Technologies: Next.js");
    expect(withoutTech).toContain("Accomplishments: A1");
    const withTech = reportCellLines(row, "details", ["date", "summary", "details", "technologies"]);
    expect(withTech.join(" ")).not.toContain("Technologies:");
    expect(reportCellLines(row, "module", [])).toEqual(["General"]);
    expect(reportCellLines(row, "status", [])).toEqual(["[Done] Login"]);
    expect(reportCellLines(row, "date", [])).toEqual(["24 Dec 2026"]);
  });

  it("writes the cover letter only from the report's own data", () => {
    const r = {
      projectNames: ["Greenbot"],
      from: "2026-12-21",
      to: "2026-12-27",
      preparedFor: null,
      preparedBy: { name: "Zara", email: "z@example.com" },
      totals: { entries: 3, activeDays: 2 },
      highlights: { itemsDone: 2, itemsInProgress: 0, itemsPlanned: 0, bugsFixed: 1, features: 0, modules: [{ name: "Sync", entries: 3 }], topAccomplishments: [], technologies: [] },
      openItems: [],
    } as unknown as ReportData;
    const letter = coverLetterParagraphs(r);
    expect(letter.greeting).toBe("Dear Sir/Madam,");
    expect(letter.body.join(" ")).toContain("I recorded 3 progress entries across 2 working days, completed 2 work items and fixed 1 bug");
    expect(letter.body.join(" ")).toContain("Sync (3 entries)");
    expect(letter.closing).toEqual(["Kind regards,", "Zara", "z@example.com"]);
  });
});

describe("Periods", () => {
  it("builds one-click report periods relative to today", () => {
    const p = Object.fromEntries(reportPeriods("2026-12-24").map((x) => [x.key, x]));
    expect(p["this-week"]).toMatchObject({ from: "2026-12-21", to: "2026-12-24" });
    expect(p["last-week"]).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
    expect(p["last-month"]).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(p["this-month"]).toMatchObject({ from: "2026-12-01", to: "2026-12-24" });
    expect(reportPeriods("2026-01-10").find((x) => x.key === "last-month")).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("labels today and yesterday", () => {
    expect(relativeDayLabel("2026-12-24", "2026-12-24")).toBe("Today");
    expect(relativeDayLabel("2026-12-23", "2026-12-24")).toBe("Yesterday");
  });
});

describe("Traffic and admin metadata", () => {
  it("strips IDs and query strings from tracked paths and ignores non-pages", () => {
    expect(normalisePath("/progress/6b317e65422f1c9320434f82?x=1")).toBe("/progress/:id");
    expect(normalisePath("/projects/6b317e65422f1c9320434f82/notes/new#top")).toBe("/projects/:id/notes/new");
    expect(normalisePath("/api/v1/auth/me")).toBeNull();
    expect(normalisePath("https://evil.example/")).toBeNull();
    expect(normalisePath("/")).toBe("/");
  });

  it("classifies devices and browsers", () => {
    expect(deviceFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148")).toBe("mobile");
    expect(deviceFrom("Mozilla/5.0 (iPad; CPU OS 17_0)")).toBe("tablet");
    expect(deviceFrom("Googlebot/2.1")).toBe("bot");
    expect(browserFrom("Mozilla/5.0 Chrome/120.0 Safari/537.36 Edg/120.0")).toBe("Edge");
    expect(browserFrom("Mozilla/5.0 Chrome/120.0 Safari/537.36")).toBe("Chrome");
  });

  it("never passes content through audit metadata", () => {
    expect(summariseMetadata({ added: 2, name: "Greenbot", originalInput: "secret note text", fields: ["name", "status"], body: "x" })).toEqual({ added: 2, name: "Greenbot", fields: "name, status" });
  });

  it("zero-fills daily series in the admin's time zone", () => {
    const series = fillDays([{ date: "2026-12-23", value: 4 }], 3, "UTC", new Date("2026-12-24T10:00:00Z"));
    expect(series).toEqual([
      { date: "2026-12-22", value: 0 },
      { date: "2026-12-23", value: 4 },
      { date: "2026-12-24", value: 0 },
    ]);
  });
});

describe("Greeting by time zone", () => {
  it("greets by the hour in the user's own zone", async () => {
    const { dayPart, greetingFor, hourIn } = await import("@/lib/time/greeting");
    expect([4, 5, 11, 12, 16, 17, 20, 21].map(dayPart)).toEqual(["night", "morning", "morning", "afternoon", "afternoon", "evening", "evening", "night"]);
    const noonUtc = new Date("2026-12-28T12:00:00Z");
    expect(hourIn("Asia/Karachi", noonUtc)).toBe(17);
    expect(greetingFor("Asia/Karachi", noonUtc).text).toBe("Good evening");
    expect(greetingFor("America/New_York", noonUtc).text).toBe("Good morning");
    expect(greetingFor("Asia/Tokyo", noonUtc).text).toBe("Working late");
    expect(greetingFor("Not/AZone", noonUtc).text).toBe("Good afternoon");
    expect(greetingFor("Asia/Karachi", noonUtc).time).toBe("5:00 PM");
  });
});
