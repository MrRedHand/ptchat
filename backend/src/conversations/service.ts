import type pg from "pg";
import type { Citation, MessageStatus } from "../types.js";
import { HttpError } from "../http-error.js";

export type ConversationRow = {
  id: string;
  visitor_id: string;
  client_ip: string;
  title: string | null;
  created_at: Date;
  updated_at: Date;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  sources: Citation[];
  created_at: Date;
};

export function titleFromMessage(content: string): string {
  return content.trim().split(/\s+/).filter(Boolean).slice(0, 8).join(" ");
}

export function assertUuid(id: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new HttpError(400, "Invalid conversation id");
  }
}

export type ConversationService = ReturnType<typeof createConversationService>;

export function createConversationService(pool: pg.Pool) {
  async function create(visitorId: string, clientIp: string) {
    const { rows } = await pool.query<ConversationRow>(
      `INSERT INTO conversations (visitor_id, client_ip) VALUES ($1, $2) RETURNING *`,
      [visitorId, clientIp],
    );
    return serializeConversation(rows[0]);
  }

  async function list(visitorId: string) {
    const { rows } = await pool.query<ConversationRow>(
      `SELECT * FROM conversations WHERE visitor_id = $1 ORDER BY updated_at DESC`,
      [visitorId],
    );
    return rows.map(serializeConversation);
  }

  async function getOwned(visitorId: string, id: string): Promise<ConversationRow> {
    const { rows } = await pool.query<ConversationRow>(
      `SELECT * FROM conversations WHERE id = $1 AND visitor_id = $2`,
      [id, visitorId],
    );
    if (!rows[0]) {
      throw new HttpError(404, "Conversation not found");
    }
    return rows[0];
  }

  async function getWithMessages(visitorId: string, id: string) {
    const conversation = await getOwned(visitorId, id);
    const { rows } = await pool.query<MessageRow>(
      `SELECT id, conversation_id, role, content, status, sources, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC`,
      [id],
    );
    return {
      ...serializeConversation(conversation),
      messages: rows.map(serializeMessage),
    };
  }

  async function touchIp(conversationId: string, clientIp: string) {
    await pool.query(`UPDATE conversations SET client_ip = $1, updated_at = now() WHERE id = $2`, [
      clientIp,
      conversationId,
    ]);
  }

  async function insertMessage(opts: {
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    status: MessageStatus;
    sources?: Citation[];
  }) {
    const { rows } = await pool.query<MessageRow>(
      `INSERT INTO messages (conversation_id, role, content, status, sources)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, conversation_id, role, content, status, sources, created_at`,
      [
        opts.conversationId,
        opts.role,
        opts.content,
        opts.status,
        JSON.stringify(opts.sources ?? []),
      ],
    );
    await pool.query(`UPDATE conversations SET updated_at = now() WHERE id = $1`, [
      opts.conversationId,
    ]);
    return rows[0];
  }

  async function setTitleIfEmpty(conversation: ConversationRow, content: string) {
    if (conversation.title) {
      return;
    }
    const title = titleFromMessage(content);
    if (!title) {
      return;
    }
    await pool.query(`UPDATE conversations SET title = $1, updated_at = now() WHERE id = $2`, [
      title,
      conversation.id,
    ]);
  }

  async function listRecentMessages(conversationId: string, limit: number) {
    const { rows } = await pool.query<MessageRow>(
      `SELECT id, conversation_id, role, content, status, sources, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [conversationId, limit],
    );
    return rows.reverse();
  }

  return {
    create,
    list,
    getOwned,
    getWithMessages,
    touchIp,
    insertMessage,
    setTitleIfEmpty,
    listRecentMessages,
  };
}

function serializeConversation(row: ConversationRow) {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function serializeMessage(row: MessageRow) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    status: row.status,
    sources: row.sources ?? [],
    createdAt: row.created_at.toISOString(),
  };
}
