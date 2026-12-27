import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { sendChatMessage, stopGeneration } from "./send-message";
import { useChatUiStore } from "@/shared/store/chat";
import { Button } from "@/shared/ui/button";
import field from "@/shared/ui/field.module.scss";
import styles from "./composer.module.scss";

type Props = {
  onNavigate: (id: string) => void;
};

export function Composer({ onNavigate }: Props) {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const draft = useChatUiStore((s) => s.draft);
  const setDraft = useChatUiStore((s) => s.setDraft);
  const agentState = useChatUiStore((s) => s.agentState);
  const inFlight = agentState.type === "thinking" || agentState.type === "streaming";
  const disabled = !inFlight && !draft.trim();

  async function onSubmit() {
    if (inFlight) {
      return;
    }
    await sendChatMessage({
      content: draft,
      conversationId: id,
      queryClient,
      navigateTo: onNavigate,
    });
  }

  return (
    <form
      className={styles.wrap}
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <div className={styles.box}>
        <textarea
          className={field.textarea}
          rows={1}
          placeholder="Ask about immigration, visas, or Portuguese law"
          value={draft}
          disabled={inFlight}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void onSubmit();
            }
          }}
        />
        {inFlight ? (
          <Button variant="danger" aria-label="Stop generating" onClick={stopGeneration}>
            ■
          </Button>
        ) : (
          <Button type="submit" variant="danger" disabled={disabled} aria-label="Send message">
            ↑
          </Button>
        )}
      </div>
      <p className={styles.hint}>Answers cite official AIMA, visa, and Diário da República pages.</p>
    </form>
  );
}
