# Security

Anonymous visitor cookie `ptchat_vid` (httpOnly, signed, SameSite=Lax). Conversations are scoped with `visitor_id` in SQL before any retrieval. The knowledge base is public official text (AIMA / MNE / DRE), not per-user documents.

| Control | Status |
|---|---|
| XSS | Assistant markdown is sanitized in the frontend (`rehype-sanitize`) |
| CSRF | Cookie `SameSite=Lax`; API CORS allowlist is `FRONTEND_ORIGIN` |
| CSP | SPA owns document policy; API does not serve HTML |
| CORS | Credentials allowed only for `FRONTEND_ORIGIN` |
| Rate limit | 60 req/min/IP globally; chat POST 10/min |
| Prompt injection | Retrieved chunks are fenced as untrusted `<<SOURCE n>>` data; generation history is complete turns only |
| Secrets | Client SSE errors use a stable `llm_unavailable` code, not upstream OpenAI text |
| Proxy | `TRUST_PROXY` defaults to false; set true only behind a known reverse proxy |
