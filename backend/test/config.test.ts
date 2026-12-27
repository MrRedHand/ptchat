import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

function baseEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: "postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat",
    VECTOR_DATABASE_URL: "postgresql://ptchat:ptchat@127.0.0.1:5434/ptchat_vectors",
    OPENAI_API_KEY: "sk-test",
    COOKIE_SECRET: "test-cookie-secret-at-least-32-chars",
    ...overrides,
  };
}

describe("loadConfig", () => {
  it("requires OPENAI_API_KEY and VECTOR_DATABASE_URL outside test", () => {
    expect(() => loadConfig(baseEnv({ NODE_ENV: "development", OPENAI_API_KEY: "" }))).toThrow(
      /OPENAI_API_KEY/,
    );
    expect(() =>
      loadConfig(baseEnv({ NODE_ENV: "development", VECTOR_DATABASE_URL: "" })),
    ).toThrow(/VECTOR_DATABASE_URL/);
  });

  it("allows empty OpenAI and vector URLs in test", () => {
    const config = loadConfig(
      baseEnv({ NODE_ENV: "test", OPENAI_API_KEY: "", VECTOR_DATABASE_URL: "" }),
    );
    expect(config.openaiApiKey).toBe("");
    expect(config.vectorDatabaseUrl).toBe("");
    expect(config.trustProxy).toBe(false);
    expect(config.topK).toBe(4);
    expect(config.similarityThreshold).toBe(0.75);
  });

  it("parses TRUST_PROXY and numeric RAG settings", () => {
    const config = loadConfig(
      baseEnv({
        NODE_ENV: "production",
        TRUST_PROXY: "true",
        TOP_K: "6",
        SIMILARITY_THRESHOLD: "0.5",
        LLM_MODEL: "gpt-4o-mini",
      }),
    );
    expect(config.trustProxy).toBe(true);
    expect(config.topK).toBe(6);
    expect(config.similarityThreshold).toBe(0.5);
    expect(config.llmModel).toBe("gpt-4o-mini");
    expect(config.cookieSecure).toBe(true);
  });
});
