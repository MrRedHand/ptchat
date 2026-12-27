import unittest

from ptchat.db.embed import _embed_input, deletion_scope, page_urls


class DeletionScopeTest(unittest.TestCase):
    def test_replace_without_limit_wipes_source(self):
        self.assertEqual(deletion_scope("replace", pages=[(1, "t", "https://a", [], None, "x")]), ("source", None))

    def test_replace_with_limit_deletes_only_fetched_urls(self):
        pages = [
            (1, "t", "https://aima.gov.pt/a", [], None, "one"),
            (2, "t", "https://aima.gov.pt/b", [], None, "two"),
        ]
        self.assertEqual(
            deletion_scope("replace", limit=2, pages=pages),
            ("urls", ["https://aima.gov.pt/a", "https://aima.gov.pt/b"]),
        )

    def test_replace_with_limit_and_no_pages_deletes_nothing(self):
        self.assertIsNone(deletion_scope("replace", limit=3, pages=[]))

    def test_upsert_deletes_that_url_even_if_page_missing(self):
        self.assertEqual(
            deletion_scope("upsert", url="https://aima.gov.pt/a", pages=[]),
            ("urls", ["https://aima.gov.pt/a"]),
        )

    def test_page_urls(self):
        self.assertEqual(page_urls([(1, "t", "https://x", [], None, "c")]), ["https://x"])


class EmbedInputTest(unittest.TestCase):
    def test_does_not_double_prefix_title(self):
        chunk = "Lei n.º 23/2007\n\nArtigo 82.º"
        self.assertEqual(_embed_input("Lei n.º 23/2007", chunk), chunk)

    def test_prefixes_when_title_missing_from_chunk(self):
        self.assertEqual(_embed_input("Brexit", "Body"), "Brexit\n\nBody")


if __name__ == "__main__":
    unittest.main()
