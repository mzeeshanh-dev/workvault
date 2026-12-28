"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, Bot, Mic, Send } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import type { AssistantMode, ChatMessage, ConversationSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { useAsk, useConversation, useConversations, useDeleteConversation } from "@/hooks/use-assistant";
import { useProjectOptions } from "@/hooks/use-project-options";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Alert, Spinner } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, PageHeader } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { useToast } from "@/components/ui/toast";
import { ChatMessageView } from "@/components/assistant/chat-message";
import { ConversationList } from "@/components/assistant/conversation-list";

const SUGGESTIONS: Record<AssistantMode, string[]> = {
  records: ["What did I work on last week?", "When did I fix the seller credential issue?", "Which APIs did I modify?", "What are my unresolved tasks?", "Pichle mahine maine kya kaam kiya?"],
  interview: ["How did I handle seller-specific credentials? Help me explain it.", "Explain the hardest bug I fixed recently.", "Walk me through the architecture I documented."],
};

/** Ask AI: questions answered only from the user's own records, with citations. */
function AssistantView() {
  const toast = useToast();
  const params = useSearchParams();
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [projectId, setProjectId] = useState(params?.get("project") ?? "");
  const [mode, setMode] = useState<AssistantMode>("records");
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  const conversations = useConversations();
  const conversation = useConversation(conversationId);
  const ask = useAsk();
  const remove = useDeleteConversation();
  const { data: projects = [] } = useProjectOptions();

  const messages: ChatMessage[] = conversation.data?.messages ?? [];
  // Scroll only the conversation panel (not the page) to the newest message.
  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };
  useEffect(() => {
    scrollToBottom(messages.length > 0 && !pendingQuestion ? "auto" : "smooth");
  }, [messages.length, pendingQuestion, conversationId]);

  const scopeName = projectId ? projects.find((p) => p.id === projectId)?.name ?? "selected project" : "All projects";

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || ask.isPending) return;
    setPendingQuestion(q);
    setQuestion("");
    try {
      const res = await ask.mutateAsync({ conversationId, question: q, projectIds: projectId ? [projectId] : [], mode });
      setConversationId(res.conversationId);
    } catch (err) {
      setQuestion(q);
      toast.error("The assistant could not answer", errorMessage(err));
    } finally {
      setPendingQuestion(null);
    }
  };

  const openConversation = (id: string) => {
    setConversationId(id);
    const c = conversations.data?.find((x) => x.id === id);
    setProjectId(c?.projectIds.length === 1 ? c.projectIds[0] : "");
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Ask AI" description="Ask about your past work. Answers come only from your progress entries, uploaded documents and notes — with sources." />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <ConversationList
          conversations={conversations.data ?? []}
          loading={conversations.isLoading}
          activeId={conversationId}
          onSelect={openConversation}
          onNew={() => setConversationId(undefined)}
          onDelete={setToDelete}
        />

        <Card className="flex h-[calc(100dvh-13rem)] min-h-[420px] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <ProjectSelect value={projectId} onChange={setProjectId} allLabel="All projects" className="w-56" aria-label="Search scope" />
            <div className="flex rounded-md border border-border p-0.5 text-xs" role="radiogroup" aria-label="Mode">
              {(["records", "interview"] as const).map((m) => (
                <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("flex items-center gap-1 rounded px-2.5 py-1", mode === m ? "bg-surface-elevated text-foreground" : "text-foreground-muted")}>
                  {m === "records" ? <Bot className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                  {m === "records" ? "Records" : "Interview recall"}
                </button>
              ))}
            </div>
            <span className="ml-auto text-xs text-foreground-subtle" data-testid="assistant-scope">
              Searching: <span className="text-foreground">{scopeName}</span>
            </span>
          </div>

          <div className="relative min-h-0 flex-1">
            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
              }}
              className="chat-scroll h-full space-y-4 overflow-y-auto overscroll-contain p-4"
              data-testid="assistant-messages"
            >
              {conversation.isError && <Alert tone="danger">{errorMessage(conversation.error)}</Alert>}
              {messages.length === 0 && !pendingQuestion && (
                <div className="space-y-3 py-8 text-center">
                  <Bot className="mx-auto h-8 w-8 text-foreground-subtle" />
                  <p className="text-sm text-foreground-muted">{mode === "interview" ? "Prepare to explain your real work — only what your records support." : "Ask anything about what you have recorded."}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS[mode].map((s) => (
                      <button key={s} onClick={() => send(s)} className="rounded-full border border-border px-3 py-1 text-xs text-foreground-muted hover:border-border-light hover:text-foreground">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <ChatMessageView key={i} message={m} />
              ))}
              {pendingQuestion && (
                <>
                  <ChatMessageView message={{ role: "user", content: pendingQuestion, sources: [], createdAt: new Date().toISOString() }} />
                  <p className="flex items-center gap-2 pl-10 text-xs text-foreground-muted">
                    <Spinner className="h-3.5 w-3.5" /> Searching your records…
                  </p>
                </>
              )}
            </div>
            {!atBottom && (
              <button
                type="button"
                onClick={() => scrollToBottom()}
                className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs text-foreground-muted shadow-lg hover:text-foreground"
              >
                <ArrowDown className="h-3 w-3" /> Latest
              </button>
            )}
          </div>

          <form
            className="flex items-end gap-2 border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send(question);
            }}
          >
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, 2000))}
              rows={2}
              placeholder={mode === "interview" ? "An interviewer asked me how I…" : "e.g. What did I implement in Greenbot regarding seller credentials?"}
              aria-label="Your question"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(question);
                }
              }}
            />
            <Button type="submit" variant="primary" size="md" loading={ask.isPending} disabled={!question.trim()} aria-label="Send">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Delete conversation?"
        description={`"${toDelete?.title}" will be deleted. Your records are not affected.`}
        confirmLabel="Delete"
        loading={remove.isPending}
        onConfirm={async () => {
          if (!toDelete) return;
          await remove.mutateAsync(toDelete.id).catch((err) => toast.error("Could not delete", errorMessage(err)));
          if (toDelete.id === conversationId) setConversationId(undefined);
          setToDelete(null);
        }}
      />
    </div>
  );
}

export default function AssistantPage() {
  return (
    <Suspense>
      <AssistantView />
    </Suspense>
  );
}
