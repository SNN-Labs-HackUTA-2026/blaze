// Blaze's tools for the Gemini Live voice session.
//
//  lookup_uta(question)  -> POST ${BLAZE_API_URL}/retrieve; returns UTA page chunks for the model to answer from.
//  look_at_caller(question) -> grabs the caller's latest camera frame and asks Gemini Flash about it.
//
// The Node Gemini Live plugin does not forward video to the model, so the camera path is a tool:
// CallerCamera subscribes to the caller's video track, keeps the newest frame, and encodes it as JPEG on demand.

import { llm } from '@livekit/agents';
import { RoomEvent, TrackKind, VideoBufferType, VideoStream } from '@livekit/rtc-node';
import { encode as encodeJpeg } from 'jpeg-js';
import { z } from 'zod';

const BLAZE_API_URL = (process.env.BLAZE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const VISION_MODEL = process.env.GEMINI_VISION_MODEL || 'gemini-3.5-flash';

/** Keeps the caller's newest video frame. The Chert bridge publishes it as the caller participant's camera track. */
export class CallerCamera {
  /** @param {import('@livekit/rtc-node').Room} room @param {string} callerIdentity */
  constructor(room, callerIdentity) {
    this.room = room;
    this.callerIdentity = callerIdentity;
    this.latest = null;         // { frame: VideoFrame, at: number }
    this.reader = null;
    this.onSubscribed = (track, _pub, participant) => {
      if (participant.identity === callerIdentity && track.kind === TrackKind.KIND_VIDEO) this.watch(track);
    };
    room.on(RoomEvent.TrackSubscribed, this.onSubscribed);
    // The track may already be subscribed by the time we start.
    for (const pub of room.remoteParticipants.get(callerIdentity)?.trackPublications.values() ?? []) {
      if (pub.track && pub.kind === TrackKind.KIND_VIDEO) this.watch(pub.track);
    }
  }

  watch(track) {
    this.stopReader();
    const stream = new VideoStream(track);
    const reader = stream.getReader();
    this.reader = reader;
    (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || this.reader !== reader) break;
          this.latest = { frame: value.frame, at: Date.now() };
        }
      } catch { /* track ended */ }
    })();
  }

  stopReader() { try { this.reader?.cancel(); } catch { /* already closed */ } this.reader = null; }

  /** Newest frame as a base64 JPEG, or null when nothing fresh arrived in the last few seconds. */
  snapshot(maxAgeMs = 4000) {
    if (!this.latest || Date.now() - this.latest.at > maxAgeMs) return null;
    const rgba = this.latest.frame.convert(VideoBufferType.RGBA);
    const { data } = encodeJpeg({ data: Buffer.from(rgba.data), width: rgba.width, height: rgba.height }, 70);
    return data.toString('base64');
  }

  close() { this.room.off(RoomEvent.TrackSubscribed, this.onSubscribed); this.stopReader(); this.latest = null; }
}

async function describeImage(jpegBase64, question) {
  const key = process.env.GOOGLE_API_KEY;
  if (!key) return 'Vision is not configured (no GOOGLE_API_KEY).';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${VISION_MODEL}:generateContent`;
  const body = {
    contents: [{ role: 'user', parts: [
      { inline_data: { mime_type: 'image/jpeg', data: jpegBase64 } },
      { text: `This is one frame from a FaceTime caller's camera. ${question || 'Describe what you see.'} ` +
              'Answer in one or two plain sentences for a voice assistant to relay. If the frame is black, blurred or shows only call UI, say so.' },
    ] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'low' } },
  };
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
  if (!res.ok) return `Vision request failed (${res.status}).`;
  const json = await res.json();
  return json.candidates?.[0]?.content?.parts?.map(p => p.text).join(' ').trim() || 'I could not make out the picture.';
}

/** @param {{ camera?: CallerCamera }} deps */
export function blazeTools(deps = {}) {
  return {
    lookup_uta: llm.tool({
      description: 'Look up facts about UTA (University of Texas at Arlington): offices, dates, fees, hours, housing, dining, parking, ' +
        'financial aid, registration, library, advising, student life. Call this before answering any factual UTA question.',
      parameters: z.object({ question: z.string().describe('The student\'s question, rephrased as a short search query') }),
      execute: async ({ question }) => {
        try {
          const ctl = AbortSignal.timeout(8000);
          const res = await fetch(`${BLAZE_API_URL}/retrieve`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, k: 5 }), signal: ctl,
          });
          if (!res.ok) return `Lookup failed (${res.status}). Tell the student you could not reach the UTA records and point them to uta.edu.`;
          const { chunks } = await res.json();
          if (!chunks?.length) return 'No matching UTA pages. Say so and suggest the right office or uta.edu page.';
          return chunks.map((c, i) => `[${i + 1}] ${c.title} (${c.url})\n${c.text}`).join('\n\n');
        } catch (err) {
          return `Lookup error: ${err?.message || err}. Tell the student the records are unreachable right now.`;
        }
      },
    }),

    look_at_caller: llm.tool({
      description: 'Look through the caller\'s FaceTime camera and describe what is visible. Use when the student asks what you see, ' +
        'shows you something (a document, a building, a parking sign, a screen), or asks for help with something in view.',
      parameters: z.object({ question: z.string().describe('What to look for or answer about the picture').default('Describe what you see.') }),
      execute: async ({ question }) => {
        const jpeg = deps.camera?.snapshot();
        if (!jpeg) return 'No camera picture is available right now (audio-only call, camera off, or no frame yet). Say so plainly.';
        return describeImage(jpeg, question);
      },
    }),
  };
}
