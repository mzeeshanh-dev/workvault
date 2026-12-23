"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CalendarDays, FileText, FolderGit2, MessageSquarePlus, Send, Trash2, User } from "lucide-react";
import { ApiError, api, apiPage, errorMessage } from "@/lib/api/client";
import type { ProjectSummary } from "@/lib/api/types";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/form";
import { Alert, Skeleton, Spinner } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

interface ChatSource {
  ref: string;
  kind: "progress" | "document" | "project";
  title: string;
  projectId: string;
  projectName: string;
  date?: string;
  timestamp?: string;
  href: string;
  excerpt: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources: ChatSource[];
  insufficient?: boolean;
  createdAt: string;
}

interface Conversation {
  id: string;
  title: string;
  projectIds: string[];
  messages: ChatMessage[];
}

const keys = {
  list: ["assistant", "conversations"] as const,
  one: (id: string) => ["assistant", "conversation", id] as const,
};

const SUGGESTIONS = [
  "What did I work on last week?",
  "Summarize the progress on the authentication module.",
  "Which technical decisions are documented?",
  "Aj maine kya kaam kiya?",
];

const KIND_ICON = { progress: CalendarDays, document: FileText, project: FolderGit2 };

/** Minimal, safe renderer: paragraphs, "- " bullets, **bold**, and [S#] citation chips. No HTML parsing. */
function RichText({ text, sources }: { text: string; sources: ChatSource[] }) {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const inline = (line: string, key: string) =>
    line.split(/(\*\*[^*]+\*\*|\[S\d+\])/g).map((part, i) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
      const ref = /^\[(S\d+)\]$/.exec(part)?.[1];
      if (ref) {
        const s = byRef.get(ref);
        return s ? (
          <Link key={`${key}-${i}`} href={s.href} data-tip={`${s.title}${s.date ? ` · ${s.date}` : ""}`} className="mx-0.5 inline-flex items-center rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary hover:bg-primary/25">
            {ref}
          </Link>
        ) : null;
      }
      return <React.Fragment key={`${key}-${i}`}>{part}</React.Fragment>;
    });

  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, bi) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l) || !l.trim())) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-5">
              {lines.filter((l) => l.trim()).map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*[-*•]\s+/, ""), `${bi}-${li}`)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bi}>
            {lines.map((l, li) => (
              <React.Fragment key={li}>
                {li > 0 && <br />}
                {inline(l, `${bi}-${li}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function Sources({ sources }: { sources: ChatSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="mt-3 space-y-1.5 border-t border-border pt-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">Sources from your records</p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {sources.map((s) => {
          const Icon = KIND_ICON[s.kind];
          return (
            <Link key={s.ref} href={s.href} className="flex gap-2 rounded-md border border-border bg-surface-elevated p-2 text-xs transition hover:border-border-light" data-testid="assistant-source">
              <span className="mt-0.5 rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">{s.ref}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-1 truncate font-medium text-foreground">
                  <Icon className="h-3 w-3 shrink-0 text-foreground-subtle" /> {s.title}
                </span>
                <span className="block truncate text-foreground-subtle">
                  {s.projectName}
                  {s.date ? ` · work date ${s.date}` : ""}
                  {s.timestamp ? ` · ${s.kind === "progress" ? "logged" : "updated"} ${formatDateTime(s.timestamp)}` : ""}
                </span>
                <span className="line-clamp-2 text-foreground-muted">{s.excerpt}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default function AssistantPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string>("");
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const projects = useQuery({ queryKey: ["projects", "list", { assistant: true }], queryFn: () => apiPage<ProjectSummary>("/api/v1/projects?status=all&limit=100") });
  const conversations = useQuery({ queryKey: keys.list, queryFn: () => api<Array<{ id: string; title: string; projectIds: string[]; updatedAt: string }>>("/api/v1/assistant/conversations") });
  const conversation = useQuery({ queryKey: keys.one(activeId ?? ""), queryFn: () => api<Conversation>(`/api/v1/assistant/conversations/${activeId}`), enabled: !!activeId });

  useEffect(() => {
    if (conversation.data) setProjectId(conversation.data.projectIds[0] ?? "");
  }, [conversation.data]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [conversation.data?.messages.length, pending]);

  const ask = useMutation({
    mutationFn: (q: string) =>
      api<{ conversationId: string }>("/api/v1/assistant/ask", {
        method: "POST",
        body: { question: q, conversationId: activeId ?? undefined, projectIds: projectId ? [projectId] : [] },
      }),
    onMutate: (q) => {
      setPending(q);
      setError(null);
      setQuestion("");
    },
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: keys.list });
      await queryClient.invalidateQueries({ queryKey: keys.one(res.conversationId) });
      setActiveId(res.conversationId);
      setPending(null);
    },
    onError: (err, q) => {
      setPending(null);
      setQuestion(q);
      setError({ message: errorMessage(err, "The assistant could not answer"), code: err instanceof ApiError ? err.code : undefined });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/v1/assistant/conversations/${id}`, { method: "DELETE" }),
    onSuccess: (_d, id) => {
      if (id === activeId) setActiveId(null);
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: keys.list });
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  const send = (q = question) => {
    if (q.trim() && !ask.isPending) ask.mutate(q.trim());
  };

  const messages = activeId ? conversation.data?.messages ?? [] : [];
  const scopeName = projectId ? projects.data?.data.find((p) => p._id === projectId)?.name ?? "Project" : "All projects";

  return (
    <div className="flex h-[calc(100vh-7rem)] gap-4 lg:h-[calc(100vh-3rem)]">
      {/* Conversations */}
      <aside className="hidden w-64 shrink-0 flex-col gap-2 md:flex" aria-label="Conversations">
        <Button variant="primary" onClick={() => (setActiveId(null), setError(null))} className="justify-center">
          <MessageSquarePlus className="h-3.5 w-3.5" /> New chat
        </Button>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {conversations.isLoading ? (
            <Skeleton className="h-24" />
          ) : (
            conversations.data?.map((c) => (
              <div key={c.id} className={cn("group flex items-center gap-1 rounded-md border px-2 py-1.5", c.id === activeId ? "border-primary/50 bg-primary/10" : "border-transparent hover:bg-surface-elevated")}>
                <button className="min-w-0 flex-1 text-left" onClick={() => (setActiveId(c.id), setError(null))}>
                  <span className="block truncate text-xs text-foreground">{c.title}</span>
                  <span className="block text-[10px] text-foreground-subtle">{formatDateTime(c.updatedAt)}</span>
                </button>
                <button aria-label="Delete conversation" data-tip="Delete" onClick={() => setDeleting(c.id)} className="rounded p-1 text-foreground-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Chat */}
      <Card className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" />
            <div>
              <h1 className="text-sm font-semibold text-foreground">Ask your records</h1>
              <p className="text-[11px] text-foreground-subtle">Answers come only from your saved documentation and progress, with sources.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" className="md:hidden" onClick={() => setActiveId(null)}>
              <MessageSquarePlus className="h-3.5 w-3.5" /> New
            </Button>
            <Select aria-label="Project scope" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-8 w-56 text-xs">
              <option value="">All projects</option>
              {projects.data?.data.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5" aria-live="polite">
          {messages.length === 0 && !pending && (
            <div className="mx-auto max-w-lg pt-10 text-center">
              <Bot className="mx-auto mb-3 h-10 w-10 text-primary" />
              <p className="text-sm text-foreground">Ask anything about the work recorded in {scopeName.toLowerCase() === "all projects" ? "your projects" : scopeName}.</p>
              <p className="mt-1 text-xs text-foreground-muted">e.g. what you did on a date, progress of a module, or what a document says. If it isn&apos;t in your records, the assistant will say so.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-full border border-border px-3 py-1.5 text-xs text-foreground-muted hover:border-primary/50 hover:text-foreground">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeId && conversation.isLoading && <Skeleton className="h-32" />}

          {messages.map((m, i) => (
            <div key={i} className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")} data-testid={`chat-${m.role}`}>
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border", m.role === "user" ? "border-border bg-surface-elevated" : "border-primary/40 bg-primary/10 text-primary")}>
                {m.role === "user" ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
              </span>
              <div className={cn("max-w-[85%] rounded-lg border px-4 py-3", m.role === "user" ? "border-border bg-surface-elevated text-foreground" : "border-border bg-surface text-foreground")}>
                {m.role === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <RichText text={m.content} sources={m.sources} />}
                {m.role === "assistant" && m.insufficient && <p className="mt-2 text-[11px] text-warning">Not enough information in your records to answer fully.</p>}
                {m.role === "assistant" && <Sources sources={m.sources} />}
              </div>
            </div>
          ))}

          {pending && (
            <>
              <div className="flex flex-row-reverse gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface-elevated">
                  <User className="h-3.5 w-3.5" />
                </span>
                <div className="max-w-[85%] rounded-lg border border-border bg-surface-elevated px-4 py-3 text-sm">{pending}</div>
              </div>
              <div className="flex items-center gap-2 pl-10 text-xs text-foreground-muted">
                <Spinner className="h-3.5 w-3.5 text-primary" /> Searching your records…
              </div>
            </>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-border p-3">
          {error && (
            <Alert tone="danger" className="mb-2">
              {error.message}
              {(error.code === "NO_GROQ_CREDENTIALS" || error.code === "GROQ_MODEL_UNAVAILABLE") && (
                <>
                  {" "}
                  <Link href="/settings?tab=ai" className="text-primary hover:underline">
                    AI provider settings
                  </Link>
                </>
              )}
            </Alert>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-end gap-2"
          >
            <Textarea
              aria-label="Question"
              rows={2}
              value={question}
              maxLength={2000}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={`Ask about ${scopeName}… (Enter to send, Shift+Enter for a new line)`}
              className="min-h-[44px] resize-none"
            />
            <Button type="submit" variant="primary" size="md" loading={ask.isPending} disabled={!question.trim()} aria-label="Send question">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </Card>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        title="Delete conversation?"
        description="Only the chat is deleted; your documents and progress records are not affected."
        confirmLabel="Delete"
      />
    </div>
  );
}
