"use client";

import React, { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent, Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import TextStyle from "@tiptap/extension-text-style";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Columns3,
  Info,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  PlusSquare,
  Quote,
  Redo,
  Rows3,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EMPTY_DOC } from "@/lib/documents/tiptap";
import { AlignShortcuts, Callout, FontSize, LineHeight, unwrapPastedText } from "@/components/documents/editor-extensions";
import { AddSectionDialog } from "@/components/documents/add-section-dialog";

interface TiptapEditorProps {
  initialContent?: Record<string, unknown>;
  onChange: (json: Record<string, unknown>) => void;
  onReady?: (editor: Editor) => void;
  placeholder?: string;
  editable?: boolean;
  /** Extra toolbar content (e.g. the AI controls), rendered at the end of the toolbar. */
  toolbarExtra?: (editor: Editor) => React.ReactNode;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

function ToolButton({ label, shortcut, onClick, active, disabled, children }: { label: string; shortcut?: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode }) {
  const tip = shortcut ? `${label} (${shortcut.replace("Mod", MOD)})` : label;
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()} // keep the editor selection
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      data-tip={tip}
      className={cn(
        "rounded p-1.5 transition hover:bg-surface hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        active && "bg-surface text-primary"
      )}
    >
      {children}
    </button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />;

const SELECT_CLASS =
  "h-7 rounded border border-border bg-surface px-1.5 text-xs text-foreground outline-none hover:border-border-light focus:border-primary";

/** Only web and mail links are allowed (blocks `javascript:` and similar). */
export function normalizeLink(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function LinkControl({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dom = editor.view.dom;
    const handler = () => setOpen(true);
    dom.addEventListener("wv-open-link", handler);
    return () => dom.removeEventListener("wv-open-link", handler);
  }, [editor]);

  useEffect(() => {
    if (open) {
      setValue(editor.getAttributes("link").href ?? "");
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, editor]);

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setOpen(false);
      return;
    }
    const href = normalizeLink(value);
    if (!href) {
      setError("Use an http(s) or mailto link");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setOpen(false);
  };

  return (
    <div className="relative">
      <ToolButton label="Link" shortcut="Mod+K" active={editor.isActive("link")} onClick={() => setOpen((o) => !o)}>
        <LinkIcon className="h-4 w-4" />
      </ToolButton>
      {open && (
        <form onSubmit={apply} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} className="absolute left-0 top-full z-30 mt-1 w-72 rounded-md border border-border bg-surface-elevated p-2 shadow-xl">
          <input
            ref={inputRef}
            aria-label="Link URL"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://… (empty removes the link)"
            className="h-8 w-full rounded border border-border bg-surface px-2 text-xs text-foreground outline-none focus:border-primary"
          />
          {error && <p className="mt-1 text-[11px] text-danger">{error}</p>}
          <div className="mt-2 flex justify-end gap-1.5">
            <button type="button" onClick={() => setOpen(false)} className="rounded px-2 py-1 text-xs text-foreground-muted hover:text-foreground">
              Cancel
            </button>
            <button type="submit" className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-white hover:bg-primary-hover">
              Apply
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function currentBlockStyle(editor: Editor): string {
  for (const level of [1, 2, 3] as const) if (editor.isActive("heading", { level })) return `h${level}`;
  return "p";
}

export function TiptapEditor({ initialContent, onChange, onReady, placeholder = "Start writing…", editable = true, toolbarExtra }: TiptapEditorProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [sectionOpen, setSectionOpen] = useState(false);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      TextStyle,
      FontSize,
      LineHeight,
      TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
      AlignShortcuts,
      TaskList,
      TaskItem.configure({ nested: true }),
      Callout,
      Link.configure({ openOnClick: false, autolink: true, protocols: ["http", "https", "mailto"], HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } }),
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === "heading" ? "Heading" : placeholder),
        includeChildren: false,
      }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: initialContent ?? EMPTY_DOC,
    editable,
    editorProps: {
      attributes: { "aria-label": "Document content", role: "textbox", "aria-multiline": "true", class: "tiptap ProseMirror" },
      transformPastedText: unwrapPastedText,
    },
    onUpdate: ({ editor: e }) => onChangeRef.current(e.getJSON() as Record<string, unknown>),
  });

  useEffect(() => {
    if (editor && onReady) onReady(editor);
  }, [editor, onReady]);

  useEffect(() => {
    // emitUpdate=false: changing editability is not a content change (must not trigger autosave).
    if (editor && editor.isEditable !== editable) editor.setEditable(editable, false);
  }, [editor, editable]);

  if (!editor) {
    return <div className="mx-auto h-[600px] max-w-[210mm] animate-pulse rounded-lg border border-border bg-surface" aria-label="Loading editor" />;
  }

  const inTable = editor.isActive("table");
  const chain = () => editor.chain().focus();
  const style = currentBlockStyle(editor);
  const lineHeight = (editor.getAttributes(style === "p" ? "paragraph" : "heading").lineHeight as string | null) ?? "";
  const fontSize = (editor.getAttributes("textStyle").fontSize as string | null) ?? "";

  return (
    <div className="rounded-lg border border-border bg-surface-subtle">
      {editable && (
        <div
          role="toolbar"
          aria-label="Formatting"
          className="sticky top-12 z-20 flex flex-wrap items-center gap-0.5 rounded-t-lg border-b border-border bg-surface-elevated px-2 py-1.5 text-foreground-muted lg:top-0 print:hidden"
        >
          <select
            aria-label="Text style"
            data-tip="Text style (Ctrl+Alt+0–3)"
            className={cn(SELECT_CLASS, "w-28")}
            value={style}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "p") chain().setParagraph().run();
              else chain().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
            }}
          >
            <option value="p">Normal text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>
          <select
            aria-label="Font size"
            data-tip="Font size"
            className={cn(SELECT_CLASS, "ml-1 w-[70px]")}
            value={fontSize}
            onChange={(e) => chain().setFontSize(e.target.value || null).run()}
          >
            <option value="">Size</option>
            {["12px", "14px", "16px", "18px", "20px", "24px"].map((s) => (
              <option key={s} value={s}>
                {parseInt(s, 10)}
              </option>
            ))}
          </select>
          <select
            aria-label="Line spacing"
            data-tip="Line spacing"
            className={cn(SELECT_CLASS, "ml-1 w-[78px]")}
            value={lineHeight}
            onChange={(e) => chain().setLineHeight(e.target.value || null).run()}
          >
            <option value="">Spacing</option>
            {["1", "1.15", "1.5", "2"].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <Divider />
          <ToolButton label="Bold" shortcut="Mod+B" active={editor.isActive("bold")} onClick={() => chain().toggleBold().run()}>
            <Bold className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Italic" shortcut="Mod+I" active={editor.isActive("italic")} onClick={() => chain().toggleItalic().run()}>
            <Italic className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Underline" shortcut="Mod+U" active={editor.isActive("underline")} onClick={() => chain().toggleUnderline().run()}>
            <UnderlineIcon className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Strikethrough" shortcut="Mod+Shift+S" active={editor.isActive("strike")} onClick={() => chain().toggleStrike().run()}>
            <Strikethrough className="h-4 w-4" />
          </ToolButton>
          <LinkControl editor={editor} />
          <Divider />
          <ToolButton label="Align left" shortcut="Mod+L" active={editor.isActive({ textAlign: "left" })} onClick={() => chain().setTextAlign("left").run()}>
            <AlignLeft className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Center" shortcut="Mod+E" active={editor.isActive({ textAlign: "center" })} onClick={() => chain().setTextAlign("center").run()}>
            <AlignCenter className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Align right" shortcut="Mod+R" active={editor.isActive({ textAlign: "right" })} onClick={() => chain().setTextAlign("right").run()}>
            <AlignRight className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Justify" shortcut="Mod+J" active={editor.isActive({ textAlign: "justify" })} onClick={() => chain().setTextAlign("justify").run()}>
            <AlignJustify className="h-4 w-4" />
          </ToolButton>
          <Divider />
          <ToolButton label="Bullet list" shortcut="Mod+Shift+8" active={editor.isActive("bulletList")} onClick={() => chain().toggleBulletList().run()}>
            <List className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Numbered list" shortcut="Mod+Shift+7" active={editor.isActive("orderedList")} onClick={() => chain().toggleOrderedList().run()}>
            <ListOrdered className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Checklist" shortcut="Mod+Shift+9" active={editor.isActive("taskList")} onClick={() => chain().toggleTaskList().run()}>
            <ListChecks className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Quote" shortcut="Mod+Shift+B" active={editor.isActive("blockquote")} onClick={() => chain().toggleBlockquote().run()}>
            <Quote className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Callout" active={editor.isActive("callout")} onClick={() => chain().toggleCallout().run()}>
            <Info className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Code block" shortcut="Mod+Alt+C" active={editor.isActive("codeBlock")} onClick={() => chain().toggleCodeBlock().run()}>
            <Code className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>
            <Minus className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Insert table" active={inTable} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} disabled={inTable}>
            <TableIcon className="h-4 w-4" />
          </ToolButton>
          {inTable && (
            <>
              <ToolButton label="Add row below" onClick={() => chain().addRowAfter().run()}>
                <Rows3 className="h-4 w-4" />
              </ToolButton>
              <ToolButton label="Add column right" onClick={() => chain().addColumnAfter().run()}>
                <Columns3 className="h-4 w-4" />
              </ToolButton>
              <ToolButton label="Delete row" onClick={() => chain().deleteRow().run()}>
                <Rows3 className="h-4 w-4 text-danger" />
              </ToolButton>
              <ToolButton label="Delete column" onClick={() => chain().deleteColumn().run()}>
                <Columns3 className="h-4 w-4 text-danger" />
              </ToolButton>
              <ToolButton label="Delete table" onClick={() => chain().deleteTable().run()}>
                <Trash2 className="h-4 w-4 text-danger" />
              </ToolButton>
            </>
          )}
          <Divider />
          <ToolButton label="Undo" shortcut="Mod+Z" onClick={() => chain().undo().run()} disabled={!editor.can().undo()}>
            <Undo className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Redo" shortcut="Mod+Shift+Z" onClick={() => chain().redo().run()} disabled={!editor.can().redo()}>
            <Redo className="h-4 w-4" />
          </ToolButton>
          <Divider />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setSectionOpen(true)}
            data-tip="Add a heading with a paragraph, list, table…"
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:border-border-light"
          >
            <PlusSquare className="h-3.5 w-3.5 text-primary" /> Add section
          </button>
          {toolbarExtra && <div className="ml-auto flex items-center gap-1.5">{toolbarExtra(editor)}</div>}
        </div>
      )}

      {/* A4 page; clicking anywhere on the page focuses the editor. */}
      <div className="overflow-x-auto px-2 py-6 sm:px-6 print:p-0">
        <div
          className="doc-page"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
              editor.commands.focus("end");
            }
          }}
        >
          <EditorContent editor={editor} />
        </div>
      </div>

      {editable && <AddSectionDialog editor={editor} open={sectionOpen} onClose={() => setSectionOpen(false)} />}
    </div>
  );
}
