"""Embeddings via a local open-source sentence-transformers model (default BAAI/bge-base-en-v1.5, 768-dim).

Also hosts the shared Gemini client used by llm.py for text generation.
"""
from __future__ import annotations

import logging
from functools import lru_cache

from google import genai
from google.genai import types

from . import config

log = logging.getLogger("blaze.embed")


@lru_cache(maxsize=1)
def gemini() -> genai.Client:
    if not config.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not set in .env")
    # Short timeout and few retries: a busy model should fail over to the next one, not stall a call.
    return genai.Client(
        api_key=config.GEMINI_API_KEY,
        http_options=types.HttpOptions(
            timeout=20_000,
            retry_options=types.HttpRetryOptions(attempts=2, initial_delay=1.0, max_delay=2.0),
        ),
    )


@lru_cache(maxsize=1)
def _model():
    from sentence_transformers import SentenceTransformer  # heavy import, keep it lazy

    log.info("loading embedding model %s", config.EMBED_MODEL)
    m = SentenceTransformer(config.EMBED_MODEL)
    dim = m.get_embedding_dimension()
    if dim != config.EMBED_DIM:
        raise RuntimeError(f"{config.EMBED_MODEL} outputs {dim} dims but EMBED_DIM={config.EMBED_DIM}; fix .env and rebuild the index")
    return m


def _embed(texts: list[str]) -> list[list[float]]:
    vecs = _model().encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False)
    return [v.tolist() for v in vecs]


def embed_documents(texts: list[str]) -> list[list[float]]:
    return _embed(texts)


def embed_query(text: str) -> list[float]:
    # BGE models want this instruction on the query side only (not on documents).
    return _embed([config.EMBED_QUERY_PREFIX + text])[0]
