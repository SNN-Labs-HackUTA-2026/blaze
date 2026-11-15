"""Gemini embeddings at a fixed dimension. One client for the whole process."""
from __future__ import annotations

from functools import lru_cache

import logging
import re
import time

from google import genai
from google.genai import errors, types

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


def _embed(texts: list[str], task_type: str) -> list[list[float]]:
    out: list[list[float]] = []
    for i in range(0, len(texts), 100):  # API batch limit
        for attempt in range(4):
            try:
                res = gemini().models.embed_content(
                    model=config.EMBED_MODEL,
                    contents=texts[i : i + 100],
                    config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=config.EMBED_DIM),
                )
                break
            except errors.APIError as exc:
                if exc.code != 429 or attempt == 3:
                    raise
                m = re.search(r"retry in ([\d.]+)s", str(exc))
                wait = min(float(m.group(1)) + 1 if m else 20 * (attempt + 1), 90)
                log.warning("embedding rate limited; waiting %.0fs", wait)
                time.sleep(wait)
        out.extend(e.values for e in res.embeddings)
    return out


def embed_documents(texts: list[str]) -> list[list[float]]:
    return _embed(texts, "RETRIEVAL_DOCUMENT")


def embed_query(text: str) -> list[float]:
    return _embed([text], "RETRIEVAL_QUERY")[0]
