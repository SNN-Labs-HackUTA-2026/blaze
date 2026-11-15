"""Seed URLs -> WebBaseLoader -> split -> embed -> chunks collection.

Run: uv run python -m api.ingest [--urls data/seed_urls.txt] [--resume] [--file data/some-page.md --url https://...]
Reruns replace a URL's chunks, so editing the seed list and rerunning is safe.
"""
from __future__ import annotations

import argparse
import logging
import re
from datetime import datetime, timezone
from pathlib import Path

from langchain_community.document_loaders import WebBaseLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter

from . import config, db
from .embeddings import embed_documents

log = logging.getLogger("blaze.ingest")
splitter = RecursiveCharacterTextSplitter(chunk_size=config.CHUNK_SIZE, chunk_overlap=config.CHUNK_OVERLAP)


def read_seed(path: Path) -> list[str]:
    return [ln.strip() for ln in path.read_text().splitlines() if ln.strip() and not ln.startswith("#")]


def clean(text: str) -> str:
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def load_url(url: str) -> tuple[str, str]:
    """(title, text) for one page. Raises on fetch failure."""
    docs = WebBaseLoader([url], requests_kwargs={"timeout": 20}).load()
    title = (docs[0].metadata.get("title") or url).strip() if docs else url
    return title, clean("\n".join(d.page_content for d in docs))


def store(url: str, title: str, text: str) -> int:
    pieces = [p for p in splitter.split_text(text) if len(p) > 80]
    if not pieces:
        log.warning("no usable text for %s", url)
        return 0
    vectors = embed_documents(pieces)
    now = datetime.now(timezone.utc)
    rows = [
        {"url": url, "title": title, "text": p, "chunk_index": i, "embedding": v, "fetched_at": now}
        for i, (p, v) in enumerate(zip(pieces, vectors))
    ]
    col = db.chunks()
    col.delete_many({"url": url})
    col.insert_many(rows)
    return len(rows)


def ingest_urls(urls: list[str], resume: bool = False) -> None:
    if resume:
        done = set(db.chunks().distinct("url"))
        skipped = [u for u in urls if u in done]
        urls = [u for u in urls if u not in done]
        log.info("resume: skipping %d urls already stored, %d to go", len(skipped), len(urls))
    total = 0
    for url in urls:
        try:
            title, text = load_url(url)
            n = store(url, title, text)
            total += n
            log.info("%-70s %3d chunks", url, n)
        except Exception as exc:  # noqa: BLE001
            log.error("%-70s FAILED: %s", url, exc)
    log.info("done: %d chunks across %d urls", total, len(urls))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--urls", type=Path, default=config.SEED_FILE, help="seed list, one URL per line")
    ap.add_argument("--file", type=Path, help="ingest a local text/markdown file instead (pasted page)")
    ap.add_argument("--url", help="the URL to attribute --file to")
    ap.add_argument("--title", help="title for --file")
    ap.add_argument("--resume", action="store_true", help="skip URLs that already have chunks stored")
    args = ap.parse_args()

    db.ensure_indexes()
    if args.file:
        if not args.url:
            ap.error("--file needs --url")
        n = store(args.url, args.title or args.file.stem, clean(args.file.read_text()))
        log.info("%s: %d chunks", args.url, n)
        return
    ingest_urls(read_seed(args.urls), resume=args.resume)


if __name__ == "__main__":
    main()
