# Cloud Cost Optimization — Runbook & Playbook

**Status:** Authoritative cost runbook. **Last verified:** 2026-10-19 (backend moved to Cloudflare Containers).
**Companion:** `INFRA_MAP.md` (what exists) · `ENV_MATRIX.md` (env vars).
**Maintain this:** update the per-service cost model whenever a service, plan tier, or
paid provider changes.

> **The one-sentence diagnosis from the 2026-06 audit:** *100% of the historically large
> bills were **Railway compute** — always-on backends holding memory 24/7 without
> App-Sleeping, multiplied across the Feb–May era when AtlasD ×3, applypilot, and 3 web
> apps all ran at once. Supabase is on the **free** plan ($0) and Cloudflare is within
> free tier. Fix Railway and the problem is structurally solved.*
>
> **2026-10-19:** structurally solved — the backend left Railway (trial expired 2026-10-16)
> and now runs as a Cloudflare Container that is billed only while awake, inside the
> Workers Paid plan the account already pays for. See §2.

---

## 1. Per-service cost model (single-user scale)

| Service | What you pay for | Est. monthly | Lever |
|---|---|---|---|
| **Backend container** (`Backend`, `basic` 1/4 vCPU · 1 GiB · 4 GB) | Memory + disk per awake second, CPU per *active* second | **~$0–1** at a few hours/day awake; **~$7 worst case** if kept awake 24/7 | One named instance with a 15-minute idle window and bounded extensions for approved renders |
| **Cloudflare Workers Paid** | Flat plan fee (required by the backend container) | **$5** | Includes 25 GiB-h memory, 375 vCPU-min, 200 GB-h disk of Containers per month |
| **Railway** | Nothing — trial expired, deployments removed | **$0** | Dormant fallback; don't upgrade the plan unless returning (`INFRA_MAP.md` §3a) |
| **Railway dead projects** | Idle volumes only (~1.4 GB total) | **~$0** while the account is on an expired trial | Delete dead services/volumes (§4) |
| **Cloudflare Pages** | — | **$0** | Free |
| **Cloudflare Workers** | Requests (10M/mo included on Paid) | **$0** beyond the plan | — |
| **Cloudflare R2 (dreamstream-live)** | Storage + ops (10 GB free) | **~$0** | Janitor purges segments @24h, recordings @7d |
| **Durable Objects — Stream Studio rooms** (`MonitorRoom`, `EventRoom`, `UserLine`, `CallRoom`) | Requests (incoming WebSocket messages 20:1, alarms), **rows written** (every KV put/delete and every `setAlarm`), duration only while busy (hibernation-eligible rooms aren't billed) | **$0** inside 1M requests · 50M rows · 400k GB-s a month (**account-wide**, shared with every Worker). At list price a monitored nursery is ≈ $0.32/month today, 93% of it `MonitorRoom` rows (≈ $0.044 after ADR 0006 Phase 0) | ADR 0006 Phase 0 write diet; never a timer or held-open fetch in a DO; Admin → Costs → Stream Studio per-nursery-day KPIs |
| **Baby monitor server relay** (picture through our server) | DO requests (each camera frame = 1/20 request) + room duration while frames flow — no bandwidth charge | **≈ $0.0055 per all-night relay viewer-night** (≈ $0.16/month), $0 inside the free tiers | Direct / Home Wi-Fi first; hidden viewers → sound only; counted per nursery (`usageMeter.ts`) |
| **Cloudflare Realtime TURN** (switched on 2026-10-22) | Edge → client egress bytes only | **$0** inside the first 1,000 GB a month (account-wide), then $0.05/GB. One all-night TURN viewer ≈ $4.66/month at list price | Per-socket, short-TTL credentials (P2 guardrails); TURN for the side that receives less; **alert at $10/month** (daily `stream-cost-watch` + Cloudflare budget alert) |
| **Stream Studio metering** | Workers Analytics Engine points (≤ 1 per room per hour, plus the security / watch-readiness signal counts: ≤ 1 per minute per isolate per signal) | **$0** (10M points/month included; not billed yet) | Optional binding `STREAM_USAGE`; fails open; signals coalesce in memory, so a flood is a point a minute, not a point a request |
| **Durable Object storage** | GB-month stored by every DO on the account | **$0** inside 5 GB, then $0.20/GB-month | Rooms keep 90 days of events and packed minute blocks only; Admin → Costs → Stream Studio shows the level and its headroom (ADR 0006 WS-8) |
| **CSP report counts** | Analytics Engine points from the Pages function (one per browser report) | **$0** (same 10M included) | Optional Pages binding `CSP_REPORTS`; reports are counts by origin only |
| **Supabase** | Free plan | **$0** | Stay under 500 MB DB / 1 GB storage / 2 active projects |
| **Chat sync** (Supabase `chat_sync`, `services/chatSync.ts`; CHAT-0) | Database egress per Chat Studio mount and per upload | **$0** inside the free plan | A Chat Studio mount reads a `chat_sync` manifest (key, `updated_at`, about 100 B a row). That is one request unless the server caps it; past the cap it pages by key cursor at whatever max-rows the project sets. Bodies are fetched only for changed keys. A per-device sync base decides which side changed. At most one upload per chat is in flight, and saves made meanwhile go up once, newest only (a 10-event itinerary in a 2 MB chat now uploads about 2-4 times, not 20). An upload lands only on the copy this device last saw; when another device wrote meanwhile, that one chat is read and joined first (`services/chatMerge.ts`). Coming back to an open chat, or choosing one in the list, asks for that chat's `updated_at` once (about 100 B), never on a timer. A delete is one request; only when another device wrote in the chat meanwhile is that one chat read first, so Undo has it whole. The mount was 6.3 MB for the heaviest account and is about 10 KB when nothing changed |
| **LLM / AI providers** | Per-token; platform-funded capped at **$5/user/mo** | **variable, capped** | Platform allowance + per-provider budgets (well-architected) |
| **CoinGecko Basic** | Only if `COINGECKO_API_PLAN` = paid | **$35** if enabled | Keep on free/demo unless commercial crypto display is needed |
| **Magic MCP (21st.dev)** | Dev tool subscription | n/a (dev only) | — |

**Net (since 2026-10-19):** **$5 Workers Paid + ~$0–1 container usage + $0 Supabase + $0
Railway** ≈ **$5–6/mo**, with a hard worst case around $12/mo even if something kept the
backend awake all month. Stream Studio (rooms, relay, TURN, R2) adds **$0** while the account
stays inside the free allowances — see Admin → Costs → Stream Studio for the marginal $ next to
the list-price value, the headroom left in each allowance and the month-end projection
(design: `docs/features/stream-studio-costs.md`, ADR 0007).

---

## 2. The backend — now a Cloudflare Container

### 2.0 How it bills (Workers Paid, verified pricing 2026-10)
- **Memory** $0.0000025 per GiB-second (= $0.009 per GiB-hour) and **disk** $0.00000007 per
  GB-second while the container is **running**; **CPU** $0.00002 per vCPU-second, only while
  actually busy. Monthly included: 25 GiB-h memory, 375 vCPU-min, 200 GB-h disk.
- `basic` = 1 GiB / 4 GB, so the first ~25 awake hours a month are free, then ≈ $0.01 per
  awake hour. **Billing stops when it sleeps** (`sleepAfter: '15m'` in
  `api-proxy/src/backend.ts`).
- Levers: keep `sleepAfter` short; keep `max_instances` at 2 (the proxy only ever uses one);
  don't add anything that pings `/api/*` on a schedule (an uptime monitor every 10 min would
  keep it awake 24/7 ≈ $7/mo). `basic` → `standard-1` (4 GiB) only if Pyodide-heavy work hits
  the 1 GiB ceiling (watch for exit code 137 in Workers → dreamstream-api → logs).
