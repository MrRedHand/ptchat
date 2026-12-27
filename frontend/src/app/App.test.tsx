import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("anonymous chat", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the chat hero on /", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/v1/conversations")) {
          return json({ conversations: [] });
        }
        return json({ error: "not mocked" }, 500);
      }),
    );
    render(<App />);
    expect(await screen.findByRole("heading", { name: "ptchat" })).toBeInTheDocument();
    expect(
      screen.getByText("Official answers about living in Portugal, visas, and the law."),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Ask about immigration, visas, or Portuguese law"),
    ).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
  });
});

describe("stop aborts the in-flight request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("aborts the SSE fetch when Stop is pressed", async () => {
    window.history.pushState({}, "", "/");
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/v1/conversations") && init?.method === "POST") {
          return json({
            id: "22222222-2222-4222-8222-222222222222",
            title: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
        if (url.endsWith("/v1/conversations")) {
          return json({ conversations: [] });
        }
        if (url.includes("/messages")) {
          if (init?.signal) {
            signals.push(init.signal);
          }
          return new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
            });
          });
        }
        if (url.includes("/v1/conversations/")) {
          return json({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Hello",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            messages: [],
          });
        }
        return json({ error: "not mocked" }, 500);
      }),
    );

    const ui = userEvent.setup();
    render(<App />);
    const box = await screen.findByPlaceholderText("Ask about immigration, visas, or Portuguese law");
    await ui.type(box, "Hello");
    await ui.click(screen.getByRole("button", { name: "Send message" }));
    const stop = await screen.findByRole("button", { name: "Stop generating" });
    await ui.click(stop);
    await waitFor(() => {
      expect(signals[0]?.aborted).toBe(true);
    });
  });
});
