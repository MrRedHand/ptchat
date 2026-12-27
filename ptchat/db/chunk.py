import re

CHUNK_SIZE = 800
CHUNK_OVERLAP = 150

ARTICLE_START = re.compile(
    r"(?=^Artigo\s+\d+[.\u00baºo]*(?:-[A-Z])?\s*$)",
    re.IGNORECASE | re.MULTILINE,
)


def chunk_page(text, source="aima", title=None, size=CHUNK_SIZE, overlap=CHUNK_OVERLAP):
    if source == "dre":
        return chunk_dre_articles(text, title=title, size=size, overlap=overlap)
    return chunk_text(text, size=size, overlap=overlap)


def chunk_dre_articles(text, title=None, size=CHUNK_SIZE, overlap=CHUNK_OVERLAP):
    text = (text or "").strip()
    if not text:
        return []
    if not ARTICLE_START.search(text):
        return _prefix_title(chunk_text(text, size=size, overlap=overlap), title)

    parts = [part.strip() for part in ARTICLE_START.split(text) if part.strip()]
    chunks = []
    for part in parts:
        heading = part.split("\n", 1)[0].strip()
        pieces = chunk_text(part, size=size, overlap=overlap)
        labeled = []
        for piece in pieces:
            if heading.lower().startswith("artigo") and not piece.lower().startswith(heading.lower()):
                piece = f"{heading}\n{piece}"
            labeled.append(piece)
        chunks.extend(_prefix_title(labeled, title))
    return chunks


def _prefix_title(pieces, title):
    title = (title or "").strip()
    if not title:
        return pieces
    labeled = []
    for piece in pieces:
        labeled.append(piece if piece.startswith(title) else f"{title}\n\n{piece}")
    return labeled


def chunk_text(text, size=CHUNK_SIZE, overlap=CHUNK_OVERLAP):
    text = (text or "").strip()
    if not text:
        return []

    units = []
    for para in text.split("\n"):
        para = para.strip()
        if not para:
            continue
        if len(para) <= size:
            units.append(para)
        else:
            units.extend(_split_to_size(para, size))

    chunks = []
    current = ""
    for unit in units:
        candidate = unit if not current else f"{current}\n\n{unit}"
        if len(candidate) <= size:
            current = candidate
            continue
        if current:
            chunks.append(current)
            prefix = current[-overlap:].lstrip() if overlap else ""
            current = f"{prefix}\n\n{unit}" if prefix else unit
            if len(current) > size:
                current = unit
        else:
            chunks.append(unit[:size])
            current = unit[size:]
    if current:
        chunks.append(current)
    return chunks


def _split_to_size(text, size):
    pieces = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            cut = text.rfind(" ", start, end)
            if cut > start:
                end = cut
        piece = text[start:end].strip()
        if piece:
            pieces.append(piece)
        start = end
        while start < len(text) and text[start].isspace():
            start += 1
    return pieces
