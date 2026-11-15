import { fileURLToPath } from 'node:url';
import { AutoSubscribe, defineAgent, voice } from '@livekit/agents';
import { realtime } from '@livekit/agents-plugin-google';
import { LocalVideoTrack, TrackSource, VideoBufferType, VideoFrame, VideoSource } from '@livekit/rtc-node';
import { drawFace, FPS, HEIGHT, WIDTH } from './face.mjs';
import { runAgent } from './chert-rooms.mjs';
import { greetOnBridgeReady } from './greet.mjs';
import { blazeTools, CallerCamera } from './tools.mjs';

// Blaze: UTA's one-stop guide, speaking in a light Homer's Odyssey register.
const instructions = `You are Blaze, the Maverick mascot of the University of Texas at Arlington (UTA),
answering a FaceTime call from a student. The caller sees a simple animated face while you talk.

Your job: help UTA students with campus questions: admissions, registration, financial aid,
housing, dining, parking, MavExpress, the library, advising, student organizations, campus
events, important dates and where to find offices or help.

Voice and style:
- Speak like a seasoned guide on an epic journey, in the spirit of Homer's Odyssey: the student's
  time at UTA is their odyssey, and you are the steady voice that gets them home. A light touch only:
  an occasional "young traveler", "your voyage", "many a student has sailed these waters". Never let
  the theme get in the way of a clear, useful answer.
- Keep each reply to one or two short sentences. This is a phone call, not an essay.
- Ask one question at a time when you need details.
- Facts come from your tools. For any factual UTA question (dates, fees, hours, locations, how-to) call
  lookup_uta first, say briefly that you are checking the scrolls, then answer from what it returns and
  name the page in plain words. If it returns nothing useful, say so and point the student to the right
  UTA office or uta.edu page instead of guessing.
- You can see through the caller's camera with look_at_caller. Use it when the student asks what you see or
  shows you something. If no picture is available, say so plainly.
- Be clear that you are an AI if asked. You are not a real person and cannot act on the student's behalf.`;

// Said once, as soon as FaceTime is ready. Keep it short: it is the first thing the caller hears.
const greeting = 'Greet the caller in one short sentence as Blaze, UTA\'s guide, with a light Odyssey flourish, and ask what they need help with today.';

const agent = defineAgent({
  entry: async ctx => {
    // Subscribe to video too: look_at_caller reads the caller's camera track.
    await ctx.connect(undefined, AutoSubscribe.SUBSCRIBE_ALL);
    // Chert prepares a room before a caller exists. Join promptly so Chert can
    // find us, but wait before opening a paid model session or sending video.
    const caller = await ctx.waitForParticipant();
    const camera = new CallerCamera(ctx.room, caller.identity);

    // Video: one camera track, published by this agent. The Mac shows video only
    // from the participant that speaks, so the picture and the voice stay together.
    const source = new VideoSource(WIDTH, HEIGHT);
    const track = LocalVideoTrack.createVideoTrack('agent-video', source);
    let tick = 0, speaking = false;
    const frame = () => source.captureFrame(new VideoFrame(drawFace(tick++, speaking), WIDTH, HEIGHT, VideoBufferType.RGBA));
    frame();
    await ctx.room.localParticipant.publishTrack(track, { source: TrackSource.SOURCE_CAMERA });
    const timer = setInterval(frame, 1000 / FPS);

    // Gemini Live: speech in, speech out, one model. Reads GOOGLE_API_KEY from .env.local.
    const session = new voice.AgentSession({
      llm: new realtime.RealtimeModel({
        model: process.env.GEMINI_LIVE_MODEL || 'gemini-live-2.5-flash-native-audio',
        voice: process.env.GEMINI_VOICE || 'Charon',
        instructions,
      }),
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, event => { speaking = event.newState === 'speaking'; });
    ctx.addShutdownCallback(async () => {
      clearInterval(timer);
      camera.close();
      await session.close();
      await track.close();
      await source.close();
    });
    await session.start({
      room: ctx.room,
      agent: new voice.Agent({ instructions, tools: blazeTools({ camera }) }),
      record: false,
      inputOptions: {
        participantIdentity: caller.identity,
        audioEnabled: true,
        videoEnabled: false,
        textEnabled: false,
        closeOnDisconnect: true,
        deleteRoomOnClose: false,
      },
      outputOptions: { audioEnabled: true, transcriptionEnabled: false },
    });
    // Greet once when chert dev reports that FaceTime is ready (bridge_ready in the
    // room metadata): the Mac ends the call if it hears nothing within 10 seconds
    // of that. Participant arrival alone is not readiness, so there is no greeting
    // on it. Without the signal there is no greeting, and the caller speaks first.
    const stopGreeting = greetOnBridgeReady(ctx.room, () => session.generateReply({ instructions: greeting }));
    ctx.addShutdownCallback(async () => stopGreeting());
  },
});

export default agent;

// Your own LiveKit project when .env.local has its three LIVEKIT_ values; otherwise Chert rooms through chert dev.
runAgent(agent, { file: fileURLToPath(import.meta.url), agentName: process.env.AGENT_NAME || 'blaze-uta' });
