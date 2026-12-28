import { describe, it, expect } from "vitest";
import { buildProgressSearchText } from "@/infrastructure/database/models/ProgressEntry";
import { createEntrySchema, insightsSchema, isoDateSchema, updateEntrySchema } from "@/modules/progress/progress-entry.schemas";
import { parseJsonOutput } from "@/lib/ai/json-output";
import { addDays, dateRangeBounds, localDateString, weekStart, zonedDateTimeToUtc } from "@/lib/time/timezone";
import { formatDay, groupFor, reportQuerySchema } from "@/modules/reports/report.service";
import { pdfSafe, reportToCsv, reportToMarkdown } from "@/modules/reports/report-export";
import type { ReportData } from "@/modules/reports/report.service";
import { SourceRegistry } from "@/modules/assistant/source-registry";
import { keywordTerms } from "@/modules/assistant/records-search.service";
import mongoose from "mongoose";

describe("Progress entry input validation", () => {
  const projectId = new mongoose.Types.ObjectId().toString();

  it("accepts natural-language notes in any language and normalizes tags", () => {
    const parsed = createEntrySchema.parse({ projectId, originalInput: "  Aaj crop monitoring ma weather analytics ka issue fix kia  ", tags: ["Backend", "backend", "API"] });
    expect(parsed.originalInput).toBe("Aaj crop monitoring ma weather analytics ka issue fix kia");
    expect(parsed.tags).toEqual(["backend", "api"]);
    expect(parsed.enrich).toBe(true);
    expect(createEntrySchema.safeParse({ projectId, originalInput: "آج میں نے API ٹھیک کی" }).success).toBe(true);
  });

  it("rejects empty, oversized and malformed input", () => {
    expect(createEntrySchema.safeParse({ projectId, originalInput: "  " }).success).toBe(false);
    expect(createEntrySchema.safeParse({ projectId, originalInput: "x".repeat(12_001) }).success).toBe(false);
    expect(createEntrySchema.safeParse({ projectId: "nope", originalInput: "fixed bug" }).success).toBe(false);
    expect(createEntrySchema.safeParse({ projectId, originalInput: "fixed bug", idempotencyKey: "bad key!" }).success).toBe(false);
    expect(isoDateSchema.safeParse("2026-02-30").success).toBe(false);
    expect(updateEntrySchema.safeParse({ expectedRevision: 1 }).success).toBe(false);
  });

  it("validates AI insights strictly but tolerates noisy lists", () => {
    const parsed = parseJsonOutput(
      `Here you go: {"summary":"Fixed seller credential mixing in product sync.","workItems":[{"text":"Fixed credential isolation","status":"implemented"},{"text":"Auth flow","status":"done"}],"technologies":["Node.js",42,""],"bugsFixed":"not a list"}`,
      insightsSchema
    );
    expect(parsed?.summary).toContain("seller credential");
    // "done" is a common model spelling of "implemented"; unknown statuses are dropped.
    expect(parsed?.workItems).toEqual([
      { text: "Fixed credential isolation", status: "implemented" },
      { text: "Auth flow", status: "implemented" },
    ]);
    expect(parsed?.technologies).toEqual(["Node.js"]);
    expect(parsed?.bugsFixed).toEqual([]);
    // Output with nothing the model actually wrote about the work is still rejected.
    expect(parseJsonOutput('{"keywords":["x"]}', insightsSchema)).toBeNull();
    expect(parseJsonOutput('{"summary":"","description":"","workItems":[]}', insightsSchema)).toBeNull();
    expect(parseJsonOutput("not json at all", insightsSchema)).toBeNull();
  });

  it("recovers usable output from weaker models without inventing content", () => {
    // Real output shape returned by allam-2-7b for a progress note: empty summary, list items as objects.
    const raw = JSON.stringify({
      summary: "",
      description: "Developer worked on fixing UI issues and verifying crop water requirement outputs. Performance was optimised.",
      workItems: [{ text: "fixing the UI", status: "in_progress" }, { text: "unknown status", status: "whatever" }],
      problemsInvestigated: [{ text: "UI issues", status: "in_progress" }],
      modulesAffected: [{ text: "UI module", status: "in_progress" }],
      keywords: ["UI"],
    });
    const parsed = parseJsonOutput(raw, insightsSchema);
    expect(parsed?.summary).toBe("Developer worked on fixing UI issues and verifying crop water requirement outputs. Performance was optimised.");
    expect(parsed?.workItems).toEqual([{ text: "fixing the UI", status: "in_progress" }]);
    expect(parsed?.problemsInvestigated).toEqual(["UI issues"]);
    expect(parsed?.modulesAffected).toEqual(["UI module"]);
    // Only work items: a summary is built from their own text.
    expect(parseJsonOutput('{"workItems":[{"text":"Fixed login","status":"done"}]}', insightsSchema)?.summary).toBe("Worked on: Fixed login.");
    // Reasoning models: a <think> block with braces before the answer, and fenced JSON.
    expect(parseJsonOutput('<think>{"draft": true}</think>\n```json\n{"summary":"Shipped it"}\n```', insightsSchema)?.summary).toBe("Shipped it");
    // Wrapped in an envelope.
    expect(parseJsonOutput('{"insights":{"summary":"Nested ok"}}', insightsSchema)?.summary).toBe("Nested ok");
    // Overlong summaries are trimmed, not rejected.
    expect(parseJsonOutput(JSON.stringify({ summary: "x".repeat(900) }), insightsSchema)?.summary).toHaveLength(600);
  });

  it("indexes the original note, tags and every insight field", () => {
    const text = buildProgressSearchText({
      originalInput: "seller creds",
      tags: ["greenbot"],
      insights: { summary: "S", description: "D", workItems: [{ text: "W", status: "planned" }], accomplishments: [], featuresImplemented: [], bugsFixed: ["B"], problemsInvestigated: [], solutionsApplied: [], modulesAffected: ["ProductSyncService"], apisAffected: [], technologies: [], databaseChanges: [], decisions: [], blockers: [], pendingWork: [], followUps: [], keywords: ["isolation"] },
    });
    for (const word of ["seller creds", "greenbot", "ProductSyncService", "isolation", "W", "B"]) expect(text).toContain(word);
  });
});

