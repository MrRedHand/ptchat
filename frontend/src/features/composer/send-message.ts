import type { QueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "@/entities/message/types";
import { createConversation, postMessage } from "@/shared/api/conversations";
import { readSse } from "@/shared/api/sse";
import { useChatUiStore } from "@/shared/store/chat";

export const SUGGESTED_PROMPTS = [
  "How do I renew a residence permit in Portugal?",
  "Who needs a Schengen visa to enter Portugal?",
  "What does Lei n.º 23/2007 cover?",
  "How do I book an AIMA appointment?",
] as const;

type SendArgs = {
  content: string;
  conversationId: string | undefined;
  queryClient: QueryClient;
  navigateTo: (id: string) => void;
};

type CompletedPayload = {
  result: {
    messageId: string;
    status: ChatMessage["status"];
    content: string;
    sources: ChatMessage["sources"];
  };
};

export async function sendChatMessage({
  content,
  conversationId,
  queryClient,
  navigateTo,
}: SendArgs): Promise<void> {
  const ui = useChatUiStore.getState();
  const trimmed = content.trim();
  if (!trimmed || ui.agentState.type === "thinking" || ui.agentState.type === "streaming") {
    return;
  }

  let id = conversationId;
  if (!id) {
    const created = await createConversation();
    id = created.id;
    navigateTo(id);
    await queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }

  const controller = new AbortController();
  ui.setAbortController(controller);
  ui.setDraft("");
  ui.setPendingUserMessage({
    id: "pending-user",
    role: "user",
    content: trimmed,
    status: "complete",
    sources: [],
    createdAt: new Date().toISOString(),
  });
  ui.setAgentState({ type: "thinking" });
  ui.setStreamingMessage({
    id: "streaming",
    role: "assistant",
    content: "",
    status: "complete",
    sources: [],
    createdAt: new Date().toISOString(),
  });

  try {
    const response = await postMessage(id, trimmed, controller.signal);
    if (!response.ok) {
      const text = await response.text();
      ui.setAgentState({ type: "error", message: text || response.statusText });
      return;
    }

    await readSse(response, (event, data) => {
      if (event === "state") {
        const type = (data as { type?: string }).type;
        if (type === "thinking") {
          useChatUiStore.getState().setAgentState({ type: "thinking" });
        }
        if (type === "streaming") {
          useChatUiStore.getState().setAgentState({ type: "streaming" });
        }
      }
      if (event === "token") {
        const token = (data as { content?: string }).content ?? "";
        useChatUiStore.getState().appendStreamToken(token);
      }
      if (event === "completed") {
        const payload = data as CompletedPayload;
        useChatUiStore.getState().setStreamingMessage({
          id: payload.result.messageId,
          role: "assistant",
          content: payload.result.content,
          status: payload.result.status,
          sources: payload.result.sources,
          createdAt: new Date().toISOString(),
        });
      }
      if (event === "error") {
        const code = (data as { error?: { code?: string; message?: string } }).error?.code;
        const message =
          code === "llm_unavailable"
            ? "The assistant is temporarily unavailable."
            : ((data as { error?: { message?: string } }).error?.message ?? "Something went wrong");
        useChatUiStore.getState().setAgentState({ type: "error", message });
      }
    });

    await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    await queryClient.invalidateQueries({ queryKey: ["conversation", id] });
    const finalState = useChatUiStore.getState().agentState;
    if (finalState.type === "error") {
      useChatUiStore.getState().setAbortController(null);
      return;
    }
    useChatUiStore.getState().resetStream();
  } catch (error) {
    if (isAbortError(error)) {
      const partial = useChatUiStore.getState().streamingMessage;
      if (partial && partial.content) {
        useChatUiStore.getState().setStreamingMessage({
          ...partial,
          status: "incomplete",
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      await queryClient.invalidateQueries({ queryKey: ["conversation", id] });
      useChatUiStore.getState().setAgentState({ type: "idle" });
      useChatUiStore.getState().setAbortController(null);
      return;
    }
    const message = error instanceof Error ? error.message : "Something went wrong";
    useChatUiStore.getState().setAgentState({ type: "error", message });
    useChatUiStore.getState().setAbortController(null);
  }
}

export function stopGeneration(): void {
  useChatUiStore.getState().abortController?.abort();
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}
