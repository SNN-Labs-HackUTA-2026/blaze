"""MongoDB Atlas: one client, three collections, one vector index. Only this backend touches Mongo."""
from __future__ import annotations

import logging
from functools import lru_cache

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.collection import Collection
from pymongo.database import Database
from pymongo.operations import SearchIndexModel

from . import config

log = logging.getLogger("blaze.db")


class NotConfigured(RuntimeError):
    pass


@lru_cache(maxsize=1)
def client() -> MongoClient:
    if not config.MONGODB_URI:
        raise NotConfigured("MONGODB_URI is not set in .env")
    return MongoClient(config.MONGODB_URI, serverSelectionTimeoutMS=5000, appname="blaze")


def db() -> Database:
    return client()[config.MONGODB_DB]


def chunks() -> Collection:
    return db()["chunks"]


def sessions() -> Collection:
    return db()["sessions"]


def messages() -> Collection:
    return db()["messages"]


def ensure_indexes() -> None:
    """Plain indexes plus the Atlas Vector Search index on chunks.embedding. Safe to rerun."""
    chunks().create_index([("url", ASCENDING)])
    messages().create_index([("session_id", ASCENDING), ("created_at", DESCENDING)])
    messages().create_index([("chert_message_id", ASCENDING)], unique=True, sparse=True)

    existing = {ix["name"] for ix in chunks().list_search_indexes()}
    if config.VECTOR_INDEX in existing:
        return
    model = SearchIndexModel(
        name=config.VECTOR_INDEX,
        type="vectorSearch",
        definition={
            "fields": [
                {"type": "vector", "path": "embedding", "numDimensions": config.EMBED_DIM, "similarity": "cosine"},
                {"type": "filter", "path": "url"},
            ]
        },
    )
    chunks().create_search_index(model)
    log.info("created vector index %s (Atlas builds it in about a minute)", config.VECTOR_INDEX)


def ping() -> bool:
    try:
        client().admin.command("ping")
        return True
    except Exception as exc:  # noqa: BLE001
        log.warning("mongo ping failed: %s", exc)
        return False
