import React from "react";
import { Bot, Mic, Wrench } from "lucide-react";
import type { ChatMessage } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { AnswerText } from "@/components/assistant/answer-text";
import { SourceList } from "@/components/assistant/source-list";
import { CopyAnswerButton } from "@/components/chat/chat-parts";

/** Readable names for the assistant's tools, shown as "searched: …". */
function toolLabel(name: string): string {
  return name.replace(/^(search|get)_/, "").replace(/_/g, " ");
}

/** A user question (right-aligned bubble) or an answer (plain text with sources). */
export function ChatMessageView({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end" data-testid="user-message">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary/15 px-4 py-2.5 text-sm text-foreground sm:max-w-[75%]">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  const tools = Array.from(new Set(message.toolsUsed ?? []));
  return (
    <div className="flex gap-3" data-testid="assistant-message">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary" aria-hidden>
        {message.mode === "interview" ? <Mic className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 max-w-[46rem] flex-1">
        <AnswerText text={message.content} sources={message.sources} />
        {message.grounding === "uncited" && (
          <p className="mt-2 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-xs text-warning">This answer cites no saved record. Check it before relying on it.</p>
        )}
        <SourceList sources={message.sources} />
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[10px] text-foreground-subtle">
          <CopyAnswerButton text={message.content} className="-ml-1.5" />
          <span>{formatDateTime(message.createdAt)}</span>
          {message.searched && message.searched.length > 0 && (
            <span data-testid="searched-sources">
              checked {message.searched.map((s) => (s.status === "failed" ? `${s.source} (unavailable)` : s.source)).join(", ")}
            </span>
          )}
          {tools.length > 0 && (
            <span className="inline-flex items-center gap-1" title={tools.join(", ")}>
              <Wrench className="h-3 w-3" /> searched {tools.map(toolLabel).join(", ")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
