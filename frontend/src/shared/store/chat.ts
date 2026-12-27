import { create } from "zustand";
import type { ChatMessage } from "@/entities/message/types";

export type AgentUiState =
  | { type: "idle" }
  | { type: "thinking" }
  | { type: "streaming" }
  | { type: "error"; message: string };

type ChatUiState = {
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  draft: string;
  agentState: AgentUiState;
  abortController: AbortController | null;
  streamingMessage: ChatMessage | null;
  pendingUserMessage: ChatMessage | null;
  setSidebarOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDraft: (draft: string) => void;
  setAgentState: (agentState: AgentUiState) => void;
  setAbortController: (abortController: AbortController | null) => void;
  setStreamingMessage: (streamingMessage: ChatMessage | null) => void;
  setPendingUserMessage: (pendingUserMessage: ChatMessage | null) => void;
  appendStreamToken: (token: string) => void;
  resetStream: () => void;
};

export const useChatUiStore = create<ChatUiState>((set) => ({
  sidebarOpen: false,
  sidebarCollapsed: false,
  draft: "",
  agentState: { type: "idle" },
  abortController: null,
  streamingMessage: null,
  pendingUserMessage: null,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setDraft: (draft) => set({ draft }),
  setAgentState: (agentState) => set({ agentState }),
  setAbortController: (abortController) => set({ abortController }),
  setStreamingMessage: (streamingMessage) => set({ streamingMessage }),
  setPendingUserMessage: (pendingUserMessage) => set({ pendingUserMessage }),
  appendStreamToken: (token) =>
    set((state) => {
      if (!state.streamingMessage) {
        return {
          streamingMessage: {
            id: "streaming",
            role: "assistant",
            content: token,
            status: "complete",
            sources: [],
            createdAt: new Date().toISOString(),
          },
        };
      }
      return {
        streamingMessage: {
          ...state.streamingMessage,
          content: state.streamingMessage.content + token,
        },
      };
    }),
  resetStream: () =>
    set({
      agentState: { type: "idle" },
      abortController: null,
      streamingMessage: null,
      pendingUserMessage: null,
    }),
}));
