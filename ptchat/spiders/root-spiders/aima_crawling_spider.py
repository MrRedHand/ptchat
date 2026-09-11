from scrapy.spiders import CrawlSpider, Rule
from scrapy.linkextractors import LinkExtractor
from urllib.parse import urlparse

class CrawlingSpider(CrawlSpider):
    name = "aima_crawler"
    allowed_domains = ['aima.gov.pt']
    start_urls = ['https://aima.gov.pt/']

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