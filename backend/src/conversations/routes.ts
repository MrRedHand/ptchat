import type { FastifyInstance } from "fastify";
import { assertUuid, type ConversationService } from "./service.js";

export function registerConversationRoutes(
  app: FastifyInstance,
  conversations: ConversationService,
) {
  app.post("/v1/conversations", { preHandler: app.requireVisitor }, async (request, reply) => {
    const created = await conversations.create(request.visitor!.id, request.visitor!.ip);
    return reply.code(201).send(created);
  });

  app.get("/v1/conversations", { preHandler: app.requireVisitor }, async (request) => {
    return { conversations: await conversations.list(request.visitor!.id) };
  });

  app.get(
    "/v1/conversations/:id",
    {
      preHandler: app.requireVisitor,
      schema: {
        params: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string" } },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      assertUuid(id);
      return conversations.getWithMessages(request.visitor!.id, id);
    },
  );
}
