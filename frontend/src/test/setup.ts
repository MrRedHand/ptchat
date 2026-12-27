import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { useChatUiStore } from "@/shared/store/chat";

afterEach(() => {
  cleanup();
  useChatUiStore.setState({
    sidebarOpen: false,
    sidebarCollapsed: false,
    draft: "",
    agentState: { type: "idle" },
    abortController: null,
    streamingMessage: null,
  });
});
