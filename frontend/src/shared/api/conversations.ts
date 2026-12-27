import type { ConversationSummary, ConversationThread } from "@/entities/conversation/types";
import { api } from "./client";

export function listConversations() {
  return api<{ conversations: ConversationSummary[] }>("/v1/conversations");
}

export function createConversation() {
  return api<ConversationSummary>("/v1/conversations", { method: "POST" });
}

export function getConversation(id: string) {
  return api<ConversationThread>(`/v1/conversations/${id}`);
}

export function postMessage(id: string, content: string, signal: AbortSignal) {
  return fetch(`/v1/conversations/${id}/messages`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
    signal,
  });
}
