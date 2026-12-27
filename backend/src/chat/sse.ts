import { Readable } from "node:stream";
import type { FastifyReply } from "fastify";

export type SseStream = {
  stream: Readable;
  send: (event: string, data: unknown) => void;
  close: () => void;
};

export function createSseStream(): SseStream {
  const stream = new Readable({ read() {} });
  let closed = false;
  return {
    stream,
    send(event, data) {
      if (closed) {
        return;
      }
      stream.push(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      stream.push(null);
    },
  };
}

export function sendSse(reply: FastifyReply, stream: Readable) {
  reply.header("Content-Type", "text/event-stream; charset=utf-8");
  reply.header("Cache-Control", "no-cache, no-transform");
  reply.header("Connection", "keep-alive");
  reply.header("X-Accel-Buffering", "no");
  return reply.send(stream);
}