- **The browser too:** one open tab that calls `/api/*` on a timer keeps the container awake as
  surely as an uptime monitor. Until 2026-11 (fx-sleep) a visible Comic Studio tab read
  `GET /api/comic/projects/:id/revision` every 45-60 s and re-signed private art about every
  4.5 min, so a tab left open on a desk kept it awake all day. Now an open comic reads on load and
  once when the person comes back (focus, visibility, back online); work running on the server
  reaches a tab without a stream of its own by one attach stream that the server closes when the
  work settles (`docs/features/live-agent.md` §11); private art renews on the person's return or
  input, never on a clock, and a renewal that keeps failing is asked at most three times per return
  (none while offline). An early renewal asks only once the server would sign a new link (below its
  reuse point, `signedLinkReuseMs`), so it never costs a request for the same link.
  A resync that fails stops instead of retrying in a loop. `tests/config/sleepabilityGuard.test.ts`
  fails on a new timer chain under `components/` or `services/` that reaches `/api` (a timer that
  re-arms itself, or a React effect whose timer's own answer runs it again); its allowlist is
  empty since dr-resume (2026-12): the outage status reads on a return and on Check now, a "Wait
  and retry" starts on the next request for the comic, the admin and ventures consoles read on a
  return and on Refresh, and telemetry flushes only what a capture queued. Chat's live
  monitors and dashboards, Settings → Tools and the platform balances read on Refresh or a return
  instead (§2.0a), so they hold no pin.
- **Verify:** Cloudflare dashboard → Workers & Pages → Containers → `dreamstream-api-backend`
  → instances should read 0 running when nobody is using the app.

### Comic generation capacity

The named container admits work round-robin across signed-in accounts before opening a billing reservation or decoding render references. Defaults allow 12 platform text calls and six platform image calls at once. Personal credentials can use up to 16 text and eight image slots in total. Each account can use up to six text calls and three images across its projects. The shared Sharp decoder runs at most three pipelines. The authenticated rate limits also use account IDs, so creators sharing a network retain their own limits.

An approved Studio image can wait up to 30 minutes for admission. A text step can wait 12 minutes, subject to the Director's 14-minute overall planning deadline. A synchronous image API request waits up to 45 seconds and returns a retryable 429 when full. The server admits up to 384 waiting steps per queue, 16 per account, with a 48 MiB pending-payload limit. Large uploads share a 48 MiB body budget before parsing at the standard 10 MiB upload limit. Local tests simulate provider latency. Actual throughput depends on the provider's capacity and each document's page count.

An open response stream keeps the container awake. When the last browser disconnects, an already-running Studio job can extend the ordinary 15-minute sleep window up to three times. Idle containers still sleep at the first check. A restart or a job that outlasts the one-hour unattended window uses the Studio's existing interrupted-render recovery.

Standalone image metadata checks run concurrently against the enabled personal Gemini and OpenRouter credentials. Each check has a 1.8-second limit, with short-lived results scoped to the exact account, credential and model. The private save records the chosen provider. An ambiguous generation or save outcome blocks replay of the same action while its idempotency record is retained. Action records are held in the serving process for up to 15 minutes with the default configuration and an overall cap of 1,000 actions.

### 2.0a Everything else that could wake it (fx-ops, 2026-11)

Besides the Studio (§2.0), four things used to call `/api` on a clock. None does now:

- **Chat live monitors** (`/loop`, `LiveMonitorCard`) re-ran their tool every 30 s to 1 h while visible, and every
  monitor in an old chat resumed when shown. **Dashboards** refetched every tile every 5 min. **Settings → Tools**
  read `/api/usage/providers` every 30 s for admins, and **platform balances** re-read 12 s after a refreshing answer.
  Now each reads on Refresh, and on its first view, window focus or the tab becoming visible once its data is older
  than its cadence, only while it is on screen (`useRefreshWhenStale`, components/ds); balances offer **Check again**.
  The account's **provider activity** (Settings → API keys) also re-read 12 s after a refreshing answer; it now reads
  once when the panel opens and once per Refresh or **Check again** tap (`components/usage/ProviderActivity.tsx`).
- **Lifecycle email** ran a claim RPC every 60 s while the container was awake. It now drains on boot, the newsletter
  routes and real requests (at most once a minute; `services/lifecycleEmail.ts`). The optional database wake
  (`pg_cron` + `pg_net`, `wake_url`) GETs `/api/health` every 5 min only while a job is due; with
  `server/sql/email_lifecycle_wake.sql` applied it holds after three wakes that left the queue unchanged, so a queue
  that cannot drain (a claim error, a dormant mailer, which leaves fresh jobs for a configured runner) no longer keeps
  the container awake
  (docs/email/SETUP.md "Sleeping containers"). **Apply that file** where the wake is configured.

### 2.0b Railway (dormant)
The Railway trial expired on 2026-10-16 and the Comic2 deployment was removed; nothing bills.
§2.1–2.4 below are kept as the playbook **if you ever return to Railway**.

### 2.1 App-Sleeping (the #1 control) ✅ done 2026-06-16
Scales the service to **zero** memory when idle; wakes on the next request (cold-start
latency on first hit). **Already enabled** on `Comic2` and `SearXNG`.

- **Verify (MCP):** `service_metrics` for the service — if memory has a non-zero floor that
  never drops to 0 during idle hours, sleeping isn't taking effect (or it's getting pinged).
