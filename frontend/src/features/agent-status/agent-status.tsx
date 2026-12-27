import type { AgentUiState } from "@/shared/store/chat";
import styles from "./agent-status.module.scss";

export function AgentStatus({ state }: { state: AgentUiState }) {
  if (state.type !== "thinking") {
    return null;
  }
  return (
    <div className={styles.row} role="status">
      <span className={styles.pulse} />
      Thinking…
    </div>
  );
}
