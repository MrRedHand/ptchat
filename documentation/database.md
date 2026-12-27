# База результатов парсинга

Postgres хранит JSON контент-пауков из `ptchat/spiders/parsing-results/{aima,vistos,dre}_pages/`. Каталоги `*_parsed_output.json` сюда не грузятся. Вектора — отдельная БД, см. [vector-database.md](vector-database.md).

Три таблицы с одинаковыми колонками: `aima`, `vistos`, `dre`.

| Колонка | Тип | Смысл |
|---|---|---|
| `id` | `BIGSERIAL` | суррогатный ключ |
| `title` | `TEXT` | заголовок из JSON |
| `url` | `TEXT UNIQUE` | ключ повторного краула |
| `path` | `TEXT[]` | сегменты URL, как в JSON |
| `last_crawl_date` | `TIMESTAMPTZ` | момент загрузки/upsert |
| `content` | `TEXT` | текст страницы, в том числе пустой |

Схема краула: [db/schema.sql](../db/schema.sql). Таблицы приложения (visitors, conversations, messages): [db/app_schema.sql](../db/app_schema.sql), см. [backend.md](backend.md). Существующий Docker volume: [db/migrate_anon.sql](../db/migrate_anon.sql), затем [db/migrate_insufficient_evidence.sql](../db/migrate_insufficient_evidence.sql).

## Запуск

```bash
COMPOSE_ENV_FILES=.env.example docker compose up -d
python3.14 -m venv .venv
.venv/bin/pip install -e .
```

Compose читает `.env` в корне. Если там не docker-переменные, задайте `COMPOSE_ENV_FILES=.env.example`. Хост-порт **5433**, чтобы не пересечься с локальным Postgres на 5432. Загрузчик существующий `.env` не использует.

`DATABASE_URL` по умолчанию (см. [.env.example](../.env.example)):

```
postgresql://ptchat:ptchat@127.0.0.1:5433/ptchat
```


## Два режима

**replace** — полный краул: `TRUNCATE … RESTART IDENTITY`, затем вставка всех JSON источника. `id` сбрасываются.

```bash
python -m ptchat.db.load --mode replace
python -m ptchat.db.load --mode replace --source aima
```

**upsert** — одиночная страница (контракт для будущего `crawler_updater`): `INSERT … ON CONFLICT (url) DO UPDATE`. `id` сохраняется, обновляются title, path, content, `last_crawl_date`.

```bash
python -m ptchat.db.load --mode upsert --source dre \
  --file ptchat/spiders/parsing-results/dre_pages/dr__detalhe__lei__23-2007-635814.json
```
