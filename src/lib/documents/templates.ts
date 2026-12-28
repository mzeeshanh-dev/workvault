/**
 * Document templates and section layouts. Shared by client and server.
 * A template is an ordered list of sections; each section is a heading plus a content layout.
 * Everything is converted to Tiptap JSON, which stays the document's source of truth.
 */
import type { TiptapNode } from "@/lib/documents/tiptap";

export const SECTION_LAYOUTS = ["paragraph", "bullets", "numbered", "table", "checklist", "code", "quote", "callout", "links"] as const;
export type SectionLayout = (typeof SECTION_LAYOUTS)[number];

export const LAYOUT_LABELS: Record<SectionLayout, string> = {
  paragraph: "Paragraph",
  bullets: "Bullets",
  numbered: "Numbered",
  table: "Table",
  checklist: "Checklist",
  code: "Code",
  quote: "Quote",
  callout: "Callout",
  links: "Links",
};

export type TemplateCategory = "documentation" | "stakeholders";

export interface TemplateSection {
  title: string;
  level: 1 | 2 | 3;
  layout: SectionLayout;
  /** Writing guidance shown as placeholder text (and given to the AI documenter). */
  guidance?: string;
  /** Column headers when layout is `table`. */
  columns?: string[];
}

export interface TemplateDefinition {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  /** strict = the AI documenter must use these sections; suggested = sections are hints only. */
  mode: "strict" | "suggested";
  sections: TemplateSection[];
  builtin?: boolean;
}

/** Common headings offered when adding a section. */
export const SUGGESTED_HEADINGS = [
  "Project Overview",
  "Objectives",
  "Scope",
  "Team Members",
  "Stakeholders",
  "Requirements",
  "System Architecture",
  "Technology Stack",
  "Modules",
  "Technical Decisions",
  "Risks & Assumptions",
  "Testing Strategy",
  "Deployment",
  "Glossary",
  "References",
];

const s = (title: string, layout: SectionLayout, guidance?: string, columns?: string[]): TemplateSection => ({ title, level: 2, layout, guidance, columns });

/**
 * Universal templates. The software project template follows the common structure of software
 * design descriptions (IEEE 1016-style: introduction, overview, architecture, detailed design,
 * glossary) extended with project-management sections.
 */
export const BUILTIN_TEMPLATES: TemplateDefinition[] = [
  {
    id: "builtin:software-project",
    name: "Software Project Documentation",
    description: "Universal structure for engineering projects — overview, scope, team, requirements, architecture, decisions, risks, testing and deployment.",
    category: "documentation",
    mode: "suggested",
    builtin: true,
    sections: [
      s("1. Project Overview", "paragraph", "What the project is, who it is for and the problem it solves."),
      s("2. Objectives", "numbered", "Measurable goals of the project."),
      s("3. Scope", "bullets", "What is in scope and explicitly out of scope."),
      s("4. Team Members", "table", undefined, ["Name", "Role", "Responsibilities"]),
      s("5. Requirements", "bullets", "Functional and non-functional requirements."),
      s("6. System Architecture", "paragraph", "Main components, how they interact, and data flow."),
      s("7. Technology Stack", "table", undefined, ["Layer", "Technology", "Purpose"]),
      s("8. Modules", "table", undefined, ["Module", "Description", "Status"]),
      s("9. Technical Decisions", "table", undefined, ["Decision", "Rationale", "Date"]),
      s("10. Risks & Assumptions", "bullets", "Known risks, mitigations and assumptions."),
      s("11. Testing Strategy", "paragraph", "Unit, integration and end-to-end testing approach."),
      s("12. Deployment", "paragraph", "Environments, release process and configuration."),
      s("13. Glossary", "table", undefined, ["Term", "Definition"]),
    ],
  },
  {
    id: "builtin:stakeholder-register",
    name: "Stakeholder Register",
    description: "Who is involved or affected, their role, interest and how they are kept informed.",
    category: "stakeholders",
    mode: "strict",
    builtin: true,
    sections: [
      s("Stakeholder Register", "table", undefined, ["Name", "Role / Designation", "Organization", "Responsibility", "Interest / Influence", "Contact"]),
      s("Communication Plan", "table", undefined, ["Stakeholder", "Information needed", "Frequency", "Channel"]),
      s("Notes", "paragraph", "Expectations, concerns and agreements."),
    ],
  },
  {
    id: "builtin:decision-record",
    name: "Technical Decision Record",
    description: "Architecture decision record: context, decision, alternatives and consequences.",
    category: "documentation",
    mode: "strict",
    builtin: true,
    sections: [
      s("Status", "callout", "Proposed / Accepted / Superseded"),
      s("Context", "paragraph", "The forces and constraints that led to this decision."),
      s("Decision", "paragraph", "What was decided."),
      s("Alternatives Considered", "bullets"),
      s("Consequences", "bullets", "Positive and negative effects."),
    ],
  },
  {
    id: "builtin:meeting-notes",
    name: "Meeting Notes",
    description: "Attendees, agenda, discussion, decisions and action items.",
    category: "documentation",
    mode: "suggested",
    builtin: true,
    sections: [
      s("Attendees", "bullets"),
      s("Agenda", "numbered"),
      s("Discussion", "paragraph"),
      s("Decisions", "bullets"),
      s("Action Items", "table", undefined, ["Action", "Owner", "Due date"]),
    ],
  },
];

