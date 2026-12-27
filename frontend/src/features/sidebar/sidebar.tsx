import { useQuery } from "@tanstack/react-query";
import { NavLink, useNavigate } from "react-router-dom";
import { listConversations } from "@/shared/api/conversations";
import { useChatUiStore } from "@/shared/store/chat";
import { Button } from "@/shared/ui/button";
import styles from "./sidebar.module.scss";

export function Sidebar() {
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ["conversations"],
    queryFn: listConversations,
  });

  return (
    <div className={styles.root}>
      <div className={styles.top}>
        <span className={styles.brand}>ptchat</span>
        <Button
          variant="dark"
          onClick={() => {
            useChatUiStore.getState().resetStream();
            useChatUiStore.getState().setDraft("");
            useChatUiStore.getState().setSidebarOpen(false);
            navigate("/");
          }}
        >
          New chat
        </Button>
      </div>
      <nav className={styles.nav} aria-label="Conversations">
        {(list.data?.conversations ?? []).map((item) => (
          <NavLink
            key={item.id}
            to={`/c/${item.id}`}
            className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ""}`}
            onClick={() => useChatUiStore.getState().setSidebarOpen(false)}
          >
            {item.title || "New chat"}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
