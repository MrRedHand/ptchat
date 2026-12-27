User Prompt
|
omni-moderation-latest -> to filter message for toxic/harass/abuse
|
GPT-4o-mini -> gate (latest message + last prior turns) in parallel with moderation
|
GPT-4o-mini -> rewrite every turn as a standalone PT search query (glossary + prior)
|
text-embedding-3-small -> embed the rewritten query
|
pgvector dense KNN on aima + vistos + dre (score floor) → GPT-4o if hits exist
