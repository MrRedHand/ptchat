import { loadConfig, type Config } from "../src/config.js";
import { createApp } from "../src/app.js";
import type { OpenAIPort } from "../src/rag/openai.js";
import type { SearchPort } from "../src/rag/retrieve.js";
import type { ChunkHit } from "../src/types.js";

export function testConfig(): Config {
  process.env.DATABASE_URL ||= "postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat";
  process.env.COOKIE_SECRET ||= "test-cookie-secret-at-least-32-chars";
  process.env.FRONTEND_ORIGIN ||= "http://localhost:5173";
  process.env.NODE_ENV = "test";
  return loadConfig();
}

export function mockOpenAI(overrides: Partial<OpenAIPort> = {}): OpenAIPort {
  return {
    moderate: async () => false,
    gate: async () => ({ relevant: true, language: "pt" }),
    rewriteSearchQuery: async ({ text }) => text,
    embed: async () => Array.from({ length: 1536 }, () => 0),
    async *streamAnswer() {
      yield "Resposta ";
      yield "de teste.";
    },
    ...overrides,
  };
}

export function mockSearch(hits: ChunkHit[] = []): SearchPort {
  return {
    search: async () => hits,
  };
}

export async function buildApp(opts: { openai?: OpenAIPort; search?: SearchPort } = {}) {
  const config = testConfig();
  return createApp({
    config,
    openai: opts.openai ?? mockOpenAI(),
    search: opts.search ?? mockSearch(),
  });
}

export function parseSse(payload: string): { event: string; data: unknown }[] {
  const events: { event: string; data: unknown }[] = [];
  for (const block of payload.split("\n\n")) {
    const event = block.match(/^event: (.+)$/m)?.[1];
    const line = block.match(/^data: (.+)$/m)?.[1];
    if (event && line) {
      events.push({ event, data: JSON.parse(line) });
    }
  }
  return events;
}

export function visitorCookies(
  response: { cookies: Array<{ name: string; value: string }> },
): Record<string, string> {
  const cookie = response.cookies.find((item) => item.name === "ptchat_vid");
  if (!cookie) {
    throw new Error("ptchat_vid cookie missing");
  }
  return { ptchat_vid: cookie.value };
}

export async function createThread(app: Awaited<ReturnType<typeof buildApp>>) {
  const created = await app.inject({ method: "POST", url: "/v1/conversations" });
  if (created.statusCode !== 201) {
    throw new Error(`create conversation failed: ${created.body}`);
  }
  return {
    id: created.json<{ id: string }>().id,
    cookies: visitorCookies(created),
  };
}
