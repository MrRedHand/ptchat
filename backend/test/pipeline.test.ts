import { describe, expect, it } from "vitest";
import {
  createChatPipeline,
  filterGenerationHistory,
  insufficientEvidenceMessage,
  outOfScopeMessage,
  trimPrior,
} from "../src/rag/pipeline.js";
import type { ChatTurn } from "../src/rag/openai.js";
import type { ChunkHit } from "../src/types.js";
import { mockOpenAI, mockSearch } from "./helpers.js";

const hit: ChunkHit = {
  source: "dre",
  title: "Lei n.º 23/2007",
  url: "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
  last_crawl_date: "2026-09-11T22:00:00.000Z",
  content: "Prazo de decisão.",
  score: 0.1,
};

const followUp = "Это календарные дни или рабочие?";
const rewritten =
  "prazo procedimental dias úteis ou corridos Código do Procedimento Administrativo";

function runChat(
  openai: ReturnType<typeof mockOpenAI>,
  search: ReturnType<typeof mockSearch>,
  content: string,
  history: ChatTurn[],
) {
  const pipeline = createChatPipeline({ openai, search });
  return pipeline({
    content,
    history,
    send: () => {},
    isAborted: () => false,
  });
}

describe("trimPrior", () => {
  it("keeps the last 4 messages and truncates long content", () => {
    const turns: ChatTurn[] = Array.from({ length: 6 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "x".repeat(600),
    }));
    const trimmed = trimPrior(turns);
    expect(trimmed).toHaveLength(4);
    expect(trimmed[0].content).toHaveLength(500);
    expect(trimmed.every((turn) => turn.content.length === 500)).toBe(true);
  });

  it("returns an empty list when there is no prior", () => {
    expect(trimPrior([])).toEqual([]);
  });
});

describe("filterGenerationHistory", () => {
  it("drops error and blocked turns and caps length", () => {
    const turns: ChatTurn[] = [
      { role: "user", content: "first", status: "complete" },
      { role: "assistant", content: "", status: "error" },
      { role: "user", content: "again", status: "complete" },
      { role: "assistant", content: "blocked", status: "blocked_moderation" },
      { role: "user", content: "latest", status: "complete" },
    ];
    expect(filterGenerationHistory(turns, 8)).toEqual([
      { role: "user", content: "first", status: "complete" },
      { role: "user", content: "again", status: "complete" },
      { role: "user", content: "latest", status: "complete" },
    ]);
  });
});

describe("outOfScopeMessage", () => {
  it("uses the user's language when mapped", () => {
    expect(outOfScopeMessage("ru")).toMatch(/иммиграц/i);
    expect(outOfScopeMessage("pt")).toMatch(/imigração/i);
  });

  it("falls back to English for unknown languages", () => {
    expect(outOfScopeMessage("zh")).toMatch(/immigration/i);
  });
});

describe("createChatPipeline follow-up context", () => {
  it("rewrites a follow-up with prior and searches that query, not the raw turn", async () => {
    const rewrittenCalls: { text: string; prior: ChatTurn[] }[] = [];
    const gateCalls: { text: string; prior: ChatTurn[] }[] = [];
    const openai = mockOpenAI({
      gate: async (text, prior = []) => {
        gateCalls.push({ text, prior });
        return { relevant: true, language: "ru" };
      },
      rewriteSearchQuery: async (opts) => {
        rewrittenCalls.push(opts);
        return rewritten;
      },
    });
    const searched: string[] = [];
    const search = mockSearch([hit]);
    const original = search.search;
    search.search = async (vector, query) => {
      searched.push(query ?? "");
      return original(vector, query);
    };

    const history: ChatTurn[] = [
      { role: "user", content: "я подал документы на продление ВНЖ 10 июля, когда мне ждать ответ?" },
      { role: "assistant", content: "Срок принятия решения составляет 60 дней." },
      { role: "user", content: followUp },
    ];
    const result = await runChat(openai, search, followUp, history);

    expect(result.status).toBe("complete");
    expect(gateCalls[0]?.prior).toEqual(history.slice(0, -1));
    expect(rewrittenCalls).toEqual([{ text: followUp, prior: history.slice(0, -1) }]);
    expect(searched).toEqual([rewritten]);
  });

  it("rewrites even the first turn instead of a raw translation", async () => {
    const rewrittenCalls: unknown[] = [];
    const openai = mockOpenAI({
      gate: async () => ({ relevant: true, language: "ru" }),
      rewriteSearchQuery: async (opts) => {
        rewrittenCalls.push(opts);
        return "nómada digital atividade profissional prestada de forma remota retribuição mínima mensal garantida remunerações mínimas visto residência";
      },
    });
    const content = "я хочу переехать из Сербии в Португалию по B2B контракту с США. Какая минимальная зарплата мне требуется?";
    await runChat(openai, mockSearch([hit]), content, [{ role: "user", content }]);

    expect(rewrittenCalls).toEqual([{ text: content, prior: [] }]);
  });

  it("returns out_of_scope without rewrite or search when gate rejects a follow-up", async () => {
    let rewritten = false;
    let searched = false;
    const openai = mockOpenAI({
      gate: async () => ({ relevant: false, language: "ru" }),
      rewriteSearchQuery: async () => {
        rewritten = true;
        return "no";
      },
    });
    const search = mockSearch([hit]);
    search.search = async () => {
      searched = true;
      return [hit];
    };
    const content = "Какая погода в Лиссабоне?";
    const result = await runChat(openai, search, content, [
      { role: "user", content: "Como renovar autorização de residência?" },
      { role: "assistant", content: "No Portal das Renovações." },
      { role: "user", content },
    ]);

    expect(result.status).toBe("out_of_scope");
    expect(result.content).toMatch(/иммиграц/i);
    expect(rewritten).toBe(false);
    expect(searched).toBe(false);
  });

  it("skips the answer model when retrieval is empty", async () => {
    let streamed = false;
    const openai = mockOpenAI({
      async *streamAnswer() {
        streamed = true;
        yield "should not run";
      },
    });
    const result = await runChat(openai, mockSearch([]), "Como renovar?", [
      { role: "user", content: "Como renovar?" },
    ]);
    expect(result.status).toBe("insufficient_evidence");
    expect(result.content).toBe(insufficientEvidenceMessage("pt"));
    expect(result.sources).toEqual([]);
    expect(streamed).toBe(false);
  });

  it("treats malformed gate JSON as out of scope via fail-closed mock", async () => {
    const openai = mockOpenAI({
      gate: async () => ({ relevant: false, language: "en" }),
    });
    const result = await runChat(openai, mockSearch([hit]), "hello", [
      { role: "user", content: "hello" },
    ]);
    expect(result.status).toBe("out_of_scope");
  });
});