- **Set (MCP):** `update_service sleep_application=true`
  (project `hospitable-enthusiasm` / env `production` / service `Comic2`).
- **Set (dashboard):** Service → Settings → Serverless → enable.
- ⚠️ Not a `railway.json` field — it's a service setting that persists across deploys.

### 2.2 No Redis on the always-on backend
`REDIS_URL` must stay **unset** on Comic2. A live Redis connection adds an always-on charge
**and** emits constant traffic that blocks App-Sleeping from ever engaging. Redis is only
for the separate `ventures:worker` / `connectors:worker` processes, which are **not run by
default** — keep it that way.

### 2.3 Memory baseline
- Keep `NODE_OPTIONS=--max-old-space-size=512` (Dockerfile).
- **Never** re-add eager Pyodide package preloading — WASM memory never shrinks and would
  pin ~500 MB permanently. Packages load when a script imports them (`services/python/worker.ts`).
- Keep background timers `.unref()`'d and idle-silent.

### 2.4 Verify the plan tier
Hobby ($5/mo, includes $5 usage) vs Pro ($20/seat/mo). At single-user scale, **Hobby is
correct.** Check Railway → Account → Usage/Billing. This can't be read via the MCP; do it
in the dashboard. **This fixed fee is probably your largest remaining Railway cost.**

