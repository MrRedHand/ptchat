import type { ChatMessage } from "../message/types";

export type ConversationSummary = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ConversationThread = ConversationSummary & {
  messages: ChatMessage[];
};
