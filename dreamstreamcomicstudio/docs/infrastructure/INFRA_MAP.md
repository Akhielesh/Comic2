# Infrastructure & Dependency Map — DreamStream Comic Studio

**Status:** Authoritative. This is the single source of truth for what cloud
infrastructure exists, what depends on what, and where money is spent.
**Last verified:** 2026-10-19 (against live Railway / Supabase / Cloudflare APIs +
repo config; backend moved Railway → Cloudflare Containers that day). **Maintain this:** whenever you add/remove a service, worker, binding,
external API, or MCP server, update this file and `ENV_MATRIX.md` in the same PR.
See `COST_RUNBOOK.md` for the optimization playbook.

> **Provenance:** every row below was cross-checked against the live cloud APIs
> (not just the docs) on the verify date. Anything that is *target design, not
> current state* is called out explicitly in §10.

**Artwork verification on 2026-11-23.** The `dreamstream-comic-artwork-backup` Worker runs through Cloudflare Cron and a private queue. Database backups cover Postgres records and Storage metadata. R2 holds independent copies of the image bytes. See the [production recovery procedure](../production/comic-artwork-backups.md).

---

## 0. Topology in one line

```
Browser
  → Cloudflare Pages: dreamstreamstudio.ai                                 [frontend, ~free]
      (comic2.pages.dev + www 301 to it; previews <hash>.comic2.pages.dev serve)
      + stream.dreamstreamstudio.ai = Stream Studio's own host (same Pages project;
        every page → live.html; /api/* + /live-api/* routed as below) — §2a
  → /api/*  →  dreamstream-api Worker  →  Backend Container (Express)     [billed only while awake]
                  (BACKEND_TARGET=origin → Railway instead: dormant fallback)
                  backend → Supabase  (Postgres + Auth + Storage)          [Pro]
                  backend → LLM providers (OpenRouter / NVIDIA / Gemini / BYOK)
                  backend → data-connector APIs (budget-metered)
                       ↳ Yahoo / FiscalData → dreamstream-data-egress Worker
                  backend → dreamstream-email Worker (HMAC) → Cloudflare Email
  /live-api/* → dreamstream-live Worker → EventRoom DO + R2 (dreamstream-live)
                                       → MonitorRoom DO (baby monitor: signaling, alerts, Web Push)
                                       → Supabase RPCs (member check, nursery roles)
  Supabase Auth "Send Email Hook" → dreamstream-email /auth-hook
```

