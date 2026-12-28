"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, Bot, Mic } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import type { AssistantMode, ChatMessage, ConversationSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { useAsk, useConversation, useConversations, useDeleteConversation } from "@/hooks/use-assistant";
import { useProjectOptions } from "@/hooks/use-project-options";
import { Alert } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, PageHeader } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { useToast } from "@/components/ui/toast";
import { ChatMessageView } from "@/components/assistant/chat-message";
import { ConversationList } from "@/components/assistant/conversation-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatSuggestions, TypingIndicator } from "@/components/chat/chat-parts";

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
      <PageHeader title="Ask AI" description="Short answers about your past work, taken only from your entries, documents and notes, with sources." />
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
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <div className="flex rounded-lg border border-border bg-surface-subtle p-0.5 text-xs" role="radiogroup" aria-label="Mode">
              {(["records", "interview"] as const).map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 transition", mode === m ? "bg-surface-elevated text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground")}
                >
                  {m === "records" ? <Bot className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                  {m === "records" ? "Records" : "Interview recall"}
                </button>
              ))}
            </div>
            <ProjectSelect value={projectId} onChange={setProjectId} allLabel="All projects" className="h-8 w-48 text-xs" aria-label="Search scope" />
            <span className="ml-auto truncate text-[11px] text-foreground-subtle" data-testid="assistant-scope">
              Searching <span className="text-foreground">{scopeName}</span>
            </span>
          </div>

          <div className="relative min-h-0 flex-1">
            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
              }}
              className="chat-scroll h-full space-y-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6"
              data-testid="assistant-messages"
            >
              {conversation.isError && <Alert tone="danger">{errorMessage(conversation.error)}</Alert>}
              {messages.length === 0 && !pendingQuestion && (
                <ChatSuggestions
                  icon={mode === "interview" ? <Mic className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
                  title={mode === "interview" ? "Practise explaining your real work" : "Ask about anything you have recorded"}
                  hint={mode === "interview" ? "Answers you can say out loud, using only what your records support." : "Answers are short and cite the entries, documents and notes they come from."}
                  suggestions={SUGGESTIONS[mode]}
                  onPick={send}
                />
              )}
              {messages.map((m, i) => (
                <ChatMessageView key={i} message={m} />
              ))}
              {pendingQuestion && (
                <>
                  <ChatMessageView message={{ role: "user", content: pendingQuestion, sources: [], createdAt: new Date().toISOString() }} />
                  <TypingIndicator label="Searching your records…" />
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

          <ChatComposer
            value={question}
            onChange={setQuestion}
            onSubmit={send}
            maxLength={2000}
            loading={ask.isPending}
            ariaLabel="Your question"
            placeholder={mode === "interview" ? "An interviewer asked me how I…" : "Ask about your work, e.g. What did I fix in Greenbot last week?"}
          />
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
