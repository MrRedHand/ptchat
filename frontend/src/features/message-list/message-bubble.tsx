import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import type { ChatMessage } from "@/entities/message/types";
import { CitationCards } from "@/features/citations/citation-cards";
import styles from "./message-bubble.module.scss";

const STATUS_LABEL: Record<string, string> = {
  blocked_moderation: "Blocked by the safety filter",
  out_of_scope: "Off-topic for this assistant",
  insufficient_evidence: "Not found in the knowledge base",
  incomplete: "Stopped",
  error: "Could not generate an answer",
};

export function MessageBubble({ message }: { message: ChatMessage }) {
  const extra = message.status !== "complete" ? STATUS_LABEL[message.status] : null;
  return (
    <article className={`${styles.row} ${styles[message.role]}`}>
      <div className={`${styles.bubble} ${styles[message.status] ?? ""}`}>
        {message.role === "assistant" ? (
          <div className={styles.markdown}>
            <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
              {message.content}
            </Markdown>
          </div>
        ) : (
          <p className={styles.userText}>{message.content}</p>
        )}
        {extra ? <p className={styles.status}>{extra}</p> : null}
        {message.role === "assistant" ? <CitationCards sources={message.sources} /> : null}
      </div>
    </article>
  );
}
