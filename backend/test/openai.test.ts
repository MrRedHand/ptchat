import { describe, expect, it } from "vitest";
import { isRetryableOpenAIError, parseJsonObject, withRetry } from "../src/rag/openai.js";

describe("parseJsonObject", () => {
  it("returns an object for valid JSON objects", () => {
    expect(parseJsonObject('{"relevant":true,"language":"pt"}')).toEqual({
      relevant: true,
      language: "pt",
    });
  });

  it("returns {} for garbage, arrays, and empty content", () => {
    expect(parseJsonObject("")).toEqual({});
    expect(parseJsonObject("not json")).toEqual({});
    expect(parseJsonObject("[1]")).toEqual({});
    expect(parseJsonObject("null")).toEqual({});
  });
});

describe("withRetry", () => {
  it("retries retryable errors then succeeds", async () => {
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw Object.assign(new Error("busy"), { status: 429 });
        }
        return "ok";
      },
      2,
      1,
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("does not retry non-retryable errors", async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw Object.assign(new Error("bad request"), { status: 400 });
        },
        3,
        1,
      ),
    ).rejects.toThrow(/bad request/);
    expect(attempts).toBe(1);
    expect(isRetryableOpenAIError({ status: 500 })).toBe(true);
    expect(isRetryableOpenAIError({ status: 400 })).toBe(false);
  });
});
