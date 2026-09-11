# Корневые пауки (каталог страниц)

Каталожные пауки: `aima_crawler`, `vistos_crawler`, `dre_crawler`. Они собирают **список страниц** для чата по иммиграции в Португалии: `url`, `title`, `path`. Текст страниц они не вытаскивают — это [контент-пауки](content-spiders.md).

Общие настройки проекта (`ptchat/settings.py`): `ROBOTSTXT_OBEY=True`, один запрос на домен, `DOWNLOAD_DELAY=1`, JSON в UTF-8.

Запуск из корня репозитория. Для перезаписи файла всегда **`-O`** (overwrite). Флаг **`-o`** дописывает в конец и ломает JSON (`][`).

```bash
scrapy crawl <spider_name> -O ptchat/spiders/parsing-results/<file>.json
```

Формат item у всех одинаковый:

```json
{
  "url": "https://example.pt/pt/pagina",
  "title": "Заголовок страницы",
  "path": ["pt", "pagina"]
}
```

`path` — сегменты URL без пустых частей.

---

## `aima_crawler`

Источник: [aima.gov.pt](https://aima.gov.pt/) — процедуры AIMA (жить, учиться, работать, гражданство, Brexit, CPLP и т.д.).

Файл: `ptchat/spiders/aima_crawling_spider.py`.

Обычный HTML-сайт. `CrawlSpider` + `LinkExtractor(allow='pt')` обходит португальские страницы, начиная с главной. На каждой странице берёт `<title>` и путь URL.

```bash
scrapy crawl aima_crawler -O ptchat/spiders/parsing-results/aima_parsed_output.json
```

Типичный объём — сотни страниц (`/pt/viver`, `/pt/estudar`, `/pt/trabalhar`, FAQ, новости). Английские URL не собираются (`allow='pt'`).

---

## `vistos_crawler`

Источник: [vistos.mne.gov.pt](https://vistos.mne.gov.pt/) — национальные и шенгенские визы MNE.

Файл: `ptchat/spiders/vistos_crawling_spider.py`.

Тот же `CrawlSpider`, что у AIMA. Стартует не только с корня, но и с ключевых разделов: vistos nacionais / Schengen, informação geral, documentação instrutória.

Сайт отвечает **403** на дефолтный User-Agent Scrapy. В `custom_settings` заданы браузерный UA и `Accept-Language: pt-PT`.

```bash
scrapy crawl vistos_crawler -O ptchat/spiders/parsing-results/vistos_parsed_output.json
```

Собирается португальский HTML-каталог (~80 страниц). `/en/`, PDF и сайты консульств не цель этого паука.

---

## `dre_crawler`

Источник: [diariodarepublica.pt](https://diariodarepublica.pt/dr/home) — официальная газета (OutSystems SPA).

Файл: `ptchat/spiders/dre_crawling_spider.py`.

Это **не** обход дерева сайта. Весь Diário da República с 1911 года краулить нельзя. Паук — поисковый сборщик актов, на которые ссылается AIMA.

Нужны `scrapy-playwright` и Chromium. На практике — Python 3.14 (`/Library/Frameworks/Python.framework/Versions/3.14/bin/scrapy`): системный `python3` 3.13 Playwright не видит.

### Как работает

1. Сразу пишет в каталог seed-URL без визита страницы:
   - [Lei n.º 23/2007](https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814)
   - [Lei n.º 27/2008](https://diariodarepublica.pt/dr/detalhe/lei/27-2008-456263)
   - [Lei n.º 41/2023](https://diariodarepublica.pt/dr/detalhe/lei/41-2023-217571941)
2. Открывает `/dr/home` в Playwright, ждёт видимое поле `#b2-b10-Input_Search`.
3. Снимает ссылки ленты главной, чтобы потом их **не** путать с выдачей поиска.
4. Для каждого запроса ставит тип **Legislação**, вводит текст, жмёт Enter (запасной клик — `#b2-b10-Pesquisar`).
5. Ждёт URL `/dr/pesquisa` и новые ссылки `/dr/detalhe/` (прямой заход на `/dr/pesquisa` в headless даёт пустую страницу).
6. Ранжирует карточки (закон с номером/годом выше, `regional` ниже), отбрасывает выпуски газеты `/diario-republica/`, дедуплицирует.
7. В JSON попадает только каталог: `url`, `title` с карточки, `path`. Текст диплома не качается.

Список запросов зашит в пауке (Lei 23/2007, Decreto Regulamentar 84/2007, CPLP, Brexit, asilo, StartUP/Tech Visa, nómadas digitais, taxas AIMA и др.).

### Запуск

Полный каталог (19 запросов × 10 результатов + 3 seed → до **193** уникальных URL):

```bash
scrapy crawl dre_crawler -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

Один запрос (проверка):

```bash
scrapy crawl dre_crawler \
  -a query="Lei n.º 23/2007" \
  -a results_per_query=5 \
  -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

Отладка в окне браузера, если поле поиска не появляется:

```bash
scrapy crawl dre_crawler -a headed=1 -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

Скриншот при сбое UI: `debugg/dre_crawler/<дата>/<path>.png`, например `debugg/dre_crawler/2026-09-11/dr/home.png`.

### Аргументы

| Аргумент | По умолчанию | Смысл |
|---|---|---|
| `query` | все запросы из кода | один поисковый запрос |
| `results_per_query` | `10` | сколько новых URL брать с выдачи |
| `headed` | `0` | `1` — не headless |

Текст дипломов снимает `dre_content_spider` — см. [content-spiders.md](content-spiders.md).
