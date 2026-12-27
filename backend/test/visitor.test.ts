import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, createThread, testConfig, visitorCookies } from "./helpers.js";

describe("visitor cookie", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports healthy when the app database is up", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("sets a visitor cookie and scopes threads to that visitor", async () => {
    const created = await app.inject({ method: "POST", url: "/v1/conversations" });
    expect(created.statusCode).toBe(201);
    expect(created.cookies.some((item) => item.name === "ptchat_vid")).toBe(true);
    const cookies = visitorCookies(created);
    const id = created.json<{ id: string }>().id;

    const owned = await app.inject({
      method: "GET",
      url: `/v1/conversations/${id}`,
      cookies,
    });
    expect(owned.statusCode).toBe(200);

    const stranger = await app.inject({
      method: "GET",
      url: `/v1/conversations/${id}`,
    });
    expect(stranger.statusCode).toBe(404);
  });

  it("stores client_ip on the conversation when a message is sent", async () => {
    const { id, cookies } = await createThread(app);
    const sent = await app.inject({
      method: "POST",
      url: `/v1/conversations/${id}/messages`,
      cookies,
      payload: { content: "Como renovar autorização de residência?" },
    });
    expect(sent.statusCode).toBe(200);

    const config = testConfig();
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    const { rows } = await pool.query<{ client_ip: string }>(
      "SELECT client_ip FROM conversations WHERE id = $1",
      [id],
    );
    await pool.end();
    expect(rows[0]?.client_ip).toBeTruthy();
  });
});
