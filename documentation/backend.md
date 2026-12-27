# Backend

Fastify (Node 22, TypeScript) in [`backend/`](../backend/). REST + SSE under `/v1`. Crawlers stay Python; this service reads **pgvector** (`chunks`) and stores visitors/conversations in the **content** Postgres `ptchat`.

There are no user accounts. Identity is a signed httpOnly cookie `ptchat_vid` (1 year, `Path=/`, `SameSite=Lax`). The first API call creates a `visitors` row and sets the cookie. Conversations are scoped to that visitor; NAT neighbors do not share history. Each conversation stores `client_ip` (from `request.ip`, with Fastify `trustProxy: true`) on create and on every message.

## Setup

```bash
COMPOSE_ENV_FILES=.env.example docker compose up -d
# new volume: init scripts apply db/schema.sql + db/app_schema.sql
# existing volume (accounts era): one-shot migrate
docker compose exec -T postgres psql -U ptchat -d ptchat < db/migrate_anon.sql

cp .env.example .env   # fill OPENAI_API_KEY and COOKIE_SECRET
cd backend
npm install
npm run dev            # http://127.0.0.1:3002
```

`GET /health` → `{ "ok": true }` after both Postgres connections succeed (503 otherwise).

Tests (need Postgres on `DATABASE_URL`, OpenAI mocked):

```bash
cd backend && npm test
```

Live immigration eval (backend on `:3002`, `OPENAI_API_KEY`, vector DB). Cases in [`ptchat/eval/cases.py`](../ptchat/eval/cases.py) cover AIMA / vistos / DRE topics (residence, national visas, Schengen, nomad, work, family, students, Brexit/CPLP/EU, fees), including Russian follow-ups for delayed AR approval and «в цифрах» after B2B income. Pass/fail is status + groundedness, not gold answer strings.

```bash
set -a && source .env && set +a
.venv/bin/python -m ptchat.eval.immigration --search
.venv/bin/python -m ptchat.eval.immigration --theme nomad --search
.venv/bin/python -m ptchat.eval.immigration --ids b2b_salary,meios --search
.venv/bin/python -m ptchat.eval.immigration --ids ar_still_waiting,b2b_move --probe
.venv/bin/python -m ptchat.eval.immigration --legacy
```

`--ids` / `--theme` rerun a slice. `--probe` prints live rewrite, per-source hits, gold-URL Hit@k / Recall@k / MRR, and whether needles (`60 dias`, tacit `deferido`, `quatro remunerações`, `920`) appear in those hits — no chat API. `--legacy` adds the original five Russian/PT cases. The runner retries HTTP 429 (chat is 10 messages/minute). Weather and job-hunting must be `out_of_scope`. Other cases must stay in scope. Claims (amounts, articles, úteis/corridos, calendar dates, visa letter codes) must appear in cited chunk text. Empty retrieval is `insufficient_evidence` (no GPT-4o call). The end summary groups pass/fail by theme and lists ungrounded tokens, false `out_of_scope`, `insufficient_evidence`, and answers that said the fact is not in the knowledge base.

## Env

See [`.env.example`](../.env.example).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | visitors, conversations, messages (port **5433**) |
| `VECTOR_DATABASE_URL` | `chunks` search (port **5434**); required outside tests |
| `OPENAI_API_KEY` | moderation, gate, rewrite, embed, GPT-4o; required outside tests |
| `COOKIE_SECRET` | signs `ptchat_vid` (falls back to `REFRESH_COOKIE_SECRET` if still set) |
| `FRONTEND_ORIGIN` | CORS (credentials allowed) |
| `TRUST_PROXY` | Fastify `trustProxy` (default false) |
| `LLM_MODEL` | answer model (default `gpt-4o`) |
| `REWRITE_MODEL` | gate + rewrite (default `gpt-4o-mini`) |
| `EMBEDDING_MODEL` | query + index model (default `text-embedding-3-small`) |
| `TOP_K` | chunks per source (default 4) |
| `SIMILARITY_THRESHOLD` | max cosine distance to keep a hit (default 0.75) |
| `OPENAI_TIMEOUT_MS` / `OPENAI_RETRIES` | non-stream OpenAI calls |
| `PRIOR_MAX_MESSAGES` / `HISTORY_MAX_MESSAGES` | gate/rewrite prior vs generation history |

