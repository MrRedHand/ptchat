import type { Citation, MessageStatus } from "../types.js";
import type { ChatTurn, OpenAIPort } from "./openai.js";
import { uniqueCitations, type SearchPort } from "./retrieve.js";

const PRIOR_MAX_CHARS = 500;

export type RagLogEvent = {
  requestId?: string;
  conversationId?: string;
  visitorId?: string;
  stage: string;
  ms: number;
  model?: string;
  hitCount?: number;
  scores?: number[];
  searchQuery?: string;
};

export type RagLogger = (event: RagLogEvent) => void;

export function trimPrior(turns: ChatTurn[], maxMessages = 4): ChatTurn[] {
  return turns.slice(-maxMessages).map((turn) => ({
    role: turn.role,
    content:
      turn.content.length <= PRIOR_MAX_CHARS ? turn.content : turn.content.slice(0, PRIOR_MAX_CHARS),
  }));
}

export function filterGenerationHistory(turns: ChatTurn[], maxMessages: number): ChatTurn[] {
  const kept = turns.filter((turn, index) => {
    if (!turn.content.trim()) {
      return false;
    }
    const isLatestUser = index === turns.length - 1 && turn.role === "user";
    if (isLatestUser) {
      return true;
    }
    return !turn.status || turn.status === "complete";
  });
  return kept.slice(-maxMessages);
}

const BLOCKED_TEXT =
  "Your message was blocked by the safety filter. / A sua mensagem foi bloqueada pelo filtro de segurança.";

const OUT_OF_SCOPE: Record<string, string> = {
  pt: "Só posso responder a perguntas sobre imigração, vistos e legislação oficial de Portugal (AIMA, vistos MNE, Diário da República).",
  en: "I can only answer questions about Portuguese immigration, visas, and official law (AIMA, MNE visas, Diário da República).",
  ru: "Я могу отвечать только на вопросы об иммиграции в Португалию, визах и официальном законодательстве (AIMA, визы MNE, Diário da República).",
  uk: "Я можу відповідати лише на питання про імміграцію до Португалії, візи та офіційне законодавство (AIMA, візи MNE, Diário da República).",
};

const INSUFFICIENT: Record<string, string> = {
  pt: "Não tenho essa informação na base de conhecimento com fontes suficientemente próximas da pergunta.",
  en: "I do not have that in the knowledge base with sources close enough to the question.",
  ru: "В базе знаний нет достаточно близких источников, чтобы ответить на этот вопрос.",
  uk: "У базі знань немає достатньо близьких джерел, щоб відповісти на це питання.",
};

function localized(table: Record<string, string>, language: string): string {
  const code = language.slice(0, 2).toLowerCase();
  return table[code] ?? table.en;
}

export function outOfScopeMessage(language: string): string {
  return localized(OUT_OF_SCOPE, language);
}

export function insufficientEvidenceMessage(language: string): string {
  return localized(INSUFFICIENT, language);
}

export type SseSend = (event: string, data: unknown) => void;

export type ChatPipeline = ReturnType<typeof createChatPipeline>;

async function timed<T>(stage: string, log: RagLogger | undefined, extra: Partial<RagLogEvent>, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    log?.({ stage, ms: Date.now() - started, ...extra });
    return result;
  } catch (error) {
    log?.({ stage, ms: Date.now() - started, ...extra });
    throw error;
  }
}

export function createChatPipeline(opts: {
  openai: OpenAIPort;
  search: SearchPort;
  priorMaxMessages?: number;
  historyMaxMessages?: number;
}) {
  const { openai, search } = opts;
  const priorMaxMessages = opts.priorMaxMessages ?? 4;
  const historyMaxMessages = opts.historyMaxMessages ?? 8;

  return async function runChat(opts: {
    content: string;
    history: ChatTurn[];
    send: SseSend;
    isAborted: () => boolean;
    requestId?: string;
    conversationId?: string;
    visitorId?: string;
    log?: RagLogger;
  }): Promise<{
    content: string;
    status: MessageStatus;
    sources: Citation[];
  }> {
    const { content, history, send, isAborted, log } = opts;
    const meta = {
      requestId: opts.requestId,
      conversationId: opts.conversationId,
      visitorId: opts.visitorId,
    };
    send("state", { type: "thinking" });

    const prior = trimPrior(history.slice(0, -1), priorMaxMessages);
    const [flagged, gate] = await Promise.all([
      timed("moderate", log, meta, () => openai.moderate(content)),
      timed("gate", log, meta, () => openai.gate(content, prior)),
    ]);
    if (isAborted()) {
      return { content: "", status: "incomplete", sources: [] };
    }
    if (flagged) {
      return { content: BLOCKED_TEXT, status: "blocked_moderation", sources: [] };
    }
    if (!gate.relevant) {
      return { content: outOfScopeMessage(gate.language), status: "out_of_scope", sources: [] };
    }

    const searchQuery = await timed("rewrite", log, meta, () =>
      openai.rewriteSearchQuery({ text: content, prior }),
    );
    if (isAborted()) {
      return { content: "", status: "incomplete", sources: [] };
    }

    const vector = await timed("embed", log, meta, () => openai.embed(searchQuery));
    const hits = await timed("search", log, meta, () => search.search(vector, searchQuery));
    log?.({
      ...meta,
      stage: "retrieval",
      ms: 0,
      hitCount: hits.length,
      scores: hits.map((hit) => hit.score),
      searchQuery: searchQuery.slice(0, 200),
    });
    const sources = uniqueCitations(hits);
    if (isAborted()) {
      return { content: "", status: "incomplete", sources };
    }
    if (!hits.length) {
      return {
        content: insufficientEvidenceMessage(gate.language),
        status: "insufficient_evidence",
        sources: [],
      };
    }

    send("state", { type: "streaming" });
    const generationHistory = filterGenerationHistory(history, historyMaxMessages);
    let answer = "";
    const streamStarted = Date.now();
    try {
      for await (const token of openai.streamAnswer({
        language: gate.language,
        history: generationHistory,
        chunks: hits,
      })) {
        if (isAborted()) {
          return { content: answer, status: "incomplete", sources };
        }
        answer += token;
        send("token", { content: token });
      }
    } catch (error) {
      log?.({ ...meta, stage: "stream", ms: Date.now() - streamStarted });
      if (answer) {
        return { content: answer, status: "incomplete", sources };
      }
      throw error;
    }
    log?.({ ...meta, stage: "stream", ms: Date.now() - streamStarted });

    return { content: answer, status: "complete", sources };
  };
}
