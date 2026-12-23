"use client";

import React, { useEffect, useId, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Code, Info, Link2, List, ListChecks, ListOrdered, Pilcrow, Quote, Table } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { LAYOUT_LABELS, SECTION_LAYOUTS, SUGGESTED_HEADINGS, SectionLayout, headingNode, layoutNodes } from "@/lib/documents/templates";
import { cn } from "@/lib/utils";

const ICONS: Record<SectionLayout, React.ComponentType<{ className?: string }>> = {
  paragraph: Pilcrow,
  bullets: List,
  numbered: ListOrdered,
  table: Table,
  checklist: ListChecks,
  code: Code,
  quote: Quote,
  callout: Info,
  links: Link2,
};

/** Default table columns for common headings. */
const COLUMN_HINTS: Record<string, string> = {
  "team members": "Name, Role, Responsibilities",
  stakeholders: "Name, Role, Organization, Interest",
  "technical decisions": "Decision, Rationale, Date",
  modules: "Module, Description, Status",
  "technology stack": "Layer, Technology, Purpose",
  glossary: "Term, Definition",
};

/** Inserts a heading plus a content scaffold in the chosen layout at the cursor. */
export function AddSectionDialog({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
  const listId = useId();
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState<1 | 2 | 3>(2);
  const [layout, setLayout] = useState<SectionLayout>("paragraph");
  const [columns, setColumns] = useState("Column 1, Column 2, Column 3");

  useEffect(() => {
    if (open) {
      setTitle("");
      setLevel(2);
      setLayout("paragraph");
      setColumns("Column 1, Column 2, Column 3");
    }
  }, [open]);

  useEffect(() => {
    const hint = COLUMN_HINTS[title.trim().toLowerCase().replace(/^\d+\.\s*/, "")];
    if (hint) {
      setColumns(hint);
      setLayout((l) => (l === "paragraph" ? "table" : l));
    }
  }, [title]);

  const insert = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!title.trim()) return;
    const cols = columns.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 8);
    const nodes = [headingNode(title.trim(), level), ...layoutNodes(layout, {}, cols)];
    // Insert after the current top-level block so sections never split a paragraph.
    const { $from } = editor.state.selection;
    const pos = $from.depth > 0 ? $from.after(1) : editor.state.doc.content.size;
    editor.chain().focus().insertContentAt(pos, nodes).run();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Add section"
      description="A heading followed by content in the layout you choose."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => insert()} disabled={!title.trim()}>
            Add section
          </Button>
        </>
      }
    >
      <form onSubmit={insert} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Heading" htmlFor="section-title" hint="Pick a suggestion or type your own.">
            <Input id="section-title" list={listId} data-autofocus value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Project Overview" />
            <datalist id={listId}>
              {SUGGESTED_HEADINGS.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
          </Field>
          <Field label="Level" htmlFor="section-level">
            <Select id="section-level" value={level} onChange={(e) => setLevel(Number(e.target.value) as 1 | 2 | 3)}>
              <option value={1}>Heading 1</option>
              <option value={2}>Heading 2</option>
              <option value={3}>Heading 3</option>
            </Select>
          </Field>
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-medium text-foreground-muted">Choose the content layout</legend>
          <div className="grid grid-cols-3 gap-2" role="radiogroup">
            {SECTION_LAYOUTS.map((l) => {
              const Icon = ICONS[l];
              return (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={layout === l}
                  onClick={() => setLayout(l)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs font-medium transition",
                    layout === l ? "border-primary bg-primary/10 text-foreground" : "border-border bg-surface-elevated text-foreground-muted hover:border-border-light hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 text-primary" />
                  {LAYOUT_LABELS[l]}
                </button>
              );
            })}
          </div>
        </fieldset>

        {layout === "table" && (
          <Field label="Table columns" htmlFor="section-columns" hint="Comma separated, up to 8.">
            <Input id="section-columns" value={columns} onChange={(e) => setColumns(e.target.value)} />
          </Field>
        )}
      </form>
    </Dialog>
  );
}
