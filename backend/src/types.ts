export type SourceName = "aima" | "vistos" | "dre";

export type Citation = {
  source: SourceName;
  title: string | null;
  url: string;
  last_crawl_date: string;
};

export type ChunkHit = Citation & {
  content: string;
  score: number;
};

export type MessageStatus =
  | "complete"
  | "blocked_moderation"
  | "out_of_scope"
  | "insufficient_evidence"
  | "incomplete"
  | "error";
