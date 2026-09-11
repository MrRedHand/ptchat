import hashlib
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import scrapy

SPIDERS_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = SPIDERS_ROOT.parent.parent
CATALOG_PATH = SPIDERS_ROOT / "parsing-results" / "dre_parsed_output.json"
OUTPUT_DIR = SPIDERS_ROOT / "parsing-results" / "dre_pages"
DEBUG_ROOT = REPO_ROOT / "debugg"
DIPLOMA_CONTENT = "#b1-DiplomaDetailContent, #ConteudoDiploma, .texto.int-links"


class DreContentSpider(scrapy.Spider):
    name = "dre_content_spider"
    allowed_domains = ["diariodarepublica.pt"]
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

    def __init__(self, catalog=None, limit=None, url=None, headed=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.catalog_path = Path(catalog) if catalog else CATALOG_PATH
        self.limit = int(limit) if limit else None
        self.url_filter = {item.strip() for item in url.split(",") if item.strip()} if url else None
        self.headed = str(headed).lower() in {"1", "true", "yes"}
        self.output_dir = OUTPUT_DIR

    @classmethod
    def from_crawler(cls, crawler, *args, **kwargs):
        spider = super().from_crawler(crawler, *args, **kwargs)
        if spider.headed:
            opts = dict(crawler.settings.getdict("PLAYWRIGHT_LAUNCH_OPTIONS") or {})
            opts["headless"] = False
            crawler.settings.set("PLAYWRIGHT_LAUNCH_OPTIONS", opts, priority="spider")
        return spider

    async def start(self):
        if not self.catalog_path.is_file():
            raise FileNotFoundError(f"DRE catalog not found: {self.catalog_path}")

        pages = json.loads(self.catalog_path.read_text(encoding="utf-8"))
        if self.url_filter:
            pages = [page for page in pages if page.get("url") in self.url_filter]
        if self.limit is not None:
            pages = pages[: self.limit]

        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.logger.info("Fetching content for %s catalog pages", len(pages))

        for page in pages:
            url = page.get("url")
            if not url:
                continue
            yield scrapy.Request(
                url,
                callback=self.parse_page,
                errback=self.errback_close_page,
                meta={
                    "playwright": True,
                    "playwright_include_page": True,
                    "catalog_url": url,
                    "catalog_title": page.get("title"),
                    "catalog_path": page.get("path") or [],
                },
            )

    async def parse_page(self, response):
        page = response.meta["playwright_page"]
        try:
            item = {
                "url": response.meta["catalog_url"],
                "title": response.meta["catalog_title"],
                "path": response.meta["catalog_path"],
                "content": await self._extract_content(page, response.meta["catalog_url"]),
            }
            self._write_page(item)
            yield item
        finally:
            await page.close()

    async def errback_close_page(self, failure):
        url = failure.request.meta.get("catalog_url") or failure.request.url
        self.logger.warning("Failed to fetch %s: %s", url, failure.value)
        page = failure.request.meta.get("playwright_page")
        if page:
            await page.close()

    async def _extract_content(self, page, url):
        locator = page.locator(DIPLOMA_CONTENT).first
        try:
            await locator.wait_for(state="visible", timeout=30_000)
        except Exception:
            await self._dump_content_debug(page, url)
            return ""

        text = (await locator.inner_text()).strip()
        if not text:
            await self._dump_content_debug(page, url)
            return ""
        return text

    async def _dump_content_debug(self, page, url):
        try:
            body = await page.locator("body").inner_text()
        except Exception:
            body = ""
        self.logger.warning(
            "Diploma content not visible url=%s title=%s body=%s",
            url or page.url,
            await page.title(),
            body[:2000],
        )
        screenshot = self._debug_screenshot_path(url or page.url)
        try:
            screenshot.parent.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(screenshot), full_page=True)
            self.logger.warning("Wrote content debug screenshot to %s", screenshot)
        except Exception:
            self.logger.exception("Could not write content debug screenshot")

    def _debug_screenshot_path(self, url):
        parts = [part for part in urlparse(url).path.split("/") if part and part not in {".", ".."}]
        if not parts:
            parts = ["index"]
        *dirs, leaf = parts
        if not leaf.lower().endswith(".png"):
            leaf = f"{leaf}.png"
        return DEBUG_ROOT / self.name / date.today().isoformat() / Path(*dirs, leaf)

    def _write_page(self, item):
        path = self.output_dir / self._page_filename(item["url"], item["path"])
        path.write_text(
            json.dumps(item, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _page_filename(self, url, path):
        parsed = urlparse(url)
        parts = list(path or [])
        if parsed.netloc and parsed.netloc != "diariodarepublica.pt":
            parts = [parsed.netloc] + parts
        slug = "__".join(parts) if parts else "index"
        slug = re.sub(r"[^A-Za-z0-9._-]+", "-", slug).strip("-") or "page"
        if parsed.query:
            slug = f"{slug}__{hashlib.sha1(url.encode('utf-8')).hexdigest()[:8]}"
        if len(slug) > 180:
            slug = f"{slug[:180].rstrip('-')}__{hashlib.sha1(url.encode('utf-8')).hexdigest()[:8]}"
        return f"{slug}.json"
