import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, createThread, mockOpenAI, mockSearch, parseSse } from "./helpers.js";
import type { ChunkHit } from "../src/types.js";

const hit: ChunkHit = {
  source: "aima",
  title: "Brexit - Viver",
  url: "https://aima.gov.pt/pt/viver/brexit",
  last_crawl_date: "2026-09-11T22:00:00.000Z",
  content: "Informação Brexit.",
  score: 0.1,
};

describe("chat SSE", () => {
  describe("moderation block", () => {
    let app: Awaited<ReturnType<typeof buildApp>>;
    beforeAll(async () => {
      app = await buildApp({
        openai: mockOpenAI({ moderate: async () => true }),
      });
    });
    afterAll(async () => {
      await app.close();
    });

    it("persists a blocked_moderation assistant and completes without tokens", async () => {
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "violence" },
      });
      expect(res.statusCode).toBe(200);
      const events = parseSse(res.body);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: { status: string; sources: unknown[] };
      };
      expect(completed.result.status).toBe("blocked_moderation");
      expect(completed.result.sources).toEqual([]);
      expect(events.some((e) => e.event === "token")).toBe(false);
    });
  });

  describe("out of scope", () => {
    let app: Awaited<ReturnType<typeof buildApp>>;
    beforeAll(async () => {
      app = await buildApp({
        openai: mockOpenAI({
          gate: async () => ({ relevant: false, language: "en" }),
        }),
      });
    });
    afterAll(async () => {
      await app.close();
    });

    it("returns out_of_scope without calling search", async () => {
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "What is the weather in Lisbon?" },
      });
      const events = parseSse(res.body);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: { status: string; content: string };
      };
      expect(completed.result.status).toBe("out_of_scope");
      expect(completed.result.content).toMatch(/immigration/i);
    });
  });

  describe("out of scope in Russian", () => {
    let app: Awaited<ReturnType<typeof buildApp>>;
    beforeAll(async () => {
      app = await buildApp({
        openai: mockOpenAI({
          gate: async () => ({ relevant: false, language: "ru" }),
        }),
      });
    });
    afterAll(async () => {
      await app.close();
    });

    it("refuses in Russian", async () => {
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Какая погода в Лиссабоне?" },
      });
      const events = parseSse(res.body);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: { status: string; content: string };
      };
      expect(completed.result.status).toBe("out_of_scope");
      expect(completed.result.content).toMatch(/иммиграц/i);
    });
  });

  describe("happy path", () => {
    let app: Awaited<ReturnType<typeof buildApp>>;
    beforeAll(async () => {
      app = await buildApp({
        openai: mockOpenAI(),
        search: mockSearch([hit]),
      });
    });
    afterAll(async () => {
      await app.close();
    });

    it("streams tokens and returns sources in completed", async () => {
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Como renovar autorização de residência?" },
      });
      expect(res.statusCode).toBe(200);
      const events = parseSse(res.body);
      expect(events.some((e) => e.event === "state" && (e.data as { type: string }).type === "thinking")).toBe(
        true,
      );
      expect(events.some((e) => e.event === "token")).toBe(true);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: {
          status: string;
          content: string;
          sources: { url: string; last_crawl_date: string }[];
          requestId?: string;
        };
      };
      expect(completed.result.status).toBe("complete");
      expect(completed.result.content).toContain("teste");
      expect(completed.result.sources).toEqual([
        {
          source: "aima",
          title: hit.title,
          url: hit.url,
          last_crawl_date: hit.last_crawl_date,
        },
      ]);
      expect(typeof completed.result.requestId).toBe("string");

      const thread = await app.inject({
        method: "GET",
        url: `/v1/conversations/${id}`,
        cookies,
      });
      const body = thread.json<{
        title: string;
        messages: { role: string; status: string }[];
      }>();
      expect(body.title).toBe("Como renovar autorização de residência?");
      expect(body.messages).toHaveLength(2);
      expect(body.messages[1].status).toBe("complete");
    });
  });

  describe("follow-up uses prior for gate", () => {
    it("does not mark a calendar-days follow-up as out_of_scope when prior exists", async () => {
      const gateCalls: { text: string; priorLength: number }[] = [];
      const app = await buildApp({
        openai: mockOpenAI({
          gate: async (text, prior = []) => {
            gateCalls.push({ text, priorLength: prior.length });
            if (/календарн/i.test(text) && prior.length === 0) {
              return { relevant: false, language: "ru" };
            }
            if (/календарн/i.test(text)) {
              return { relevant: true, language: "ru" };
            }
            return { relevant: true, language: "pt" };
          },
          rewriteSearchQuery: async () =>
            "O prazo de 60 dias para decisão da renovação da autorização de residência conta em dias corridos ou dias úteis?",
        }),
        search: mockSearch([hit]),
      });

      const { id, cookies } = await createThread(app);
      const first = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Como renovar autorização de residência?" },
      });
      expect(first.statusCode).toBe(200);

      const second = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Это календарные дни или рабочие?" },
      });
      const events = parseSse(second.body);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: { status: string };
      };
      expect(completed.result.status).toBe("complete");
      expect(gateCalls.at(-1)).toEqual({
        text: "Это календарные дни или рабочие?",
        priorLength: 2,
      });

      await app.close();
    });
  });

  describe("empty retrieval", () => {
    it("completes with insufficient_evidence and does not stream tokens", async () => {
      let streamed = false;
      const app = await buildApp({
        openai: mockOpenAI({
          async *streamAnswer() {
            streamed = true;
            yield "no";
          },
        }),
        search: mockSearch([]),
      });
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Como renovar autorização de residência?" },
      });
      const events = parseSse(res.body);
      const completed = events.find((e) => e.event === "completed")?.data as {
        result: { status: string; sources: unknown[] };
      };
      expect(completed.result.status).toBe("insufficient_evidence");
      expect(completed.result.sources).toEqual([]);
      expect(events.some((e) => e.event === "token")).toBe(false);
      expect(streamed).toBe(false);
      await app.close();
    });
  });

  describe("openai failure", () => {
    it("returns a stable llm_unavailable code without upstream text", async () => {
      const app = await buildApp({
        openai: mockOpenAI({
          moderate: async () => {
            throw new Error("OpenAI exploded: sk-secret");
          },
        }),
      });
      const { id, cookies } = await createThread(app);
      const res = await app.inject({
        method: "POST",
        url: `/v1/conversations/${id}/messages`,
        cookies,
        payload: { content: "Como renovar autorização de residência?" },
      });
      const events = parseSse(res.body);
      const error = events.find((e) => e.event === "error")?.data as {
        error: { code: string; message: string };
      };
      expect(error.error.code).toBe("llm_unavailable");
      expect(error.error.message).toBe("llm_unavailable");
      expect(res.body).not.toContain("sk-secret");
      await app.close();
    });
  });
});
