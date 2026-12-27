import type { FastifyInstance } from "fastify";
import { HttpError } from "../http-error.js";
import { assertUuid, type ConversationService } from "../conversations/service.js";
import type { ChatPipeline } from "../rag/pipeline.js";
import { createSseStream, sendSse } from "./sse.js";

export function registerChatRoutes(
  app: FastifyInstance,
  opts: {
    conversations: ConversationService;
    runChat: ChatPipeline;
  },
) {
  const { conversations, runChat } = opts;

  app.post(
    "/v1/conversations/:id/messages",
    {
      preHandler: app.requireVisitor,
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        params: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string" } },
        },
        body: {
          type: "object",
          required: ["content"],
          properties: { content: { type: "string" } },
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      assertUuid(id);
      const body = request.body as { content: string };
      const content = (body.content || "").trim();
      if (!content || content.length > 8000) {
        throw new HttpError(400, "Message must be 1–8000 characters");
      }

      const visitor = request.visitor!;
      const conversation = await conversations.getOwned(visitor.id, id);
      await conversations.touchIp(conversation.id, visitor.ip);
      await conversations.insertMessage({
        conversationId: conversation.id,
        role: "user",
        content,
        status: "complete",
      });
      await conversations.setTitleIfEmpty(conversation, content);

      const historyRows = await conversations.listRecentMessages(conversation.id, 20);
      const history = historyRows.map((row) => ({
        role: row.role,
        content: row.content,
        status: row.status,
      }));

      const sse = createSseStream();
      let aborted = false;
      request.raw.on("close", () => {
        aborted = true;
      });

      void (async () => {
        try {
          const result = await runChat({
            content,
            history,
            send: sse.send,
            isAborted: () => aborted,
            requestId: request.id,
            conversationId: conversation.id,
            visitorId: visitor.id,
            log: (event) => request.log.info(event),
          });
          const saved = await conversations.insertMessage({
            conversationId: conversation.id,
            role: "assistant",
            content: result.content,
            status: result.status,
            sources: result.sources,
          });
          sse.send("completed", {
            result: {
              messageId: saved.id,
              status: result.status,
              content: result.content,
              sources: result.sources,
              requestId: request.id,
            },
          });
        } catch (error) {
          request.log.error(error);
          const saved = await conversations.insertMessage({
            conversationId: conversation.id,
            role: "assistant",
            content: "",
            status: "error",
          });
          sse.send("error", {
            error: { code: "llm_unavailable", message: "llm_unavailable", messageId: saved.id },
          });
        } finally {
          sse.close();
        }
      })();

      return sendSse(reply, sse.stream);
    },
  );
}