---

## 3. Cloudflare — watch the Container, the rest is free

- **The backend container** (`Backend` in `dreamstream-api`, `basic`, one instance) is the only
  Container left. It bills only while awake; keep it sleepable (§1, `CLAUDE.md`).
- ✅ **Code Studio's sandbox Containers are gone** (2026-10-22, ADR 0005). `studio-worker`
  (`standard-3` = 2 vCPU / 8 GiB, capped at 3 instances) was the biggest Cloudflare cost
  landmine; it was removed from the repo with its deploy workflow. Owner step: delete the
  deployed `dreamstream-studio` Worker and its `*.dreamstreamstudio.ai/*` route if they still
  exist. **Keep Workers Paid** — the backend container needs it.
- **R2** (`dreamstream-live`): confirm the DO alarm janitor is actually purging (segments
  @24h, recordings @7d) so storage stays near zero. 10 GB free.
- **Workers/DO**: covered by Workers Paid at single-user scale.

---

## 4. Dead-resource cleanup (Railway)

These are stopped (so **$0 compute**) but keep ~1.4 GB of volumes and clutter the account.
Per the owner's decision (keep **Comic2** + **AtlasD**), the rest can be removed once
confirmed. **Destructive — preview each before deleting.**

| Candidate | Action | Reversible? |
|---|---|---|
| `autojobapply` (Postgres 0.81 GB + applypilot) | Delete project if autojob is abandoned | No (data loss) |
| `mineral-atlas`, `oil-intelligence-platform`, `sourcevault-data-brain-ui` | Delete projects | No |
| `joyful-flow` Redis-PcL_, Redis-f8qS, AtlasD-beta | Delete duplicates; keep one AtlasD (+ at most one Redis if AtlasD needs it) | No |
| `observant-bravery` AtlasD | Delete (duplicate of joyful-flow AtlasD) | No |

