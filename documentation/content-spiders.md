# Контент-пауки

Открывают каждую страницу из **каталога** корневого паука и сохраняют текст. Каталог (`url`, `title`, `path`) собирают [root-spiders.md](root-spiders.md).

Файлы: `ptchat/spiders/page-content-spiders/`. Папка с дефисом не является Python-пакетом, поэтому `ptchat/settings.py` добавляет её в `sys.path` и в `SPIDER_MODULES`.

Запуск из корня репозитория. **`-o` / `-O` не нужны**: паук сам пишет один JSON на страницу. Общие настройки те же (`ROBOTSTXT_OBEY=True`, один запрос на домен, `DOWNLOAD_DELAY=1`).

Формат каждого файла:

```json
{
  "url": "https://example.pt/pt/pagina",
  "title": "Заголовок из каталога",
  "path": ["pt", "pagina"],
  "content": "Текст страницы без шапки и футера"
}
```

`url`, `title`, `path` копируются из каталога как есть. `content` — видимый текст после очистки навигации.

Имя файла — сегменты `path`, соединённые через `__` (например `pt__viver__brexit.json`). Чужой хост и query в URL добавляются в имя, чтобы не затереть соседнюю страницу.

### Аргументы

| Аргумент | По умолчанию | Смысл |
|---|---|---|
| `catalog` | JSON каталога этого сайта | другой путь к каталогу |
| `limit` | все страницы каталога | сколько страниц взять с начала |
| `url` | все URL каталога | один URL или список через запятую |
| `headed` | `0` (только DRE) | `1` — не headless, если страница не рисуется |

---

## `aima_content_crawler`

Источник: каталог [aima_parsed_output.json](../ptchat/spiders/parsing-results/aima_parsed_output.json) (~538 URL с [aima.gov.pt](https://aima.gov.pt/)).

Файл: `ptchat/spiders/page-content-spiders/aima_content_spider.py`.

AIMA — YOOtheme/UIkit, обычный HTML. Паук режет шапку, хлебные крошки, кнопки «Imprimir/Partilhar», подвал и виджет Contact Center. Остаётся колонка статьи, FAQ-аккордеоны и списки дочерних страниц. Playwright не нужен.

Результат: `ptchat/spiders/parsing-results/aima_pages/` — по одному JSON на страницу.

```bash
scrapy crawl aima_content_crawler
```

Несколько страниц:

```bash
scrapy crawl aima_content_crawler -a limit=5
```

Конкретные URL:

```bash
scrapy crawl aima_content_crawler \
  -a url="https://aima.gov.pt/pt/viver,https://aima.gov.pt/pt/viver/brexit"
```

Полный прогон при `DOWNLOAD_DELAY=1` занимает порядка 10 минут.

---

## `vistos_content_spider`

Источник: каталог [vistos_parsed_output.json](../ptchat/spiders/parsing-results/vistos_parsed_output.json) (~80 URL с [vistos.mne.gov.pt](https://vistos.mne.gov.pt/)).

Файл: `ptchat/spiders/page-content-spiders/vistos_content_spider.py`.

Joomla. Статья — `.item-page`, главная и ленты — `#main`. В `custom_settings` те же браузерный UA и `Accept-Language: pt-PT`, что у `vistos_crawler`: без них сайт отвечает **403**.

Результат: `ptchat/spiders/parsing-results/vistos_pages/` — рядом с `aima_pages`.

```bash
scrapy crawl vistos_content_spider
```

Несколько страниц:

```bash
scrapy crawl vistos_content_spider -a limit=5
```

---

## `dre_content_spider`

Источник: каталог [dre_parsed_output.json](../ptchat/spiders/parsing-results/dre_parsed_output.json) (~193 URL с [diariodarepublica.pt](https://diariodarepublica.pt/dr/home)).

Файл: `ptchat/spiders/page-content-spiders/dre_content_spider.py`.

OutSystems SPA. Обычный HTML пустой — без Playwright текст закона не появляется. Паук открывает каждый `/dr/detalhe/` в Chromium и снимает `inner_text()` с `#b1-DiplomaDetailContent` / `#ConteudoDiploma` / `.texto.int-links` (колонка диплома: emitente, publicação, sumário, articulado). Шапка, поиск и футер в этот блок не входят.

`custom_settings` те же, что у `dre_crawler`: scrapy-playwright, `pt-PT`, `DOWNLOAD_DELAY=2`. Нужны Python 3.14 и установленный Chromium. Если блок не появился — лог и скриншот в `debugg/dre_content_spider/<дата>/<path>.png`, например `debugg/dre_content_spider/2026-09-11/dr/detalhe/aviso/4-2016-73716680.png`.

Результат: `ptchat/spiders/parsing-results/dre_pages/` — рядом с `aima_pages` и `vistos_pages`. Имя файла из `path`, например `dr__detalhe__lei__23-2007-635814.json`.

```bash
scrapy crawl dre_content_spider
```

Несколько страниц:

```bash
scrapy crawl dre_content_spider -a limit=3
```

Конкретный диплом:

```bash
scrapy crawl dre_content_spider \
  -a url="https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814"
```

Отладка в окне браузера:

```bash
scrapy crawl dre_content_spider -a headed=1 -a limit=1
```

Полный прогон при `DOWNLOAD_DELAY=2` занимает порядка 15–20 минут.

---

## `dre_url_spider`

Один URL, без каталога. Нужен, когда `dre_content_spider` оставляет пустой `content` (колонка диплома ещё не отрисовалась) или нужна **versão consolidada**.

Файл: `ptchat/spiders/page-content-spiders/dre_url_spider.py`.

Playwright-настройки те же, что у `dre_content_spider`. Паук:

1. Открывает `-a url=` (обязательный аргумент).
2. Ждёт articulado (`TEXTO` / `Artigo`) или текст lexionário (`prazo procedimental`).
3. Если есть ссылка **Versão Consolidada** / `legislacao-consolidada`, открывает её. Поле `url` в JSON остаётся запрошенным detalhe-адресом (upsert той же строки).
4. Пустой текст не записывает: скриншот в `debugg/dre_url_spider/<дата>/...` и останов.

```bash
scrapy crawl dre_url_spider \
  -a url="https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814"
scrapy crawl dre_url_spider \
  -a url="https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2015-105602322"
scrapy crawl dre_url_spider \
  -a url="https://diariodarepublica.pt/dr/lexionario/termo/prazo-procedimental"
```

Отладка в окне: `-a headed=1`.

После JSON — одна страница в контентную БД и pgvector:

```bash
python -m ptchat.db.load --mode upsert --source dre \
  --file ptchat/spiders/parsing-results/dre_pages/dr__detalhe__lei__23-2007-635814.json

python -m ptchat.db.embed --mode upsert --source dre \
  --url "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814"
```

`OPENAI_API_KEY` нужен только для `embed`. Lei 23/2007 consolidada — сотни чанков.
