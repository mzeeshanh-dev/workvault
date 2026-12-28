"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Editor } from "@tiptap/react";
import { ChevronDown, LayoutList, Sparkles } from "lucide-react";
import { ApiError, api, errorMessage } from "@/lib/api/client";
import { MAX_WRITING_INPUT_CHARS, WRITING_ACTIONS, WRITING_ACTION_DEFINITIONS, WritingAction } from "@/lib/ai/writing-actions";
import { LAYOUT_LABELS, StructuredSection, headingNode, structuredToNodes } from "@/lib/documents/templates";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Alert, Spinner, Badge } from "@/components/ui/feedback";

type Scope = "selection" | "block" | "document";

interface Target {
  from: number;
  to: number;
  text: string;
  scope: Scope;
}

interface Proposal {
  proposal: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

interface StructureResult {
  sections: StructuredSection[];
  model: string;
  usage: { promptTokens: number; completionTokens: number };
}

const SEP = "\n\n";

/** Whole document, but after a leading H1 title (the title is kept). */
function documentRange(editor: Editor): { from: number; to: number } {
  const doc = editor.state.doc;
  const first = doc.firstChild;
  const from = first?.type.name === "heading" && first.attrs.level === 1 ? first.nodeSize : 0;
  return { from, to: doc.content.size };
}

/**
 * Selection if there is one; otherwise the whole document (summarize, documenter) or the
 * paragraph containing the cursor (rewrite actions).
 */
export function resolveTarget(editor: Editor, fallback: "block" | "document"): Target | null {
  const { from, to, empty, $from } = editor.state.selection;
  if (!empty) {
    const text = editor.state.doc.textBetween(from, to, SEP).trim();
    return text ? { from, to, text, scope: "selection" } : null;
  }
  if (fallback === "document") {
    const r = documentRange(editor);
    const text = editor.state.doc.textBetween(r.from, r.to, SEP).trim();
    return text ? { ...r, text, scope: "document" } : null;
  }
  if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return null;
  const start = $from.start();
  const end = $from.end();
  const text = editor.state.doc.textBetween(start, end, SEP).trim();
  return text ? { from: start, to: end, text, scope: "block" } : null;
}

/** Plain-text JSON nodes (never HTML), so model output cannot inject markup. */
function toNodes(text: string) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length <= 1) return [{ type: "text", text: paragraphs[0] ?? text.trim() }];
  return paragraphs.map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] }));
}

function stillThere(editor: Editor, t: Target) {
  return t.to <= editor.state.doc.content.size && editor.state.doc.textBetween(t.from, t.to, SEP).trim() === t.text;
}

const SCOPE_LABEL: Record<Scope, string> = { selection: "selected text", block: "current paragraph", document: "whole document" };

