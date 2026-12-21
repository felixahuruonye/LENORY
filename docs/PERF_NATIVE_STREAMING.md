# Native Provider Streaming (Phase 2)

**Branch:** `perf/native-provider-streaming`  
**Base:** `perf/chat-responsiveness`

## What changed

### 1. Native streaming (`server/aiRouter.ts`)
- `streamOpenAICompatible` — Groq + OpenRouter with `stream: true`, SSE delta forwarding
- `streamGemini` — `streamGenerateContent?alt=sse` token forwarding
- `chatWithLaneStream` — lane failover chain with cancellation via `AbortSignal` / `isCancelled`
- Tool-calling turns still use non-streaming `chatWithLane` (tool_calls must be complete JSON)

### 2. Agent (`server/assistant/agentLoop.ts`)
- Text-only turns call `chatWithLaneStream` and forward real provider tokens via `onToken`
- Removed simulated 24-char post-hoc chunking
- `deferStreaming` for answer-sensitive verification passes

### 3. Chat route (`server/routes.ts`)
- History via `getChatMessagesBySession(sessionId, 48)` (DB limit, chronological reverse)
- Current user message deduped into context exactly once
- Verification: deferred stream for sensitive questions; final verified text delivered after pass-2
- Perf fields: `providerFirstToken`, `backendFirstTokenSent`, `nativeStream` (never confuses simulated delivery with provider TTFB)
- SSE keepalive comments every 15s; client disconnect aborts provider fetch

### 4. Storage (`server/storage.ts`)
- Optional `limit` on `getChatMessagesBySession` (newest-first + reverse)

### 5. Client (`client/src/pages/Chat.tsx`)
- Records `clientFirstTokenReceived` / `clientFirstPaint`
- Merges into `[lenory-perf]` console log

## Measurements
Live numbers require a deployed environment with provider keys. After deploy, send messages on Fast / Ultra / Vision and inspect console `[lenory-perf]`:
- `providerFirstToken - providerStarted` ≈ provider TTFB
- `clientFirstTokenReceived - submitted` ≈ end-to-end to first token
- `nativeStream: true` confirms real streaming path

## Remaining limitations
- Tool-heavy turns (browser, file gen, multi-step) still buffer until the non-stream tool-calling round finishes; status events still update live
- Gemini tool rounds remain non-stream
- True paint during tool execution would need streaming tool-delta support (not in this PR)

## Tests (manual checklist)
- [ ] Fast lane plain chat: tokens appear before `done`
- [ ] Ultra lane plain chat: same
- [ ] Vision lane plain chat: same
- [ ] Stop/cancel mid-stream: provider request aborts
- [ ] Math question: no contradictory mid-stream rewrite; verified answer delivered once
- [ ] Tool/file/browser: still works; may wait for tool round
- [ ] Long session: history limited without losing current user turn

## Phase 2 follow-up (stream routing + failover)

### Ordinary chat with passive tools
`agentLoop` no longer requires `schemas.length === 0` to stream.

Native streaming is used when:
- `step === 0` and no tools have run yet
- the user message does **not** match tool intents (browser / heavy / toolish / per-tool `intent` regexes)
- not forcing image/diagram tools

Passive auto-mode tools (`web_search`, `memory_search`, `kb_search`) retained on the schema list no longer block streaming for ordinary educational questions.

Genuine tool requests (search, KB, browser, files, images, etc.) still use non-streaming `chatWithLane` with full tool schemas.

### Failover after partial stream
`chatWithLaneStream` counts tokens emitted to the client per provider attempt.

- **Before first token:** failover to the next model in the lane chain is allowed.
- **After any token:** failover is **blocked** (would mix two answers on screen).
- Mid-stream transport errors that already produced text return the **partial content** instead of throwing into a second provider.

### Tests
`node --test server/assistant/streamRouting.test.mjs` — 6/6 pass (routing + failover policy).
