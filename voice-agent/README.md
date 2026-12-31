# LENORY LiveKit Voice Agent

Production-oriented voice worker for LENORY, adapted from
[AssemblyAI’s LiveKit reference agent](https://github.com/AssemblyAI/assemblyai-livekit-reference-voice-agent).

| Role | Provider |
|------|----------|
| STT | AssemblyAI STT 3.7 Realtime Agent |
| LLM | **Groq** (preferred) or AssemblyAI LLM Gateway |
| TTS | AssemblyAI TTS 1.1 |

This is a **separate process** from the Node backend on Render. Classroom LiveKit
tokens remain in `server/classroom/livekit.ts` and are not replaced.

## Local run

```bash
cd voice-agent
uv sync
cp .env.example .env.local   # fill keys
uv run python src/agent.py console
```

## Deploy options

1. **LiveKit Cloud**: `lk agent create` with secrets.
2. **Render Background Worker**: use the included `Dockerfile`, set env vars,
   start command `python -m agent start` (from `src` on PYTHONPATH).

## LENORY Node integration

The Node backend mints LiveKit room tokens via:

`POST /api/voice-agent/token` (authenticated)

Clients join that room; this worker dispatches on agent name `lenory-voice`.
