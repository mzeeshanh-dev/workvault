import React from "react";
import { Bot, Mic, User } from "lucide-react";
import type { ChatMessage } from "@/lib/api/types";
import { cn, formatDateTime } from "@/lib/utils";
import { AnswerText } from "@/components/assistant/answer-text";
import { SourceList } from "@/components/assistant/source-list";

export function ChatMessageView({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";
  return (
    <div className={cn("flex gap-3", isUser && "flex-row-reverse")} data-testid={isUser ? "user-message" : "assistant-message"}>
      <span className={cn("mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border", isUser ? "border-border bg-surface-elevated" : "border-primary/40 bg-primary/10 text-primary")}>
        {isUser ? <User className="h-3.5 w-3.5" /> : message.mode === "interview" ? <Mic className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </span>
      <div className={cn("min-w-0 max-w-[85%] rounded-lg border px-4 py-3", isUser ? "border-border bg-surface-elevated" : "border-border bg-surface")}>
        {isUser ? <p className="whitespace-pre-wrap text-sm">{message.content}</p> : <AnswerText text={message.content} sources={message.sources} />}
        {!isUser && message.insufficient && (
          <p className="mt-2 text-xs text-warning">This answer is not backed by any of your records. Nothing was invented — the records simply do not cover it.</p>
        )}
        {!isUser && <SourceList sources={message.sources} />}
        <p className="mt-2 text-[10px] text-foreground-subtle">
          {formatDateTime(message.createdAt)}
          {!isUser && message.toolsUsed?.length ? ` · searched: ${Array.from(new Set(message.toolsUsed)).join(", ").replace(/_/g, " ")}` : ""}
        </p>
      </div>
    </div>
  );
}
