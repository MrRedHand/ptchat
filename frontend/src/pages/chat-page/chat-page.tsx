import { Drawer } from "@base-ui/react/drawer";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { Composer } from "@/features/composer/composer";
import { sendChatMessage } from "@/features/composer/send-message";
import { MessageList } from "@/features/message-list/message-list";
import { Sidebar } from "@/features/sidebar/sidebar";
import { useChatUiStore } from "@/shared/store/chat";
import { Button } from "@/shared/ui/button";
import styles from "./chat-page.module.scss";

export function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sidebarOpen = useChatUiStore((s) => s.sidebarOpen);
  const setSidebarOpen = useChatUiStore((s) => s.setSidebarOpen);
  const collapsed = useChatUiStore((s) => s.sidebarCollapsed);
  const setCollapsed = useChatUiStore((s) => s.setSidebarCollapsed);

  function goToThread(conversationId: string) {
    navigate(`/c/${conversationId}`, { replace: !id });
  }

  return (
    <div className={styles.shell}>
      <aside className={`${styles.desktopSidebar} ${collapsed ? styles.collapsed : ""}`}>
        {!collapsed ? <Sidebar /> : null}
      </aside>

      <Drawer.Root open={sidebarOpen} onOpenChange={(open) => setSidebarOpen(open)}>
        <Drawer.Portal>
          <Drawer.Backdrop className={styles.backdrop} />
          <Drawer.Viewport className={styles.viewport}>
            <Drawer.Popup className={styles.popup}>
              <Drawer.Content className={styles.drawerContent}>
                <Sidebar />
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>

      <section className={styles.main}>
        <header className={styles.header}>
          <Button
            variant="icon"
            className={styles.menu}
            aria-label="Open conversations"
            onClick={() => setSidebarOpen(true)}
          >
            ☰
          </Button>
          <Button
            variant="icon"
            className={styles.collapse}
            aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? "»" : "«"}
          </Button>
          <span className={styles.title}>ptchat</span>
        </header>

        <MessageList
          onPrompt={(text) => {
            void sendChatMessage({
              content: text,
              conversationId: id,
              queryClient,
              navigateTo: goToThread,
            });
          }}
        />
        <Composer onNavigate={goToThread} />
      </section>
    </div>
  );
}
