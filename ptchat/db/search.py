import argparse
import json
import os

import psycopg
from openai import OpenAI
from pgvector.psycopg import register_vector

from ptchat.db.embed import (
    DEFAULT_VECTOR_URL,
    EMBEDDING_MODEL,
    embed_texts,
)
from ptchat.db.load import SOURCES

SEARCH_SQL = """
SELECT source, title, url, last_crawl_date, content, embedding <=> %s::vector AS score
FROM chunks
{where}
ORDER BY embedding <=> %s::vector
LIMIT %s
"""


def search_chunks(conn, client, query, k=5, source=None):
    (vector,) = embed_texts(client, [query])
    where = "WHERE embedding_model = %s"
    params = [vector, EMBEDDING_MODEL, vector, k]
    if source:
        where = "WHERE source = %s AND embedding_model = %s"
        params = [vector, source, EMBEDDING_MODEL, vector, k]
    with conn.cursor() as cur:
        cur.execute(SEARCH_SQL.format(where=where), params)
        rows = cur.fetchall()
    hits = []
    for source_name, title, url, last_crawl_date, content, score in rows:
        hits.append(
            {
                "source": source_name,
                "title": title,
                "url": url,
                "last_crawl_date": last_crawl_date.isoformat(),
                "content": content,
                "score": float(score),
            }
        )
    return hits


def main():
    parser = argparse.ArgumentParser(description="Search page chunks by embedding")
    parser.add_argument("query")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--source", choices=tuple(SOURCES))
    parser.add_argument(
        "--vector-database-url",
        default=os.environ.get("VECTOR_DATABASE_URL", DEFAULT_VECTOR_URL),
    )
    args = parser.parse_args()

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        parser.error("OPENAI_API_KEY is not set")

    client = OpenAI(api_key=api_key)
    with psycopg.connect(args.vector_database_url) as conn:
        register_vector(conn)
        hits = search_chunks(conn, client, args.query, k=args.k, source=args.source)
    print(json.dumps(hits, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