describe("Time zone date math", () => {
  it("converts local wall time to UTC including DST", () => {
    expect(zonedDateTimeToUtc("2026-12-12", "12:00", "Asia/Karachi").toISOString()).toBe("2026-12-12T07:00:00.000Z");
    expect(zonedDateTimeToUtc("2026-07-01", "00:00", "America/New_York").toISOString()).toBe("2026-07-01T04:00:00.000Z");
    expect(zonedDateTimeToUtc("2026-01-01", "00:00", "America/New_York").toISOString()).toBe("2026-01-01T05:00:00.000Z");
  });

  it("computes inclusive local-date ranges and local dates", () => {
    const { start, end } = dateRangeBounds("2026-12-01", "2026-12-15", "Asia/Karachi");
    expect(start.toISOString()).toBe("2026-11-30T19:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-15T19:00:00.000Z");
    // 23:30 UTC on the 15th is already the 16th in Karachi.
    expect(localDateString(new Date("2026-12-15T23:30:00Z"), "Asia/Karachi")).toBe("2026-12-16");
    expect(localDateString(new Date("2026-12-15T23:30:00Z"), "UTC")).toBe("2026-12-15");
  });

  it("finds ISO week starts and adds days across month ends", () => {
    expect(weekStart("2026-12-24")).toBe("2026-12-21");
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("Report building blocks", () => {
  it("groups by day, ISO week and month", () => {
    expect(groupFor("2026-12-12", "daily")).toEqual({ key: "2026-12-12", label: "12 Dec 2026" });
    expect(groupFor("2026-12-12", "weekly")).toEqual({ key: "2026-12-07", label: "Week of 07 Dec 2026" });
    expect(groupFor("2026-12-12", "monthly")).toEqual({ key: "2026-12", label: "December 2026" });
    expect(formatDay("2026-01-05")).toBe("05 Jan 2026");
  });

  it("validates report ranges", () => {
    expect(reportQuerySchema.safeParse({ from: "2026-12-10", to: "2026-12-01" }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ from: "2024-01-01", to: "2026-12-01" }).success).toBe(false);
    expect(reportQuerySchema.parse({ from: "2026-12-01", to: "2026-12-10" })).toMatchObject({ grouping: "daily", format: "pdf" });
  });

  const report: ReportData = {
    title: "Greenbot — Progress Report",
    projectNames: ["Greenbot"],
    columns: ["date", "module", "summary", "details", "pending"],
    orientation: "landscape",
    moduleName: null,
    preparedBy: { name: "Zara Dev", email: "zara@example.com" },
    preparedFor: "Client PMO",
    workspaceName: "Zara's Workspace",
    coverLetter: true,
    highlights: { itemsDone: 1, itemsInProgress: 0, itemsPlanned: 0, bugsFixed: 0, features: 0, modules: [{ name: "Sync", entries: 1 }], topAccomplishments: ["Done"], technologies: ["Node.js"] },
    from: "2026-12-12",
    to: "2026-12-13",
    grouping: "daily",
    timeZone: "UTC",
    generatedAt: new Date(),
    generatedOn: "2026-12-14",
    groups: [
      {
        key: "2026-12-12",
        label: "12 Dec 2026",
        rows: [
          {
            entryId: "1",
            date: "2026-12-12",
            project: "Greenbot",
            module: "Sync",
            summary: "=HYPERLINK(\"evil\")",
            description: "Desc | with pipe",
            workItems: [{ text: "Fixed sync", status: "implemented" }],
            accomplishments: ["Done"],
            issues: [],
            solutions: [],
            technologies: ["Node.js"],
            modules: ["ProductSync"],
            pending: [],
            tags: ["backend"],
            original: "sync fix kiya",
            aiEnriched: true,
          },
        ],
      },
    ],
    totals: { entries: 1, activeDays: 1 },
    openItems: [],
    documents: [],
  };

  it("neutralizes spreadsheet formula injection in CSV and keeps UTF-8 BOM", () => {
    const csv = reportToCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""evil"")"`);
  });

  it("escapes Markdown table pipes and renders an empty period honestly", () => {
    expect(reportToMarkdown(report)).toContain("Desc \\| with pipe");
    expect(reportToMarkdown({ ...report, groups: [], totals: { entries: 0, activeDays: 0 } })).toContain("No progress was recorded in this period.");
  });

  it("keeps PDFs valid for characters the built-in font cannot draw", () => {
    expect(pdfSafe("Fixed “bug” — ok…")).toBe('Fixed "bug" - ok...');
    expect(pdfSafe("آج")).toBe("??");
  });
});

describe("Citations", () => {
  it("registers each record once and keeps only real citations", () => {
    const reg = new SourceRegistry();
    const base = { kind: "progress" as const, title: "t", projectId: new mongoose.Types.ObjectId(), projectName: "Greenbot", href: "/progress/1", excerpt: "e" };
    const s1 = reg.register("entry:1", base);
    const again = reg.register("entry:1", base);
    const s2 = reg.register("entry:2", base);
    expect([s1, again, s2]).toEqual(["S1", "S1", "S2"]);
    const text = reg.stripUnknown("Fixed it [S2] on Dec 12 [S9] and [S1].");
    expect(text).toBe("Fixed it [S2] on Dec 12 and [S1].");
    expect(reg.citedIn(text).map((s) => s.ref)).toEqual(["S1", "S2"]);
  });

  it("extracts search keywords from English and Roman Urdu questions", () => {
    expect(keywordTerms("What did I implement in Greenbot regarding seller credentials?")).toEqual(["implement", "greenbot", "regarding", "seller", "credentials"]);
    expect(keywordTerms("maine kya kaam kia inventory api pe")).toEqual(["kaam", "inventory", "api"]);
  });
});
