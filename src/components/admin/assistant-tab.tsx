"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bot, Send, Trash2, Wrench } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { useAdminAssistant } from "@/hooks/use-admin";
import { AnswerText } from "@/components/assistant/answer-text";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Alert, Spinner } from "@/components/ui/feedback";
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
      <div ref={scrollRef} className="chat-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4" data-testid="admin-assistant-messages">
        {turns.length === 0 && (
          <div className="space-y-3 py-8 text-center">
            <Bot className="mx-auto h-8 w-8 text-foreground-subtle" />
            <p className="text-sm text-foreground-muted">Ask about users, sign-ups, activity, traffic, AI usage or errors.</p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s).catch(() => undefined)} className="rounded-full border border-border px-3 py-1 text-xs text-foreground-muted hover:border-border-light hover:text-foreground">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "flex justify-end" : "flex gap-2"}>
            {t.role === "user" ? (
              <div className="max-w-[80%] rounded-lg bg-primary/15 px-3 py-2 text-sm">{t.content}</div>
            ) : (
              <div className="max-w-[90%] space-y-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm">
                <AnswerText text={t.content} sources={[]} />
                {t.toolsUsed && t.toolsUsed.length > 0 && (
                  <p className="flex items-center gap-1 text-[11px] text-foreground-subtle">
                    <Wrench className="h-3 w-3" /> Looked at: {Array.from(new Set(t.toolsUsed)).map((n) => n.replace(/_/g, " ")).join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
        ))}
        {ask.isPending && (
          <p className="flex items-center gap-2 text-xs text-foreground-muted">
            <Spinner className="h-3.5 w-3.5" /> Checking the platform data…
          </p>
        )}
        {ask.isError && <Alert tone="danger">{errorMessage(ask.error)}</Alert>}
      </div>
      <form
        className="flex items-end gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(question).catch(() => undefined);
        }}
      >
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value.slice(0, 1000))}
          rows={2}
          placeholder="e.g. How many people signed up this month, and how active are they?"
          aria-label="Ask the ops assistant"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(question).catch(() => undefined);
            }
          }}
        />
        <Button type="submit" variant="primary" size="md" loading={ask.isPending} disabled={!question.trim()} aria-label="Send">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </Card>
  );
}
