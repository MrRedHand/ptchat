import argparse
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request

from collections import defaultdict

from ptchat.db.embed import DEFAULT_VECTOR_URL
from ptchat.db.search import search_chunks
from ptchat.eval.cases import CASES, LEGACY_CASES
from ptchat.eval.probe import probe_case
import psycopg
from openai import OpenAI
from pgvector.psycopg import register_vector

DEFAULT_API = os.environ.get("PTCHAT_API", "http://127.0.0.1:3002")
KB_MISS = re.compile(
    r"do not have|don't have|n[aã]o tenho|нет этой информации|knowledge base|базе данных",
    re.I,
)

CONTENTS_SQL = "SELECT url, content FROM chunks WHERE url = ANY(%s)"

VISA_CODE = re.compile(r"\bD[1-9]\b", re.I)
IAS_MULTI = re.compile(r"4\s*[×x]\s*IAS", re.I)
ARTIGO = re.compile(r"art(?:igo)?\.?\s*n?\.?º?\s*\d+", re.I)
EURO = re.compile(r"\d[\d.\s]*€")
DAYS = re.compile(r"\b(\d+)\s*(?:dias|дней|дня|дні)\b", re.I)
UTEIS = re.compile(r"úteis|uteis|corridos", re.I)
DATE_EN = re.compile(
    r"\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)",
    re.I,
)
DATE_RU = re.compile(
    r"\d{1,2}\s+(?:январ\w*|феврал\w*|март\w*|апрел\w*|ма[йя]|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)",
    re.I,
)


def fold(text):
    return unicodedata.normalize("NFD", text).encode("ascii", "ignore").decode("ascii").lower()


def _request(method, url, cookies=None, payload=None, timeout=180):
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if cookies:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in cookies.items())
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    last_error = None
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                body = res.read().decode("utf-8")
                jar = {}
                for item in res.headers.get_all("Set-Cookie") or []:
                    name, value = item.split(";", 1)[0].split("=", 1)
                    jar[name] = value
                return res.status, body, jar
        except urllib.error.HTTPError as err:
            last_error = err
            if err.code != 429 or attempt == 7:
                raise
            retry_after = err.headers.get("Retry-After")
            wait = int(retry_after) if retry_after and retry_after.isdigit() else 65
            time.sleep(wait)
    raise last_error


def parse_sse(payload):
    events = []
    for block in payload.split("\n\n"):
        event = None
        data = None
        for line in block.split("\n"):
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                data = line[6:]
        if event and data:
            events.append({"event": event, "data": json.loads(data)})
    return events


def completed_result(payload):
    for item in parse_sse(payload):
        if item["event"] == "completed":
            return item["data"]["result"]
        if item["event"] == "error":
            return {"status": "error", "content": json.dumps(item["data"]), "sources": []}
    return {"status": "error", "content": payload[:500], "sources": []}


def load_chunk_texts(conn, urls):
    if not urls:
        return []
    with conn.cursor() as cur:
        cur.execute(CONTENTS_SQL, (list(urls),))
        return [row[1] or "" for row in cur.fetchall()]


MONTHS_RU = {
    1: "января",
    2: "февраля",
    3: "марта",
    4: "апреля",
    5: "мая",
    6: "июня",
    7: "июля",
    8: "августа",
    9: "сентября",
    10: "октября",
    11: "ноября",
    12: "декабря",
}

MONTHS_EN = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


def source_date_phrases(result):
    phrases = []
    for source in result.get("sources") or []:
        raw = (source.get("last_crawl_date") or "")[:10]
        match = re.match(r"(\d{4})-(\d{2})-(\d{2})", raw)
        if not match:
            continue
        year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
        phrases.append(f"{day} {MONTHS_RU[month]} {year}")
        phrases.append(f"{day} {MONTHS_RU[month]}")
        phrases.append(f"{day} {MONTHS_EN[month - 1]} {year}")
        phrases.append(f"{day} {MONTHS_EN[month - 1]}")
    return phrases


def corpus_blob(result, hits):
    parts = source_date_phrases(result)
    for source in result.get("sources") or []:
        parts.append(source.get("title") or "")
        parts.append(source.get("url") or "")
        parts.append(source.get("last_crawl_date") or "")
    for hit in hits:
        parts.append(hit.get("content") or "")
        parts.append(hit.get("title") or "")
        parts.append(hit.get("url") or "")
    return "\n".join(parts)