Rate-limit is per IP. CORS + cookies stay on so the Vite proxy can store `ptchat_vid` for `localhost:5173`. Existing volumes: [`db/migrate_anon.sql`](../db/migrate_anon.sql), then [`db/migrate_insufficient_evidence.sql`](../db/migrate_insufficient_evidence.sql). Vector column: [`db/migrate_embedding_model.sql`](../db/migrate_embedding_model.sql).

## Conversations

No delete/rename. Title = first ~8 words of the first user message. `client_ip` is stored for logging and is not returned in the public JSON.

| Method | Path |
|---|---|
| POST | `/v1/conversations` | creates a thread for the visitor cookie (sets cookie if missing) |
| GET | `/v1/conversations` | list for this visitor |
| GET | `/v1/conversations/:id` | thread + messages (404 if another visitor) |
| POST | `/v1/conversations/:id/messages` `{ content }` → SSE |

## SSE

```
event: state
data: {"type":"thinking"}

event: state
data: {"type":"streaming"}

event: token
data: {"content":"..."}

event: completed
data: {"result":{"messageId":"...","status":"complete","content":"...","requestId":"...","sources":[{"source":"aima","title":"...","url":"...","last_crawl_date":"..."}]}}

event: error
data: {"error":{"code":"llm_unavailable","message":"llm_unavailable"}}
```

`status`: `complete` | `blocked_moderation` | `out_of_scope` | `insufficient_evidence` | `incomplete`. Sources only on `completed` (unique URLs). Linear RAG — no tool/approval states. `completed.result.requestId` matches the Fastify request id.

## RAG

User text is stored first (including blocked turns). Then:

1. `omni-moderation-latest` and `gpt-4o-mini` `{ relevant, language }` run in parallel. Prior for the gate is the last 4 turns (each truncated to 500 characters). Flagged → `blocked_moderation`. Off-topic → `out_of_scope` (refusal in the user’s language when mapped; otherwise English). Follow-ups that continue an in-scope thread stay relevant; relocation, B2B/remote work, named programmes (Tech Visa, Startup Visa, Cartão Azul UE, ICT, CPLP, proteção temporária, airport transit), and visa/residence income questions are in scope; job-market hunting is not.
2. Search query: `gpt-4o-mini` rewrites every turn to a standalone PT query in official AIMA/MNE/DRE wording (slang such as B2B/D8/ВНЖ → regime names). No article numbers or thresholds in the rewrite. Follow-ups keep the regime name and add the missing corpus field (e.g. «в цифрах» / «какая зарплата» → `retribuição mínima mensal garantida`; delayed AR approval → `prazo de decisão` / `falta de decisão deferido`).
3. Embed `text-embedding-3-small`. Search **all three** sources with `TOP_K` (default 4) each. Drop hits whose cosine distance is above `SIMILARITY_THRESHOLD`. Prefer Lei 23/2007 consolidada over alteração diplomas (e.g. 63/2015), but keep an alteração prazo chunk until consolidada actually contains the renewal-decision text. For nómada/income queries, pin the vistos nacionais `meios-de-subsistencia` chunk that names `retribuição mínima mensal garantida` (euro amount) if it did not already rank. Zero hits after the floor → `insufficient_evidence` (no GPT-4o call).
4. Stream `gpt-4o` in the user language from retrieved chunks only. Sources are fenced as untrusted `<<SOURCE n>>` data. Cite `[n]` plus URL + `last_crawl_date`. Generation history is complete turns only (default last 8). Volunteer every key numeric requirement already in the chunks on the first answer; stay within ~five sentences. Facts (amounts, articles, úteis/corridos, dates) must come from source text.

Schema: [`db/app_schema.sql`](../db/app_schema.sql). Existing Docker volumes: [`db/migrate_anon.sql`](../db/migrate_anon.sql) and [`db/migrate_insufficient_evidence.sql`](../db/migrate_insufficient_evidence.sql). Vector search: [vector-database.md](vector-database.md).
