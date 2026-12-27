import unittest

from ptchat.db.chunk import chunk_dre_articles, chunk_page, chunk_text


class ChunkTextTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(chunk_text(""), [])
        self.assertEqual(chunk_text("   \n\n  "), [])

    def test_short_stays_one_chunk(self):
        text = "Primeiro parágrafo.\n\nSegundo parágrafo."
        chunks = chunk_text(text)
        self.assertEqual(len(chunks), 1)
        self.assertIn("Primeiro parágrafo.", chunks[0])
        self.assertIn("Segundo parágrafo.", chunks[0])

    def test_paragraphs_split_with_overlap(self):
        first = "A" * 500
        second = "B" * 400
        chunks = chunk_text(f"{first}\n\n{second}", size=800, overlap=150)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[0], first)
        self.assertTrue(chunks[1].startswith(first[-150:]))
        self.assertIn(second, chunks[1])

    def test_single_newlines_pack_like_paragraphs(self):
        first = "A" * 500
        second = "B" * 400
        chunks = chunk_text(f"{first}\n{second}", size=800, overlap=150)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[0], first)
        self.assertIn(second, chunks[1])

    def test_long_paragraph_splits_on_words(self):
        words = " ".join(f"palavra{i:03d}" for i in range(80))
        chunks = chunk_text(words, size=100, overlap=20)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk) <= 100 for chunk in chunks[:-1]))
        joined = " ".join(chunks)
        for token in words.split():
            self.assertIn(token, joined)

    def test_dre_splits_on_articles_and_prefixes_title(self):
        text = (
            "Preâmbulo da lei.\n\n"
            "Artigo 81.º\nPedido\n\n"
            "Artigo 82.º\n"
            "O pedido de renovação de autorização de residência deve ser decidido no prazo de 60 dias.\n"
            "Na falta de decisão o pedido entende-se como deferido."
        )
        chunks = chunk_dre_articles(text, title="Lei n.º 23/2007")
        joined = "\n".join(chunks)
        self.assertTrue(any("Artigo 82.º" in chunk and "60 dias" in chunk for chunk in chunks))
        self.assertTrue(all(chunk.startswith("Lei n.º 23/2007") for chunk in chunks))
        self.assertIn("Artigo 81.º", joined)

    def test_dre_ignores_inline_artigo_mentions(self):
        text = (
            "Artigo 82.º\n"
            "Ver o artigo 78.º da mesma lei e o artigo 87.º do CPA.\n"
            "Artigo 83.º\n"
            "Direitos."
        )
        chunks = chunk_dre_articles(text, title="Lei n.º 23/2007")
        self.assertEqual(len(chunks), 2)
        self.assertIn("artigo 78.º", chunks[0])
        self.assertIn("Artigo 83.º", chunks[1])

    def test_chunk_page_uses_articles_only_for_dre(self):
        text = "Artigo 1.º\nUm.\n\nArtigo 2.º\nDois."
        dre = chunk_page(text, source="dre", title="CPA")
        aima = chunk_page(text, source="aima", title="CPA")
        self.assertGreaterEqual(len(dre), 2)
        self.assertEqual(len(aima), 1)
        self.assertIn("Artigo 1.º", aima[0])
        self.assertIn("Artigo 2.º", aima[0])


if __name__ == "__main__":
    unittest.main()