def ungrounded_claims(content, corpus, question=""):
    failures = []
    folded = fold(corpus)
    raw_lower = corpus.lower()
    asked = question.lower()
    asked_fold = fold(question)
    for pattern in (VISA_CODE, IAS_MULTI, ARTIGO, EURO, UTEIS):
        for match in pattern.finditer(content):
            token = match.group(0)
            if token.lower() in asked or fold(token) in asked_fold:
                continue
            if fold(token) not in folded and token.lower() not in raw_lower:
                failures.append(f"ungrounded {token!r}")
    for pattern in (DATE_EN, DATE_RU):
        for match in pattern.finditer(content):
            token = match.group(0)
            if token.lower() in asked:
                continue
            if pattern is DATE_EN and token.lower() in raw_lower:
                continue
            failures.append(f"ungrounded {token!r}")
    for match in DAYS.finditer(content):
        number = match.group(1)
        span = match.group(0)
        if span.lower() in asked:
            continue
        if f"{number} dias" not in folded and span.lower() not in raw_lower:
            failures.append(f"ungrounded {span!r}")
    return failures


CONTACT_ONLY = re.compile(
    r"formulário de contacto|контактн|contact form|платформ",
    re.I,
)
INCOME_OMITTED = re.compile(r"quatro|4\s*[×x]|retribui|remunera", re.I)


def buried_source_facts(case, content, corpus):
    if case.get("id") not in ("ar_still_waiting", "b2b_move"):
        return []
    failures = []
    blob = fold(corpus)
    if case["id"] == "ar_still_waiting":
        has_prazo = (
            "pedido de renovacao de autorizacao de residencia deve ser decidido" in blob
            or "entende-se como deferido" in blob
        )
        if has_prazo and "60" not in content and CONTACT_ONLY.search(content):
            failures.append("prazo in sources but answer is contact-only")
    if case["id"] == "b2b_move":
        if "quatro remuneracoes minimas" in blob and not INCOME_OMITTED.search(content):
            failures.append("income rule in sources but omitted")
        if "920" in (corpus or "") and "920" not in content.replace(" ", ""):
            failures.append("RMMG euro in sources but omitted")
    return failures


def check_case(case, result, corpus=""):
    failures = []
    status = result.get("status")
    content = result.get("content") or ""
    if case.get("expect_status") and status != case["expect_status"]:
        failures.append(f"status {status} != {case['expect_status']}")
    if case.get("forbid_status") and status == case["forbid_status"]:
        failures.append(f"status must not be {case['forbid_status']}")
    if case.get("forbid_status") == "out_of_scope" and status == "insufficient_evidence":
        failures.append("insufficient_evidence")
    if status == "complete" and corpus:
        failures.extend(ungrounded_claims(content, corpus, case.get("content") or ""))
        failures.extend(buried_source_facts(case, content, corpus))
    return failures


def select_cases(cases, ids=None, theme=None):
    by_id = {case["id"]: case for case in cases}
    wanted = None
    if ids:
        wanted = {item.strip() for item in ids.split(",") if item.strip()}
        missing = wanted - by_id.keys()
        if missing:
            raise SystemExit(f"unknown case ids: {', '.join(sorted(missing))}")
        extra = set()
        for case_id in wanted:
            current = by_id.get(case_id)
            while current and current.get("follow_up_of"):
                extra.add(current["follow_up_of"])
                current = by_id.get(current["follow_up_of"])
        wanted |= extra
    selected = [case for case in cases if wanted is None or case["id"] in wanted]
    if theme:
        selected = [case for case in selected if case.get("theme") == theme]
        parents = set()
        selected_ids = {case["id"] for case in selected}
        for case in selected:
            parent = case.get("follow_up_of")
            while parent and parent not in selected_ids:
                parents.add(parent)
                parent = (by_id.get(parent) or {}).get("follow_up_of")
        if parents:
            selected_ids |= parents
            selected = [case for case in cases if case["id"] in selected_ids]
    return selected


def print_summary(reports):
    by_theme = defaultdict(lambda: {"ok": 0, "fail": 0, "failed_ids": []})
    ungrounded = []
    false_oos = []
    kb_miss = []
    insufficient = []
    for report in reports:
        theme = report.get("theme") or "(none)"
        bucket = by_theme[theme]
        if report["failures"]:
            bucket["fail"] += 1
            bucket["failed_ids"].append(report["id"])
            for failure in report["failures"]:
                if failure.startswith("ungrounded"):
                    ungrounded.append(f"{report['id']}: {failure}")
                if "out_of_scope" in failure:
                    false_oos.append(report["id"])
        else:
            bucket["ok"] += 1
        if report.get("kb_miss"):
            kb_miss.append(report["id"])
        if report.get("status") == "insufficient_evidence":
            insufficient.append(report["id"])
    print("SUMMARY")
    for theme in sorted(by_theme):
        bucket = by_theme[theme]
        total = bucket["ok"] + bucket["fail"]
        line = f"  {theme}: {bucket['ok']}/{total} ok"
        if bucket["failed_ids"]:
            line += f"  fail={','.join(bucket['failed_ids'])}"
        print(line)
    if false_oos:
        print("false out_of_scope:", ", ".join(false_oos))
    if ungrounded:
        print("ungrounded:")
        for item in ungrounded:
            print(f"  {item}")
    if kb_miss:
        print("kb_miss (said not in knowledge base):", ", ".join(kb_miss))
    if insufficient:
        print("insufficient_evidence:", ", ".join(insufficient))


