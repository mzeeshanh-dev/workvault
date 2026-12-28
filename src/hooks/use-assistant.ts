"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { AssistantMode, ChatMessage, ConversationDetail, ConversationSummary } from "@/lib/api/types";

export interface AskInput {
  conversationId?: string;
  question: string;
  projectIds: string[];
  mode: AssistantMode;
}

export function useConversations() {
  return useQuery({ queryKey: queryKeys.assistant.conversations, queryFn: () => api<ConversationSummary[]>("/api/v1/assistant/conversations") });
}

export function useConversation(id?: string) {
  return useQuery({
    queryKey: queryKeys.assistant.conversation(id ?? ""),
    queryFn: () => api<ConversationDetail>(`/api/v1/assistant/conversations/${id}`),
    enabled: !!id,
  });
}

export function useAsk() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AskInput) => api<{ conversationId: string; title: string; message: ChatMessage }>("/api/v1/assistant/ask", { method: "POST", body: input }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assistant.conversations });
      queryClient.invalidateQueries({ queryKey: queryKeys.assistant.conversation(res.conversationId) });
    },
  });
}

export function useDeleteConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/v1/assistant/conversations/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.assistant.all }),
  });
}