function SectionPreview({ s }: { s: StructuredSection }) {
  return (
    <div className="rounded-md border border-border bg-surface-elevated p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className={s.level === 1 ? "text-base font-semibold" : s.level === 2 ? "text-sm font-semibold text-primary" : "text-sm font-medium"}>{s.heading}</p>
        <Badge>{LAYOUT_LABELS[s.layout]}</Badge>
      </div>
      {s.paragraphs?.map((p, i) => (
        <p key={i} className="mb-1 text-xs leading-relaxed text-foreground-muted">
          {p}
        </p>
      ))}
      {s.items && (
        <ul className="list-disc space-y-0.5 pl-4 text-xs text-foreground-muted">
          {s.items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      )}
      {s.table && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr>
                {s.table.columns.map((c) => (
                  <th key={c} className="border border-border px-2 py-1 font-medium text-foreground">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((r, i) => (
                <tr key={i}>
                  {s.table!.columns.map((_, j) => (
                    <td key={j} className="border border-border px-2 py-1 text-foreground-muted">
                      {r[j] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.code && <pre className="overflow-x-auto rounded bg-surface p-2 text-[11px]">{s.code}</pre>}
    </div>
  );
}

export function AiAssist({ editor, documentId }: { editor: Editor; documentId: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [action, setAction] = useState<WritingAction | "documenter" | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Proposal | null>(null);
  const [structure, setStructure] = useState<StructureResult | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenuOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menuOpen]);

  const targetFor = (a: WritingAction | "documenter") => resolveTarget(editor, a === "summarize" || a === "documenter" ? "document" : "block");

  const run = async (chosen: WritingAction | "documenter", t: Target) => {
    const id = ++requestId.current;
    setAction(chosen);
    setTarget(t);
    setResult(null);
    setStructure(null);
    setError(null);
    setLoading(true);
    try {
      if (chosen === "documenter") {
        const res = await api<StructureResult>("/api/v1/ai/document-structure", { method: "POST", body: { documentId, text: t.text } });
        if (id === requestId.current) setStructure(res);
      } else {
        const res = await api<Proposal>("/api/v1/ai/writing", { method: "POST", body: { documentId, action: chosen, text: t.text } });
        if (id === requestId.current) {
          setResult(res);
          setDraft(res.proposal);
        }
      }
    } catch (err) {
      if (id === requestId.current) setError({ message: errorMessage(err, "The AI request failed"), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  const close = () => {
    requestId.current++; // ignore any in-flight response
    setAction(null);
    setTarget(null);
    setResult(null);
    setStructure(null);
    setError(null);
    setLoading(false);
    editor.commands.focus();
  };

  const guard = (t: Target) => {
    if (stillThere(editor, t)) return true;
    setError({ message: "The text changed while the suggestion was being prepared. Run it again. Nothing was replaced." });
    return false;
  };

  /** Summaries of the whole document are inserted (never replace the document). */
  const acceptText = () => {
    if (!target || !draft.trim() || !guard(target)) return;
    if (action === "summarize" && target.scope === "document") {
      editor
        .chain()
        .focus()
        .insertContentAt(target.from, [headingNode("Summary", 2), ...draft.split(/\n{2,}/).map((p) => ({ type: "paragraph", content: [{ type: "text", text: p.trim() }] }))])
        .run();
    } else {
      editor.chain().focus().insertContentAt({ from: target.from, to: target.to }, toNodes(draft)).run();
    }
    close();
  };

  const applyStructure = (mode: "replace" | "below") => {
    if (!target || !structure || !guard(target)) return;
    const nodes = structuredToNodes(structure.sections);
    if (mode === "replace") editor.chain().focus().insertContentAt({ from: target.from, to: target.to }, nodes).run();
    else editor.chain().focus().insertContentAt(editor.state.doc.content.size, nodes).run();
    close();
  };

  const open = !!action;
  const isDocumenter = action === "documenter";
  const definition = action && action !== "documenter" ? WRITING_ACTION_DEFINITIONS[action] : null;

  const menuItem = (a: WritingAction | "documenter", label: string, description: string) => {
    const t = targetFor(a);
    const tooLong = (t?.text.length ?? 0) > MAX_WRITING_INPUT_CHARS;
    return (
      <button
        key={a}
        role="menuitem"
        disabled={!t || tooLong}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setMenuOpen(false);
          if (t) void run(a, t);
        }}
        className="block w-full rounded px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span className="font-medium">{label}</span>
        <span className="block text-[11px] text-foreground-subtle">
          {description} · {t ? (tooLong ? `too long (${t.text.length} chars)` : SCOPE_LABEL[t.scope]) : "nothing to process"}
        </span>
      </button>
    );
  };

  return (
    <>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setMenuOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-tip="AI writing actions"
          data-tip-end=""
          className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <Sparkles className="h-3.5 w-3.5" /> AI assist <ChevronDown className="h-3 w-3" />
        </button>
        {menuOpen && (
          <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-72 rounded-md border border-border bg-surface-elevated p-1 shadow-2xl">
            <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">Organize</p>
            {menuItem("documenter", "AI Documenter", "Structure notes into sections")}
            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">Rewrite</p>
            {WRITING_ACTIONS.map((a) => menuItem(a, WRITING_ACTION_DEFINITIONS[a].label, WRITING_ACTION_DEFINITIONS[a].description))}
          </div>
        )}
      </div>

      <Dialog
        open={open}
        onClose={close}
        size="xl"
        title={isDocumenter ? "AI Documenter · proposed structure" : definition ? `AI suggestion · ${definition.label}` : "AI suggestion"}
        description={`Applies to the ${target ? SCOPE_LABEL[target.scope] : "text"}. Your document is not changed unless you accept.`}
        footer={
          <>
            <Button onClick={close}>Reject</Button>
            {(result || structure || error) && action && target && (
              <Button onClick={() => run(action, target)} disabled={loading}>
                Try again
              </Button>
            )}
            {isDocumenter ? (
              <>
                <Button onClick={() => applyStructure("below")} disabled={!structure || loading}>
                  Insert below
                </Button>
                <Button variant="primary" onClick={() => applyStructure("replace")} disabled={!structure || loading}>
                  Replace with structure
                </Button>
              </>
            ) : (
              <Button variant="primary" onClick={acceptText} disabled={!result || loading || !draft.trim()}>
                {action === "summarize" && target?.scope === "document" ? "Insert summary" : "Accept & replace"}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {error && (
            <Alert tone="danger" title="No changes were made">
              {error.message}
              {error.code === "NO_GROQ_CREDENTIALS" || error.code === "GROQ_MODEL_UNAVAILABLE" ? (
                <>
                  {" "}
                  <Link href="/settings?tab=ai" className="text-primary hover:underline">
                    Open AI provider settings
                  </Link>
                </>
              ) : null}
            </Alert>
          )}
          {loading ? (
            <div className="flex h-40 items-center justify-center gap-2 rounded-md border border-border bg-surface-elevated text-sm text-foreground-muted">
              <Spinner className="text-primary" /> {isDocumenter ? "Organizing your notes…" : "Generating…"}
            </div>
          ) : isDocumenter ? (
            structure && (
              <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1" data-testid="ai-structure">
                <p className="flex items-center gap-1.5 text-xs text-foreground-muted">
                  <LayoutList className="h-3.5 w-3.5 text-primary" /> {structure.sections.length} sections. Everything stays editable after you apply it.
                </p>
                {structure.sections.map((s, i) => (
                  <SectionPreview key={i} s={s} />
                ))}
              </div>
            )
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <section aria-label="Original text">
                <h3 className="mb-1.5 text-xs font-medium text-foreground-muted">Original</h3>
                <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-surface-elevated p-3 text-sm leading-relaxed text-foreground-muted" data-testid="ai-original">
                  {target?.text}
                </div>
              </section>
              <section aria-label="Suggested text">
                <h3 className="mb-1.5 text-xs font-medium text-foreground-muted">Suggestion (editable)</h3>
                {result ? (
                  <Textarea aria-label="Suggested text" value={draft} onChange={(e) => setDraft(e.target.value)} rows={10} className="max-h-[50vh] min-h-40" data-testid="ai-proposal" />
                ) : (
                  <div className="flex h-40 items-center justify-center rounded-md border border-dashed border-border text-xs text-foreground-subtle">No suggestion</div>
                )}
              </section>
            </div>
          )}
          {(result || structure) && (
            <p className="text-[11px] text-foreground-subtle">
              {(result ?? structure)!.model} · {(result ?? structure)!.usage.promptTokens} input + {(result ?? structure)!.usage.completionTokens} output tokens (reported by Groq). AI can be wrong — check facts before accepting.
            </p>
          )}
        </div>
      </Dialog>
    </>
  );
}
