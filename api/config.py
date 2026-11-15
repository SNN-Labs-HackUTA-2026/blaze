"""Settings from the repo-root .env (never committed)."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "agent" / ".env.local")  # fallback: reuse the agent's GOOGLE_API_KEY locally

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or ""
MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DB = os.getenv("MONGODB_DB", "blaze")

TEXT_MODEL = os.getenv("GEMINI_TEXT_MODEL", "gemini-3.5-flash")
# Tried in order when the primary returns 404/429/503 (model retired or busy).
TEXT_MODEL_FALLBACKS = [m for m in os.getenv("GEMINI_TEXT_FALLBACKS", "gemini-3.8-flash,gemini-3.7-flash,gemini-2.5-flash").split(",") if m]
EMBED_MODEL = os.getenv("EMBED_MODEL", "BAAI/bge-base-en-v1.5")  # local sentence-transformers model
EMBED_QUERY_PREFIX = os.getenv("EMBED_QUERY_PREFIX", "Represent this sentence for searching relevant passages: ")
EMBED_DIM = int(os.getenv("EMBED_DIM", "768"))
RETRIEVE_K = int(os.getenv("RETRIEVE_K", "5"))

CHUNK_SIZE = 800
CHUNK_OVERLAP = 100
HISTORY_TURNS = 10

VECTOR_INDEX = "chunks_vec"
SEED_FILE = ROOT / "data" / "seed_urls.txt"
STATIC_DIR = Path(__file__).resolve().parent / "static"

os.environ.setdefault("USER_AGENT", "BlazeUTA/0.1 (hackathon)")