**There is no paid always-on service any more.** Since 2026-10-19 the Express backend
runs as a Cloudflare Container that boots on the first request and sleeps 15 min after
the last one (billed only while awake, against the Workers Paid plan's included usage).
**100% of the historically "insane" bills traced to Railway compute** (memory held 24/7 —
see `COST_RUNBOOK.md` §1); Railway's trial expired on 2026-10-16 and its deployment was
removed, which is what prompted the move. Railway stays configured as a dormant fallback
(§3a).

---

## 1. Live cloud inventory (verified 2026-06-16; Railway + Cloudflare rows 2026-10-19)

### Railway (account: Akhielesh, personal workspace — 7 projects)

| Project | Service(s) | State | Notes |
|---|---|---|---|
| **hospitable-enthusiasm** | **Comic2** (backend) | ⛔ **dormant** — trial expired, deployment removed 2026-10-16 | Former DreamStream backend, replaced by the Cloudflare `Backend` container. Config, variables, `railway.json` + root `Dockerfile` kept for a possible return (§3a). Domain `comic2-production.up.railway.app`. |
| hospitable-enthusiasm | **SearXNG** | ⛔ dormant (trial expired) | Optional private search backend; was never wired (`SEARXNG_URL` unset). |
| autojobapply | Postgres, applypilot | ⛔ stopped / failed | Dead since May. 0.81 GB Postgres volume remains. |
| mineral-atlas | web | ❌ failed | Dead since Apr. |
| oil-intelligence-platform | web | ❌ failed | Dead since Mar. |
| sourcevault-data-brain-ui | ui | ❌ failed | Dead since May. |
| joyful-flow | AtlasD, AtlasD-beta, Redis, Redis-PcL_, Redis-f8qS | ⛔ stopped / failed | **AtlasD = keep.** 3 stray Redis (0.15 GB each) + duplicate AtlasD-beta. |
| observant-bravery | AtlasD | ❌ failed | Duplicate AtlasD copy. |

> ⚠️ **Gotcha (corrects a common mistake):** the backend's Railway **project is named
> `hospitable-enthusiasm`**, and the **service** inside it is named `Comic2`. There is no
> project literally called "comic2". The cost-control runbook (`update_service
> sleep_application=true`) **does** work against it — it was executed successfully on
> 2026-06-16. Project ID `c3320fd3-b01e-4d59-95ec-3408a65446c9`, env `production`
> (`3283480e-…`), service `dccc0663-…`.

### Supabase (org plan verified Pro on 2026-11-23)

| Item | Value |
|---|---|
| Active project | **"Comic"** ref `bdjfmxfmhqhzvgrhbbzm`, region `us-west-2`, `ACTIVE_HEALTHY` |
| Tables | ~90 (public schema), all RLS-enabled. Heaviest rows: `token_ledger_entries` 2392, `artifacts` 1000, `connector_items` 987, `image_assets` 602, `model_catalog_cache` 479, `provider_usage_log` 454. |
| Comic storage | New Director originals, previews, reference uploads and quarantine are stored in `comic-private`. Earlier generated art, published copies and the shared library reside in `comic-assets`. Both buckets are backed up. |
| Artwork backup source | `comic-artwork-backup-source` requires a project JWT and a scoped reader secret. It signs short-lived reads in the two Comic buckets. |
| Other projects | 9 more, all `INACTIVE` (free-tier auto-pause) — D&D, NovaPDF, Desk, Data Profiler, Global Financial, Sudoku, Budget, **AtlasD**, Comic. |

### Cloudflare (account: akhielesh)

| Item | Value |
|---|---|
| Plan | **Workers Paid** ($5/mo) — required for Containers (the `Backend` container in `dreamstream-api`). |
| Workers in the October inventory | `dreamstream-api` (+ the backend container), `dreamstream-data-egress`, `dreamstream-live`, `dreamstream-email` (`dreamstream-studio` retired 2026-10-22, see §2) |
| Containers | `Backend` (dreamstream-api, `basic` 1/4 vCPU · 1 GiB · 4 GB, max 2) — the Express backend |
| Workers (other, NOT in this repo) | `akhieleshpersonalwebsite`, `atlasd` — separate projects on the same account |
| R2 used by this repository | `dreamstream-live` holds live segments. `dreamstream-comic-artwork-backup` is a private Standard bucket in WNAM for versioned artwork copies. |
| D1 | **2**: `dreamstream-backend-env` (id `16181ceb-…`, WNAM) — the backend's secrets, table `backend_env(name, value, source, updated_at)`, read by the `Backend` container at start (binding `BACKEND_ENV`); and `akhielesh-portfolio-analytics` (owner's portfolio analytics), of which DreamStream uses only the `agent_visits` / `agent_checkins` tables (AI-agent gate log, shared across the owner's sites via a `site` column) through the `dreamstream-api` binding `AGENT_DB`. |
| KV namespaces | **0** |
| Durable Objects | `EventRoom`, `MonitorRoom`, `UserLine`, `CallRoom` (live-worker), `Backend` (api-proxy, container-backed) — all SQLite |
| Analytics Engine | `stream_usage` (live-worker binding `STREAM_USAGE`: room usage points, daily activity marks, privacy-safe signal counts); `csp_reports` (Pages binding `CSP_REPORTS`, added by the owner — ADR 0006 owner checklist §6c). Read by Admin → Costs with the read-only analytics token |
| Pages | `dreamstreamstudio.ai` (frontend). `comic2.pages.dev` (the production alias) and `www.` only **301** to it, keeping path + query (2026-10-22: one host, one sign-in — sessions are per host); preview/branch deploys (`<hash>.comic2.pages.dev`) still serve. **Pages Functions:** the middleware (`functions/_middleware.ts`) — those host redirects, the page half of the AI-agent gate, and (ADR 0006 WS-1) the security headers on every page: HSTS, nosniff, Referrer-Policy, Permissions-Policy, and a Content-Security-Policy that is Report-Only everywhere until `ENFORCE_LIVE` enforces it on Stream Studio; `public/_routes.json` keeps it off the other static assets, so it runs on page loads and for the voice engine (static assets get their headers from `public/_headers`). It also serves **`/ort/<onnxruntime-web version>/`**, the private voice model's engine (4 files, 36.6 MB: a 12.9 MB and a 23.6 MB `.wasm`, each under Pages' 25 MiB file limit, plus their `.mjs`; built into `dist/` by `vite.config.ts`, pinned by SHA-256 in `services/dictation/ortRuntime.ts`): only the pinned version's four files are passed to the asset server, checked by their first bytes, and sent with their content type, immutable caching and no CORS grant; anything else under `/ort/` is a 404, never the SPA page. About two streamed Function requests per browser per engine version; `public/_headers` must hold no rule for `/ort` (`docs/features/voice-dictation.md`). The same code serves **`/pyodide/<version>/`**, the Python runtime of the chat's code playground (Pyodide; 5 files, 13.5 MB, about 6 MB over the wire, the largest a 9.6 MB `.wasm`): copied at build time from the `pyodide` npm package (the backend sandbox's dependency, one exact version for both) and pinned by SHA-256 in `services/pyodideRuntime.ts`; five Function requests per browser on its first Python run, cached `immutable` after that; no rule for `/pyodide` in `public/_headers` and no exclude in `_routes.json` (`docs/features/component-library.md` § Python runtime). And **`/pdfjs/<version>/`**, what the PDF reader needs to draw (186 files, 4.0 MB together: character maps, stand-in fonts, picture decoders): copied at build time from the `pdfjs-dist` package, pinned by one SHA-256 over all of them in `services/reader/pdfAssets.ts`, checked by their first bytes and cached `immutable`; a browser asks only for the few a file needs, one Function request each; no rule for `/pdfjs` in `public/_headers`. The parser's own worker (`/assets/pdf.worker-<hash>.mjs`) is sent with a policy that lets it reach nothing. Nothing is loaded from a CDN for any of the three. Plus `functions/csp-report.ts` (`POST /csp-report`): counts CSP violation reports by app, directive and blocked origin — never a URL — into the optional `CSP_REPORTS` Analytics Engine binding. **Static AI model:** `/models/yamnet/yamnet-v1.onnx` (16 MB, Apache-2.0, cached `immutable`) + ONNX Runtime WASM in `/assets` (13 MB / 24 MB, under Pages' 25 MiB file limit) — the baby monitor's on-device sound model (`docs/features/baby-monitor.md`). |

---

## 2. Cloudflare Workers — detail (routes + bindings)

All 4 are `compatibility_date: 2026-01-01`. Routes are carved out of the
`dreamstreamstudio.ai` zone (a Worker route beats Pages on matching paths).
**No Workers cron triggers, no Queues, no service bindings anywhere.**

| Worker | Repo dir | Route | Bindings | Purpose |
|---|---|---|---|---|
| **dreamstream-api** | `api-proxy/` | `dreamstreamstudio.ai/api/*`, `stream.dreamstreamstudio.ai/api/*` (+ `dreamstream-api.akhieleshsrirangam.workers.dev`) | **Container** `Backend` via DO `BACKEND`; D1 `BACKEND_ENV` → `dreamstream-backend-env` (secrets); D1 `AGENT_DB` → `akhielesh-portfolio-analytics` (agent log only); vars `BACKEND_TARGET` (`container`\|`origin`), `BACKEND_ORIGIN` (Railway, dormant) + the backend's non-secret config | Same-origin front door **and host** of the Express backend: forwards `/api/*` to the single `Backend` container instance (`src/backend.ts`; boots on demand, sleeps after 15 min idle); sets `X-Forwarded-For` from `CF-Connecting-IP`; pass-through (no auth); retryable 503 JSON while the container starts or if it can't. Every string var/secret on the Worker (except `BACKEND_*`) becomes container env, merged over the D1 rows (`src/backendEnv.ts`). Also the **AI-agent gate** (2026-10): answers `/api/agent-gate` (check-in page) and `/api/agent-gate/checkin` (50 questions / answers) itself, and returns 403 to known AI agents on every other `/api/*` — so agents never reach or wake the backend. Visits + answers are logged to `agent_visits` / `agent_checkins` with `site = dreamstreamstudio.ai`. |
| **dreamstream-live** | `live-worker/` | `dreamstreamstudio.ai/live-api/*`, `stream.dreamstreamstudio.ai/live-api/*` | DO `EVENT_ROOM` (`EventRoom`), DO `MONITOR_ROOM` (`MonitorRoom`), DO `USER_LINE` (`UserLine`), DO `CALL_ROOM` (`CallRoom`), R2 `LIVE_BUCKET` (`dreamstream-live`), Analytics Engine `STREAM_USAGE` (`stream_usage`), vars `ALLOWED_ORIGINS`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`; optional secrets `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` (set since 2026-10-22), `TURN_TAG_SALT`; ADR 0006 Phase 0 (each feature dormant until set): `DEVICE_TOKEN_JWK`, `ACT_TOKEN_KEY`, `SECURITY_HOOK_SECRET`, `OPS_KEY`, later `APNS_*` / `FCM_SA_JSON`; rate-limit bindings `RL_WS` / `RL_GUEST` / `RL_GUEST_NID` / `RL_EVENT` (WS-7). Secrets and rotation: `live-security-runbook.md` §1 | Live-stream API. R2 segment rail (zero egress). EventRoom DO = chat/presence/lobby/moderation/WebRTC signaling; creating an event requires a signed-in Live member (Supabase RPC check). MonitorRoom DO = the **baby monitor** (2026-10): P2P WebRTC signaling between a camera device and viewers (video goes device to device and is never recorded; only when P2P can't connect does a low-rate relay picture pass through the DO's memory, never stored), family calls (2026-10: lines per nursery, plus `UserLine` per member and `CallRoom` per direct call — DO migration v3), sound/vision/offline alerts, incidents with on-duty routing + escalation, sleep tracking, Web Push (VAPID keys generated and kept in the DO), history in the DO's own SQLite (events 90 d, per-minute sound/motion rows 31 d, incidents, sleep sessions) and `GET /api/monitor/:nid/export` (CSV, bearer token); every socket is authorised against `monitor_my_role` in Supabase. DO **alarm** janitor purges segments @24h, recordings @7d (keeps R2 bounded). |
| **dreamstream-email** | `email-worker/` | none (`*.workers.dev`) | `send_email` binding `EMAIL`, secrets `EMAIL_HMAC_SECRET` + `SUPABASE_AUTH_HOOK_SECRET` + `SECURITY_HOOK_SECRET` (ADR 0006), vars `EMAIL_FROM`/`SUPABASE_VERIFY_URL`/`SECURE_ACCOUNT_PAGE`/brand | Transactional email. `POST /send` (HMAC `x-email-signature`); `POST /auth-hook` = Supabase Send Email Hook (Standard Webhooks sig; also the security notifications — password / email changed, MFA added or removed, identity linked); `POST /security` = new-sign-in alerts from the Supabase access-token hook via `pg_net` (`x-ds-signature`, ±5 min; 503 without the secret). Caps live in backend config (200/day, 2500/mo). |
| **dreamstream-data-egress** | `data-egress/` | `dreamstreamstudio.ai/egress/*` | optional secret `EGRESS_SHARED_SECRET` | HTTPS GET relay for **2 allowlisted sources** (Yahoo Finance, Treasury FiscalData) when the backend's datacenter IP is blocked. `x-egress-key` equality gate. Load-bearing for finance widgets. |

> **`dreamstream-studio` is retired** (Code Studio's sandbox Worker: `*.dreamstreamstudio.ai/*`
> previews, Container `Sandbox` on `standard-3`). Its code (`studio-worker/`) and deploy workflow
> were removed with ADR 0005 on 2026-10-22. Owner step: delete the deployed Worker and its route in
> Cloudflare if they still exist, and the `STUDIO_HMAC_SECRET` Worker secret / D1 `backend_env` row.
> The `studio_*` Supabase tables stay as history (the Cost centre still reads `studio_runs`).

> **`dreamstream-live` `ALLOWED_ORIGINS`** was tightened from `"*"` to the known
> frontends (`https://dreamstreamstudio.ai,https://comic2.pages.dev`) on 2026-06-16
> (security finding H4). Append any new custom/preview origin that needs the live API.
> `comic2.pages.dev` stays only for tabs opened before that host started redirecting
> (2026-10-22); drop it in a later cleanup. `https://stream.dreamstreamstudio.ai` added
> 2026-10-22 (Stream Studio's own host, §2a).

### 2a. Stream Studio host — `stream.dreamstreamstudio.ai`

Stream Studio (the live app: `live.html` + `live/**`) gets its own address, like Atlas
(`atlas.dreamstreamstudio.ai`). **One switch:** `STREAM_HOST_ON` in `shared/streamHost.ts`,
read by the Pages middleware, both apps, the backend and the email Worker. Details and the
sign-in handoff: `docs/features/accounts-and-access.md` § One address per app.

| Piece | Where | Needs the switch? |
|---|---|---|
| Host serves the app at `/` (rewrite to `live.html` via `env.ASSETS`), `/live*` → `/`, `www.stream` → host, agent gate | `functions/_middleware.ts` | no — works as soon as the domain is attached |
| `stream.dreamstreamstudio.ai/api/*` → `dreamstream-api`; `/live-api/*` → `dreamstream-live` | `api-proxy/wrangler.jsonc`, `live-worker/wrangler.jsonc` (deployed by CI) | no |
| CORS / origin trust | `CORS_ORIGIN` (api-proxy vars), live `ALLOWED_ORIGINS`; `isAllowedOrigin` already trusts `*.dreamstreamstudio.ai` | no |
| Apex `/live`, `/live/`, `/live.html` 301 → host (1-day cache); `/live-api/*`, `/api/*`, `/assets/*`, `/live-sw.js`, manifest stay | `functions/_middleware.ts` | **yes** |
| Links, "Your studios", invites, Stream Studio auth emails point at the host; `POST /api/auth/handoff` answers | `services/liveLink.ts`, `server/src/services/studioAccess.ts`, `authEmailLinks.ts`, `routes/authHandoff.ts` | **yes** |

**Flip order (owner, then lead):**
1. Owner: Cloudflare → Workers & Pages → the Pages project (`comic2`) → Custom domains →
   add `stream.dreamstreamstudio.ai` (creates the DNS record + certificate).
2. Owner: delete the retired `dreamstream-studio` Worker and its `*.dreamstreamstudio.ai/*`
   route (today it answers the host with a 302 to the root).
3. Owner: Google Cloud → the Web OAuth client → Authorized JavaScript origins → add
   `https://stream.dreamstreamstudio.ai` (Drive uploads from Stream Studio;
   `docs/connectors/google-setup.md`). Supabase → Auth → URL Configuration → Redirect URLs →
   add `https://stream.dreamstreamstudio.ai/**` (not needed for our token-hash links, but
   keeps GoTrue from falling back to the Site URL for any `redirectTo`). If Turnstile's widget
   lists hostnames explicitly, make sure the host is covered.
4. Lead: `npm run ops:live-smoke:stream-host` — all PASS (app shell, bundle, `/live.html?e=` →
   `/?e=`, live worker JSON, API health). Then open `https://dreamstreamstudio.ai/stream-alerts-bridge`
   once: a blank page (it has no UI) with `Content-Security-Policy: … frame-ancestors
   https://stream.dreamstreamstudio.ai` and no `X-Frame-Options`.
   *The former blocker — the same alert twice once a device turns alerts on at both addresses —
   is resolved (ADR 0006 WS-5, 2026-10-29), see "Alerts across the two addresses" below.*
5. Lead: set `STREAM_HOST_ON = true` in `shared/streamHost.ts`, ship (Pages + backend +
   email Worker redeploy from the same push), then `npm run ops:live-smoke` (now includes the
   host and expects the apex 301s).
Undo: set it back to `false` and ship; browsers forget the apex 301 within a day.

**Alerts across the two addresses (the flip blocker, resolved 2026-10-29 — ADR 0006 WS-5).** A
push subscription belongs to the origin that made it, so a device that turned alerts on at
`dreamstreamstudio.ai/live` and again at the new host would get every alert twice, and signing
out on the new host wouldn't stop the old one. Three pieces make it one alert per device:
- **A same-site bridge page on the apex**, `public/stream-alerts-bridge.html` + `.js` (outside
  `/live`, so the apex's 301 and frame block never touch it). The middleware gives it its own
  enforced CSP (one same-origin script, `frame-ancestors https://stream.dreamstreamstudio.ai`,
  nothing else) and the Stream Studio CSP may frame exactly that URL (`frame-src`), so it keeps
  working once either policy is enforced (`tests/edge/alertsBridge.test.ts`). It answers only
  the stream host (message origin + source checked), only in a frame, and never acts for
  another account (`uid` must match the apex's `ds-live-owner`).
- **The new host asks it** (`live/monitor/push.ts`, hidden iframe): the old subscription's
  endpoint goes to the rooms with the new subscription as `sub.was`; MonitorRoom (alerts and
  nursery call rings) and UserLine (direct-call rings) drop that endpoint **for the same
  account only** when they store the new one (`live-worker/src/pushReplace.ts`). The old
  subscription itself is unsubscribed (`retire`) only once this host covers *everything* it
  alerted for — every nursery with alerts on at the old address, and call ringing — so no
  nursery ever goes quiet on the device mid-move. Checked when alerts are turned on and at
  start-up (start-up skips the frame for a week after the old address was found empty).
- **Signing out on the new host** (this device or everywhere, `live/sync.ts`) also retires the
  old subscription and wipes that account's Stream Studio data on the apex, as signing out
  there would have. An unsubscribed endpoint answers 410 at its next push and every room drops
  it, so the server side is clean even where `was` never arrived.
Limits, stated honestly: where a browser isolates the frame's storage (some privacy modes and
extensions) or an iPhone Home Screen app (its own storage), the bridge sees nothing and nothing
changes — no worse than before; those devices turn alerts off at the old address themselves.

Known limits: one handoff runs per page (`services/liveLink.ts` `once`), because each handoff
link replaces the account's previous one-time token — so a handoff also cancels a password-reset
or magic link the person had outstanding (they can request a new one). `?next=` only ever
follows a path on the same site or, with the switch on, Stream Studio's address
(`services/safeNext.ts`; control characters and backslashes are refused).

---

## 3. The backend — Cloudflare Container (since 2026-10-19)

- Before a planned API deployment, CI polls the existing no-store health endpoint every 15 seconds. It requires a minute of consecutive idle observations on the same running build. The aggregate covers active Director sessions, unsaved Studio edits and renders, and active or queued image and text generation. It exposes neither user identities nor project counts. A busy or unverifiable backend for 30 minutes stops the workflow before deployment. Retry after current work finishes. On first adoption, CI allows a running build without the field only if its commit is a verified ancestor predating the readiness gate.
- This check observes current work. New work may arrive between the last check and Cloudflare’s container handoff. Unexpected process termination can also interrupt a batch. The creator can retry the identified unfinished pages in the render card. CI never resubmits an image request.
- **Image** (`Dockerfile.cloudflare`, built and pushed by `wrangler deploy` in
  `.github/workflows/deploy-api-proxy.yml`): the Express server is **bundled with esbuild into
  one `server.mjs`**; only `sharp`, `pyodide` and `sql.js` (native / WASM assets) are installed
  in the runtime stage. ≈450 MB image, ~50 MB of dependencies (vs 1.2 GB for the repo-wide
  `npm ci`), boots in ~1 s at ~90 MB RSS. Runs as the `node` user on port 8080.
- **Node 22** (`node:22-slim` in both stages, esbuild `--target=node22`), the same major as
  the Railway `Dockerfile`, `.nvmrc` / `.node-version` (Pages builds), `package.json` engines and
  every workflow: `@supabase/supabase-js` ≥ 2.118 requires it (on Node 20 realtime-js throws at
  import and the container crash-loops). The `server-boot` job (`.github/workflows/server-boot.yml`
  → `scripts/ci/bootServerBundle.mjs`) reads the Node major and the esbuild command from
  `Dockerfile.cloudflare`, bundles the server the same way, boots it on that Node and waits for
  `GET /api/health`. `ci.yml` runs it on every PR and push; `deploy-api-proxy.yml` runs it first
  and only rolls out if it passes. `tests/edge/nodeRuntime.test.ts` keeps the pins in step and
  checks every locked package's `engines`. To move Node, change all of them in one PR.
- **Instance:** `basic` (1/4 vCPU, 1 GiB, 4 GB disk), placed near its Durable Object, one instance (the proxy
  always addresses `primary`), `max_instances: 2` for rollouts. `sleepAfter: 15m`.
- **Env:** non-secret config = `vars` in `api-proxy/wrangler.jsonc`; secrets = rows in D1
  `dreamstream-backend-env` (copied from Railway on 2026-10-19) or Worker secrets (which
  override D1). Read once per container start — a secret change applies at the next cold start
  (or redeploy). Promote a D1 secret to a real Worker secret any time: set it in the dashboard
  (Workers → dreamstream-api → Settings → Variables and Secrets), then delete its D1 row.
- **Deploy:** push to `Dreamstrream-v1` touching `api-proxy/**`, `server/**`, `shared/**`,
  `apiTypes.ts`, `toolCatalog.ts`, `types.ts`, root `package*.json`, `Dockerfile.cloudflare` or
  `.dockerignore`. The workflow polls `/api/health` on workers.dev for up to ~5 min.
- **Memory cap:** `NODE_OPTIONS=--max-old-space-size=512` bounds the V8 heap (both Dockerfiles).

### 3a. Returning to Railway (kept dormant on purpose)

Nothing Railway-specific was deleted: `railway.json`, the root `Dockerfile`, the Comic2 service
and all its variables still exist. To switch back: (1) get the Railway plan active and redeploy
the Comic2 service (it auto-deploys from `Dreamstrream-v1`); (2) set `"BACKEND_TARGET": "origin"`
in `api-proxy/wrangler.jsonc` (`BACKEND_ORIGIN` already points at
`comic2-production.up.railway.app`) and push. Also restore `EMAIL_PUBLIC_BASE_URL` /
`GOOGLE_OAUTH_REDIRECT_URL` on Railway if you want them on the Railway domain (both work
through `dreamstreamstudio.ai` either way). Its variables are from 2026-10: before any traffic reaches it, copy
`SECURE_STORE_KEY` and the current `SUPABASE_SERVICE_ROLE_KEY` there, or it cannot open what is stored encrypted
(`live-security-runbook.md` §1). Switching back to Cloudflare is the reverse var.

**Before you lift Railway's usage limit for any reason** (for example to download the old Adminak
database from its volume), know that Railway then restarts everything it was running, and the old
Comic2 service is still wired to build from `Dreamstrream-v1`: it would rebuild on every push and
bill next to the Cloudflare container even though no traffic reaches it. To keep Railway parked,
first, in the Railway dashboard (menu names may differ slightly), for each of `Comic2` and
`SearXNG` (project `hospitable-enthusiasm`) and `adminak` (project `adminak`): open the service and
either **Settings → Source → Disconnect** (stops building from GitHub) or **Deployments → ⋯ → Remove**
on the latest deployment (stops running it). Then lift the limit. Adminak itself moved to a Cloudflare
Container in 2026-10 (`adminak/` in `Akhielesh/Akhielesh`); the site Worker falls back to
`ADMINAK_ORIGIN` if its service binding is removed, which is how it would point back at Railway.

### What holds memory while awake (unchanged from the Railway era)
- **What holds memory 24/7 (= the dominant cost):**
  - **Pyodide** (`server/src/services/pyodideRunner.ts`) — CPython-in-WASM, one instance at a
    time, given up when the turn that used it ends. It runs in a process of its own
    (`services/python/process.ts`) with none of the server's settings, no network, no writing, and
    448 MB for Python at most (about 700 MB in all): a script that needs more gets a memory error,
    and when the machine runs short that process ends, not the server. Packages load **on demand**, when a script imports
    them. WASM linear memory never shrinks → eager preloading pandas/numpy would permanently pin
    ~500 MB. **Never re-add eager preload.** The package files (about 20 MB) are in the image:
    `server/assets/python` plus what `download.mjs` fetches and checks by SHA-256 at build time. If
    that fetch fails the image still builds, and the server fetches a package when a script needs it.
  - `sharp` (image processing), in-process model catalog (~440 KB JSON), Express + routers.
- **Cost posture:** the container sleeps 15 min after the last *request* (outbound traffic
  doesn't keep it awake, unlike Railway App-Sleeping); **no Redis** on the backend
  (`REDIS_URL` unset — a live Redis is an extra always-on bill); background timers
  (`providerUsage` flush, `modelCatalog` refresh) are `.unref()`'d and idle-silent.
- **A restart** (SIGTERM on a deploy) has 25 s (`SHUTDOWN_DRAIN_MS`, `server/src/index.ts`): Comic
  Studio sessions are saved, and chat answers still being written get 17 s to finish, also those
  nobody is connected to. The rest are stopped then, so what each spent is recorded.
- **Ephemeral disk:** like Railway (no volume), nothing on local disk survives a sleep — all
  durable state is in Supabase.
- **Optional separate processes** (`ventures:worker`, `connectors:worker`) — these *do*
  need Redis (BullMQ). **They are not run by default** and must never be folded into the
  always-on backend (that would defeat App-Sleeping). This reconciles the apparent
  "No Redis" vs "REDIS_URL optional" contradiction in the older docs: **Redis is forbidden
  on the always-on backend; it is required only if you separately run the worker processes.**

---

## 4. Supabase usage

- **Client split** (`server/src/services/supabase.ts`): the **anon** client is used *only*
  for JWT validation (`auth.getUser`); the **service-role** client (`getSupabaseAdmin()`,
  `SUPABASE_SERVICE_ROLE_KEY`) is the workhorse (~43 call sites). Frontend uses the anon
  client for Auth + owner-scoped tables only.
- **Auth:** `requireAuth` validates Bearer JWT; `optionalAuth` fails open. Username login via
  DB triggers (`resolve_email_from_username`).
- **Schema:** 101 idempotent `server/sql/*.sql` files, applied **manually** (no runner).
  Several tables predate their SQL files (`user_settings`, `projects`, `profiles`,
  `studio_runs`, `user_api_keys`) — reconcile against live, don't assume a blank slate.
  Order matters where a file patches another's functions. **`comic_release_schedule.sql`** (PUB-5, scheduled
  releases; **applied to production on 2026-12-18**): apply it after `comic_publications.sql`, `comic_discovery.sql`,
  `studio_original_collection.sql` and `comic_reader_library.sql` (it edits `comic_public_payload`,
  `comic_publication_track`, `comic_discover_list` and `comic_reader_private.listed` in place and aborts on a body it
  does not expect), and again after any of those is re-applied. Apply it before scheduling is expected to show: the
  server probes for the `release_at` column and keeps the When step hidden until it is there. Harness:
  `server/sql/tests/comic_release_schedule.test.sql`. **`comic_creator_blocks.sql`** (Block this creator; applied
  2026-12-30) goes on after `comic_publications.sql`, `comic_reader_library.sql`, `comic_release_schedule.sql` and
  `social_foundation.sql`, and refuses a database without them. It only adds (a closed table, a private view, three
  functions for signed-in people, one trigger on `notifications`). Harness:
  `server/sql/tests/comic_creator_blocks.test.sql`. **`chat_library_files.sql`** (books and documents in Chat's library;
  **not applied yet**) stands alone: it needs only `auth.users` and Storage, and may go on at any time. It adds the
  private bucket `chat-library` (no storage policy, 50 MB a file), the closed tables `chat_library_items`,
  `chat_library_highlights`, `chat_library_usage` and `chat_library_holds`, and functions for the server alone. It stops
  and applies nothing when a storage policy would reach that bucket, and names the policy. Until then `/api/library`
  answers `storage_disabled` and the library lives on the device. Harness:
  `server/sql/tests/chat_library_files.test.sql`.
- **Storage:** Supabase Storage holds live Comic artwork and private references. The dedicated backup Worker copies both buckets to a private Cloudflare R2 archive every six hours. Once its SQL is applied, a third bucket, `chat-library`, holds the books and documents people keep: 500 MB for one person unless `LIBRARY_LIMIT_MB` says otherwise. The backup does not copy it.
- **RLS:** every table has RLS on, in three tiers — owner-scoped (client-direct OK),
  public-read, and service-role-only (`revoke all from anon, authenticated`).
- **Settings › Contact (CONTACT-1):** the browser never writes `public.contact_messages`
  (service-role-only, `server/sql/contact_messages.sql`). Routes on the backend container:
  `POST /api/contact` (signed in; 5 an hour and 20 a day per user, counted in the router on the shared
  rate-limit store, in memory while `REDIS_URL` is unset), `GET /api/admin/contact-messages` and
  `POST /api/admin/contact-messages/:id/handled` (admin; Settings › Admin › Analytics › Contact). Until
  the SQL is applied a send answers 503 and the admin tab says messages are not stored yet. Sending
  wakes the container like any other `/api/*` call; nothing polls these routes.

---

## 5. External API / provider dependency map

Central env map: `server/src/config.ts`. Provider registry: `server/src/ai/gateway.ts`,
`shared/providers.ts`. BYOK resolution: a user-supplied key wins (flagged `byok:true`);
otherwise the platform env key funds the call. Full var→consumer table in `ENV_MATRIX.md`.

### LLM / text
OpenRouter (`OPENROUTER_API_KEY` ← `DREAMSTREAMSTUDIO_ALL`) is the effective default
gateway and reports per-call USD. Also NVIDIA (`NVIDIA_API_KEY`), OpenAI, Anthropic,
Gemini (`GEMINI_API_KEY`/`ASSISTANT_GEMINI_API_KEY`), DeepSeek, Z.AI, MiniMax, Tencent
Hunyuan, xAI — all optional / BYOK. Key-pooling + circuit breaker for OpenRouter/NVIDIA.

### Image generation
Pixazo/Flux (`PIXAZO_API_KEY`), Ideogram (`IDEOGRAM_API_KEY`), Gemini image, NVIDIA image.

### Data connectors (all optional; degrade honestly)
- **Web search** (`ai/tools/search.ts`): own **SearXNG** (`SEARXNG_URL`), then Tavily, Brave or Exa
  (whichever has most of its month left; settled subjects ask the free sources first) → Serper →
  DuckDuckGo → Bing → public SearXNG → Wikipedia. **Works with zero keys.**
- **Pictures** (`ai/tools/imageSearch.ts`): DuckDuckGo → Wikimedia Commons → Openverse (`OPENVERSE_CLIENT_ID`).
- **Finance:** US equities Yahoo → Alpaca IEX; indices and commodities Yahoo → FRED; crypto CoinGecko
  (`COINGECKO_API_KEY` + `COINGECKO_API_PLAN` — **Basic is $35/mo** for commercial display);
  FX Frankfurter → exchange-api CC0 files (keyless); macro Treasury and FiscalData (keyless), BIS policy
  rates (keyless), FRED (`FRED_API_KEY`), Finnhub (`FINNHUB_API_KEY`); company filings SEC EDGAR (keyless).
- **Weather/geo/places/travel:** MET Norway → Open-Meteo; Nominatim; Foursquare → OSM
  Overpass; Ignav and Travelpayouts flights; OSRM; IPinfo for `ip_lookup` (no keyless fallback); Wikidata country facts; Jina Reader.
- **Trip planner** (`ai/trip/`, `lib/travel/`): the sources above, and Ferryhopper, Google Routes (`GOOGLE_MAPS_API_KEY`),
  LiteAPI and SerpApi for rooms (both keys unset), Wikivoyage, past weather from Meteostat and NASA POWER, the travel
  advice of the UK and the US. Without a key it reads pages and links the operator.
- **The other cards:** Shopify's catalog, openFDA, CPSC, NHTSA, RxNorm, DailyMed, fueleconomy.gov, EIA, HUD, Crossref,
  OpenAlex, Open Library, Internet Archive, CheapShark, NOAA, CelesTrak and more, most of them without a key.
- **Every source with its licence, limits and key:** `docs/DATA_CONNECTORS.md`. Every key: `ENV_MATRIX.md`.

### Cost guardrails (well-architected — keep these)
- **Per-provider budgets** (`lib/providerUsage.ts`): per-minute + per-day caps under each
  free tier, and a month cap for plans that count by the month (read back from
  `provider_usage_daily` at start-up); breach → `ProviderBudgetError` → tool degrades to the next
  provider, never burning quota. Override via `PROVIDER_BUDGETS` JSON.
- **Usage budgets** (`services/platformAllowance.ts`): a person's budget is their own row in
  `user_usage_budgets`, else `PLATFORM_ALLOWANCE_DEFAULT_USD` (default **$10**, once and not per month). It counts only
  what runs on the server's keys; a person's own keys never count.
- Account-wise usage logged to Supabase `provider_usage_log` (60 s flush);
  `GET /api/usage/providers`.

### Data-egress relay
`fetchDirectThenEgress` retries the two allowlisted sources through
`dreamstream-data-egress` (gated by `DATA_EGRESS_URL` + `DATA_EGRESS_SECRET`): Yahoo Finance
(`query1`, `query2` and `fc` under `yahoo.com`) and Treasury FiscalData. The lists in
`data-egress/src/relay.ts` and `server/src/lib/egressProxy.ts` stay the same.
Frankfurter/CoinGecko do **not** route through it.

---

## 6. MCP servers

**Repo dev/agent harness** (`.mcp.json`) — only 2:
- **magic** — `npx @21st-dev/magic@latest`, needs `MAGIC_API_KEY` (21st.dev UI builder).
- **railway** — `npx @railway/cli mcp`, needs `RAILWAY_API_TOKEN` (must be an
  **Account/Team** token, not a project token).

> The Supabase / Cloudflare / GitHub / Figma MCP servers you may see in a Claude Code
> session come from the **web environment**, not this repo's `.mcp.json`.

**App runtime MCP layer** (different thing — the product's own feature):
- MCP **client** (`ai/tools/mcpClient.ts`) with 12 curated servers (`mcpCatalog.ts`:
  Context7, HuggingFace, Cloudflare, DeepWiki, …).
- Outbound MCP **endpoint** `/api/connect`, gated by `MCP_OUTBOUND_TOKEN`.
- Optional self-hosted agent-tool sidecars for chat (`deploy/studio-tools/docker-compose.yml`):
  Nango + shadcn/Magic UI MCPs over supergateway.

---

## 7. Internal data flows

See the diagram in §0. Notable cross-service calls:
- Pages → `dreamstream-api` Worker → `Backend` container (same-origin `/api/*`).
- Backend → Supabase (service-role) for tables/auth/storage.
- Backend → finance APIs, with Yahoo/FiscalData failover via `data-egress`.
- Backend → `email-worker` (HMAC) for mail.
- Backend → any public https host, when a signed-in person opens a file by its link in the reader (`POST /api/files/open`,
  `server/src/routes/files.ts`): one file of at most 25 MB is passed through as it arrives, with the library fetcher's
  address rules; nothing is stored, no cookie or referrer goes out, and there is no timer.
- Chat page → `/api/library`: the books and documents kept with the account (§4). Signed in, bound to the owner, 20 saves
  a minute and 200 a day, 120 small changes a minute. A save by address fetches that address once.
- Chat page → `/api/chat/compact` (sums up the older messages of a long chat) and `/api/chat/trip-ways` (travel times a
  map service only lends, asked for the journeys of a saved trip board as they come into sight: 12 a minute, 40 a day). Both, and the chat's own
  requests for a title, follow-ups and memory, count against a limit of their own (`chat-helper`), so one question counts
  as one request.
- Shopify's catalog → `/ucp-agent.json` on Pages: a small public file that says which requests the product finder makes.
  It is served as a plain file, outside the Pages middleware.
- Browsers → Pages `/pdfjs/<version>/…`: fonts and tables the PDF reader fetches while it draws, checked and served by the
  middleware like the voice and Python runtimes. The workers that read a file get a policy of their own without network.
- `live-worker` → EventRoom DO + R2 for live segments; → MonitorRoom DO for the baby monitor;
  → Supabase RPCs (`live_me`, `monitor_my_role`) with the caller's JWT.
- Supabase Auth "Send Email Hook" → `email-worker` `/auth-hook`.
- Supabase Auth "Customize Access Token" hook (`public.live_access_token_hook`, once
  `server/sql/live_security_v2.sql` is applied and the hook switched on) → `pg_net` →
  `email-worker` `/security` (HMAC with the Vault secret `SECURITY_HOOK_SECRET`) for new-sign-in
  alerts. The hook never blocks a sign-in.
- Browsers → Pages `/csp-report` → Analytics Engine `csp_reports`; rooms → Analytics Engine
  `stream_usage`; the backend's Admin → Costs and the daily `stream-cost-watch` job read both with
  the read-only analytics token (never the other way round).

---

## 8. Deploy topology

Production branch **`Dreamstrream-v1`** (note the triple-r — it is the real branch name).
- **Frontend** → Cloudflare Pages builds from `Dreamstrream-v1` (`vite build`).
  `vercel.json` SPA rewrite present (legacy/alt host).
- **Backend** → `deploy-api-proxy.yml` builds `Dockerfile.cloudflare` and deploys it with the
  `dreamstream-api` Worker. (Railway's auto-deploy from `Dreamstrream-v1` is dormant — trial
  expired; see §3a.)
- **4 Workers** → GitHub Actions in **root** `.github/workflows/deploy-*.yml`, triggered on
  push to `Dreamstrream-v1` (path-filtered) + `workflow_dispatch`; secrets
  `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`.
- **CI** (`ci.yml`): PR typecheck + build + tests (fake Supabase env), plus `server-boot`
  (`server-boot.yml`: the bundled backend boots on the image's Node; the API deploy waits for it).
- **Scheduled (GitHub cron, not Railway):** root mirrors `refresh-model-catalog` (hourly :30)
  + `probe-nvidia-availability` (daily 06:15).

> ⚠️ **CI gotcha:** GitHub only scans **root** `.github/workflows/`. The extra scheduled
> jobs defined under `dreamstreamcomicstudio/.github/workflows/` (daily-pricing,
> daily-billing, verification, auto-fix, post-merge-verify) **do not run** unless mirrored
> to root. Today only `refresh-model-catalog` + `probe-nvidia-availability` are mirrored.

---

## 9. Dormant / off-by-default (verify before assuming it runs)

- **Ventures/Autopilot** — admin-only (`VENTURES_ENABLED=false` in `wrangler.jsonc`; admins
  still get in) and no tick loop (`VENTURES_PILOT_INLINE=false`). Its build stage was retired
  with Code Studio (ADR 0005): a tick only pauses a venture. `server/src/ventures/`, 8 SQL files,
  all venture tables empty. See `docs/ventures/README.md`.
- **Email worker, Turnstile, every data-connector key, Nango, MCP outbound** — dormant
  until their env is set. Check `api-proxy/wrangler.jsonc` vars + the D1 `backend_env` rows to
  see what's actually configured.
- **SearXNG** — optional; the backend works without it (`SEARXNG_URL` unset).
- **Railway** — dormant fallback host (§3a); not serving traffic.
- `atlasd` / `akhieleshpersonalwebsite` Cloudflare workers — **not in this repo.**

---

## 10. What does NOT exist (counter the aspirational docs)

The `docs/ventures/**` specs describe a rich Workers + Workflows + KV + D1 +
Hyperdrive + Queues platform. **None of that is live** (the move off Railway happened, but
as a straight container lift, not that redesign). As of 2026-10-29 DreamStream uses: **4
Workers, 1 Container (`Backend`), the historical live-stream R2 bucket, 5 Durable Object classes (`EventRoom`,
`MonitorRoom`, `UserLine`, `CallRoom`, `Backend`), Analytics Engine datasets (`stream_usage`, and
`csp_reports` once bound), 1 DreamStream-owned D1 (`dreamstream-backend-env`, secrets only),
Supabase Postgres** (plus the shared agent-log D1 tables above). There is **no KV, no Hyperdrive, no Queues, no Workflows,
no Supabase Edge Functions.** Treat the autopilot specs as target design only.

---

## 11. Change log

| Date | Change |
|---|---|
| 2026-06-16 | Initial authoritative map created from live-infra audit. App-Sleeping enabled on Comic2 + SearXNG. |
| 2026-10-02 | AI-agent gate: Pages middleware (`functions/_middleware.ts`, `public/_routes.json`) + `dreamstream-api` handles `/api/agent-gate*` and 403s AI agents at the edge; D1 binding `AGENT_DB` (shared agent log). `robots.txt` (Content-Signal: search=yes, ai-train=no, ai-input=no) + `llms.txt`. |
| 2026-10-19 | **Backend moved Railway → Cloudflare Containers** (`Backend` class in `dreamstream-api`, `Dockerfile.cloudflare`, D1 `dreamstream-backend-env` for secrets, `BACKEND_TARGET` switch; Railway kept dormant). Live worker gained `MonitorRoom` (baby monitor) + Supabase member checks. |
| 2026-10-20 | Baby monitor v2: on-device AI sound model served from Pages (`/models/*`, excluded from Pages Functions), MonitorRoom sound events / video-call commands / per-category push kinds. No new paid resources. |
| 2026-10-21 | Baby monitor guests + tracker: MonitorRoom SQLite gains `mon_shares` / `mon_guests` (share link + PBKDF2 passcode, hashed guest passes) and `mon_track` (baby tracker, 3-year retention); new public route `POST /api/monitor/:nid/guest` (rate-limited, lockouts inside the room). No new paid resources. |
| 2026-10-21 | Baby monitor v3: MonitorRoom moved its log from KV-style storage to its SQLite (`monitorStore.ts`: events, minutes, incidents, sleep; one-time migration of the old log), DO alarm drives incident escalation + retention purge, new `/api/monitor/:nid/export` route, `public/keep-awake.mp4` (2 KB) for the screen-on fallback. No new paid resources (DO SQLite storage is within the plan's included storage). |
| 2026-10-22 | **Stream Studio host** `stream.dreamstreamstudio.ai` prepared (§2a): middleware serves it, Worker routes `stream.dreamstreamstudio.ai/api/*` + `/live-api/*`, CORS/`ALLOWED_ORIGINS`, `POST /api/auth/handoff`; apex `/live*` 301 behind `STREAM_HOST_ON` (off until the domain is attached). No new paid resources. |
| 2026-10-22 | **Code Studio retired** (ADR 0005): `dreamstream-studio` Worker (Container `Sandbox`, `standard-3`, `*.dreamstreamstudio.ai/*`) removed from the repo with its deploy workflow and `STUDIO_WORKER_URL`; owner deletes the deployed Worker + route + `STUDIO_HMAC_SECRET`. Ventures set admin-only with no tick loop (`VENTURES_ENABLED`/`VENTURES_PILOT_INLINE` = `false`). Workers Paid stays (backend container). |
| 2026-10-29 | **Stream host flip blocker resolved** (§2a, ADR 0006 WS-5): apex page `/stream-alerts-bridge` (own enforced CSP, framable by the stream host only; its script excluded from Pages Functions in `_routes.json`), Stream Studio CSP `frame-src` gains that one URL, rooms drop the replaced `/live` subscription (`sub.was`, same account only). No new paid resources. |
| 2026-10-29 | **ADR 0006 Phase 0 inventory** (WS-8): Pages security headers + `functions/csp-report.ts` and the optional `CSP_REPORTS` Analytics Engine binding; the live Worker's Phase 0 secrets and rate-limit bindings; the email Worker's `/security` route and the Supabase access-token hook → `pg_net` flow; the live Worker's signal counts in `stream_usage`; DO class list corrected (5, not 3). Operations: `live-security-runbook.md`; owner steps: `phase0-owner-checklist.md`. No new paid resources. |
| 2026-11-12 | **Settings › Contact goes through the backend** (CONTACT-1, with the S2b release): `POST /api/contact` (signed in, 5/hour and 20/day per user), `GET /api/admin/contact-messages`, `POST /api/admin/contact-messages/:id/handled` (admin); new service-role-only table `public.contact_messages` (`server/sql/contact_messages.sql`, apply before the server deploy). No env var, no new Worker, no timer. |
| 2026-11-12 | **Voice engine self-hosted on Pages**: the private voice model's ONNX runtime is built into `dist/ort/<onnxruntime-web version>/` (4 files, 36.6 MB; the largest 23.6 MB, under the 25 MiB file limit) and served through the Pages middleware (`functions/_middleware.ts`), which now runs for `/ort/*` as well as page loads; `cdn.jsdelivr.net` is no longer contacted for it. The bytes are pinned by SHA-256 in `services/dictation/ortRuntime.ts`; `public/_headers` holds no `/ort` rule on purpose. The model weights still come from Hugging Face, now at a fixed commit per size. No new paid resources (Pages static assets; bandwidth is not metered). |
| 2026-11-13 | **Python runtime self-hosted on Pages** (owner's rule: no unpinned third-party script in our origin). The chat playground's Pyodide no longer comes from `cdn.jsdelivr.net`: `vite.config.ts` `pyodideRuntime()` copies the five pinned files from `node_modules/pyodide` (now an exact version, 314.0.0, shared with the backend) to `dist/pyodide/314.0.0/` and fails the build on a version or hash mismatch; the Pages middleware serves that folder with the voice engine's own code (`servePyodideRuntime` → `serveCheckedRuntimeFile`); the runner is a same-origin module worker (`services/pyRunner.worker.ts`). The browser moves from Pyodide 0.26.4 (Python 3.12) to 314.0.0 (Python 3.14). Pages serves 13.5 MB more static files. No new paid resources. |
| 2026-11-18 | **Main front page → Comic Studio** (`docs/infrastructure/main-front-page.md`): while `MAIN_FRONT_PAGE_TO_COMICS` (`services/productHost.ts`) is on, the Pages middleware answers the apex's bare `/` (no query but tracking keys, no `ds_member` hint cookie) with a no-store `302` to `https://comics.dreamstreamstudio.ai/`; every other page, query and host is served as before, and `?home=1` always serves. The main app keeps the non-secret `ds_member` hint in step with its session. No new paid resources. |
| 2026-12-11 | **Scheduled releases (PUB-5), SQL written, not applied:** `server/sql/comic_release_schedule.sql` adds `comic_publications.release_at` and patches the public payload, track, Discover and account-Library SQL in place; apply after `comic_publications.sql`, `comic_discovery.sql`, `studio_original_collection.sql` and `comic_reader_library.sql` (§4). No env var, no Worker, no timer: the release happens at read time. |
| 2026-12-18 | **Scheduled releases (PUB-5) applied:** `comic_release_schedule` migration on the Comic project, at the owner's request. The file now also matches the live form of `comic_discover_list` (its slug list re-checks the rating, and unrated comics are listed); a first try against the older anchors aborted and rolled back with nothing changed. The server's column probe turns scheduling on within five minutes. |
| 2026-12-30 | **Block this creator (IOS-4), SQL written, not applied:** `server/sql/comic_creator_blocks.sql` adds the closed table `public.comic_creator_blocks`, three functions the iOS app asks through PostgREST (`comic_block_creator`, `comic_unblock_creator`, `comic_blocked_creators`) and a trigger that keeps no like notification between two people of whom one has blocked the other. Apply order in §4; the checks to run afterwards are at the end of the file. No env var, no Worker, no backend route, no timer. |
| 2026-12-30 | **Three waiting steps applied, at the owner's request** (migrations on the Comic project): `comic_private_audio` (the private bucket takes `audio/wav`, so a Table read's recordings can be saved), `comic_creator_blocks` (the line above), and `account_deletion` (Delete my account, with its 30-day grace). Before the last one, a rehearsal on a local copy of production's structure showed that the purge missed older tables whose keys have no `ON DELETE` there; the file names them now, and its last comment has the query that lists them. No env var, no Worker, no timer. Still waiting: `apple_login.sql`, `house_comics.sql`. |
| 2026-12-31 | **Files from the web open in the app:** `POST /api/files/open` on the backend passes one file through to the reader (§7). Signed in only, with its own limits (20 a minute, 150 an hour and 300 a day by person, three at once). No env var, no Worker, no table, no timer; it uses the container's own egress only while a file is on its way. |
| 2026-12-31 | **Trip planner, widgets, readers and library, prepared for release:** new backend routes `/api/library`, `/api/chat/compact` and `/api/chat/trip-ways` beside `/api/files/open`; `/api/recipes` now asks for access to Chat Studio, as the chat does; a limit of its own for what the chat asks by itself (§7). Python runs in a process of its own inside the backend container, with its package files in the image (§3). Provider counts are read back once when the server starts, so month limits hold over a restart. Pages serves `/pdfjs/<version>/` and `/ucp-agent.json`. The `dreamstream-data-egress` Worker relays two sources, Yahoo Finance and Treasury FiscalData (§5). **SQL written, not applied:** `server/sql/chat_library_files.sql` (private bucket `chat-library`, four closed tables; §4). New optional env vars, all with a default or unset: `ENV_MATRIX.md`. No new paid service, no new Worker, no timer. |
