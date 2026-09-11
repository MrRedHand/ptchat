import argparse
import json
import os
import sys
from pathlib import Path

import psycopg

REPO_ROOT = Path(__file__).resolve().parents[2]
PAGES_ROOT = REPO_ROOT / "ptchat" / "spiders" / "parsing-results"

SOURCES = {
    "aima": PAGES_ROOT / "aima_pages",
    "vistos": PAGES_ROOT / "vistos_pages",
    "dre": PAGES_ROOT / "dre_pages",
}

UPSERT_SQL = """
INSERT INTO {table} (title, url, path, content, last_crawl_date)
VALUES (%s, %s, %s, %s, now())
ON CONFLICT (url) DO UPDATE SET
    title = EXCLUDED.title,
    path = EXCLUDED.path,
    content = EXCLUDED.content,
    last_crawl_date = now()
"""


def _page_rows(paths):
    rows = []
    for path in paths:
        data = json.loads(path.read_text(encoding="utf-8"))
        url = data.get("url")
        if not url:
            print(f"skip {path}: missing url", file=sys.stderr)
            continue
        page_path = data.get("path") or []
        if not isinstance(page_path, list):
            page_path = []
        rows.append(
            (
                data.get("title"),
                url,
                page_path,
                data.get("content") or "",
            )
        )
    return rows


def _source_files(source):
    folder = SOURCES[source]
    if not folder.is_dir():
        raise FileNotFoundError(f"Pages folder not found: {folder}")
    return sorted(folder.glob("*.json"))


def load_source(conn, source, mode, files):
    rows = _page_rows(files)
    if not rows:
        print(f"{source}: 0 rows")
        return 0

    with conn.cursor() as cur:
        if mode == "replace":
            cur.execute(f"TRUNCATE {source} RESTART IDENTITY")
        cur.executemany(UPSERT_SQL.format(table=source), rows)
    conn.commit()
    print(f"{source}: {len(rows)} rows ({mode})")
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description="Load crawl JSON into Postgres")
    parser.add_argument("--mode", choices=("replace", "upsert"), required=True)
    parser.add_argument("--source", choices=tuple(SOURCES))
    parser.add_argument("--file", type=Path)
    parser.add_argument(
        "--database-url",
        default=os.environ.get(
            "DATABASE_URL",
            "postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat",
        ),
    )
    args = parser.parse_args()

    if args.file and not args.source:
        parser.error("--file requires --source")
    if args.file and args.mode != "upsert":
        parser.error("--file is only valid with --mode upsert")

    sources = [args.source] if args.source else list(SOURCES)
    with psycopg.connect(args.database_url) as conn:
        for source in sources:
            files = [args.file] if args.file else _source_files(source)
            load_source(conn, source, args.mode, files)


if __name__ == "__main__":
    main()
