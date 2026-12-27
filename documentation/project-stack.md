FE
React + TypeScript (Vite) — Zustand, TanStack Query, `@base-ui/react`, SASS modules; see [frontend.md](frontend.md)

BE
Node.js and Fastify (TypeScript) — REST + SSE; see [backend.md](backend.md)
Python parsers 
-> root parsers to get urls 
-> content parsers to get content by url
-> Postgres (`aima` / `vistos` / `dre`) for crawl JSON; visitors/conversations in the same `ptchat` DB (anonymous cookie + IP log, no accounts); see [database.md](database.md)
-> pgvector (`chunks`) for embeddings + citations; see [vector-database.md](vector-database.md)