> The owner asked to **preserve** rather than delete by default, so these are left asleep.
> They cost ~$0.20/mo total. Delete only on explicit confirmation.

---

## 5. AI / provider spend (variable cost — already well-guarded)

The codebase is genuinely well-architected here; **do not weaken these guardrails**:
- **Platform allowance** `$5/user/mo` caps platform-funded providers; BYOK is free to you.
- **Per-provider budgets** keep every connector under its free tier.
- To use the cheapest LLM routing, set `AI_PROVIDER=openrouter` and fund
  `DREAMSTREAMSTUDIO_ALL`; OpenRouter reports per-call USD so spend is observable at
  `GET /api/usage/providers`.
- Keep `COINGECKO_API_PLAN` on the free/demo tier unless you truly need commercial crypto
  display ($35/mo Basic).
- **Handmade Books' Read** (SpendKind `read`, operation `comic.handmade.read`): about $0.11 provider / $0.14 charged
  for a cover and 7 dense pages; every call is reserved with a per-model image-token hint (`imageTokensFor`) and
  settles to the provider's actuals; a book is never read twice for the same photos, corners and model (the page key).
  The transcript's text check on Confirm is platform-paid (about $0.0002 per window of four pages). See
  `docs/features/handmade-books.md` § Read and `docs/features/cost-optimization.md`.
- **Handmade Books' drawing** (always behind an Approve): page 1 first is one page (≈ $0.054 provider / ≈ $0.07
  charged on the default 2K model), the rest after a second Approve (14 pages ≈ $0.75 / ≈ $0.97); character cards only
  for people who appear only in the words (≈ $0.07 each charged); the cover is never drawn. Each checked page's vision
  call carries the cover as one more image (≈ $0.0005, `HANDMADE_QC_EXTRA_USD`), in every quote of a checked image and
  in the page re-check's quote, only when the book's check really reads a cover (`handmadeCheckReadsCover`). The paper
  composite, the paper-free sibling and the style meter are $0 (sharp, one at a time per container). A drifted page offers a priced redraw and is
  never redrawn automatically. The dev-only eval (`server/scripts/handmadeEval.ts --spend`) spends on the developer's
  own key and never runs in CI. One paper-free sibling per drawn version is stored in the img lane (about the size of
  the page), as one lean object: no 480/1080 display sizes (it is only ever read whole), saved alongside the page. The
  paper's pixel passes yield to the event loop in row bands, so drawing a book never stalls other requests.
