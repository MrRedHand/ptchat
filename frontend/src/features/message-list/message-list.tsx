import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import { AgentStatus } from "@/features/agent-status/agent-status";
import { SUGGESTED_PROMPTS } from "@/features/composer/send-message";
import { getConversation } from "@/shared/api/conversations";
import { useChatUiStore } from "@/shared/store/chat";
import { Button } from "@/shared/ui/button";
import { MessageBubble } from "./message-bubble";
import styles from "./message-list.module.scss";

type Props = {
  onPrompt: (text: string) => void;
};

export function MessageList({ onPrompt }: Props) {
  const { id } = useParams();
  const bottom = useRef<HTMLDivElement>(null);
  const agentState = useChatUiStore((s) => s.agentState);
  const streamingMessage = useChatUiStore((s) => s.streamingMessage);
  const pendingUserMessage = useChatUiStore((s) => s.pendingUserMessage);
  const thread = useQuery({
    queryKey: ["conversation", id],
    queryFn: () => getConversation(id!),
    enabled: Boolean(id),
  });

  const messages = thread.data?.messages ?? [];
  const showPendingUser =
    pendingUserMessage &&
    !messages.some((item) => item.role === "user" && item.content === pendingUserMessage.content);
  const showStream =
    streamingMessage &&
    (agentState.type === "thinking" ||
      agentState.type === "streaming" ||
      streamingMessage.status === "incomplete") &&
    !messages.some((item) => item.id === streamingMessage.id);

  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: "end" });
  }, [messages, streamingMessage, pendingUserMessage, agentState]);

  if (!id && messages.length === 0 && !streamingMessage && !pendingUserMessage) {
    return (
      <div className={styles.empty}>
        <h1>ptchat</h1>
        <p>Official answers about living in Portugal, visas, and the law.</p>
        <div className={styles.prompts}>
          {SUGGESTED_PROMPTS.map((prompt) => (
            <Button
              key={prompt}
              variant="ghost"
              className={styles.prompt}
              onClick={() => onPrompt(prompt)}
            >
              {prompt}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.list}>
      {messages.map((message) => (
        <MessageBubble key={message.id} message={message} />
      ))}
      {showPendingUser && pendingUserMessage ? <MessageBubble message={pendingUserMessage} /> : null}
      {showStream && streamingMessage.content ? (
        <MessageBubble message={streamingMessage} />
      ) : null}
      <div className={styles.status}>
        <AgentStatus state={agentState} />
      </div>
      {agentState.type === "error" ? <p className={styles.error}>{agentState.message}</p> : null}
      <div ref={bottom} />
    </div>
  );
}
