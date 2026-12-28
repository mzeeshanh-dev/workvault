import "server-only";
import mongoose from "mongoose";
import { Project } from "@/infrastructure/database/models/Project";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { KnowledgeItem } from "@/infrastructure/database/models/KnowledgeItem";
import { File } from "@/infrastructure/database/models/File";
import { NotFoundError } from "@/lib/errors";
import type { AccessScope } from "@/lib/security/access-scope";
import { localDateString } from "@/lib/time/timezone";

type Id = mongoose.Types.ObjectId;

const MAX_ITEMS = 25;

interface Fact {
  text: string;
  source: string;
}

function tally(lists: Array<string[] | undefined>): Array<[string, number]> {
  const counts = new Map<string, { label: string; n: number }>();
  for (const list of lists) {
    for (const raw of list ?? []) {
      const key = raw.trim().toLowerCase();
      if (!key) continue;
      const existing = counts.get(key);
      counts.set(key, { label: existing?.label ?? raw.trim(), n: (existing?.n ?? 0) + 1 });
    }
  }
  return Array.from(counts.values()).sort((a, b) => b.n - a.n).map((c) => [c.label, c.n]);
}

function dedupe(facts: Fact[]): Fact[] {
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = f.text.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A concise Markdown brief about one project for AI coding agents (e.g. Claude Code), built
 * deterministically from saved records — no AI generation, so nothing can be invented. Each
 * fact carries its source (entry date or document + location), and missing areas are stated.
 */
export class ProjectContextExporter {
  async build(scope: AccessScope, projectId: Id): Promise<{ filename: string; markdown: string }> {
    const project = await Project.findOne({ _id: projectId, workspaceId: scope.workspaceId }).lean();
    if (!project) throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    const filter = { workspaceId: scope.workspaceId, projectId };

    const [entries, files] = await Promise.all([
      ProgressEntry.find(filter).select("workDate originalInput insights enrichment").sort({ workDate: -1, createdAt: -1 }).limit(400).lean(),
      File.find({ ...filter, lifecycle: "active", status: "ready" }).select("originalFilename ingestion createdAt").sort({ createdAt: -1 }).limit(100).lean(),
    ]);
    const activeFileIds = files.map((f) => f._id);
    const knowledge = await KnowledgeItem.find({ ...filter, fileId: { $in: activeFileIds } }).sort({ confidence: -1 }).limit(400).lean();
    const fileName = new Map(files.map((f) => [f._id.toString(), f.originalFilename]));
    const kSource = (k: (typeof knowledge)[number]) => `${fileName.get(k.fileId.toString())}, ${k.location.label}`;

    const implemented = dedupe([
      ...entries.flatMap((e) => (e.insights?.workItems ?? []).filter((w) => w.status === "implemented").map((w) => ({ text: w.text, source: `progress ${e.workDate}` }))),
      ...knowledge.filter((k) => k.type === "implemented" && k.verification === "documented_claim").map((k) => ({ text: k.statement, source: `${kSource(k)} (documented claim)` })),
    ]).slice(0, MAX_ITEMS);
    const decisions = dedupe([
      ...entries.flatMap((e) => (e.insights?.decisions ?? []).map((d) => ({ text: d, source: `progress ${e.workDate}` }))),
      ...knowledge.filter((k) => k.type === "decision").map((k) => ({ text: k.statement, source: kSource(k) })),
    ]).slice(0, MAX_ITEMS);
    const architecture = dedupe(knowledge.filter((k) => ["technical_detail", "api", "database"].includes(k.type) && k.verification !== "intent").map((k) => ({ text: k.statement, source: kSource(k) }))).slice(0, MAX_ITEMS);
    const issues = dedupe([
      ...entries.flatMap((e) => [
        ...(e.insights?.workItems ?? []).filter((w) => w.status === "unresolved").map((w) => ({ text: w.text, source: `progress ${e.workDate}` })),
        ...(e.insights?.blockers ?? []).map((b) => ({ text: b, source: `progress ${e.workDate}` })),
      ]),
    ]).slice(0, MAX_ITEMS);
    const pending = dedupe([
      ...entries.flatMap((e) => [...(e.insights?.pendingWork ?? []), ...(e.insights?.followUps ?? [])].map((p) => ({ text: p, source: `progress ${e.workDate}` }))),
      ...knowledge.filter((k) => k.type === "pending" || k.type === "planned").map((k) => ({ text: k.statement, source: `${kSource(k)} (planned, not evidence of implementation)` })),
    ]).slice(0, MAX_ITEMS);
    const technologies = tally([project.technologies, ...entries.map((e) => e.insights?.technologies), ...knowledge.filter((k) => k.type === "technology").map((k) => k.topics)]).slice(0, 30);
    const modules = tally(entries.map((e) => [...(e.insights?.modulesAffected ?? []), ...(e.insights?.apisAffected ?? [])])).slice(0, 30);

    const today = localDateString(new Date(), "UTC");
    const facts = (list: Fact[], empty: string) => (list.length ? list.map((f) => `- ${f.text} _(source: ${f.source})_`) : [`- _${empty}_`]);
    const enrichedCount = entries.filter((e) => e.enrichment?.status === "completed").length;

    const md = [
      `# Project context: ${project.name}`,
      "",
      `> Generated by WorkVault on ${today} from ${entries.length} progress entries and ${files.length} uploaded documents.`,
      "> Every item comes from a saved record (source in parentheses). Planned items are not evidence of implementation. Sections marked _not recorded_ have no data — do not assume.",
      "",
      "## Overview",
      `- **Status:** ${project.status}`,
      project.description ? `- **Description:** ${project.description.replace(/\s+/g, " ").trim()}` : "- **Description:** _not recorded_",
      project.repositoryUrl ? `- **Repository:** ${project.repositoryUrl}` : "",
      project.deploymentUrl ? `- **Deployment:** ${project.deploymentUrl}` : "",
      entries.length ? `- **Recorded work:** ${entries[entries.length - 1].workDate} → ${entries[0].workDate}` : "- **Recorded work:** _none yet_",
      "",
      "## Tech stack",
      ...(technologies.length ? technologies.map(([t, n]) => `- ${t}${n > 1 ? ` (mentioned in ${n} records)` : ""}`) : ["- _not recorded_"]),
      "",
      "## Modules and APIs worked on",
      ...(modules.length ? modules.map(([m, n]) => `- ${m} (${n} entr${n === 1 ? "y" : "ies"})`) : ["- _not recorded_"]),
      "",
      "## Implemented functionality",
      ...facts(implemented, "not recorded"),
      "",
      "## Architecture and technical details",
      ...facts(architecture, "not recorded (upload architecture/API documents to fill this in)"),
      "",
      "## Decisions",
      ...facts(decisions, "not recorded"),
      "",
      "## Known issues and blockers",
      ...facts(issues, "none recorded"),
      "",
      "## Pending work",
      ...facts(pending, "none recorded"),
      "",
      "## Recent progress",
      ...(entries.length
        ? entries.slice(0, 15).map((e) => `- **${e.workDate}:** ${(e.insights?.summary || e.originalInput).replace(/\s+/g, " ").slice(0, 300)}${e.insights?.summary ? "" : " _(original note)_"}`)
        : ["- _none recorded_"]),
      "",
      "## Source documents",
      ...(files.length ? files.map((f) => `- ${f.originalFilename} (uploaded ${f.createdAt.toISOString().slice(0, 10)}, ${f.ingestion?.status ?? "unknown"})`) : ["- _none uploaded_"]),
      "",
      `_${enrichedCount} of ${entries.length} entries have AI-structured details; others contribute only their original text to "Recent progress"._`,
      "",
    ]
      .filter((line) => line !== "")
      .join("\n")
      .replace(/\n(## )/g, "\n\n$1");

    const slug = project.slug || "project";
    return { filename: `${slug}-context-${today}.md`, markdown: `${md}\n` };
  }
}

export const projectContextExporter = new ProjectContextExporter();
