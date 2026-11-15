"""FastAPI backend: /chat for text channels, /retrieve for the voice agent, / serves the web page.

Run: uv run uvicorn api.main:app --reload --port 8000
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, db, llm, rag

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
log = logging.getLogger("blaze.api")

app = FastAPI(title="Blaze", version="0.1.0")


class RetrieveIn(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    k: int = Field(default=config.RETRIEVE_K, ge=1, le=20)


class ChatIn(BaseModel):
    session_id: str | None = Field(default=None, max_length=128)
    message: str = Field(min_length=1, max_length=4000)
    channel: str = Field(default="web", pattern="^(web|imessage|voice)$")
    phone: str | None = None


class SourceDetail(BaseModel):
    url: str
    title: str = ""
    score: float | None = None


class ChatOut(BaseModel):
    session_id: str
    reply: str
    sources: list[str]
    source_details: list[SourceDetail] = []


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _guard(exc: Exception) -> HTTPException:
    if isinstance(exc, db.NotConfigured):
        return HTTPException(503, str(exc))
    log.exception("request failed")
    return HTTPException(502, f"{type(exc).__name__}: {exc}")


@app.get("/health")
def health() -> dict:
    mongo = False
    try:
        mongo = db.ping()
    except db.NotConfigured:
        pass
    return {"ok": True, "mongo": mongo, "gemini_key": bool(config.GEMINI_API_KEY), "text_model": config.TEXT_MODEL}


@app.post("/retrieve")
def retrieve(body: RetrieveIn) -> dict:
    """Chunks only. The voice agent's lookup_uta tool calls this."""
    try:
        hits = rag.retrieve(body.question, body.k)
    except Exception as exc:  # noqa: BLE001
        raise _guard(exc) from exc
    return {"chunks": hits}


def load_history(session_id: str) -> list[dict]:
    rows = (
        db.messages()
        .find({"session_id": session_id}, {"_id": 0, "role": 1, "text": 1})
        .sort("created_at", -1)
        .limit(config.HISTORY_TURNS)
    )
    return list(rows)[::-1]


def touch_session(session_id: str, channel: str, phone: str | None) -> None:
    db.sessions().update_one(
        {"_id": session_id},
        {"$set": {"channel": channel, "phone": phone, "last_seen_at": _now()}, "$setOnInsert": {"created_at": _now()}},
        upsert=True,
    )


def run_chat(session_id: str, message: str, channel: str, phone: str | None, chert_message_id: str | None = None) -> ChatOut:
    touch_session(session_id, channel, phone)
    history = load_history(session_id)
    # Short follow-ups ("where is it?") embed poorly alone: fold the previous user turn into the search query.
    prev_user = next((m["text"] for m in reversed(history) if m["role"] == "user"), "")
    query = f"{prev_user}\n{message}" if prev_user and len(message.split()) < 8 else message
    hits = rag.retrieve(query)
    reply = llm.answer(message, hits, history)
    sources = list(dict.fromkeys(h["url"] for h in hits))
    best: dict[str, dict] = {}
    for h in hits:  # one card per page, keeping its best-scoring chunk
        if h["url"] not in best or h["score"] > best[h["url"]]["score"]:
            best[h["url"]] = h
    details = [SourceDetail(url=u, title=best[u].get("title", ""), score=best[u].get("score")) for u in sources]
    user_row = {"_id": uuid.uuid4().hex, "session_id": session_id, "role": "user", "text": message, "created_at": _now()}
    if chert_message_id:
        user_row["chert_message_id"] = chert_message_id
    db.messages().insert_many(
        [
            user_row,
            {"_id": uuid.uuid4().hex, "session_id": session_id, "role": "assistant", "text": reply, "sources": sources, "created_at": _now()},
        ]
    )
    return ChatOut(session_id=session_id, reply=reply, sources=sources, source_details=details)


@app.post("/chat", response_model=ChatOut)
def chat(body: ChatIn) -> ChatOut:
    session_id = body.session_id or (body.phone if body.channel == "imessage" and body.phone else uuid.uuid4().hex)
    try:
        return run_chat(session_id, body.message, body.channel, body.phone)
    except Exception as exc:  # noqa: BLE001
        raise _guard(exc) from exc


@app.get("/")
def index() -> FileResponse:
    return FileResponse(config.STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=config.STATIC_DIR), name="static")
