# LENORY AssemblyAI + LiveKit Voice Agent

## Status

| Component | Status |
|-----------|--------|
| CI TS fix (`VoiceCallContext` unused symbols) | Fixed on this branch |
| Python worker (`voice-agent/`) | Implemented (LENORY-configured) |
| Node token API `POST /api/voice-agent/token` | Implemented |
| Worker deployed on Render | **Not deployed** (needs credentials + new worker service) |
| End-to-end mic → STT → LLM → TTS | **Not verified live** without keys |

## Architecture

- **Existing Live AI** (Groq Whisper + Deepgram Flux in the browser/Node path) remains.
- **New path**: browser joins a LiveKit room; Python worker `lenory-voice` handles AssemblyAI STT/TTS and Groq LLM.
- Classroom LiveKit (`server/classroom/livekit.ts`) is unchanged.

## Required secrets (worker)

```
ASSEMBLYAI_API_KEY=
LIVEKIT_URL=
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
GROQ_API_KEY=          # preferred brain
LENORY_BACKEND_URL=https://lenory-backend.onrender.com
LENORY_VOICE_TOOL_SECRET=  # shared with Node
```

## Deploy worker (manual)

1. Create a **Render Background Worker** (or LiveKit Cloud agent).
2. Root directory: `voice-agent`
3. Dockerfile build or `uv sync && python src/agent.py start`
4. Do **not** replace the Node web service.

## Client usage (next step)

```
POST /api/voice-agent/token  (Bearer session)
→ { token, url, roomName, agentName: "lenory-voice" }
```

Connect with LiveKit client SDK; the worker auto-joins on agent name.

## Chat page integration (this branch)

- `VoiceCallContext` prefers LiveKit agent when `/api/voice-agent/status` reports `ready`.
- Metering: `POST /api/voice-agent/heartbeat` (same rate as `/api/voice/heartbeat`).
- Fallback: existing Groq Whisper + Deepgram Live AI path.
- Classroom is never used for this flow.

See `docs/voice/RENDER_WORKER_SETUP.md` for the exact Render worker steps.
