"""Retrieval probe: live rewrite + per-source dense hits vs gold URLs and corpus needles."""

from openai import OpenAI

from ptchat.db.embed import embed_texts
from ptchat.db.load import SOURCES
from ptchat.db.search import search_chunks

NEEDLES = (
    "prazo de 60 dias",
    "pedido de renovação de autorização de residência deve ser decidido",
    "entende-se como deferido",
    "quatro remunerações",
    "920",
)

REWRITE_SYSTEM = """Rewrite the latest user message as a standalone Portuguese (Portugal) search query for official immigration, visa, and law pages (AIMA, vistos MNE, Diário da República).
Map slang to official regime names, not legal conclusions (no article numbers, deadlines, salary multiples, or visa letter codes unless the user asked about that code).
Use one canonical phrase plus at most one or two official synonyms. Do not concatenate every alias. Do not answer the question.
For delayed residence-permit approval, search prazo de decisão renovação autorização de residência and falta de decisão deferido. Do not search for a contact form.
For moving to Portugal on remote B2B / nómada, keep nómada digital atividade profissional prestada de forma remota and add retribuição mínima mensal garantida remunerações mínimas visto residência even if the user did not ask for a number. Do not replace the regime with only subsistence terms.
Return only the query, no quotes."""


def needle_flags(text):
    blob = (text or "").lower()
    return {needle: needle.lower() in blob for needle in NEEDLES}


def rewrite_query(client: OpenAI, text: str) -> str:
    completion = client.chat.completions.create(
        model="gpt-4o-mini",
        temperature=0,
        messages=[
            {"role": "system", "content": REWRITE_SYSTEM},
            {"role": "user", "content": text},
        ],
    )
    return (completion.choices[0].message.content or text).strip()


CONSOLIDADA_SQL = """
SELECT source, title, url, last_crawl_date, content, embedding <=> %s::vector AS score
FROM chunks
WHERE url LIKE '%%/lei/23-2007-635814%%'
ORDER BY embedding <=> %s::vector
LIMIT %s
"""


def hydrate_consolidada(conn, client, query, hits, k=3):
    if any("63-2015" in (hit.get("url") or "") for hit in hits) and not any(
        "23-2007-635814" in (hit.get("url") or "") for hit in hits
    ):
        (vector,) = embed_texts(client, [query])
        with conn.cursor() as cur:
            cur.execute(CONSOLIDADA_SQL, (vector, vector, k))
            extra = []
            for source_name, title, url, last_crawl_date, content, score in cur.fetchall():
                extra.append(
                    {
                        "source": source_name,
                        "title": title,
                        "url": url,
                        "last_crawl_date": last_crawl_date.isoformat(),
                        "content": content,
                        "score": float(score),
                    }
                )
        hits = extra + hits
        dre = [hit for hit in hits if hit["source"] == "dre"]
        return hits, dre[: 4 + k]
    return hits, None


def search_per_source(conn, client, query, k=4):
    by_source = {}
    for name in SOURCES:
        by_source[name] = search_chunks(conn, client, query, k=k, source=name)
    return by_source


def summarize_hits(hits):
    return [
        {
            "source": hit["source"],
            "score": round(hit["score"], 4),
            "url": hit["url"],
            "title": (hit.get("title") or "")[:90],
            "snippet": (hit.get("content") or "").replace("\n", " ")[:200],
        }
        for hit in hits
    ]


def url_matches_gold(url, gold):
    return (gold or "").lower() in (url or "").lower()


def hit_at_k(retrieved_urls, gold_urls, k):
    if not gold_urls:
        return None
    head = retrieved_urls[:k]
    return any(url_matches_gold(url, gold) for url in head for gold in gold_urls)


def recall_at_k(retrieved_urls, gold_urls, k):
    if not gold_urls:
        return None
    head = retrieved_urls[:k]
    matched = sum(1 for gold in gold_urls if any(url_matches_gold(url, gold) for url in head))
    return matched / len(gold_urls)


def mrr(retrieved_urls, gold_urls, k):
    if not gold_urls:
        return None
    for rank, url in enumerate(retrieved_urls[:k], start=1):
        if any(url_matches_gold(url, gold) for gold in gold_urls):
            return 1.0 / rank
    return 0.0


def retrieval_metrics(retrieved_urls, gold_urls, k=12):
    return {
        "hit_at_k": hit_at_k(retrieved_urls, gold_urls, k),
        "recall_at_k": recall_at_k(retrieved_urls, gold_urls, k),
        "mrr": mrr(retrieved_urls, gold_urls, k),
        "k": k,
    }


def probe_case(conn, client, case, k=4):
    content = case.get("content") or ""
    rewritten = rewrite_query(client, content)
    per_source = search_per_source(conn, client, rewritten, k=k)
    hits = [hit for name in SOURCES for hit in per_source[name]]
    hits.sort(key=lambda item: item["score"])
    blob = "\n".join(hit.get("content") or "" for hit in hits)
    hits, hydrated_dre = hydrate_consolidada(conn, client, rewritten, hits)
    if hydrated_dre is not None:
        per_source["dre"] = hydrated_dre
        blob = "\n".join(hit.get("content") or "" for hit in hits)
    retrieved_urls = [hit.get("url") or "" for hit in hits]
    gold_urls = case.get("gold_urls") or []
    return {
        "id": case.get("id"),
        "content": content,
        "rewrite": rewritten,
        "gold_search": case.get("search"),
        "gold_urls": gold_urls,
        "needles": needle_flags(blob),
        "metrics": retrieval_metrics(retrieved_urls, gold_urls, k=k * len(SOURCES)),
        "hits": {name: summarize_hits(rows) for name, rows in per_source.items()},
    }
