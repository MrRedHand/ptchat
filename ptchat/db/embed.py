import argparse
import os
import sys

import psycopg
from openai import OpenAI
from pgvector.psycopg import register_vector

from ptchat.db.chunk import chunk_page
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
    source, source_id, url, title, path, last_crawl_date, chunk_index, content, embedding, embedding_model
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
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
    if not title or chunk.startswith(title):
        return chunk
    return f"{title}\n\n{chunk}"


def _fetch_pages(conn, source, url=None, limit=None):
    with conn.cursor() as cur:
        if url:
            cur.execute(PAGE_BY_URL_SQL.format(table=source), (url,))
        elif limit is not None:
            cur.execute(PAGE_SQL.format(table=source) + " LIMIT %s", (limit,))
        else:
            cur.execute(PAGE_SQL.format(table=source))
        return cur.fetchall()


def page_urls(pages):
    return [row[2] for row in pages]


def deletion_scope(mode, url=None, limit=None, pages=None):
    """What to delete after embeds succeed.

    Returns ("source", None) to wipe the source, ("urls", [...]) for selected
    URLs, or None when there is nothing to delete.
    """
    pages = pages or []
    if mode == "upsert":
        if url:
            return ("urls", [url])
        return None
    if mode == "replace":
        if url:
            return ("urls", [url])
        if limit is not None:
            urls = page_urls(pages)
            return ("urls", urls) if urls else None
        return ("source", None)
    raise ValueError(f"unknown mode {mode}")


def commit_chunks(vector_conn, source, rows, scope):
    with vector_conn.transaction():
        with vector_conn.cursor() as cur:
            if scope is not None:
                kind, urls = scope
                if kind == "source":
                    cur.execute("DELETE FROM chunks WHERE source = %s", (source,))
                elif urls:
                    cur.execute(
                        "DELETE FROM chunks WHERE source = %s AND url = ANY(%s)",
                        (source, urls),
                    )
            if rows:
                cur.executemany(INSERT_SQL, rows)


def _index_pages(client, source, pages):
    rows = []
    skipped = 0
    for source_id, title, url, path, last_crawl_date, content in pages:
        chunks = chunk_page(content, source=source, title=title)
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
                    EMBEDDING_MODEL,
                )
            )
    return rows, skipped


def embed_source(content_conn, vector_conn, client, source, mode, url=None, limit=None):
    pages = _fetch_pages(content_conn, source, url=url, limit=limit)
    scope = deletion_scope(mode, url=url, limit=limit, pages=pages)
    if not pages:
        if scope is not None:
            commit_chunks(vector_conn, source, [], scope)
        print(f"{source}: 0 pages")
        return 0
    rows, skipped = _index_pages(client, source, pages)
    commit_chunks(vector_conn, source, rows, scope)
    print(f"{source}: {len(rows)} chunks from {len(pages) - skipped} pages, skipped {skipped}")
    return len(rows)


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
