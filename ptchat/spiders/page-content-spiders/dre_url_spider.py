import hashlib
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import scrapy
from scrapy.exceptions import CloseSpider

SPIDERS_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = SPIDERS_ROOT.parent.parent
OUTPUT_DIR = SPIDERS_ROOT / "parsing-results" / "dre_pages"
DEBUG_ROOT = REPO_ROOT / "debugg"
DIPLOMA_CONTENT = (
    "#b1-DiplomaDetailContent, #ConteudoDiploma, .texto.int-links, "
    "main, article, .lexionario"
)
COOKIE_BUTTONS = (
    "#onetrust-accept-btn-handler",
    "button#accept-cookies",
    'button:has-text("Aceitar todos")',
    'button:has-text("Aceitar cookies")',
    'button:has-text("Aceitar")',
)
CONSOLIDADA_CONTROLS = (
    'a[href*="legislacao-consolidada"]',
    'a:has-text("Versão Consolidada")',
    'button:has-text("Versão Consolidada")',
)
DIPLOMA_READY = re.compile(
    r"TEXTO|Artigo\s+\d+|prazo procedimental|PALAVRAS-CHAVE|Código do Procedimento",
    re.I,
)


class DreUrlSpider(scrapy.Spider):
    name = "dre_url_spider"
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
        "PLAYWRIGHT_DEFAULT_NAVIGATION_TIMEOUT": 90_000,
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

    def __init__(self, url=None, headed=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.target_url = (url or "").strip()
        if not self.target_url:
            raise ValueError("dre_url_spider requires -a url=https://diariodarepublica.pt/...")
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
        self.output_dir.mkdir(parents=True, exist_ok=True)
        yield scrapy.Request(
            self.target_url,
            callback=self.parse_page,
            errback=self.errback_close_page,
            meta={
                "playwright": True,
                "playwright_include_page": True,
                "playwright_page_goto_kwargs": {"wait_until": "domcontentloaded", "timeout": 90_000},
            },
        )

    async def parse_page(self, response):
        page = response.meta["playwright_page"]
        try:
            await self._dismiss_cookies(page)
            content = await self._wait_for_diploma_text(page)
            if not content:
                await self._dump_content_debug(page, self.target_url)
                raise CloseSpider(f"empty diploma content for {self.target_url}")
            if await self._open_consolidada(page):
                consolidada = await self._wait_for_diploma_text(page, min_len=max(500, len(content)))
                if consolidada:
                    content = consolidada
            title = await self._page_title(page)
            item = {
                "url": self.target_url,
                "title": title,
                "path": [part for part in urlparse(self.target_url).path.split("/") if part],
                "content": content,
            }
            self._write_page(item)
            self.logger.info("Wrote %s chars for %s", len(content), self.target_url)
            yield item
        finally:
            await page.close()

    async def errback_close_page(self, failure):
        self.logger.error("Failed to fetch %s: %s", self.target_url, failure.value)
        page = failure.request.meta.get("playwright_page")
        if page:
            await page.close()
        raise CloseSpider(f"failed to fetch {self.target_url}")

    async def _dismiss_cookies(self, page):
        for selector in COOKIE_BUTTONS:
            locator = page.locator(selector).first
            try:
                if await locator.is_visible(timeout=400):
                    await locator.click(timeout=2_000)
                    await page.wait_for_timeout(300)
                    self.logger.info("Dismissed cookie banner via %s", selector)
                    return
            except Exception:
                continue

    async def _open_consolidada(self, page):
        for selector in CONSOLIDADA_CONTROLS:
            locator = page.locator(selector).first
            try:
                if not await locator.is_visible(timeout=800):
                    continue
                await locator.click(timeout=5_000)
                await page.wait_for_timeout(1_000)
                self.logger.info("Opened consolidada via %s", selector)
                return True
            except Exception:
                continue
        self.logger.info("No consolidada control on %s", page.url)
        return False

    async def _diploma_inner_text(self, page):
        best = ""
        for selector in DIPLOMA_CONTENT.split(", "):
            locator = page.locator(selector).first
            try:
                if await locator.count() == 0:
                    continue
                text = (await locator.inner_text(timeout=1_000)).strip()
                if len(text) > len(best):
                    best = text
            except Exception:
                continue
        if len(best) < 200:
            try:
                body = (await page.locator("body").inner_text()).strip()
                if len(body) > len(best):
                    best = body
            except Exception:
                pass
        return best

    async def _wait_for_diploma_text(self, page, min_len=200):
        text = ""
        for _ in range(45):
            text = await self._diploma_inner_text(page)
            if len(text) >= min_len and DIPLOMA_READY.search(text):
                return text
            await page.wait_for_timeout(1_000)
        if len(text) >= min_len and DIPLOMA_READY.search(text):
            return text
        return ""

    async def _page_title(self, page):
        raw = (await page.title() or "").strip()
        raw = re.sub(r"\s*[|\-–].*Diário da República.*$", "", raw, flags=re.I).strip()
        raw = re.sub(r"\s*\|\s*DR\s*$", "", raw, flags=re.I).strip()
        return raw or None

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
