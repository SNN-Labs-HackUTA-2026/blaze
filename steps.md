# 1. Backend (terminal 1)
uv sync
uv run uvicorn api.main:app --reload --port 8000
curl http://127.0.0.1:8000/health        # expect ok, mongo, gemini_key all true

# 2. Voice agent (terminal 2)
cd agent
npm install                               # first time only
npm start                                 # wait for "registered worker" with agentName blaze-uta-soham

# 3. Connect to the FaceTime line (terminal 3)
cd agent
npx -y @trychert/facetime@0.1.0-beta.21 doctor --agent blaze-uta-soham   # everything should pass except the OpenAI warning
npx -y @trychert/facetime@0.1.0-beta.21 dev                              # wait for agent_warm, then FaceTime Video the line

Only re-ingest if you changed seed pages: uv run python -m api.ingest. The 123 chunks already in Atlas survive restarts.

Two settings in agent/.env.local must stay as they are now:

AGENT_NAME=blaze-uta-soham
GEMINI_LIVE_MODEL=gemini-2.5-flash-native-audio-preview-12-2025

Reverting the name hands calls back to the stray worker, and the agent's built-in default model is dead for your key.

Kill everything

Order matters. Stop chert dev first and gently, or the line stays held until the lease lapses.

pkill -INT -f "bin/chert dev"              # wait a few seconds for it to print dev_stopped
pkill -INT -f "agent.mjs start"
pkill -INT -f "node_modules/@livekit/agents"   # the agent's job subprocesses
pkill -INT -f "uvicorn api.main:app"

pgrep -fl "chert|agent.mjs|@livekit/agents|uvicorn" || echo "all clear"

Never use kill -9 on chert dev. If you only want to restart after editing agent code, kill the first three and rerun steps 2 and 3. A warm room can hold old code, so the agent and chert dev always restart together.

The processes I started this session are all covered by those patterns. The backend on port 8000 was already running before I arrived, from uv run uvicorn in some earlier terminal, and the last pattern catches it too.