export function findBuiltinTemplate(id?: string | null): TemplateDefinition | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}

const text = (t: string): TiptapNode[] => (t ? [{ type: "text", text: t }] : []);
const para = (t = ""): TiptapNode => ({ type: "paragraph", content: text(t) });

function listNode(type: "bulletList" | "orderedList", items: string[]): TiptapNode {
  return { type, content: (items.length ? items : [""]).map((i) => ({ type: "listItem", content: [para(i)] })) };
}

function tableNode(columns: string[], rows: string[][]): TiptapNode {
  const cols = columns.length ? columns : ["Column 1", "Column 2", "Column 3"];
  const body = rows.length ? rows : [cols.map(() => "")];
  return {
    type: "table",
    content: [
      { type: "tableRow", content: cols.map((c) => ({ type: "tableHeader", content: [para(c)] })) },
      ...body.map((r) => ({ type: "tableRow", content: cols.map((_, i) => ({ type: "tableCell", content: [para(r[i] ?? "")] })) })),
    ],
  };
}

export interface SectionContent {
  paragraphs?: string[];
  items?: string[];
  rows?: string[][];
  code?: string;
}

/** Content nodes for one layout (without the heading). */
export function layoutNodes(layout: SectionLayout, content: SectionContent = {}, columns: string[] = []): TiptapNode[] {
  const paragraphs = content.paragraphs?.filter(Boolean) ?? [];
  const items = content.items?.filter(Boolean) ?? [];
  switch (layout) {
    case "bullets":
      return [listNode("bulletList", items)];
    case "numbered":
      return [listNode("orderedList", items)];
    case "checklist":
      return [{ type: "taskList", content: (items.length ? items : [""]).map((i) => ({ type: "taskItem", attrs: { checked: false }, content: [para(i)] })) }];
    case "table":
      return [tableNode(columns, content.rows ?? [])];
    case "code":
      return [{ type: "codeBlock", attrs: { language: null }, content: text(content.code ?? "") }];
    case "quote":
      return [{ type: "blockquote", content: (paragraphs.length ? paragraphs : [""]).map((p) => para(p)) }];
    case "callout":
      return [{ type: "callout", content: (paragraphs.length ? paragraphs : [""]).map((p) => para(p)) }];
    case "links":
      return [
        listNode(
          "bulletList",
          items.length ? items : [""]
        ),
      ];
    default:
      return (paragraphs.length ? paragraphs : [""]).map((p) => para(p));
  }
}

export function headingNode(title: string, level: 1 | 2 | 3, align?: "center"): TiptapNode {
  return { type: "heading", attrs: { level, ...(align ? { textAlign: align } : {}) }, content: text(title) };
}

/** Initial document content for a template: centered H1 title, then every section. */
export function templateToDoc(title: string, template?: Pick<TemplateDefinition, "sections">): TiptapNode {
  const nodes: TiptapNode[] = [headingNode(title, 1, "center")];
  for (const section of template?.sections ?? []) {
    nodes.push(headingNode(section.title, section.level));
    nodes.push(...layoutNodes(section.layout, {}, section.columns));
  }
  if (!template?.sections.length) nodes.push(para());
  return { type: "doc", content: nodes };
}

/** Section returned by the AI documenter (validated server-side). */
export interface StructuredSection {
  heading: string;
  level: 1 | 2 | 3;
  layout: SectionLayout;
  paragraphs?: string[];
  items?: string[];
  table?: { columns: string[]; rows: string[][] };
  code?: string;
}

export function structuredToNodes(sections: StructuredSection[]): TiptapNode[] {
  return sections.flatMap((sec) => [
    headingNode(sec.heading, sec.level),
    ...layoutNodes(sec.layout, { paragraphs: sec.paragraphs, items: sec.items, rows: sec.table?.rows, code: sec.code }, sec.table?.columns),
  ]);
}
