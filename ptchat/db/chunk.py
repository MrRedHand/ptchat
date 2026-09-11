CHUNK_SIZE = 800
CHUNK_OVERLAP = 150


def chunk_text(text, size=CHUNK_SIZE, overlap=CHUNK_OVERLAP):
    text = (text or "").strip()
    if not text:
        return []

    units = []
    for para in text.split("\n\n"):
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
