/**
 * Pure helpers for Tiptap/ProseMirror JSON documents. Safe to import on server and client.
 * The JSON document is the source of truth; plain text and Markdown are always derived from it.
 */

export interface TiptapMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface TiptapNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
  text?: string;
  marks?: TiptapMark[];
}

export const EMPTY_DOC: TiptapNode = { type: "doc", content: [{ type: "paragraph" }] };

const BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "codeBlock",
  "listItem",
  "bulletList",
  "orderedList",
  "table",
  "tableRow",
  "horizontalRule",
]);

export const DOCUMENT_LIMITS = {
  maxNodes: 50_000,
  maxDepth: 40,
  maxJsonBytes: 1_000_000,
} as const;

/**
 * Structural validation of an untrusted document: correct root, bounded depth and size,
 * and every node has a string `type`. Returns an error message, or null when valid.
 */
export function validateTiptapDoc(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Content must be a JSON object";
  const root = value as TiptapNode;
  if (root.type !== "doc") return "Content root must be of type 'doc'";

  let nodes = 0;
  const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: unknown; depth: number };
    if (!node || typeof node !== "object" || Array.isArray(node)) return "Invalid node in content";
    const n = node as TiptapNode;
    if (typeof n.type !== "string" || n.type.length === 0 || n.type.length > 50) return "Every node needs a type";
    if (n.text !== undefined && typeof n.text !== "string") return "Text nodes must contain strings";
    if (++nodes > DOCUMENT_LIMITS.maxNodes) return "Document is too large";
    if (depth > DOCUMENT_LIMITS.maxDepth) return "Document nesting is too deep";
    if (n.content !== undefined) {
      if (!Array.isArray(n.content)) return "Node content must be an array";
      for (const child of n.content) stack.push({ node: child, depth: depth + 1 });
    }
  }

  const bytes = new TextEncoder().encode(JSON.stringify(root)).length;
  if (bytes > DOCUMENT_LIMITS.maxJsonBytes) return "Document exceeds the 1 MB size limit";
  return null;
}

/** Plain text with one line per block (headings, paragraphs, list items, table cells). */
export function extractPlainText(node: unknown): string {
  const lines: string[] = [];

  const inline = (n: TiptapNode): string => {
    if (typeof n.text === "string") return n.text;
    if (n.type === "hardBreak") return "\n";
    return (n.content ?? []).map(inline).join("");
  };

  const walk = (n: TiptapNode) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "paragraph" || n.type === "heading" || n.type === "codeBlock") {
      const text = inline(n).trim();
      if (text) lines.push(text);
      return;
    }
    if (n.type === "tableCell" || n.type === "tableHeader") {
      const text = (n.content ?? []).map((c) => inline(c)).join(" ").trim();
      if (text) lines.push(text);
      return;
    }
    if (typeof n.text === "string") {
      if (n.text.trim()) lines.push(n.text.trim());
      return;
    }
    for (const child of n.content ?? []) walk(child);
  };

  walk(node as TiptapNode);
  return lines.join("\n").replace(/[ \t]+/g, " ").trim();
}

export function countWords(text: string): number {
  const matches = text.match(/\S+/g);
  return matches ? matches.length : 0;
}

/** Short single-line preview for list views. */
export function buildPreview(plainText: string, maxLength = 280): string {
  const flat = plainText.replace(/\s+/g, " ").trim();
  return flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
}

function applyMarks(text: string, marks: TiptapMark[] = []): string {
  let out = text;
  const names = new Set(marks.map((m) => m.type));
  if (names.has("code")) return `\`${out}\``;
  if (names.has("bold")) out = `**${out}**`;
  if (names.has("italic")) out = `*${out}*`;
  if (names.has("strike")) out = `~~${out}~~`;
  const link = marks.find((m) => m.type === "link");
  if (link && typeof link.attrs?.href === "string") out = `[${out}](${link.attrs.href})`;
  return out;
}

