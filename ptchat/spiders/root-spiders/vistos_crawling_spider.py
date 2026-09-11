from scrapy.spiders import CrawlSpider, Rule
from scrapy.linkextractors import LinkExtractor
from urllib.parse import urlparse

class CrawlingSpider(CrawlSpider):
    name = "vistos_crawler"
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
    allowed_domains = ['vistos.mne.gov.pt']
    start_urls = [
        'https://vistos.mne.gov.pt/', 
        'https://vistos.mne.gov.pt/pt/vistos-nacionais',
        'https://vistos.mne.gov.pt/pt/vistos-nacionais/informacao-geral',
        'https://vistos.mne.gov.pt/pt/vistos-nacionais/documentacao-instrutoria',
        'https://vistos.mne.gov.pt/pt/vistos-schengen',
        'https://vistos.mne.gov.pt/pt/vistos-schengen/informacao-geral',
        'https://vistos.mne.gov.pt/pt/vistos-schengen/documentacao-instrutoria',
        ]

    rules = (
        Rule(
            LinkExtractor(allow='pt'),
            callback='parse_item',
            follow=True,
            ),
    )

    def parse_item(self, response):
        path = [p for p in urlparse(response.url).path.split("/") if p]
        yield {
            "url": response.url,
            "title": response.css("title::text").get(),
            "path": path,
        }