import { describe, it, expect } from "vitest";
import { unwrapPastedText } from "@/components/documents/editor-extensions";
import { BUILTIN_TEMPLATES, structuredToNodes, templateToDoc } from "@/lib/documents/templates";
import { extractPlainText, toMarkdown, validateTiptapDoc } from "@/lib/documents/tiptap";
import { outlineFromHtml, outlineFromMarkdown } from "@/modules/templates/template.service";
import { documentStructureSchema, parseJsonOutput, progressSummarySchema } from "@/modules/ai-writing/ai-structured.service";

describe("Paste cleanup", () => {
  it("joins hard-wrapped lines inside a paragraph but keeps paragraphs, lists and code", () => {
    const pdf = "This chapter introduces HealthChain Pakistan, a centralized\nsystem designed to manage records.\n\n- item one\n- item two\n\n    indented code\n    more code";
    const out = unwrapPastedText(pdf);
    expect(out.split("\n\n")[0]).toBe("This chapter introduces HealthChain Pakistan, a centralized system designed to manage records.");
    expect(out).toContain("- item one\n- item two");
    expect(out).toContain("    indented code\n    more code");
  });
});

describe("Templates", () => {
  it("builds a valid document: centered H1 title then every section", () => {
    const tpl = BUILTIN_TEMPLATES.find((t) => t.id === "builtin:software-project")!;
    const doc = templateToDoc("Crop Monitoring", tpl);
    expect(validateTiptapDoc(doc)).toBeNull();
    expect(doc.content?.[0]).toMatchObject({ type: "heading", attrs: { level: 1, textAlign: "center" } });
    const headings = doc.content!.filter((n) => n.type === "heading" && n.attrs?.level === 2).map((n) => n.content?.[0]?.text);
    expect(headings).toEqual(tpl.sections.map((s) => s.title));
    const team = doc.content!.find((n) => n.type === "table");
    expect(team?.content?.[0].content?.map((c) => c.content?.[0].content?.[0].text)).toEqual(["Name", "Role", "Responsibilities"]);
  });

  it("every built-in template produces valid content and Markdown", () => {
    for (const t of BUILTIN_TEMPLATES) {
      const doc = templateToDoc(t.name, t);
      expect(validateTiptapDoc(doc), t.id).toBeNull();
      expect(toMarkdown(doc)).toContain(`# ${t.name}`);
    }
  });

  it("extracts outlines from Markdown and Word HTML", () => {
    const md = "# Title\n\n## Team\n| Name | Role |\n|---|---|\n\n## Goals\n1. one\n\n## Tasks\n- [ ] a\n\n## Notes\nfree text";
    expect(outlineFromMarkdown(md).map((s) => [s.title, s.layout, s.columns?.join("|")])).toEqual([
      ["Title", "paragraph", undefined],
      ["Team", "table", "Name|Role"],
      ["Goals", "numbered", undefined],
      ["Tasks", "checklist", undefined],
      ["Notes", "paragraph", undefined],
    ]);
    const html = "<h1>Overview</h1><p>About it</p><h2>Members</h2><table><tr><td><p>Name</p></td><td><p>Role</p></td></tr></table><h2>Risks</h2><ul><li>x</li></ul>";
    expect(outlineFromHtml(html).map((s) => [s.title, s.level, s.layout, s.columns?.join("|")])).toEqual([
      ["Overview", 1, "paragraph", undefined],
      ["Members", 2, "table", "Name|Role"],
      ["Risks", 2, "bullets", undefined],
    ]);
  });
});

describe("AI structured output validation", () => {
  it("accepts a documenter response and converts it to valid editor content", () => {
    const raw = JSON.stringify({
      sections: [
        { heading: "Project Overview", level: 2, layout: "paragraph", paragraphs: ["A crop monitoring platform."] },
        { heading: "Team Members", level: 2, layout: "table", table: { columns: ["Name", "Role"], rows: [["Ali", "Backend"]] } },
        { heading: "Next steps", level: 3, layout: "checklist", items: ["Deploy"] },
        { heading: "Odd", level: "2", layout: "unknown-layout", paragraphs: ["kept as paragraph"] },
      ],
    });
    const parsed = parseJsonOutput(raw, documentStructureSchema);
    expect(parsed?.sections).toHaveLength(4);
    expect(parsed?.sections[3]).toMatchObject({ level: 2, layout: "paragraph" });
    const doc = { type: "doc", content: structuredToNodes(parsed!.sections) };
    expect(validateTiptapDoc(doc)).toBeNull();
    expect(extractPlainText(doc)).toContain("Ali");
  });

  it("rejects documenter output without sections", () => {
    expect(parseJsonOutput('{"sections":[]}', documentStructureSchema)).toBeNull();
    expect(parseJsonOutput("not json", documentStructureSchema)).toBeNull();
  });

  it("normalizes progress summaries and requires a summary", () => {
    const ok = parseJsonOutput('{"summary":"Resolved the login issue.","status":"weird","blockers":"none"}', progressSummarySchema);
    expect(ok).toMatchObject({ summary: "Resolved the login issue.", status: "in_progress", blockers: [], nextSteps: [] });
    expect(parseJsonOutput('{"status":"completed"}', progressSummarySchema)).toBeNull();
  });
});
