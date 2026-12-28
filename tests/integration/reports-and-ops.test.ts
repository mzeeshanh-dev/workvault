/**
 * Reports (date filtering, time zones, real export files), project context export, durable
 * rate limiting and the maintenance cron endpoint. Real routes + MongoDB.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import JSZip from "jszip";
import { NextRequest } from "next/server";
import { setupTestDatabase } from "../helpers/db";
import { FakeStorage } from "../helpers/fake-storage";
import { Account, createAccount, createProjectFor, installFakeStorage } from "../helpers/fixtures";
import { POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { GET as report } from "@/app/api/v1/reports/route";
import { GET as contextExport } from "@/app/api/v1/projects/[id]/context-export/route";
import { GET as maintenance } from "@/app/api/v1/internal/maintenance/route";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { RateLimiter } from "@/lib/security/rate-limit";
import type { ReportPreview } from "@/lib/api/types";
import { TestClient } from "../helpers/http";

setupTestDatabase("reports");

let a: Account;
let greenbot: string;

beforeAll(async () => {
  installFakeStorage(new FakeStorage());
  a = await createAccount({ timezone: "Asia/Karachi" });
  greenbot = await createProjectFor(a, "Greenbot", { technologies: ["Node.js"], repositoryUrl: "https://github.com/example/greenbot" });
  const crop = await createProjectFor(a, "Crop Monitoring");
  for (const [projectId, workDate, text] of [
    [greenbot, "2026-11-30", "Outside range"],
    [greenbot, "2026-12-01", "Seller credentials isolation"],
    [greenbot, "2026-12-07", "Inventory API changes"],
    [crop, "2026-12-08", "Weather analytics fix"],
    [greenbot, "2026-12-16", "Outside range again"],
  ]) {
    await a.client.call(createEntry, "POST", "/x", { projectId, originalInput: text, workDate, enrich: false });
  }
  // One enriched entry, to check AI fields flow into the report.
  await ProgressEntry.updateOne(
    { originalInput: "Inventory API changes" },
    { $set: { "enrichment.status": "completed", insights: { summary: "Updated the inventory update flow.", description: "Changed PATCH /inventory.", workItems: [{ text: "Inventory flow", status: "implemented" }], accomplishments: ["Inventory flow updated"], pendingWork: ["Load test"], modulesAffected: ["InventoryService"], technologies: ["MongoDB"], decisions: ["Use optimistic locking"] } } }
  );
});
afterAll(() => vi.unstubAllGlobals());

const preview = async (query: string) => (await a.client.call(report, "GET", `/api/v1/reports?${query}&format=json`)).json?.data as ReportPreview;

describe("Progress reports", () => {
  it("includes exactly the entries whose work date is in range, oldest first", async () => {
    const r = await preview(`projectId=${greenbot}&from=2026-12-01&to=2026-12-15`);
    const rows = r.groups.flatMap((g) => g.rows);
    expect(rows.map((x) => x.date)).toEqual(["2026-12-01", "2026-12-07"]);
    expect(rows[1]).toMatchObject({ summary: "Updated the inventory update flow.", aiEnriched: true, accomplishments: ["Inventory flow updated"] });
    expect(rows[0]).toMatchObject({ summary: "Seller credentials isolation", aiEnriched: false });
    expect(r).toMatchObject({ title: "Greenbot — Progress Report", timeZone: "Asia/Karachi", totals: { entries: 2, activeDays: 2 } });
    expect(r.openItems).toEqual([{ date: "2026-12-07", project: "Greenbot", text: "Load test" }]);
  });

  it("groups weekly/monthly and spans all projects when none is selected", async () => {
    const weekly = await preview(`from=2026-12-01&to=2026-12-15&grouping=weekly`);
    expect(weekly.groups.map((g) => g.label)).toEqual(["Week of 30 Nov 2026", "Week of 07 Dec 2026"]);
    expect(weekly.groups[1].rows.map((r) => r.project)).toEqual(["Greenbot", "Crop Monitoring"]);
    const monthly = await preview(`from=2026-11-01&to=2026-12-31&grouping=monthly`);
    expect(monthly.groups.map((g) => g.key)).toEqual(["2026-11", "2026-12"]);
  });

  it("handles empty periods and invalid ranges", async () => {
    const empty = await preview(`projectId=${greenbot}&from=2025-01-01&to=2025-01-31`);
    expect(empty.groups).toEqual([]);
    expect((await a.client.call(report, "GET", `/api/v1/reports?from=2026-12-10&to=2026-12-01`)).status).toBe(400);
    expect((await a.client.call(report, "GET", `/api/v1/reports?from=2026-12-01&to=2026-12-10&format=exe`)).status).toBe(400);
  });

  it("exports real PDF, DOCX, CSV and Markdown files", async () => {
    const q = `projectId=${greenbot}&from=2026-12-01&to=2026-12-15`;
    const pdf = await a.client.call(report, "GET", `/api/v1/reports?${q}&format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.text.startsWith("%PDF-")).toBe(true);
    expect(pdf.text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf.headers.get("content-disposition")).toContain("greenbot-progress-2026-12-01-to-2026-12-15.pdf");

    const docxRes = await report(new NextRequest(`http://localhost:3000/api/v1/reports?${q}&format=docx`, { headers: { host: "localhost:3000", cookie: `wv_access_token=${a.client.cookie("wv_access_token")}` } }), { params: Promise.resolve({}) });
    const docx = await JSZip.loadAsync(Buffer.from(await docxRes.arrayBuffer()));
    const xml = await docx.file("word/document.xml")!.async("string");
    expect(xml).toContain("Updated the inventory update flow.");
    expect(xml).toContain("Seller credentials isolation");

    const csv = await a.client.call(report, "GET", `/api/v1/reports?${q}&format=csv`);
    // One-project reports use the project's columns (defaults: date, module, summary, details, pending).
    expect(csv.text.split("\r\n")[0]).toContain('"Date","Module","Work summary","Detailed description","Pending & blockers"');
    expect(csv.text.split("\r\n")[1]).toContain('"2026-12-01","General","Seller credentials isolation"');
    const md = await a.client.call(report, "GET", `/api/v1/reports?${q}&format=md`);
    expect(md.text).toContain("| 07 Dec 2026 | General | Updated the inventory update flow. |");
    expect(pdf.headers.get("cache-control")).toBe("no-store");
  });
});

describe("Project context export", () => {
  it("builds a Markdown brief from records only, with sources and explicit gaps", async () => {
    const res = await a.client.call(contextExport, "GET", "/x?inline=1", undefined, { id: greenbot });
    const { markdown } = res.json?.data as { markdown: string };
    expect(markdown).toContain("# Project context: Greenbot");
    expect(markdown).toContain("- **Repository:** https://github.com/example/greenbot");
    expect(markdown).toContain("- Inventory flow _(source: progress 2026-12-07)_");
    expect(markdown).toContain("- Use optimistic locking _(source: progress 2026-12-07)_");
    expect(markdown).toMatch(/## Architecture and technical details\n- _not recorded/);
    expect(markdown).not.toContain("Weather analytics");
  });
});

describe("Durable rate limiting", () => {
  it("counts across limiter instances (shared MongoDB state) and resets per window", async () => {
    const policy = { name: "test", windowMs: 60_000, max: 3 };
    const one = new RateLimiter();
    const two = new RateLimiter();
    const now = Date.now();
    await one.consume("ip-1", policy, now);
    await two.consume("ip-1", policy, now);
    await one.consume("ip-1", policy, now);
    await expect(two.consume("ip-1", policy, now)).rejects.toMatchObject({ statusCode: 429 });
    await expect(one.consume("ip-1", policy, now + 60_000)).resolves.toMatchObject({ remaining: 2 });
    const burst = await Promise.allSettled(Array.from({ length: 10 }, () => one.consume("ip-2", policy, now)));
    expect(burst.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  });

  it("applies to the login endpoint per client IP", async () => {
    const client = new TestClient({ ip: "203.0.113.9" });
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await client.call(login, "POST", "/api/v1/auth/login", { email: "nobody@example.com", password: "wrong-password" })).status);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  });
});

describe("Maintenance cron endpoint", () => {
  const call = (auth?: string) => maintenance(new NextRequest("http://localhost:3000/api/v1/internal/maintenance", { headers: auth ? { authorization: auth } : {} }));

  it("refuses requests when no secret is configured or the secret is wrong", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer anything")).status).toBe(503);
    process.env.CRON_SECRET = "cron_secret_value_long_enough_for_tests_123";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
  });

  it("runs the sweeps with the correct secret", async () => {
    process.env.CRON_SECRET = "cron_secret_value_long_enough_for_tests_123";
    const res = await call("Bearer cron_secret_value_long_enough_for_tests_123");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveProperty("deletions");
    expect(body.data).toHaveProperty("enrichment");
    delete process.env.CRON_SECRET;
  });
});
