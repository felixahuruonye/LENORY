# Plan 2 — Service Worker, PWA Reliability, Deployment Stability

**Branch:** `reliability/phase-2-pwa`  
**Precondition:** Phase 1 security hardening must be merged to `main` before this branch is merged.

## What was wrong

1. **`skipWaiting()` on every install** — New workers activated without user consent, racing multi-tab reloads and fighting the in-app update banner.
2. **Navigation was cache-first** — Cold PWA launches could keep serving a **stale shell** after a successful deploy until caches were cleared.
3. Risk of treating authenticated traffic as cacheable if Authorization slipped past path checks.

## What was fixed

| Area | Change |
|------|--------|
| Install | No automatic `skipWaiting`; only `message` type `SKIP_WAITING` (banner / App Update) |
| Navigate | **Network-first** (4.5s timeout, `cache: no-store`), then `/` / `index.html` / `offline.html` |
| `/assets/*` | Cache-first (hashed Vite assets) |
| `/api/*` + Authorization headers | Network only; **never** Cache API |
| HEAD and POST/PUT/PATCH/DELETE | Not intercepted |
| Activate | Deletes only obsolete `lenory-cache-*` keys; **never** IndexedDB/Dexie |
| Update button | Sends `SKIP_WAITING`; `index.html` reloads once on `controllerchange` (no fixed-delay reload race) |
| Offline copy | Banner already: `LENORY Offline Mode — saved device data is available; cloud features and sync are paused.` |

## Caching rules (summary)

- Hashed static: cache-first  
- HTML / navigation: network-first + offline shell  
- API / private: never SW cache (Dexie owns user offline data)  
- External: bypass except optional public Supabase media  

## Build identity

`scripts/stamp-sw-version.mjs` replaces `__BUILD_VERSION__` and `__PRECACHE_ASSETS__` after `vite build`. Each production build gets a unique `CACHE_NAME`.

## Offline behaviour

- Dexie database `lenory-local-first` (schema v3) preserved across SW updates  
- Outbox sync on launch / online / visibility (existing)  
- Do not claim cloud success for local-only writes (existing offline paths)

## Render / deployment findings

| Item | Finding |
|------|---------|
| Build | `npm run render-build` → install + `vite build` + stamp SW + esbuild server |
| Start | `node dist/index.js` (package `start`) |
| Health | `GET /api/health` returns `{ ok, service, timestamp }` — **no** AI/Paystack dependency |
| Dashboard | Auto-deploy from `main` is a **Render Dashboard** setting; repo files do not change it |
| Migrations | No automatic production DB migrations introduced |

**Manual (if needed):** Render → Service → Health Check Path = `/api/health`

## Tests

- `node --test client/src/lib/swStrategy.test.mjs` — executes the actual worker source in a mocked Service Worker runtime  
- `node --test server/security/phase1.security.test.mjs`  
- `npm run check` / `npm run build` / `npm run test:offline` — report actual results in commit notes

## Remaining risks

- First install still needs one online visit to fill the shell cache  
- Multi-tab: only the tab that confirms update reloads on `controllerchange` when `__lenoryUpdateConfirmed` is set  
- Very slow networks may hit the 4.5s navigate timeout and briefly show cached shell (intentional)  
