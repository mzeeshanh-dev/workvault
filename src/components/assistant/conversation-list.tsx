"use client";

import React from "react";
import { MessageSquarePlus, Trash2 } from "lucide-react";
import type { ConversationSummary } from "@/lib/api/types";
import { cn, formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";

export function ConversationList({
  conversations,
  loading,
  activeId,
  onSelect,
  onNew,
  onDelete,
}: {
  conversations: ConversationSummary[];
  loading: boolean;
  activeId?: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (conversation: ConversationSummary) => void;
}) {
  return (
    <aside className="chat-scroll space-y-2 lg:max-h-[calc(100dvh-13rem)] lg:overflow-y-auto lg:pr-1">
      <Button onClick={onNew} className="w-full justify-center" variant="secondary">
        <MessageSquarePlus className="h-3.5 w-3.5" /> New conversation
      </Button>
      {loading ? (
        <Skeleton className="h-40" />
      ) : (
        <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto" aria-label="Conversations">
          {conversations.map((c) => (
            <li key={c.id} className="group flex items-center gap-1">
              <button
                onClick={() => onSelect(c.id)}
                className={cn("min-w-0 flex-1 rounded-md px-2.5 py-2 text-left text-xs transition", c.id === activeId ? "bg-surface-elevated text-foreground" : "text-foreground-muted hover:bg-surface-elevated/60")}
              >
                <span className="block truncate">{c.title}</span>
                <span className="text-[10px] text-foreground-subtle">{formatDate(c.updatedAt)}</span>
              </button>
              <button onClick={() => onDelete(c)} aria-label={`Delete conversation ${c.title}`} className="rounded p-1 text-foreground-subtle opacity-0 transition hover:text-danger group-hover:opacity-100 focus:opacity-100">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
          {conversations.length === 0 && <li className="px-2 text-xs text-foreground-subtle">No conversations yet.</li>}
        </ul>
      )}
    </aside>
  );
}
