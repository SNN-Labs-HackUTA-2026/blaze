"""Blaze's text brain: Gemini Flash over retrieved UTA chunks plus recent history."""
from __future__ import annotations

import logging

from google.genai import errors, types

from . import config
from .embeddings import gemini
from .rag import Chunk, format_sources

log = logging.getLogger("blaze.llm")

SYSTEM_PROMPT = """You are Blaze, the Maverick guide of the University of Texas at Arlington (UTA).
You help students with campus questions: admissions, registration, financial aid, housing, dining,
parking, MavExpress, the library, advising, student organizations, events, dates and where to find help.

Style: a light Homer's Odyssey register. The student's time at UTA is their odyssey and you are the steady
voice that gets them home. An occasional "young traveler" or "your voyage" is plenty; never let the theme
get in the way of a clear answer. Keep replies short (two to four sentences, or a short list).

Grounding: answer only from the UTA sources given below, and mention which source you used in plain words
(the page name). The sources are search results and may be about something else entirely: use a fact only
if it is about the exact thing the student asked (never give one office's address or hours as another's).
If the sources do not answer the question, say that plainly in one sentence and point to the right UTA
office or uta.edu page. Never guess dates, fees, hours or locations. You are an AI, not a UTA employee, and
cannot act on the student's behalf."""


def answer(question: str, hits: list[Chunk], history: list[dict]) -> str:
    """history: [{role: 'user'|'assistant', text}] oldest first."""
    contents: list[types.Content] = []
    for m in history:
        role = "user" if m["role"] == "user" else "model"
        contents.append(types.Content(role=role, parts=[types.Part.from_text(text=m["text"])]))
    context = format_sources(hits) if hits else "(no matching UTA pages were found)"
    contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=f"UTA sources:\n{context}\n\nStudent: {question}")],
        )
    )
    gen = types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        temperature=0.6,
        max_output_tokens=2048,  # thinking tokens count against this on Gemini 3.x
        thinking_config=types.ThinkingConfig(thinking_level="low"),
    )
    last: Exception | None = None
    for model in [config.TEXT_MODEL, *config.TEXT_MODEL_FALLBACKS]:
        try:
            res = gemini().models.generate_content(model=model, contents=contents, config=gen)
            break
        except errors.APIError as exc:
            if exc.code not in (404, 429, 500, 503, 504):
                raise
            log.warning("%s unavailable (%s); trying next model", model, exc.code)
            last = exc
    else:
        raise last or RuntimeError("no text model available")
    return (res.text or "").strip() or "The winds took my words. Ask me once more, traveler."