def main():
    parser = argparse.ArgumentParser(description="Live immigration RAG eval against the API")
    parser.add_argument("--api", default=DEFAULT_API)
    parser.add_argument("--search", action="store_true", help="also print pgvector hits")
    parser.add_argument("--ids", help="comma-separated case ids (includes follow-up parents)")
    parser.add_argument("--theme", help="run only this theme")
    parser.add_argument("--legacy", action="store_true", help="also run the original Russian/PT cases")
    parser.add_argument(
        "--probe",
        action="store_true",
        help="rewrite + per-source pgvector hits vs gold URLs / needles (no chat API)",
    )
    args = parser.parse_args()

    suite = list(CASES)
    if args.legacy:
        suite.extend(LEGACY_CASES)
    cases = select_cases(suite, ids=args.ids, theme=args.theme)
    if not cases:
        raise SystemExit("no cases matched")

    vector_url = os.environ.get("VECTOR_DATABASE_URL", DEFAULT_VECTOR_URL)
    search_conn = psycopg.connect(vector_url)
    register_vector(search_conn)

    if args.probe:
        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            parser.error("--probe requires OPENAI_API_KEY")
        probe_client = OpenAI(api_key=api_key)
        metrics = []
        for case in cases:
            if case.get("expect_status") == "out_of_scope":
                continue
            report = probe_case(search_conn, probe_client, case)
            print(json.dumps(report, ensure_ascii=False, indent=2))
            print("---")
            if report.get("gold_urls"):
                metrics.append(report["metrics"])
        if metrics:
            hits = [item["hit_at_k"] for item in metrics if item["hit_at_k"] is not None]
            recalls = [item["recall_at_k"] for item in metrics if item["recall_at_k"] is not None]
            mrrs = [item["mrr"] for item in metrics if item["mrr"] is not None]
            n = len(hits)
            print("RETRIEVAL")
            print(f"  n={n} Hit@{metrics[0]['k']}={sum(hits) / n:.3f}" if n else "  n=0")
            if recalls:
                print(f"  Recall@{metrics[0]['k']}={sum(recalls) / n:.3f}")
            if mrrs:
                print(f"  MRR={sum(mrrs) / n:.3f}")
        search_conn.close()
        return

    _, _, cookies = _request("POST", f"{args.api}/v1/conversations")
    cookies = {**cookies}

    search_client = None
    if args.search:
        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            parser.error("--search requires OPENAI_API_KEY")
        search_client = OpenAI(api_key=api_key)

    threads = {}
    failed = 0
    reports = []
    for case in cases:
        if case.get("follow_up_of"):
            conv_id = threads[case["follow_up_of"]]
        else:
            _, created, extra = _request("POST", f"{args.api}/v1/conversations", cookies=cookies)
            cookies.update(extra)
            conv_id = json.loads(created)["id"]
        threads[case["id"]] = conv_id
        _, body, extra = _request(
            "POST",
            f"{args.api}/v1/conversations/{conv_id}/messages",
            cookies=cookies,
            payload={"content": case["content"]},
        )
        cookies.update(extra)
        result = completed_result(body)
        hits = []
        if args.search and search_client is not None and case.get("search"):
            hits = search_chunks(search_conn, search_client, case["search"], k=6)
        cited = [item.get("url") for item in result.get("sources") or [] if item.get("url")]
        cited_texts = load_chunk_texts(search_conn, cited)
        corpus = corpus_blob(result, hits) + "\n" + "\n".join(cited_texts)
        failures = check_case(case, result, corpus)
        content = result.get("content") or ""
        report = {
            "id": case["id"],
            "theme": case.get("theme"),
            "status": result.get("status"),
            "content": content,
            "sources": result.get("sources"),
            "failures": failures,
            "kb_miss": bool(KB_MISS.search(content)) or result.get("status") == "insufficient_evidence",
            "search_urls": [hit["url"] for hit in hits],
        }
        reports.append(report)
        if failures:
            failed += 1
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print("---")

    search_conn.close()
    print_summary(reports)
    if failed:
        raise SystemExit(f"{failed}/{len(cases)} cases failed")
    print(f"ok {len(cases)}/{len(cases)}")


if __name__ == "__main__":
    main()
