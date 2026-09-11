# ptchat — парсинг

Запуск из корня репозитория, в venv проекта (Python 3.14). DRE нужен Playwright + Chromium.

```bash
python3.14 -m venv .venv
.venv/bin/pip install -e .
.venv/bin/playwright install chromium
```

## Root — каталог URL

Собирают `url`, `title`, `path`. Текст страниц не качают. Всегда **`-O`** (overwrite): `-o` дописывает в файл и ломает JSON.

```bash
scrapy crawl aima_crawler -O ptchat/spiders/parsing-results/aima_parsed_output.json
scrapy crawl vistos_crawler -O ptchat/spiders/parsing-results/vistos_parsed_output.json
scrapy crawl dre_crawler -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

Проверка DRE (один запрос):

```bash
scrapy crawl dre_crawler \
  -a query="Lei n.º 23/2007" \
  -a results_per_query=5 \
  -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

Если поле поиска DRE не появляется:

```bash
scrapy crawl dre_crawler -a headed=1 -O ptchat/spiders/parsing-results/dre_parsed_output.json
```

## Content — текст страниц

Читают каталог root-паука и пишут по одному JSON на страницу в `ptchat/spiders/parsing-results/{aima,vistos,dre}_pages/`. **`-o` / `-O` не нужны.**

```bash
scrapy crawl aima_content_crawler
scrapy crawl vistos_content_spider
scrapy crawl dre_content_spider
```

Несколько страниц:

```bash
scrapy crawl aima_content_crawler -a limit=5
scrapy crawl vistos_content_spider -a limit=5
scrapy crawl dre_content_spider -a limit=3
```

Один URL:

```bash
scrapy crawl aima_content_crawler \
  -a url="https://aima.gov.pt/pt/viver,https://aima.gov.pt/pt/viver/brexit"
scrapy crawl dre_content_spider \
  -a url="https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814"
```

DRE в окне браузера:

```bash
scrapy crawl dre_content_spider -a headed=1 -a limit=1
```

Подробности: [documentation/root-spiders.md](documentation/root-spiders.md), [documentation/content-spiders.md](documentation/content-spiders.md).
