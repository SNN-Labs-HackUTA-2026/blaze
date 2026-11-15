"""Retrieve: one $vectorSearch aggregation over chunks."""
from __future__ import annotations

from typing import TypedDict

from . import config, db
from .embeddings import embed_query


class Chunk(TypedDict):
    text: str
    url: str
    title: str
    score: float


def retrieve(question: str, k: int | None = None) -> list[Chunk]:
    k = k or config.RETRIEVE_K
    vector = embed_query(question)
    pipeline = [
        {
            "$vectorSearch": {
                "index": config.VECTOR_INDEX,
                "path": "embedding",
                "queryVector": vector,
                "numCandidates": max(50, k * 10),
                "limit": k,
            }
        },
        {"$project": {"_id": 0, "text": 1, "url": 1, "title": 1, "score": {"$meta": "vectorSearchScore"}}},
    ]
    return list(db.chunks().aggregate(pipeline))


def format_sources(hits: list[Chunk]) -> str:
    """Numbered context block for the model."""
    return "\n\n".join(f"[{i}] {h['title']} ({h['url']})\n{h['text']}" for i, h in enumerate(hits, 1))
