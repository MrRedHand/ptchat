CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE chunks (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('aima', 'vistos', 'dre')),
    source_id BIGINT NOT NULL,
    url TEXT NOT NULL,
    title TEXT,
    path TEXT[] NOT NULL DEFAULT '{}',
    last_crawl_date TIMESTAMPTZ NOT NULL,
    chunk_index INT NOT NULL,
    content TEXT NOT NULL,
    embedding vector(1536) NOT NULL,
    embedding_model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    UNIQUE (source, url, chunk_index)
);

CREATE INDEX chunks_embedding_hnsw ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX chunks_source_url ON chunks (source, url);
