"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, Download, History, Printer, RotateCw, Save } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DocumentDetail, DocumentStatus } from "@/lib/api/types";
import { DOCUMENT_TYPE_OPTIONS } from "@/lib/documents/document-types";
import { extractPlainText, countWords } from "@/lib/documents/tiptap";
import { useAuth } from "@/providers/auth-provider";
import { useDocumentAutosave, SaveStatus } from "@/hooks/use-document-autosave";
import { TiptapEditor } from "@/components/documents/tiptap-editor";
import { AiAssist } from "@/components/documents/ai-assist";
import { VersionHistory } from "@/components/documents/version-history";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { formatDateTime } from "@/lib/utils";

/** AI assist on/off, remembered in this browser (a UI convenience, not sensitive data). */
function useAiPreference(): [boolean, (v: boolean) => void] {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    try {
      setEnabled(localStorage.getItem("workvault.aiAssist") !== "off");
    } catch {
      // storage unavailable: keep the default
    }
  }, []);
  const update = (v: boolean) => {
    setEnabled(v);
    try {
      localStorage.setItem("workvault.aiAssist", v ? "on" : "off");
    } catch {
      // ignore
    }
  };
  return [enabled, update];
}

function SaveIndicator({ status, lastSavedAt }: { status: SaveStatus; lastSavedAt: Date | null }) {
  const map = {
    saved: { icon: CheckCircle2, text: lastSavedAt ? `Saved ${lastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Saved", cls: "text-success" },
    unsaved: { icon: Clock, text: "Unsaved changes", cls: "text-warning" },
    saving: { icon: RotateCw, text: "Saving…", cls: "text-primary" },
    error: { icon: AlertCircle, text: "Save failed", cls: "text-danger" },
    conflict: { icon: AlertCircle, text: "Conflict", cls: "text-danger" },
  }[status];
  const Icon = map.icon;
  return (
    <span role="status" aria-live="polite" data-testid="save-status" data-status={status} className={`inline-flex items-center gap-1.5 text-xs font-medium ${map.cls}`}>
      <Icon className={`h-3.5 w-3.5 ${status === "saving" ? "animate-spin" : ""}`} />
      {map.text}
    </span>
  );
}

function ExportMenu({ documentId, beforeExport }: { documentId: string; beforeExport: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const go = async (format: "docx" | "md") => {
    setOpen(false);
    await beforeExport();
    window.location.assign(`/api/v1/documents/${documentId}/export?format=${format}`);
  };

  return (
    <div className="relative" ref={ref}>
      <Button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Export</span>
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-48 rounded-md border border-border bg-surface-elevated p-1 shadow-2xl">
          <button role="menuitem" onClick={() => go("docx")} className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-surface">
            Word document (.docx)
          </button>
          <button role="menuitem" onClick={() => go("md")} className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-surface">
            Markdown (.md)
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              window.print();
            }}
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs hover:bg-surface"
          >
            <Printer className="h-3 w-3" /> Print / save as PDF
          </button>
        </div>
      )}
    </div>
  );
}

function DocumentEditorView({ doc, onReload }: { doc: DocumentDetail; onReload: () => void }) {
  const { canWrite } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(doc.title);
  const [type, setType] = useState(doc.type ?? "general");
  const [status, setStatus] = useState<DocumentStatus>(doc.status);
  const [wordCount, setWordCount] = useState(doc.wordCount ?? 0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aiEnabled, setAiEnabled] = useAiPreference();
  const contentRef = useRef<Record<string, unknown>>(doc.content);
  const editorRef = useRef<Editor | null>(null);
  const fields = useRef({ title, type, status });
  fields.current = { title, type, status };

  const autosave = useDocumentAutosave({
    documentId: doc._id,
    initialRevision: doc.revision,
    getPayload: () => ({ ...fields.current, content: contentRef.current }),
    onSaved: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.versions(doc._id) });
    },
  });
  const { markDirty, saveNow } = autosave;

  const onContentChange = useCallback(
    (json: Record<string, unknown>) => {
      contentRef.current = json;
      setWordCount(countWords(extractPlainText(json)));
      markDirty();
    },
    [markDirty]
  );

  const onReady = useCallback((editor: Editor) => {
    editorRef.current = editor;
  }, []);

  // Ctrl/Cmd+S saves (and checkpoints) immediately.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (canWrite) void saveNow("manual");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveNow, canWrite]);

  // Warn before in-app navigation while changes are not yet persisted.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.href.includes("/export?")) return;
      if (autosave.isDirty() || autosave.status === "error" || autosave.status === "conflict") {
        if (!window.confirm("You have unsaved changes. Leave this page anyway?")) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [autosave]);

  const project = doc.projectId;
  const conflict = autosave.status === "conflict";
  const readOnly = !canWrite;

  const copyLocal = async () => {
    try {
      await navigator.clipboard.writeText(extractPlainText(contentRef.current));
      toast.success("Your version was copied to the clipboard");
    } catch {
      toast.error("Copy failed", "Select the text in the editor and copy it manually.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-xs text-foreground-muted">
          <Link href={project ? `/projects/${project._id}` : "/projects"} className="flex items-center gap-1.5 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> {project?.name ?? "Project"}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="truncate text-foreground">{title || "Untitled"}</span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && <SaveIndicator status={autosave.status} lastSavedAt={autosave.lastSavedAt} />}
          {canWrite && (
            <>
              <Select
                aria-label="Document type"
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  markDirty();
                }}
                className="h-8 w-auto text-xs"
                disabled={conflict}
              >
                {DOCUMENT_TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Document status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as DocumentStatus);
                  markDirty();
                }}
                className="h-8 w-auto text-xs"
                disabled={conflict}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </Select>
            </>
          )}
          <Button onClick={() => setHistoryOpen(true)}>
            <History className="h-3.5 w-3.5" /> <span className="hidden sm:inline">History</span>
          </Button>
          <ExportMenu documentId={doc._id} beforeExport={() => (canWrite ? saveNow("auto") : Promise.resolve())} />
          {canWrite && (
            <Button variant="primary" onClick={() => saveNow("manual")} disabled={autosave.status === "saving" || conflict} title="Save now and create a version (Ctrl+S)">
              <Save className="h-3.5 w-3.5" /> Save
            </Button>
          )}
        </div>
      </div>

      {readOnly && <Alert tone="info">You have view-only access to this workspace.</Alert>}

      {autosave.status === "error" && (
        <Alert
          tone="danger"
          title="Your latest changes are not saved yet"
          action={
            <Button size="sm" onClick={() => saveNow("auto")}>
              Retry now
            </Button>
          }
        >
          {autosave.error} Your text is still in the editor; WorkVault retries automatically.
        </Alert>
      )}

      {conflict && (
        <Alert
          tone="danger"
          title="This document was changed somewhere else"
          action={
            <div className="flex flex-col gap-1.5 sm:flex-row">
              <Button size="sm" onClick={copyLocal}>
                Copy my version
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => window.confirm("Discard your unsaved edits and load the latest saved version?") && onReload()}
              >
                Load latest
              </Button>
            </div>
          }
        >
          {autosave.error} Autosave is paused so nothing is overwritten.
        </Alert>
      )}

      <div className="space-y-1">
        <input
          aria-label="Document title"
          value={title}
          readOnly={readOnly || conflict}
          maxLength={200}
          onChange={(e) => {
            setTitle(e.target.value);
            markDirty();
          }}
          placeholder="Untitled document"
          className="w-full border-b border-transparent bg-transparent pb-1 text-2xl font-semibold tracking-tight text-foreground outline-none placeholder:text-foreground-subtle focus:border-border sm:text-3xl"
        />
        <p className="text-xs text-foreground-subtle print:hidden">
          Revision {autosave.revision} · {wordCount.toLocaleString("en-US")} words · Created by {doc.createdBy?.name ?? "—"}
          {doc.updatedBy?.name ? ` · Last edited by ${doc.updatedBy.name}` : ""} · {formatDateTime(doc.updatedAt)}
        </p>
      </div>

      <TiptapEditor
        initialContent={doc.content}
        onChange={onContentChange}
        onReady={onReady}
        editable={canWrite && !conflict}
        placeholder="Write in your own words — use Add section for structure, or AI Documenter to organize your notes…"
        toolbarExtra={
          canWrite
            ? (editor) => (
                <>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-foreground-muted" data-tip="Turn AI assist on or off">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-[#D97745]" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} aria-label="AI assist enabled" />
                    AI
                  </label>
                  {aiEnabled && <AiAssist editor={editor} documentId={doc._id} />}
                </>
              )
            : undefined
        }
      />

      <VersionHistory
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        documentId={doc._id}
        canRestore={canWrite && !conflict}
        beforeRestore={async () => {
          if (autosave.isDirty() && !(await saveNow("auto"))) return null;
          return autosave.getRevision();
        }}
        onRestored={() => {
          toast.success("Version restored");
          onReload();
        }}
      />
    </div>
  );
}

export default function DocumentEditorPage() {
  const documentId = useParams<{ id: string }>()?.id ?? "";
  const queryClient = useQueryClient();
  const [instance, setInstance] = useState(0);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.documents.detail(documentId),
    queryFn: () => api<DocumentDetail>(`/api/v1/documents/${documentId}`),
    enabled: !!documentId,
    // The open editor is the source of truth while editing; never refetch underneath it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const reload = useCallback(async () => {
    await queryClient.fetchQuery({ queryKey: queryKeys.documents.detail(documentId), queryFn: () => api<DocumentDetail>(`/api/v1/documents/${documentId}`) });
    queryClient.invalidateQueries({ queryKey: queryKeys.documents.versions(documentId) });
    setInstance((i) => i + 1);
  }, [queryClient, documentId]);

  // Lists and dashboard should reflect edits once the user leaves the editor.
  useEffect(() => {
    return () => {
      queryClient.invalidateQueries({ queryKey: ["documents", "list"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      queryClient.removeQueries({ queryKey: queryKeys.documents.detail(documentId) });
    };
  }, [queryClient, documentId]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-[480px]" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <Link href="/documents" className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Documents
        </Link>
        <Alert tone="danger" title="Document unavailable">
          {errorMessage(error, "This document does not exist in the current workspace.")}
        </Alert>
      </div>
    );
  }

  return <DocumentEditorView key={`${data._id}:${instance}`} doc={data} onReload={reload} />;
}
