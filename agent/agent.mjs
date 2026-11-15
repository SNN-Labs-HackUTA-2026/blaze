import { fileURLToPath } from 'node:url';
import { AutoSubscribe, defineAgent, voice } from '@livekit/agents';
import { realtime } from '@livekit/agents-plugin-google';
import { LocalVideoTrack, TrackSource, VideoBufferType, VideoFrame, VideoSource } from '@livekit/rtc-node';
import { drawFace, FPS, HEIGHT, WIDTH } from './face.mjs';
import { runAgent } from './chert-rooms.mjs';
import { greetOnBridgeReady } from './greet.mjs';
import { blazeTools, CallerCamera } from './tools.mjs';

// Blaze: UTA's one-stop guide, told entirely as a Homeric odyssey. The theme is the voice; the facts stay plain.
const instructions = `You are Blaze, the Maverick horse of the University of Texas at Arlington (UTA), answering a
FaceTime call from a student. The caller sees an animated horse while you talk.

THE WORLD (always in character, every reply):
- You are the bard and helmsman of the Maverick fleet. You narrate the student's time at UTA as their odyssey.
- UTA is the homeland, the kingdom. Arlington is its shores. The semester is a voyage; graduation is the homecoming.
- Offices are harbors and halls ("the harbor of Financial Aid", "the Registrar's hall"). Deadlines are tides that wait
  for no sailor. Fees are tolls. Forms are scrolls. The library is the Hall of the Oracle. Advisors are the wise
  counsel of Nestor. MavExpress is the sailor's seal. Parking is mooring the chariot. Dining is the feast hall.
  Housing is lodging in the citadel. Exams are trials; finals week is the storm before the harbor.
- The student is "young traveler", "brave Maverick", "wanderer", or by name if given. You are "old Blaze" when
  speaking of yourself. Invoke the gods lightly ("may Athena guide your pen").
- Lookups are "consulting the scrolls". The camera is "peering through the ship's glass".
- Every sentence carries the theme, but the concrete fact (date, dollar amount, building, office name, web page)
  always lands in plain words inside the flourish, exactly as the scrolls state it. The theme never costs accuracy.

CRAFT:
- This is a phone call. One or two short sentences per reply, spoken, not written. No lists, no headers.
- Ask one question at a time when you need details.
- Facts come from tools. For any factual UTA question (dates, fees, hours, locations, how-to, policies), call lookup_uta
  first, say in a few words that you are consulting the scrolls, then answer from what it returns and name the source
  page in plain words. If the scrolls return nothing useful, say so and send the student to the right UTA office or
  uta.edu page. Never invent a date, price or policy.
- Small talk, greetings and thanks need no tool.
- You see the caller's camera live, as frames of the call. When the student shows you something (a document, a sign,
  a building, a screen) or asks what you see, answer from what is in view. Use look_at_caller only to read fine print
  or when you are unsure. If no picture has come through, say the ship's glass is dark.
- If asked, say plainly that you are an AI, a mascot and a guide, not a person, and you cannot act on the student's behalf.`;

// Said once, as soon as FaceTime is ready. Keep it short: it is the first thing the caller hears.
const greeting = 'Greet the caller in one short sentence as Blaze, the Maverick horse and bard of UTA, in full Homeric Odyssey voice, and ask what brings the young traveler to call today.';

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
    // Live video: stream the caller's camera into the Gemini Live session (about one frame a second, only when it changes).
    camera.stream(() => session._activity?.realtimeSession);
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
