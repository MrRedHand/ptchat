import unittest

from ptchat.db.chunk import chunk_text


class ChunkTextTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(chunk_text(""), [])
        self.assertEqual(chunk_text("   \n\n  "), [])

    def test_short_stays_one_chunk(self):
        text = "Primeiro parágrafo.\n\nSegundo parágrafo."
        self.assertEqual(chunk_text(text), [text])

    def test_paragraphs_split_with_overlap(self):
        first = "A" * 500
        second = "B" * 400
        chunks = chunk_text(f"{first}\n\n{second}", size=800, overlap=150)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[0], first)
        self.assertTrue(chunks[1].startswith(first[-150:]))
        self.assertIn(second, chunks[1])

    def test_long_paragraph_splits_on_words(self):
        words = " ".join(f"palavra{i:03d}" for i in range(80))
        chunks = chunk_text(words, size=100, overlap=20)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk) <= 100 for chunk in chunks[:-1]))
        joined = " ".join(chunks)
        for token in words.split():
            self.assertIn(token, joined)


if __name__ == "__main__":
    unittest.main()
