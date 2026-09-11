import re
from datetime import date
from pathlib import Path
from urllib.parse import urldefrag, urlparse

import scrapy

HOME_URL = "https://diariodarepublica.pt/dr/home"
SEARCH_INPUT = "#b2-b10-Input_Search"
SEARCH_DROPDOWN = "#b2-b10-DropdownTipoConteudoToSearch"
SEARCH_BUTTON = "#b2-b10-Pesquisar"
DEBUG_ROOT = Path(__file__).resolve().parents[2] / "debugg"
LEGISLACAO_VALUE = "0"


class DreCrawlingSpider(scrapy.Spider):
    name = "dre_crawler"
    allowed_domains = ["diariodarepublica.pt"]
    queries = [
        "Lei n.º 23/2007",
        "Decreto Regulamentar n.º 84/2007",
        "Decreto Regulamentar da Lei de Estrangeiros",
        "Agência para a Integração, Migrações e Asilo",
        "Decreto-Lei n.º 41/2023",
        "Lei n.º 37/2006",
        "Acordo de Saída Reino Unido",
        "certificado de registo cidadão da União Europeia",
        "autorização de residência CPLP",
        "Acordo sobre a Mobilidade entre os Estados-Membros da CPLP",
        "Lei n.º 27/2008",
        "proteção temporária Ucrânia",
        "Lei n.º 67/2003",
        "Lei n.º 37/81",
        "StartUP Visa",
        "Tech Visa",
        "nómadas digitais",
        "meios de subsistência estrangeiros",
        "taxas autorização de residência AIMA",
    ]
    seed_diplomas = [
        ("Lei n.º 23/2007", "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814"),
        ("Lei n.º 27/2008", "https://diariodarepublica.pt/dr/detalhe/lei/27-2008-456263"),
        ("Lei n.º 41/2023", "https://diariodarepublica.pt/dr/detalhe/lei/41-2023-217571941"),
    ]

    custom_settings = {
        "DOWNLOAD_HANDLERS": {
            "http": "scrapy_playwright.handler.ScrapyPlaywrightDownloadHandler",
            "https": "scrapy_playwright.handler.ScrapyPlaywrightDownloadHandler",
        },
        "TWISTED_REACTOR": "twisted.internet.asyncioreactor.AsyncioSelectorReactor",
        "PLAYWRIGHT_BROWSER_TYPE": "chromium",
        "PLAYWRIGHT_LAUNCH_OPTIONS": {
            "headless": True,
            "args": ["--disable-blink-features=AutomationControlled"],
        },
        "PLAYWRIGHT_DEFAULT_NAVIGATION_TIMEOUT": 60_000,
        "PLAYWRIGHT_CONTEXTS": {
            "default": {
                "viewport": {"width": 1440, "height": 900},
                "locale": "pt-PT",
                "user_agent": (
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/122.0.0.0 Safari/537.36"
                ),
            }
        },
        "CONCURRENT_REQUESTS_PER_DOMAIN": 1,
        "DOWNLOAD_DELAY": 2,
        "USER_AGENT": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
        ),
        "DEFAULT_REQUEST_HEADERS": {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-PT,pt;q=0.9,en;q=0.8",
        },
    }

    def __init__(self, query=None, results_per_query=10, headed=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.query_arg = query
        if query:
            self.queries = [query]
        self.results_per_query = int(results_per_query)
        self.headed = str(headed).lower() in {"1", "true", "yes"}
        self.seen_urls = set()

    @classmethod
    def from_crawler(cls, crawler, *args, **kwargs):
        spider = super().from_crawler(crawler, *args, **kwargs)
        if spider.headed:
            opts = dict(crawler.settings.getdict("PLAYWRIGHT_LAUNCH_OPTIONS") or {})
            opts["headless"] = False
            crawler.settings.set("PLAYWRIGHT_LAUNCH_OPTIONS", opts, priority="spider")
        return spider

    async def start(self):
        for title, url in self.seed_diplomas:
            if self.query_arg and self.query_arg not in title and title not in self.query_arg:
                continue
            item = self._catalog_item(url, title)
            if item:
                yield item

        yield scrapy.Request(
            HOME_URL,
            callback=self.parse_home,
            errback=self.errback_close_page,
            dont_filter=True,
            meta={
                "playwright": True,
                "playwright_include_page": True,
            },
        )

    async def parse_home(self, response):
        page = response.meta["playwright_page"]
        try:
            if not await self._wait_for_search_ui(page):
                await self._dump_search_debug(page)
                return

            home_urls = await self._wait_for_home_catalog(page, response)
            previous_urls = set(home_urls)

            for query in self.queries:
                if not await page.locator(SEARCH_INPUT).first.is_visible():
                    await page.goto(HOME_URL, wait_until="domcontentloaded")
                    if not await self._wait_for_search_ui(page):
                        await self._dump_search_debug(page)
                        return
                    home_urls = await self._wait_for_home_catalog(page, response)
                    previous_urls = set(home_urls)

                await self._submit_search(page, query)
                updated = await self._wait_for_search_results_page(page, previous_urls)
                if not updated:
                    try:
                        await page.locator(SEARCH_BUTTON).first.click(timeout=5_000)
                    except Exception:
                        self.logger.warning("Search button click failed for query: %s", query)
                    updated = await self._wait_for_search_results_page(page, previous_urls)

                if "pesquisa" not in page.url:
                    self.logger.warning("Still on home after search for query: %s", query)
                    continue
                if not updated:
                    self.logger.warning("Search results may be stale for query: %s", query)

                cards = await self._collect_diploma_cards(page, response, exclude=home_urls)
                if not cards:
                    self.logger.warning("No diploma links for query: %s", query)
                    continue

                previous_urls = {card["url"] for card in cards} | set(home_urls)
                titles = {}
                for card in cards:
                    titles.setdefault(card["url"], card["title"])
                yielded = 0
                for url in self._rank_diploma_urls(titles, query):
                    item = self._catalog_item(url, titles.get(url))
                    if not item:
                        continue
                    yielded += 1
                    yield item
                    if yielded >= self.results_per_query:
                        break
        except Exception:
            self.logger.exception("DRE search UI failed; seed diplomas still scraped")
            await self._dump_search_debug(page)
        finally:
            await page.close()

    async def errback_close_page(self, failure):
        page = failure.request.meta.get("playwright_page")
        if page:
            await page.close()

    def _catalog_item(self, url, title):
        url = self._normalize_diploma_url(url)
        if not url or url in self.seen_urls:
            return None
        self.seen_urls.add(url)
        return {
            "url": url,
            "title": title or None,
            "path": [part for part in urlparse(url).path.split("/") if part],
        }

    async def _wait_for_search_ui(self, page):
        try:
            await page.locator(SEARCH_INPUT).first.wait_for(state="visible", timeout=30_000)
            return True
        except Exception:
            return False

    async def _select_legislacao(self, page):
        try:
            await page.locator(SEARCH_DROPDOWN).select_option(LEGISLACAO_VALUE, timeout=5_000)
        except Exception:
            self.logger.warning("Could not set search type to Legislação")

    async def _submit_search(self, page, query):
        await self._select_legislacao(page)
        search_box = page.locator(SEARCH_INPUT).first
        await search_box.fill(query)
        await search_box.press("Enter")

    async def _wait_for_home_catalog(self, page, response):
        last = set()
        for _ in range(12):
            await page.wait_for_timeout(500)
            current = await self._snapshot_detalhe_urls(page, response)
            if len(current) >= 5 and current == last:
                return current
            last = current
        return last

    async def _snapshot_detalhe_urls(self, page, response):
        cards = await self._collect_diploma_cards(page, response, exclude=set())
        return {card["url"] for card in cards}

    async def _wait_for_search_results_page(self, page, stale_urls):
        try:
            await page.wait_for_url(re.compile(r"/dr/pesquisa"), timeout=15_000)
        except Exception:
            pass
        return await self._wait_for_new_results(page, stale_urls)

    async def _wait_for_new_results(self, page, stale_urls):
        stale = list(stale_urls)
        try:
            await page.wait_for_function(
                """(stale) => {
                    const hrefs = [...document.querySelectorAll("a[href*='/dr/detalhe/']")].map((a) => {
                        const href = (a.href || '').split('#')[0].split('?')[0];
                        return href.replace('/dre/detalhe/', '/dr/detalhe/');
                    });
                    return hrefs.some((href) => (
                        href.includes('/dr/detalhe/')
                        && !href.includes('/diario-republica/')
                        && !stale.includes(href)
                    ));
                }""",
                arg=stale,
                timeout=15_000,
            )
            return True
        except Exception:
            return False

    async def _collect_diploma_cards(self, page, response, exclude):
        rows = await page.eval_on_selector_all(
            "a[href*='/dr/detalhe/']",
            "els => els.map(el => ({href: el.href, title: (el.innerText || '').trim()}))",
        )
        cards = []
        for row in rows:
            url = self._normalize_diploma_url(response.urljoin(row.get("href") or ""))
            if not url or url in exclude:
                continue
            cards.append({"url": url, "title": (row.get("title") or "").strip() or None})
        return cards

    async def _dump_search_debug(self, page):
        try:
            body = await page.locator("body").inner_text()
        except Exception:
            body = ""
        self.logger.warning(
            "Search UI not visible url=%s title=%s body=%s",
            page.url,
            await page.title(),
            body[:2000],
        )
        screenshot = self._debug_screenshot_path(page.url)
        try:
            screenshot.parent.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(screenshot), full_page=True)
            self.logger.warning("Wrote search debug screenshot to %s", screenshot)
        except Exception:
            self.logger.exception("Could not write search debug screenshot")

    def _debug_screenshot_path(self, url):
        parts = [part for part in urlparse(url).path.split("/") if part and part not in {".", ".."}]
        if not parts:
            parts = ["index"]
        *dirs, leaf = parts
        if not leaf.lower().endswith(".png"):
            leaf = f"{leaf}.png"
        return DEBUG_ROOT / self.name / date.today().isoformat() / Path(*dirs, leaf)

    def _normalize_diploma_url(self, url):
        url, _ = urldefrag(url)
        url = url.split("?")[0].replace("/dre/detalhe/", "/dr/detalhe/")
        parsed = urlparse(url)
        if parsed.netloc != "diariodarepublica.pt":
            return None
        if "/dr/detalhe/" not in parsed.path:
            return None
        if "/dr/detalhe/diario-republica/" in parsed.path:
            return None
        return url

    def _rank_diploma_urls(self, urls, query):
        query_l = query.lower()
        year_number = re.search(r"(\d{1,3})\s*/\s*(\d{4})", query)

        def score(url):
            path = urlparse(url).path.lower()
            points = 0
            if "lei n" in query_l or query_l.startswith("lei"):
                points += 20 if "/lei/" in path else 0
            if "decreto-lei" in query_l:
                points += 20 if "/decreto-lei/" in path else 0
            if "decreto regulamentar" in query_l:
                points += 20 if "/decreto-regulamentar/" in path else 0
            if year_number:
                token = f"{year_number.group(1)}-{year_number.group(2)}"
                if token in path:
                    points += 15
            if "regional" in path:
                points -= 8
            return points

        return sorted(dict.fromkeys(urls), key=score, reverse=True)