- **Your drawings' style read** (STY-2; SpendKind `style_read`, operation `comic.style.read`): one vision call over up to
  8 of a comic's own drawings (each fitted to a 1536 px long edge, temperature 0, a capped output), priced by
  `estimateStyleRead` (`shared/comic/priceBook.ts`): about $0.008 provider / $0.010 charged for one drawing, $0.011 /
  $0.014 for four, $0.015 / $0.019 for eight. It is reserved with the per-model image-token hint (`imageTokensFor`) and
  settles to the provider's actuals. It is exactly one call (no repair round: a second would resend every image, about
  the price again), so it never costs more than its quote. The same set of drawings, or some of it (a style picked, a
  drawing left out), is never read again (the profile's `readKey` and `readPaths`); a provider failure is not charged;
  an answer with nothing usable in words costs its one call and the notice says so; every correction after it is a
  free op. A new comic's read is a row of the one Approve; on
  an existing comic it is a direct ask that states its cost (the balance check still applies). The free measure that
  comes before it is $0 (sharp). No new service, store or timer. See `docs/features/style-from-drawings.md` § 15 and § 21.
- **Same hand on every page** (STY-3; no new SpendKind): after each page save the page is measured against the
  drawings ($0, sharp, the shared slot). The page check that already runs on a comic the drawings lead carries the
  best drawing as one more image (768 px), the QC style item: NB-4's `HANDMADE_QC_EXTRA_USD` (≈ $0.0005 a checked
  page, `plan.ts styleQcExtraUsd`), in every quote of a checked image (a page's **Check again** included) and in the
  server's bill, only when the check really reads a drawing; its answer (sameHand, up to three drift notes, borrowed)
  adds a few dozen output tokens. Every other comic's request and quote are byte for byte unchanged. The read (above) also returns the characters in
  the drawings: up to about 200 more output tokens in its one call (inside its cap; its quote is unchanged and it
  settles to actuals). Page 1 is drawn first; a measured miss in Exactly pauses the rest (`COMIC_STYLE_PAUSE`, default
  `all`), which spends nothing and saves the pages it holds back (their hold is released). **Redraw closer** (on the
  Style check card or a drifting page in Exactly) is one page render at its own quote, a direct ask that states its
  cost; it is never automatic. Keep going draws the rest under the approval already given, at the card's price; once
  the plan of work it belonged to ended (End plan) it starts nothing.
  Using a figure exactly as drawn is free (a sharp crop) and skips that character's sheet. The dev-only eval
  (`server/scripts/styleEval.ts --spend`) spends on the owner's own key and never runs in CI. No new service, store or
  timer. See `docs/features/style-from-drawings.md` § 25-32.
- **Drawn to the layout** (LAY-2; no new SpendKind; behind `COMIC_COMPOSED_PAGES`, admins at release): a composed page
  drawn into its cells sends one more reference image, the grey cells guide (drawn by sharp, never stored), quoted on
  the plan's existing "extra references" line at the model's own per-reference price (`plan.ts` `quoteRenderPages`
  `q.cells`, the same rule on the client and the server) inside the one Approve. Measuring the drawing against its cells
  is $0 (sharp, numbers only, the shared slot); a drawing that didn't follow is shown as drawn and never retried, so it
  spends nothing more. Keep it as drawn, the face-safe reframes, a re-crop into another layout and **Make panels
  editable** (`panelize_page`, for everyone) are free; Redraw to the layout is a priced one-page direct ask. The
  dev-only eval (`server/scripts/layoutEval.ts --spend`) spends on the owner's own key, refuses in CI and has not been
  run. No new service, store or timer. See `docs/features/page-compositions.md` § 11.

---

## 6. Storage hygiene

- **Supabase free tier ceilings:** 500 MB DB, 1 GB storage, 2 active projects. You have 1
  active + 9 paused — fine. Watch `comic-assets` storage and the big tables
  (`token_ledger_entries`, `artifacts`, `connector_items`) as usage grows; add retention/
  rollup pruning before you approach 500 MB to avoid being forced onto Pro ($25/mo).
- **R2:** janitor must keep live segments bounded (§3).
- **R2 artwork archive** (`dreamstream-comic-artwork-backup`): copies of deleted source artwork are deleted 30 days
  after the scan that first misses them (a copy made before a safety hold counts as deleted); quarantine and Image
  Studio pictures are never copied. Superseded versions of objects that still exist stay
  (docs/production/comic-artwork-backups.md "Retention"). Its size should track the two source buckets, not grow
  without bound.
- Periodically prune orphaned `image_assets` / `comic-assets` objects with no parent row.

---

## 7. Monthly cost-control checklist

**Start with the admin Cost centre** (DreamStream → Account → Admin → Costs; API
`GET /api/admin/costs?days=7|30|90`, `server/src/services/costCentre.ts`): every figure
is labelled **measured** (AI spend from `generation_cost_events` — settled, platform-paid
only; users' own-key calls shown apart; email and connector counts × list price),
**estimated** (the retired Code Studio sandbox, history from `studio_runs` awake time ×
standard-3 prices, 25% CPU assumed; backend container ~$0.50) or **fixed** (Workers Paid $5, spread per day).
Revenue counts only paid tiers with a Stripe subscription (admin-comped accounts are
shown as "comped", not MRR). Per-Worker requests/CPU and R2 size appear once
`CF_ANALYTICS_API_TOKEN` (Account › Account Analytics › Read) and `CLOUDFLARE_ACCOUNT_ID`
are set on the `dreamstream-api` Worker or in D1 `backend_env`.

Then run this once a month (or when a bill looks off):

- [ ] Cloudflare: backend container (`dreamstream-api-backend`) shows 0 running instances
      when idle; Containers usage in Billing stays near the included amounts.
- [ ] Backend: `REDIS_URL` **unset** (no D1 row / var for it); nothing pings `/api/*` on a timer
      (`tests/config/sleepabilityGuard.test.ts` green, and its allowlist no longer than last month).
- [ ] Railway: still dormant (no surprise plan upgrade); no services in `RUNNING` state.
- [ ] Cloudflare: no `dreamstream-studio` Worker left (Code Studio retired; delete it if it reappears).
- [ ] Cloudflare: R2 `dreamstream-live` size near zero (janitor working).
- [ ] Cloudflare: R2 `dreamstream-comic-artwork-backup` `control/status.json` reads `state: "ok"` (`failed` = one object failed three scans running) and the archive size tracks the source buckets.
- [ ] Supabase: `public.email_lifecycle_wake.held_since` is null where the email wake is configured (set = the wake gave up on a queue the API could not drain).
- [ ] Admin → Costs → **Stream Studio**: no alerts; every headroom meter projects < 80% of its
      allowance (they are account-wide, DO storage included); *Baby monitor health* shows the
      **7-day medians** within the ADR 0006 budgets — DO invocations ≤ 2,600 (Cloudflare counts
      each incoming WebSocket message once; that is ≈ 1,000 billed requests), rows written ≤ 1,800,
      DO GB-s ≤ 40 per active nursery-day (hibernation working) — with all 7 days counted;
      our-server share of monitor minutes ≤ 10% (shown once viewers report their paths, Phase B);
      Glance bumps ≤ 60 a night once the rooms count them.
- [ ] Admin → Costs → **Security**: no alerts (CSP clean on Stream Studio, no unexplained “Not
      you?” uses, no refusal floods). What each one means and what to do:
      [`live-security-runbook.md`](./live-security-runbook.md) §6.
      The GitHub issue labelled `stream-cost-watch` is closed (the daily job opens it when an alert
      starts and closes it only when every dataset answered and nothing fires) and its last run is
      green. A red run or an open issue saying **"Couldn't measure"** means a Cloudflare dataset
      didn't answer (token revoked or out of scope, wrong account id, renamed field): the alerts it
      feeds kept their last state — fix the read, don't assume all clear.
- [ ] Cloudflare: an account budget alert (Billing → budget alerts) is set at **$10** — the
      backstop that still fires if metering breaks. TURN is on in production since 2026-10-22.
- [ ] Supabase: still on free plan; DB < 500 MB; storage < 1 GB.
- [ ] AI: `GET /api/usage/providers` shows spend within the $5 allowance; no provider
      pinned at its budget cap (which would mean a degraded/looping caller).
- [ ] CoinGecko plan not silently bumped to paid.

---

## 8. Known observability gaps

- **Billing dollars aren't readable via MCP.** Railway/Supabase/Cloudflare MCP expose
  metrics, not invoices. The actual $ figures live in each dashboard's Usage/Billing page.
  When diagnosing a bill, start there and map line items back to §1.
- The (dormant) Railway backend lives in project **`hospitable-enthusiasm`** (service
  `Comic2`), not a project named "comic2" (see `INFRA_MAP.md` §1 gotcha).

---

## 9. Change log

| Date | Change |
|---|---|
| 2026-06-16 | Runbook created. App-Sleeping enabled on Comic2 + SearXNG; dead projects identified; Container cost landmine flagged. |
| 2026-10-19 | Backend moved to a Cloudflare Container (`basic`, sleeps after 15 min). Railway dormant (trial expired). Cost model rewritten. |
| 2026-10-21 | Admin Cost centre (real data, measured / estimated / fixed, cost-benefit per product, optional live Cloudflare analytics). |
| 2026-10-22 | Stream Studio cost metering (ADR 0007 Phase A): rooms count usage in memory + WebSocket attachments and write ≤ 1 `use:YYYY-MM` row + 1 Analytics Engine point per room per hour; Admin → Costs gets a Stream Studio tab (measured DO / R2 / TURN month to date + estimated per-feature, per-path, top consumers, headroom, alerts); daily `stream-cost-watch` GitHub job (needs the read-only `CF_ANALYTICS_API_TOKEN` secret). §1 gains the DO rows, server relay and TURN lines. |
| 2026-10-22 | Code Studio retired (ADR 0005): the `studio-worker` sandbox Containers (`standard-3`) — the old cost landmine — removed from the repo; Workers Paid stays for the backend container. Cost centre labels the sandbox line "(retired)" and keeps reading `studio_runs` as history. |
| 2026-10-29 | ADR 0006 WS-8: the Stream Studio tab judges Phase 0 on **7-day medians** per active nursery-day (invocations / rows / GB-s vs 2,600 / 1,800 / 40 — the request budget in the unit Cloudflare's analytics count, ≈ 1,000 billed; new `request_diet` alert), reads Durable Object **storage** (`durableObjectsStorageGroups`, its own headroom row), and shows TURN GB, relay share, Glance bumps and pushes per night. The DO datasets reach back 7 days before the 1st so the medians and the hibernation check work early in a month. New **Security** tab (CSP counts, sign-in alerts, the live Worker's refusal / disconnect signals). The daily watch reads six datasets (storage added). |
| 2026-11-26 | Handmade Books Read: a new `read` SpendKind (one spend entry per read, settled to actuals); `billedLlm` holds images with a per-model token estimate instead of the flat 1100. No new service or timer. |
| 2026-11-27 | Handmade Books drawing: page 1 first, then the rest, each behind an Approve; the cover never drawn; the page check adds the cover image (≈ $0.0005 a page, in every quote); the paper composite and style meter are $0; one paper-free sibling stored per drawn version. No new service or timer. |
| 2026-12-06 | Your drawings' style read (STY-2): a new `style_read` SpendKind (operation `comic.style.read`, one spend entry per read, reserved with the image-token hint and settled to actuals); about $0.010-$0.019 charged for 1-8 drawings, exactly one call (no repair round), the same set or some of it never read twice, a provider failure not charged and an empty answer's one call said. No new service or timer. |
| 2026-12-10 | Drawn to the layout (LAY-2): one cells guide reference per page drawn into cells, on the existing "extra references" line inside the one Approve; the check against the cells is $0 and an off drawing is never retried; Make panels editable, Keep it as drawn and re-crops are free; the dev-only `layoutEval.ts` spends only on the owner's key and was not run. No new SpendKind, service or timer. |
| 2026-12-06 | Same hand on every page (STY-3): the QC style item rides the existing page check of a comic the drawings lead (NB-4's ≈ $0.0005 extra image, in every quote and bill), the read's figures add up to about 200 output tokens, page 1 first with a pause on a measured miss in Exactly (spends nothing; kill switch `COMIC_STYLE_PAUSE`), Redraw closer a priced one-page direct ask, figures used as drawn free. No new SpendKind, service or timer. |
| 2026-11-12 | S2a (CHAT-0): §1 gains the chat sync row. A Chat Studio mount reads a key manifest and fetches only changed bodies (about 10 KB when nothing changed, from 6.3 MB for the heaviest account); one upload per chat in flight, newest only. |
| 2026-11-26 | fx-ops: chat monitors, dashboards, Settings → Tools and platform balances read on Refresh or a return, never on a clock; lifecycle email drains on requests and boot (no 60 s RPC), and `email_lifecycle_wake.sql` stops the database wake after three wakes that changed nothing. §2.0a added; §6 gains the artwork archive's retention. |
| 2026-11-26 | fx-sleep: an open Comic Studio tab no longer calls `/api` on a timer (the 45-60 s revision read and the ~4.5 min private-art re-sign are gone); work elsewhere arrives by an attach stream the server closes on settle; the sleepability guard pins the remaining browser timers to `/api`. §2.0 gains "The browser too". |
| 2026-12-18 | dr-resume: no browser timer reaches `/api` any more. An outage re-reads the model status on a return and on Check now (not every 60 s); "Wait and retry" lives on the outage card and the next request for the comic starts it; the admin and ventures consoles read on a return and on Refresh; telemetry has no interval. The sleepability guard's allowlist is empty. |
