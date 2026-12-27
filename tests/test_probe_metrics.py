import unittest

from ptchat.eval.probe import hit_at_k, mrr, recall_at_k, retrieval_metrics, url_matches_gold


class RetrievalMetricsTest(unittest.TestCase):
    def test_gold_urls_attached_to_cases(self):
        from ptchat.eval.cases import CASES

        renew = next(case for case in CASES if case["id"] == "renew_how")
        self.assertEqual(renew["gold_urls"], ["portal-de-renovacoes"])
    def test_substring_gold_match(self):
        self.assertTrue(url_matches_gold("https://aima.gov.pt/pt/viver/brexit", "/brexit"))
        self.assertFalse(url_matches_gold("https://aima.gov.pt/pt/viver/cplp", "/brexit"))

    def test_hit_recall_mrr(self):
        retrieved = [
            "https://vistos.mne.gov.pt/other",
            "https://aima.gov.pt/pt/viver/brexit",
            "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
        ]
        gold = ["/brexit", "23-2007-635814"]
        self.assertTrue(hit_at_k(retrieved, gold, 3))
        self.assertFalse(hit_at_k(retrieved, gold, 1))
        self.assertEqual(recall_at_k(retrieved, gold, 3), 1.0)
        self.assertEqual(recall_at_k(retrieved, gold, 2), 0.5)
        self.assertEqual(mrr(retrieved, gold, 3), 0.5)

    def test_no_gold_is_none(self):
        metrics = retrieval_metrics(["https://x"], [], k=5)
        self.assertIsNone(metrics["hit_at_k"])
        self.assertIsNone(metrics["recall_at_k"])
        self.assertIsNone(metrics["mrr"])


if __name__ == "__main__":
    unittest.main()
