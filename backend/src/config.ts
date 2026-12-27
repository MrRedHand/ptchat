import { config as loadDotenv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(here, "../../.env") });
loadDotenv({ path: resolve(here, "../.env") });

export type Config = {
  port: number;
  host: string;
  nodeEnv: string;
  databaseUrl: string;
  vectorDatabaseUrl: string;
  openaiApiKey: string;
  cookieSecret: string;
  frontendOrigin: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  llmModel: string;
  rewriteModel: string;
  embeddingModel: string;
  topK: number;
  similarityThreshold: number;
  openaiTimeoutMs: number;
  openaiRetries: number;
  priorMaxMessages: number;
  historyMaxMessages: number;
  dbStatementTimeoutMs: number;
};

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

function optionalString(env: NodeJS.ProcessEnv, name: string, fallback: string): string {
  return env[name]?.trim() || fallback;
}

function optionalNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

function optionalBool(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) {
    return fallback;
  }
  if (raw === "1" || raw === "true" || raw === "yes") {
    return true;
  }
  if (raw === "0" || raw === "false" || raw === "no") {
    return false;
  }
  throw new Error(`Invalid ${name}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const isTest = nodeEnv === "test";
  const cookieSecret =
    env.COOKIE_SECRET?.trim() || env.REFRESH_COOKIE_SECRET?.trim() || "";
  if (!cookieSecret) {
    throw new Error("Missing COOKIE_SECRET");
  }
  return {
    port: Number(env.PORT || 3002),
    host: env.HOST?.trim() || "127.0.0.1",
    nodeEnv,
    databaseUrl: required(env, "DATABASE_URL"),
    vectorDatabaseUrl: isTest
      ? env.VECTOR_DATABASE_URL?.trim() || ""
      : required(env, "VECTOR_DATABASE_URL"),
    openaiApiKey: isTest ? env.OPENAI_API_KEY?.trim() || "" : required(env, "OPENAI_API_KEY"),
    cookieSecret,
    frontendOrigin: optionalString(env, "FRONTEND_ORIGIN", "http://localhost:5173"),
    cookieSecure: nodeEnv === "production",
    trustProxy: optionalBool(env, "TRUST_PROXY", false),
    llmModel: optionalString(env, "LLM_MODEL", "gpt-4o"),
    rewriteModel: optionalString(env, "REWRITE_MODEL", "gpt-4o-mini"),
    embeddingModel: optionalString(env, "EMBEDDING_MODEL", "text-embedding-3-small"),
    topK: optionalNumber(env, "TOP_K", 4),
    similarityThreshold: optionalNumber(env, "SIMILARITY_THRESHOLD", 0.75),
    openaiTimeoutMs: optionalNumber(env, "OPENAI_TIMEOUT_MS", 30_000),
    openaiRetries: optionalNumber(env, "OPENAI_RETRIES", 2),
    priorMaxMessages: optionalNumber(env, "PRIOR_MAX_MESSAGES", 4),
    historyMaxMessages: optionalNumber(env, "HISTORY_MAX_MESSAGES", 8),
    dbStatementTimeoutMs: optionalNumber(env, "DB_STATEMENT_TIMEOUT_MS", 15_000),
  };
}
