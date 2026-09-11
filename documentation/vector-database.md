# Векторная база

Отдельный Postgres с pgvector. Таблицы парсинга (`aima` / `vistos` / `dre`) живут в контентной БД `ptchat` — см. [database.md](database.md). Сюда попадают только непустые страницы, нарезанные на чанки.

Схема: [db/vector_schema.sql](../db/vector_schema.sql). Таблица `chunks`.

| Колонка | Тип | Смысл |
|---|---|---|
| `id` | `BIGSERIAL` | суррогатный ключ |
| `source` | `TEXT` | `aima`, `vistos` или `dre` |
| `source_id` | `BIGINT` | `id` строки в контентной таблице |
| `url` | `TEXT` | страница-источник |
| `title` | `TEXT` | заголовок на момент индексации |
| `path` | `TEXT[]` | сегменты URL |
| `last_crawl_date` | `TIMESTAMPTZ` | дата парсинга (актуальность для цитаты) |
| `chunk_index` | `INT` | порядковый номер фрагмента на странице |
| `content` | `TEXT` | фрагмент страницы |
| `embedding` | `vector(1536)` | `text-embedding-3-small` |

`UNIQUE (source, url, chunk_index)`. Поиск — HNSW, cosine.

`last_crawl_date` копируется из контентной БД при индексации. JOIN между контейнерами нет: после upsert страницы чанки этой URL пересобираются.

## Запуск

```bash
COMPOSE_ENV_FILES=.env.example docker compose up -d
.venv/bin/pip install -e .
```

Контентный Postgres — порт **5433**. Векторный — **5434**, volume `ptchat_pgvector`. Образ контентной БД не меняется.

[.env.example](../.env.example):

```
DATABASE_URL=postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat
VECTOR_DATABASE_URL=postgresql://ptchat:ptchat@127.0.0.1:5434/ptchat_vectors
OPENAI_API_KEY=
```

`OPENAI_API_KEY` обязателен для `embed` и `search`. Существующий `.env` compose не использует (`COMPOSE_ENV_FILES=.env.example`).

Чанкер: абзацы (`\n\n`), затем ~800 символов, overlap ~150. В эмбеддинг уходит `title + chunk`, в `content` — сам фрагмент.

## Два режима

**replace** — удаляет чанки источника (или всех трёх) и индексирует непустые страницы заново. `--limit` берёт первые N непустых строк (проверка без полного прогона).

```bash
export OPENAI_API_KEY=...
python -m ptchat.db.embed --mode replace
python -m ptchat.db.embed --mode replace --source aima
python -m ptchat.db.embed --mode replace --source aima --limit 3
```

**upsert** — одна страница: `DELETE` чанков этой URL, затем вставка. Пустой `content` в индекс не попадает (старые чанки этой URL снимаются). Контракт для будущего `crawler_updater`.

```bash
python -m ptchat.db.embed --mode upsert --source aima \
  --url "https://aima.gov.pt/pt/viver/brexit"
```

## Поиск

Контракт для агента: каждый хит содержит `url`, `title` и `last_crawl_date`. Генерации ответа нет.

```bash
python -m ptchat.db.search "Como renovar autorização de residência?" --k 5
python -m ptchat.db.search "Tech Visa" --source vistos --k 3
```

```json
{
  "source": "aima",
  "title": "Brexit - Viver | Living - AIMA",
  "url": "https://aima.gov.pt/pt/viver/brexit",
  "last_crawl_date": "2026-09-11T22:00:00+00:00",
  "content": "…фрагмент…",
  "score": 0.12
}
```

`score` — cosine distance (`<=>`), меньше значит ближе.
