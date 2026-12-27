# ptchat

A multilingual chat that answers questions about Portuguese immigration, visas and residence law using only official sources: [AIMA](https://aima.gov.pt), the [MNE visa portal](https://vistos.mne.gov.pt) and [Diário da República](https://diariodarepublica.pt). Every answer links to the pages it was built from.

This is a personal project, built with AI coding tools. It is not legal advice and is not affiliated with any of these institutions.

## How it works

```mermaid
flowchart LR
  subgraph Indexing["Indexing (Python)"]
    S[Scrapy spiders] --> C[(PostgreSQL<br/>pages)]
    C --> E[Chunk and embed]
  end
  E --> V[(pgvector<br/>chunks)]
  UI[React client] -->|REST| API[Fastify API]
  API -->|SSE| UI
  API --> A[(PostgreSQL<br/>conversations)]
  API --> V
  API --> O[OpenAI API]
```

Each message goes through these steps:

1. **Checks.** Moderation and a relevance check run in parallel. Off-topic questions are refused, in Portuguese, English, Russian or Ukrainian where possible.
2. **Query rewrite.** The question becomes a standalone Portuguese query in official wording, so follow-up questions and slang still find the right pages.
3. **Search.** The API takes the closest chunks from each of the three sources and drops anything beyond a cosine distance threshold.
4. **Answer.** The model streams an answer based on the retrieved chunks. If nothing relevant is found, the API says so and does not call the answer model.

## Tech stack

| Part | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, TanStack Query, Zustand, Base UI, SASS modules |
| Backend | Node.js 22, Fastify 5, TypeScript, `pg`, Server-Sent Events |
| Data | PostgreSQL 16, pgvector (HNSW index, cosine distance) |
| Crawling and indexing | Python 3.14, Scrapy, Playwright |
| Models | GPT-4o, GPT-4o mini, `text-embedding-3-small`, `omni-moderation-latest` |
| Tests | Vitest, Testing Library, `unittest` |

## API

| Method | Path | Description |
|---|---|---|
| `POST` | `/v1/conversations` | Create a conversation |
| `GET` | `/v1/conversations` | List this visitor's conversations |
| `GET` | `/v1/conversations/:id` | Get a conversation with its messages |
| `POST` | `/v1/conversations/:id/messages` | Send a message and receive the answer as an SSE stream |
| `GET` | `/health` | Check both database connections |

There are no user accounts. A signed, HTTP-only cookie identifies the visitor, and conversations are available only to the visitor who created them. The API also stores the client IP address with each conversation.

## Run locally

You need Docker, Node.js 22+, Python 3.14 and an OpenAI API key. Indexing and chatting use paid OpenAI API calls.

**1. Configure and start the databases**

```bash
cp .env.example .env   # set OPENAI_API_KEY and COOKIE_SECRET
COMPOSE_ENV_FILES=.env.example docker compose up -d
```

New volumes get their schema automatically. PostgreSQL listens on port 5433 and pgvector on 5434.

**2. Load and index the pages**

The repository already includes about 800 crawled pages, so you can skip crawling.

```bash
python3.14 -m venv .venv
.venv/bin/pip install -e .
set -a && source .env && set +a
.venv/bin/python -m ptchat.db.load --mode replace
.venv/bin/python -m ptchat.db.embed --mode replace
```

Add `--source aima --limit 3` to the last command for a small trial run.

**3. Start the API** at http://127.0.0.1:3002

```bash
cd backend
npm install
npm run dev
```

**4. Start the client** at http://localhost:5173, in another terminal

```bash
cd frontend
npm install
npm run dev
```

## Tests

```bash
cd backend && npm test      # needs both databases from step 1; OpenAI is mocked
cd frontend && npm test
.venv/bin/python -m unittest discover -s tests   # from the repository root
```

A separate evaluation script sends real questions to a running API. It checks the answer status and whether amounts, dates and article numbers appear in the cited text. See [backend.md](documentation/backend.md).

## Crawling

Crawling has two stages: root spiders collect page URLs, then content spiders save the text of each page as JSON. Diário da República needs a browser:

```bash
.venv/bin/playwright install chromium
```

```bash
# 1. Collect URLs. Use -O (overwrite): -o appends and produces invalid JSON.
.venv/bin/scrapy crawl aima_crawler -O ptchat/spiders/parsing-results/aima_parsed_output.json
.venv/bin/scrapy crawl vistos_crawler -O ptchat/spiders/parsing-results/vistos_parsed_output.json
.venv/bin/scrapy crawl dre_crawler -O ptchat/spiders/parsing-results/dre_parsed_output.json

# 2. Save page content. Add -a limit=5 for a trial run.
.venv/bin/scrapy crawl aima_content_crawler
.venv/bin/scrapy crawl vistos_content_spider
.venv/bin/scrapy crawl dre_content_spider
```

## Project structure

```text
backend/         Fastify API and RAG pipeline
frontend/        React client
ptchat/          Spiders, indexing and evaluation scripts
db/              SQL schemas and migrations
documentation/   Detailed notes
```

## Documentation

- [Backend](documentation/backend.md) and [frontend](documentation/frontend.md)
- [Security](documentation/security.md)
- [Content database](documentation/database.md) and [vector database](documentation/vector-database.md) (in Russian)
- [Root spiders](documentation/root-spiders.md) and [content spiders](documentation/content-spiders.md) (in Russian)
