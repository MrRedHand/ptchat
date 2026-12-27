# Frontend

React SPA in [`frontend/`](../frontend/). ChatGPT-like shell: dark sidebar, light transcript, English UI. Talks to Fastify via Vite proxy `/v1` → `http://127.0.0.1:3002`. No login: `/` is the chat. The visitor cookie is set by the API (`credentials: "include"`).

## Setup

```bash
cd frontend
cp .env.example .env
npm install
npm run dev          # http://localhost:5173
```

API must be running (`cd backend && npm run dev`). Local default is **3002** so it does not collide with other Node apps on 3001.

```bash
npm test
npm run build
```

## Routes

| Path | Page |
|---|---|
| `/` | new chat |
| `/c/:id` | thread |

Unknown paths redirect to `/`. The sidebar lists this browser’s conversations (cookie). There is no email, logout, or verify banner; the composer is always enabled.

## SSE → UI

| Event | UI |
|---|---|
| `state: thinking` | “Thinking…” + pulse |
| `state: streaming` + `token` | assistant markdown |
| `completed` | bubble + source chips (AIMA / Vistos / DRE); hover tooltip has source, title, crawl date; chip opens `url`; `insufficient_evidence` shows a not-found label |
| `error` | error line (`llm_unavailable` is a stable client message) |
| Stop | `AbortController.abort()` → backend `request.close` → `incomplete` |

The user turn is shown immediately (optimistic) while the assistant is thinking.

Enter sends, Shift+Enter newline. First message on `/` creates a conversation then navigates to `/c/:id`.