function inlineMarkdown(nodes: TiptapNode[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (typeof n.text === "string") return applyMarks(n.text, n.marks);
      return inlineMarkdown(n.content);
    })
    .join("");
}

/** Converts a Tiptap document to GitHub-flavoured Markdown (used for export). */
export function toMarkdown(doc: unknown): string {
  const out: string[] = [];

  const block = (n: TiptapNode, indent = "", listMarker?: string): void => {
    switch (n.type) {
      case "heading": {
        const level = Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6);
        out.push(`${"#".repeat(level)} ${inlineMarkdown(n.content)}`, "");
        return;
      }
      case "paragraph": {
        const text = inlineMarkdown(n.content);
        out.push(listMarker ? `${indent}${listMarker}${text}` : `${indent}${text}`);
        if (!listMarker) out.push("");
        return;
      }
      case "blockquote": {
        const inner: string[] = [];
        for (const child of n.content ?? []) inner.push(inlineMarkdown(child.content));
        out.push(...inner.map((l) => `> ${l}`), "");
        return;
      }
      case "codeBlock": {
        const lang = typeof n.attrs?.language === "string" ? n.attrs.language : "";
        out.push("```" + lang, (n.content ?? []).map((c) => c.text ?? "").join(""), "```", "");
        return;
      }
      case "horizontalRule":
        out.push("---", "");
        return;
      case "taskList":
        for (const item of n.content ?? []) {
          out.push(`${indent}- [${item.attrs?.checked ? "x" : " "}] ${(item.content ?? []).map((c) => inlineMarkdown(c.content)).join(" ")}`);
        }
        out.push("");
        return;
      case "callout": {
        const lines = (n.content ?? []).map((c) => inlineMarkdown(c.content));
        out.push(`> **Note:** ${lines[0] ?? ""}`, ...lines.slice(1).map((l) => `> ${l}`), "");
        return;
      }
      case "bulletList":
      case "orderedList": {
        let i = Number(n.attrs?.start) || 1;
        for (const item of n.content ?? []) {
          const marker = n.type === "bulletList" ? "- " : `${i++}. `;
          (item.content ?? []).forEach((child, idx) => {
            if (child.type === "paragraph") {
              block(child, indent, idx === 0 ? marker : " ".repeat(marker.length));
            } else {
              block(child, indent + "   ");
            }
          });
        }
        if (!indent) out.push("");
        return;
      }
      case "table": {
        const rows = (n.content ?? []).map((row) =>
          (row.content ?? []).map((cell) =>
            (cell.content ?? []).map((p) => inlineMarkdown(p.content)).join(" ").replace(/\|/g, "\\|")
          )
        );
        if (rows.length === 0) return;
        const width = Math.max(...rows.map((r) => r.length));
        const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
        out.push(`| ${pad(rows[0]).join(" | ")} |`, `| ${Array(width).fill("---").join(" | ")} |`);
        for (const r of rows.slice(1)) out.push(`| ${pad(r).join(" | ")} |`);
        out.push("");
        return;
      }
      default:
        for (const child of n.content ?? []) block(child, indent);
    }
  };

  const root = doc as TiptapNode;
  for (const child of root?.content ?? []) block(child);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Splits a document into sections at H1–H3 headings (text before the first heading is "Introduction"). */
export function splitSections(doc: unknown): Array<{ heading: string; text: string }> {
  const sections: Array<{ heading: string; nodes: TiptapNode[] }> = [{ heading: "Introduction", nodes: [] }];
  for (const node of (doc as TiptapNode)?.content ?? []) {
    if (node.type === "heading") sections.push({ heading: extractPlainText(node) || "Untitled section", nodes: [] });
    else sections[sections.length - 1].nodes.push(node);
  }
  return sections
    .map((s) => ({ heading: s.heading, text: extractPlainText({ type: "doc", content: s.nodes }) }))
    .filter((s) => s.text.trim());
}

export function isBlockNode(type: string): boolean {
  return BLOCK_TYPES.has(type);
}
