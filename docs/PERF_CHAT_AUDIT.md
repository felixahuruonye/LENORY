# LENORY Chat Performance Audit & Optimizations

**Branch:** `perf/chat-responsiveness`  
**Base:** `bfb93ed` (main)  
**Scope:** `/chat` send path, streaming, latency, optimistic UI — no model/provider changes.

## Confirmed bottlenecks (before)

| Issue | Where | Impact |
|-------|--------|--------|
| No optimistic UI | `Chat.tsx` `handleSendMessage` | User waits for full network + generation before their own message appears |
| Token events ignored | `Chat.tsx` SSE loop | Server could emit tokens; client only handled status/done/error |
| `runToolAgent` without `onToken` | `routes.ts` `/api/chat/send` | Status-only stream until complete answer |
| Unused `getUserProgressByUser` every message | `routes.ts` | Extra DB round-trip with no prompt use |
| Full session history loaded | `getChatMessagesBySession` | Large payloads for long chats |
| Smart title blocked done event | title LLM after assistant persist | Extra latency before `done` |
| Missing `X-Accel-Buffering: no` | SSE headers | Proxy buffering risk on Render |
| Composer not cleared until stream end | `resetInput` after stream | Feels stuck on slow networks |

## Implemented fixes

1. **Optimistic UI** — local user + assistant placeholders immediately; composer cleared; send lock + abort preserved.
2. **Token paint** — client handles `token` / `perf` events; assistant bubble fills as chunks arrive.
3. **Agent `onToken`** — final answer forwarded in 24-char chunks before `done` (model calls remain non-streaming; this is progressive paint, not true TTFB from the provider).
4. **Removed unused progress fetch**; history window `slice(-48)`.
5. **Title generation non-blocking** after assistant persist.
6. **SSE:** `X-Accel-Buffering: no`, `X-Request-Id`, structured `perf` timings (no message content logged).
7. **Error paths** clear optimistic rows on 402/429/abort/failure.

## Measurements

Server emits `type: "perf"` with:

- `requestReceived`, `authDone`, `streamOpened`, `contextDone`, `providerStarted`, `firstToken`, `generationDone`, `persistenceDone`, `totalMs`

Client logs `[lenory-perf]` in debug console. **Live before/after numbers require a running Render deploy + instrumented client; not claimed here without measurement.**

## Intentional non-goals (this PR)

- Replacing AI providers / lanes  
- Redesigning chat UI  
- Claiming offline model generation  
- Full native provider token streaming (follow-up: stream last plain completion in `chatWithLane`)

## Files touched

- `server/routes.ts` — `/api/chat/send` latency + SSE + onToken + perf  
- `server/assistant/agentLoop.ts` — `onToken` on `AgentInput` + chunk emit  
- `client/src/pages/Chat.tsx` — optimistic messages, token render, cleanup  
- `docs/PERF_CHAT_AUDIT.md` — this report  

## Follow-ups

1. Native streaming in `chatWithLane` / Gemini `streamGenerateContent` for true first-token latency.  
2. IndexedDB message outbox for offline draft + sync (Dexie already used for notes/KB).  
3. Message list virtualization for very long sessions.  
4. Cap markdown re-parse while streaming (throttle `ResponseRenderer`).  
