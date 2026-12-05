"""
"Ask the regulations" - Retrieval-Augmented Generation over the durem/ PDFs (Member 4).

1. build:  python -m app.rag build
   Reads every PDF in durem/, cuts the text into small pieces (chunks) and saves
   them to data/regulations/chunks.jsonl (this file is committed, so teammates
   do not need the PDFs).
2. search: TF-IDF (scikit-learn) finds the chunks most similar to a question.
   Character n-grams are used so Mongolian word endings still match.
3. answer: the best chunks are given to Claude/Gemini, which must answer ONLY
   from them and cite [1], [2] ... If no AI is available, the chunks are returned.

Scanned PDFs (pictures only, no text layer) cannot be read and are listed as skipped.
"""
import json
import re
import sys
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import linear_kernel

from . import ai_client

ROOT = Path(__file__).resolve().parents[2]
PDF_DIR = ROOT / "durem"
INDEX_PATH = ROOT / "data" / "regulations" / "chunks.jsonl"
CHUNK_CHARS, OVERLAP = 1200, 200

# Friendly names for files whose names are just numbers.
TITLES = {
    "file_1672881425561560_162126263699813.pdf": "Хотын нутаг дэвсгэрийг цогцоор хөгжүүлэх нэгдсэн зарчим (Стандарт, Дэвтэр 1)",
    "file_1710112307903138_162364495749810.pdf": "БНбД 30-01-24 Хот, суурины төлөвлөлт, барилгажилтын норм ба дүрэм",
}

_state = {"chunks": None, "vectorizer": None, "matrix": None}


def _title(path):
    return TITLES.get(path.name, path.stem.strip())


def build():
    from pypdf import PdfReader

    chunks, skipped = [], []
    for path in sorted(PDF_DIR.glob("*.pdf")):
        reader = PdfReader(path)
        before = len(chunks)
        for page_no, page in enumerate(reader.pages, start=1):
            text = re.sub(r"\s+", " ", page.extract_text() or "").strip()
            for start in range(0, len(text), CHUNK_CHARS - OVERLAP):
                piece = text[start:start + CHUNK_CHARS]
                if len(piece) > 80:
                    chunks.append({"doc": _title(path), "page": page_no, "text": piece})
        if len(chunks) == before:
            skipped.append(path.name)
        print(f"{len(chunks) - before:5d} chunks  {path.name}")
    INDEX_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(INDEX_PATH, "w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    print(f"\nSaved {len(chunks)} chunks to {INDEX_PATH}")
    if skipped:
        print("Skipped (scanned, no text):", ", ".join(skipped))


def _load():
    if _state["chunks"] is None:
        if not INDEX_PATH.exists():
            return False
        with open(INDEX_PATH, encoding="utf-8") as f:
            _state["chunks"] = [json.loads(line) for line in f]
        _state["vectorizer"] = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), lowercase=True,
                                               sublinear_tf=True, min_df=2)
        _state["matrix"] = _state["vectorizer"].fit_transform(c["text"] for c in _state["chunks"])
    return True


def status():
    if not _load():
        return {"available": False}
    docs = sorted({c["doc"] for c in _state["chunks"]})
    return {"available": True, "chunks": len(_state["chunks"]), "documents": docs}


def search(query, k=6):
    if not _load():
        return []
    scores = linear_kernel(_state["vectorizer"].transform([query]), _state["matrix"]).ravel()
    best = scores.argsort()[::-1][:k]
    return [{**_state["chunks"][i], "score": round(float(scores[i]), 3)} for i in best if scores[i] > 0]


SYSTEM = ("Та Монгол Улсын барилга, хот байгуулалтын норм дүрмийн зөвлөх. Зөвхөн өгөгдсөн эх сурвалжийн "
          "хэсгүүдэд тулгуурлан Монгол хэлээр товч, ойлгомжтой хариул. Өгүүлбэр бүрийн ард ашигласан эх "
          "сурвалжаа [1], [2] гэж иш тат. Эх сурвалжид хариулт байхгүй бол 'Өгөгдсөн баримт бичгүүдээс "
          "олдсонгүй' гэж шууд хэл, өөрөө зохиож болохгүй.")


def answer(question):
    hits = search(question)
    sources = [{"n": i + 1, "doc": h["doc"], "page": h["page"], "excerpt": h["text"][:400]}
               for i, h in enumerate(hits)]
    if not hits:
        return {"answer": None, "source": "none", "sources": [],
                "note": "Индекс байхгүй эсвэл тохирох хэсэг олдсонгүй. `python -m app.rag build` ажиллуулна уу."}
    context = "\n\n".join(f"[{i + 1}] {h['doc']}, х.{h['page']}:\n{h['text']}" for i, h in enumerate(hits))
    try:
        name, text = ai_client.ask(f"Эх сурвалжууд:\n{context}\n\nАсуулт: {question}", system=SYSTEM,
                                   max_tokens=1200, timeout=60)
        return {"answer": text.strip(), "source": name, "sources": sources}
    except ai_client.AIError as exc:
        print(f"[rag] {exc}")
        return {"answer": None, "source": "retrieval_only", "sources": sources,
                "note": "AI холбогдоогүй тул зөвхөн хамгийн тохирох эх сурвалжийн хэсгүүдийг харуулав."}


if __name__ == "__main__":
    if sys.argv[1:] == ["build"]:
        build()
    else:
        print("Usage: python -m app.rag build")
