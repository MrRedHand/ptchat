import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import type { Config } from "../config.js";

const VISITOR_COOKIE = "ptchat_vid";
const ONE_YEAR_SEC = 365 * 24 * 60 * 60;

declare module "fastify" {
  interface FastifyRequest {
    visitor: { id: string; ip: string } | null;
  }
  interface FastifyInstance {
    requireVisitor: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

function clientIp(request: FastifyRequest): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}

function cookieOpts(config: Config) {
  return {
    httpOnly: true,
    signed: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
    path: "/",
    maxAge: ONE_YEAR_SEC,
  };
}

export function registerVisitorPlugin(
  app: FastifyInstance,
  opts: { config: Config; pool: pg.Pool },
) {
  const { config, pool } = opts;
  app.decorateRequest("visitor", null);

  app.decorate("requireVisitor", async (request: FastifyRequest, reply: FastifyReply) => {
    const raw = request.cookies[VISITOR_COOKIE];
    const unsigned = raw ? request.unsignCookie(raw) : { valid: false, value: null as string | null };
    let visitorId: string | undefined;
    if (unsigned.valid && unsigned.value) {
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM visitors WHERE id = $1",
        [unsigned.value],
      );
      visitorId = rows[0]?.id;
    }
    if (!visitorId) {
      const { rows } = await pool.query<{ id: string }>(
        "INSERT INTO visitors DEFAULT VALUES RETURNING id",
      );
      visitorId = rows[0]?.id;
      if (!visitorId) {
        throw new Error("Failed to create visitor");
      }
      reply.setCookie(VISITOR_COOKIE, visitorId, cookieOpts(config));
    }
    request.visitor = { id: visitorId, ip: clientIp(request) };
  });
}
