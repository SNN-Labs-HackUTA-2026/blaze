# Blaze

UTA's one-stop campus guide, in a light Homer's Odyssey voice. Students FaceTime or iMessage it on iOS
(+1 317-507-0563, text `join 5JLHW7` once) or chat on the web. MLH tracks: Gemini, MongoDB Atlas, Vultr, Chert.

```
agent/   Node voice+video agent (LiveKit Agents, Gemini Live) answering FaceTime via Chert
api/     FastAPI backend: Atlas vector RAG over UTA pages, Gemini Flash answers, web chat page
data/    seed_urls.txt – the UTA pages that get ingested
```

Three channels, one brain: the voice agent calls `POST /retrieve` through its `lookup_uta` tool; the web page
and iMessage call `POST /chat`. Only the backend touches MongoDB.

## Backend

```sh
cp .env.example .env            # fill GEMINI_API_KEY and MONGODB_URI
uv sync
uv run python -m api.ingest     # seed pages -> chunks + vector index (rerun any time)
uv run uvicorn api.main:app --reload --port 8000
open http://127.0.0.1:8000
```

Routes: `GET /health`, `POST /chat {session_id?, message}`, `POST /retrieve {question, k}`.
A page that blocks the loader: `uv run python -m api.ingest --file data/page.md --url https://www.uta.edu/...`.

## Voice agent

```sh
cd agent && npm install
npm start                        # terminal 1 (needs BLAZE_API_URL in .env.local, default localhost:8000)
chert dev                        # terminal 2; FaceTime Video the line once it says agent_warm
```

Tools on the call: `lookup_uta` (retrieval) and `look_at_caller` (one camera frame described by Gemini Flash;
needs caller capture enabled on the Chert line). Restart both terminals after editing `agent/`.
