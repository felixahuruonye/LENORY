# Create the Render voice worker (Chat Live AI — not Classroom)

The Node backend and the Python voice worker are **two Render services** from the same GitHub repo.

| Service | Role |
|---------|------|
| **lenory-backend** (Web) | Chat UI, `/api/voice-agent/*`, credits, auth |
| **lenory-voice-agent** (Background Worker) | LiveKit agent: AssemblyAI STT/TTS + Groq LLM |

Classroom continues to use `server/classroom/livekit.ts` only. This worker is for **Chat page Live AI**.

## 1. Backend (Web) — env vars

In the existing **lenory-backend** service → Environment, add:

```
LIVEKIT_URL=wss://YOUR_PROJECT.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
ASSEMBLYAI_API_KEY=...
GROQ_API_KEY=...
LENORY_VOICE_TOOL_SECRET=long-random-string-at-least-16-chars
```

Redeploy the web service after saving.

## 2. Create Background Worker

Render Dashboard → **New** → **Background Worker**

- **Connect** the same GitHub repo `felixahuruonye/LENORY`
- **Branch:** `main` (or this feature branch until merged)
- **Root Directory:** `voice-agent`
- **Runtime:** Python 3
- **Build command:**
  ```
  pip install uv && uv pip install --system -e .
  ```
- **Start command:**
  ```
  python src/agent.py start
  ```
- **Instance type:** Starter (or higher if call volume grows)

### Worker environment variables (same LiveKit + AssemblyAI keys)

```
ASSEMBLYAI_API_KEY=...
LIVEKIT_URL=wss://YOUR_PROJECT.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
GROQ_API_KEY=...
LENORY_BACKEND_URL=https://lenory-backend.onrender.com
LENORY_VOICE_TOOL_SECRET=same-as-backend
LENORY_STT_MODE=balanced
```

## 3. How Chat uses it

1. User taps Live AI / mic on **Chat**.
2. Client calls `GET /api/voice-agent/status`.
3. If `ready: true`, client calls `POST /api/voice-agent/start` (credit check + LiveKit token + agent dispatch).
4. Browser joins the LiveKit room and publishes the microphone.
5. Worker `lenory-voice` joins, runs AssemblyAI STT → Groq → AssemblyAI TTS.
6. Every 10s the client hits `POST /api/voice-agent/heartbeat` (~20 credits/min). 402 ends the call.

If LiveKit/AssemblyAI is not configured, Chat **falls back** to the existing Groq Whisper + Deepgram path.

## 4. Verify

```bash
curl -s https://lenory-backend.onrender.com/api/voice-agent/status
# expect: "ready": true when both LiveKit and AssemblyAI are set on the backend
```

Worker logs should show LiveKit agent registration for `lenory-voice`.

## 5. Cost note

AssemblyAI voice agent pricing is billed on the AssemblyAI account (~1.5¢/min ballpark in their docs). LENORY still deducts **20 credits/min** from the student balance for product metering.
