import { describe, it, expect } from "vitest";
import { buildPreview, countWords, extractPlainText, toMarkdown, validateTiptapDoc } from "@/lib/documents/tiptap";

const sample = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Database Architecture" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "We use " },
        { type: "text", text: "Mongoose", marks: [{ type: "bold" }] },
        { type: "text", text: " for schema definition." },
      ],
    },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Indexes" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Projections" }] }] },
      ],
    },
    { type: "codeBlock", attrs: { language: "ts" }, content: [{ type: "text", text: "const x = 1;" }] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Field" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Type" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "title" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "string" }] }] },
          ],
        },
      ],
    },
  ],
};

describe("Tiptap plain-text derivation", () => {
  it("joins inline text without inserting spaces and separates blocks by line", () => {
    const text = extractPlainText(sample);
    expect(text.split("\n")).toEqual([
      "Database Architecture",
      "We use Mongoose for schema definition.",
      "Indexes",
      "Projections",
      "const x = 1;",
      "Field",
      "Type",
      "title",
      "string",
    ]);
  });

  it("counts words and builds bounded previews", () => {
    expect(countWords("one  two\nthree")).toBe(3);
    expect(countWords("")).toBe(0);
    const preview = buildPreview("word ".repeat(200), 50);
    expect(preview.length).toBeLessThanOrEqual(50);
    expect(preview.endsWith("…")).toBe(true);
  });
});

describe("Tiptap structural validation", () => {
  it("accepts a valid document", () => {
    expect(validateTiptapDoc(sample)).toBeNull();
  });

  it("rejects wrong roots, missing types and non-array content", () => {
    expect(validateTiptapDoc(null)).not.toBeNull();
    expect(validateTiptapDoc({ type: "paragraph" })).toMatch(/doc/);
    expect(validateTiptapDoc({ type: "doc", content: [{ text: "x" }] })).toMatch(/type/);
    expect(validateTiptapDoc({ type: "doc", content: "nope" })).toMatch(/array/);
  });

  it("rejects pathologically deep documents", () => {
    let node: Record<string, unknown> = { type: "paragraph" };
    for (let i = 0; i < 60; i++) node = { type: "blockquote", content: [node] };
    expect(validateTiptapDoc({ type: "doc", content: [node] })).toMatch(/deep/);
  });
});

describe("Markdown export", () => {
  it("renders headings, marks, lists, code and tables", () => {
    const md = toMarkdown(sample);
    expect(md).toContain("## Database Architecture");
    expect(md).toContain("We use **Mongoose** for schema definition.");
    expect(md).toContain("- Indexes");
    expect(md).toContain("```ts\nconst x = 1;\n```");
    expect(md).toContain("| Field | Type |");
    expect(md).toContain("| title | string |");
  });
});
