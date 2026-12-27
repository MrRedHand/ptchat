import { randomUUID } from "node:crypto";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { registerChatRoutes } from "./chat/routes.js";
import { loadConfig, type Config } from "./config.js";
import { registerConversationRoutes } from "./conversations/routes.js";
import { createConversationService } from "./conversations/service.js";
import { closePools, createAppPool, createVectorPool, type AppPools } from "./db/pool.js";
import { HttpError } from "./http-error.js";
import { registerVisitorPlugin } from "./plugins/visitor.js";
import { createOpenAIPort, type OpenAIPort } from "./rag/openai.js";
import { createChatPipeline } from "./rag/pipeline.js";
import { createSearchPort, type SearchPort } from "./rag/retrieve.js";

export type CreateAppOptions = {
  config?: Config;
  openai?: OpenAIPort;
  search?: SearchPort;
  pools?: AppPools;
};

export async function createApp(options: CreateAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const app = Fastify({
    logger: config.nodeEnv !== "test",
    trustProxy: config.trustProxy,
    requestIdHeader: "x-request-id",
    genReqId: (request) => {
      const header = request.headers["x-request-id"];
      if (typeof header === "string" && header.trim()) {
        return header.trim();
      }
      return randomUUID();
    },
  });
  const pools = options.pools ?? {
    app: createAppPool(config.databaseUrl, config.dbStatementTimeoutMs),
    vector: createVectorPool(config.vectorDatabaseUrl, config.dbStatementTimeoutMs),
  };

  await app.register(cors, {
    origin: config.frontendOrigin,
    credentials: true,
  });
  await app.register(cookie, { secret: config.cookieSecret });

  if (config.nodeEnv !== "test") {
    await app.register(rateLimit, {
      max: 60,
      timeWindow: "1 minute",
    });
  }

  const openai = options.openai ?? createOpenAIPort(config);
  const search =
    options.search ??
    (pools.vector
      ? createSearchPort(pools.vector, {
          topK: config.topK,
          similarityThreshold: config.similarityThreshold,
          embeddingModel: config.embeddingModel,
        })
      : undefined);
  if (!search) {
    throw new Error("VECTOR_DATABASE_URL is required");
  }

  const conversations = createConversationService(pools.app);
  const runChat = createChatPipeline({
    openai,
    search,
    priorMaxMessages: config.priorMaxMessages,
    historyMaxMessages: config.historyMaxMessages,
  });

  registerVisitorPlugin(app, { config, pool: pools.app });
  registerConversationRoutes(app, conversations);
  registerChatRoutes(app, { conversations, runChat });

  app.get("/health", async (_request, reply) => {
    try {
      await pools.app.query("SELECT 1");
      if (pools.vector) {
        await pools.vector.query("SELECT 1");
      } else if (config.nodeEnv !== "test") {
        return reply.code(503).send({ ok: false });
      }
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      const message = error instanceof Error ? error.message : "Bad Request";
      return reply.code(status).send({ error: message });
    }
    request.log.error(error);
    return reply.code(500).send({ error: "Internal Server Error" });
  });

  app.addHook("onClose", async () => {
    if (!options.pools) {
      await closePools(pools);
    }
  });

  return app;
}
