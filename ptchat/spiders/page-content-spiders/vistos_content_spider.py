import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlparse

import scrapy
from lxml import html as lhtml

SPIDERS_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = SPIDERS_ROOT / "parsing-results" / "vistos_parsed_output.json"
OUTPUT_DIR = SPIDERS_ROOT / "parsing-results" / "vistos_pages"

CONTENT_XPATHS = (
    '//div[contains(@class, "item-page")]',
    '//main[@id="main"]',
    "//main",
)

CHROME_XPATHS = (
    ".//*[@id='navall']",
    ".//*[@id='navheader']",
    ".//*[@id='header']",
    ".//*[@id='acessibilitynav']",
    ".//*[contains(@class, 'footer-main')]",
    ".//*[contains(@class, 'footer-bottom')]",
    ".//*[contains(@class, 'hidden-print')]",
)


class VistosContentSpider(scrapy.Spider):
    name = "vistos_content_spider"
    allowed_domains = ["vistos.mne.gov.pt"]
    custom_settings = {
        "USER_AGENT": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
        ),
        "DEFAULT_REQUEST_HEADERS": {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-PT,pt;q=0.9,en;q=0.8",
        },
    }

    def __init__(self, catalog=None, limit=None, url=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.catalog_path = Path(catalog) if catalog else CATALOG_PATH
        self.limit = int(limit) if limit else None
        self.url_filter = {item.strip() for item in url.split(",") if item.strip()} if url else None
        self.output_dir = OUTPUT_DIR

    async def start(self):
        if not self.catalog_path.is_file():
            raise FileNotFoundError(f"Vistos catalog not found: {self.catalog_path}")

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
                errback=self.errback,
                meta={
                    "catalog_url": url,
                    "catalog_title": page.get("title"),
                    "catalog_path": page.get("path") or [],
                },
            )

    def parse_page(self, response):
        item = {
            "url": response.meta["catalog_url"],
            "title": response.meta["catalog_title"],
            "path": response.meta["catalog_path"],
            "content": self._extract_content(response),
        }
        self._write_page(item)
        yield item

    def errback(self, failure):
        url = failure.request.meta.get("catalog_url") or failure.request.url
        self.logger.warning("Failed to fetch %s: %s", url, failure.value)

    def _extract_content(self, response):
        tree = lhtml.fromstring(response.body)
        root = None
        for xpath in CONTENT_XPATHS:
            nodes = tree.xpath(xpath)
            if nodes:
                root = nodes[0]
                break
        if root is None:
            root = tree.find("body")
            if root is None:
                return ""
            for xpath in CHROME_XPATHS:
                for element in root.xpath(xpath):
                    parent = element.getparent()
                    if parent is not None:
                        parent.remove(element)

        for element in root.xpath(".//script|.//style|.//noscript|.//svg"):
            parent = element.getparent()
            if parent is not None:
                parent.remove(element)

        lines = [re.sub(r"\s+", " ", text).strip() for text in root.itertext()]
        return "\n".join(line for line in lines if line)

    def _write_page(self, item):
        path = self.output_dir / self._page_filename(item["url"], item["path"])
        path.write_text(
            json.dumps(item, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _page_filename(self, url, path):
        parsed = urlparse(url)
        parts = list(path or [])
        if parsed.netloc and parsed.netloc != "vistos.mne.gov.pt":
            parts = [parsed.netloc] + parts
        slug = "__".join(parts) if parts else "index"
        slug = re.sub(r"[^A-Za-z0-9._-]+", "-", slug).strip("-") or "page"
        if parsed.query:
            slug = f"{slug}__{hashlib.sha1(url.encode('utf-8')).hexdigest()[:8]}"
        if len(slug) > 180:
            slug = f"{slug[:180].rstrip('-')}__{hashlib.sha1(url.encode('utf-8')).hexdigest()[:8]}"
        return f"{slug}.json"
