"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bot, Trash2, Wrench } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { useAdminAssistant } from "@/hooks/use-admin";
import { AnswerText } from "@/components/assistant/answer-text";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatSuggestions, CopyAnswerButton, TypingIndicator } from "@/components/chat/chat-parts";
import { Card } from "@/components/ui/layout";

interface Turn {
  role: "user" | "assistant";
  content: string;
  toolsUsed?: string[];
}

const STORAGE_KEY = "workvault:admin-assistant";

const SUGGESTIONS = [
  "Give me a health summary of the platform this week.",
  "Who signed up in the last 7 days?",
  "Are there any repeated failed logins?",
  "Which users use the most AI tokens, and how many calls fail?",
  "What errors happened today?",
  "Which pages get the most traffic?",
];

/**
 * The Super Admin's AI assistant: answers questions about users, activity, traffic, AI usage and
 * errors using read-only analytics tools (your own Groq keys). The chat lives in this browser tab only.
 */
export function AssistantTab() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const ask = useAdminAssistant();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) setTurns(JSON.parse(saved) as Turn[]);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-30)));
    } catch {
      // ignore
    }
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns, ask.isPending]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || ask.isPending) return;
    const history = turns.slice(-10).map(({ role, content }) => ({ role, content: content.slice(0, 4000) }));
    setTurns((t) => [...t, { role: "user", content: q }]);
    setQuestion("");
    try {
      const res = await ask.mutateAsync({ question: q, history });
      setTurns((t) => [...t, { role: "assistant", content: res.answer, toolsUsed: res.toolsUsed }]);
    } catch (err) {
      setTurns((t) => t.slice(0, -1));
      setQuestion(q);
      throw err;
    }
  };

  return (
    <Card className="flex h-[calc(100dvh-15rem)] min-h-[440px] flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <p className="flex items-center gap-2 text-xs text-foreground-muted">
          <Bot className="h-4 w-4 text-primary" /> Ops assistant — reads platform metadata only, using your Groq keys.
        </p>
        {turns.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setTurns([])}>
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>
      <div ref={scrollRef} className="chat-scroll min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6" data-testid="admin-assistant-messages">
        {turns.length === 0 && (
          <ChatSuggestions
            icon={<Bot className="h-5 w-5" />}
            title="Ask about the platform"
            hint="Short answers about users, sign-ups, activity, traffic, AI usage and errors."
            suggestions={SUGGESTIONS}
            onPick={(s) => send(s).catch(() => undefined)}
          />
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/15 px-4 py-2.5 text-sm sm:max-w-[75%]">{t.content}</div>
            </div>
          ) : (
            <div key={i} className="flex gap-3">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary" aria-hidden>
                <Bot className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 max-w-[46rem] flex-1">
                <AnswerText text={t.content} sources={[]} />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[10px] text-foreground-subtle">
                  <CopyAnswerButton text={t.content} className="-ml-1.5" />
                  {t.toolsUsed && t.toolsUsed.length > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Wrench className="h-3 w-3" /> looked at {Array.from(new Set(t.toolsUsed)).map((n) => n.replace(/_/g, " ")).join(", ")}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        )}
        {ask.isPending && <TypingIndicator label="Checking the platform data…" />}
        {ask.isError && <Alert tone="danger">{errorMessage(ask.error)}</Alert>}
      </div>
      <ChatComposer
        value={question}
        onChange={setQuestion}
        onSubmit={(q) => send(q).catch(() => undefined)}
        maxLength={1000}
        loading={ask.isPending}
        ariaLabel="Ask the ops assistant"
        placeholder="e.g. How many people signed up this month, and how active are they?"
      />
    </Card>
  );
}
