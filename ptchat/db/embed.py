import argparse
import os
import sys

import psycopg
from openai import OpenAI
from pgvector.psycopg import register_vector

from ptchat.db.chunk import chunk_text
from ptchat.db.load import SOURCES

DEFAULT_DATABASE_URL = "postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat"
DEFAULT_VECTOR_URL = "postgresql://ptchat:ptchat@127.0.0.1:5434/ptchat_vectors"
EMBEDDING_MODEL = "text-embedding-3-small"
EMBED_BATCH = 100

PAGE_SQL = """
SELECT id, title, url, path, last_crawl_date, content
FROM {table}
WHERE btrim(content) <> ''
ORDER BY id
"""

PAGE_BY_URL_SQL = """
SELECT id, title, url, path, last_crawl_date, content
FROM {table}
WHERE url = %s
"""

INSERT_SQL = """
INSERT INTO chunks (
    source, source_id, url, title, path, last_crawl_date, chunk_index, content, embedding
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
"""


def embed_texts(client, texts):
    if not texts:
        return []
    vectors = []
    for start in range(0, len(texts), EMBED_BATCH):
        batch = texts[start : start + EMBED_BATCH]
        response = client.embeddings.create(model=EMBEDDING_MODEL, input=batch)
        by_index = {item.index: item.embedding for item in response.data}
        vectors.extend(by_index[i] for i in range(len(batch)))
    return vectors


def _embed_input(title, chunk):
    title = (title or "").strip()
    return f"{title}\n\n{chunk}" if title else chunk


def _fetch_pages(conn, source, url=None, limit=None):
    with conn.cursor() as cur:
        if url:
            cur.execute(PAGE_BY_URL_SQL.format(table=source), (url,))
        elif limit is not None:
            cur.execute(PAGE_SQL.format(table=source) + " LIMIT %s", (limit,))
        else:
            cur.execute(PAGE_SQL.format(table=source))
        return cur.fetchall()


def _index_pages(vector_conn, client, source, pages):
    rows = []
    skipped = 0
    for source_id, title, url, path, last_crawl_date, content in pages:
        chunks = chunk_text(content)
        if not chunks:
            skipped += 1
            print(f"skip {source} {url}: empty content", file=sys.stderr)
            continue
        texts = [_embed_input(title, chunk) for chunk in chunks]
        vectors = embed_texts(client, texts)
        for index, (chunk, vector) in enumerate(zip(chunks, vectors)):
            rows.append(
                (
                    source,
                    source_id,
                    url,
                    title,
                    path or [],
                    last_crawl_date,
                    index,
                    chunk,
                    vector,
                )
            )
    if rows:
        with vector_conn.cursor() as cur:
            cur.executemany(INSERT_SQL, rows)
        vector_conn.commit()
    print(f"{source}: {len(rows)} chunks from {len(pages) - skipped} pages, skipped {skipped}")
    return len(rows)


def embed_source(content_conn, vector_conn, client, source, mode, url=None, limit=None):
    pages = _fetch_pages(content_conn, source, url=url, limit=limit)
    with vector_conn.cursor() as cur:
        if mode == "replace":
            if url:
                cur.execute("DELETE FROM chunks WHERE source = %s AND url = %s", (source, url))
            else:
                cur.execute("DELETE FROM chunks WHERE source = %s", (source,))
        elif url:
            cur.execute("DELETE FROM chunks WHERE source = %s AND url = %s", (source, url))
        else:
            raise ValueError("upsert requires --url")
    vector_conn.commit()
    if not pages:
        print(f"{source}: 0 pages")
        return 0
    return _index_pages(vector_conn, client, source, pages)


def main():
    parser = argparse.ArgumentParser(description="Embed crawl pages into pgvector")
    parser.add_argument("--mode", choices=("replace", "upsert"), required=True)
    parser.add_argument("--source", choices=tuple(SOURCES))
    parser.add_argument("--url")
    parser.add_argument("--limit", type=int)
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL),
    )
    parser.add_argument(
        "--vector-database-url",
        default=os.environ.get("VECTOR_DATABASE_URL", DEFAULT_VECTOR_URL),
    )
    args = parser.parse_args()

    if args.url and not args.source:
        parser.error("--url requires --source")
    if args.url and args.mode != "upsert":
        parser.error("--url is only valid with --mode upsert")
    if args.limit is not None and args.mode != "replace":
        parser.error("--limit is only valid with --mode replace")
    if args.mode == "upsert" and not args.url:
        parser.error("--mode upsert requires --url")

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        parser.error("OPENAI_API_KEY is not set")

    sources = [args.source] if args.source else list(SOURCES)
    client = OpenAI(api_key=api_key)
    with (
        psycopg.connect(args.database_url) as content_conn,
        psycopg.connect(args.vector_database_url) as vector_conn,
    ):
        register_vector(vector_conn)
        for source in sources:
            embed_source(
                content_conn,
                vector_conn,
                client,
                source,
                args.mode,
                url=args.url,
                limit=args.limit,
            )


if __name__ == "__main__":
    main()
