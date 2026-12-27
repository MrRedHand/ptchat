export type SourceName = "aima" | "vistos" | "dre";

export type Citation = {
  source: SourceName;
  title: string | null;
  url: string;
  last_crawl_date: string;
};

export type MessageStatus =
  | "complete"
  | "blocked_moderation"
  | "out_of_scope"
  | "insufficient_evidence"
  | "incomplete"
  | "error";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  sources: Citation[];
  createdAt: string;
};
