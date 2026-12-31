# Account Connectors Framework

A production-grade, **extensible** platform that lets end users connect **their own
accounts** — Gmail, Drive, Calendar, Sheets, YouTube (OAuth), Google Maps / YouTube
public data (API key) and GitHub (OAuth, or a token the person pastes) — so connected data
feeds three consumers: **chat context/RAG**, **analysis** (structured queries), and
**dashboard generation**. GitHub is the exception: nothing of it is synced, and Chat works in
it through tools ([`features/github.md`](./features/github.md)).

> **Not to be confused with the _data_ connectors** in
> [`DATA_CONNECTORS.md`](./DATA_CONNECTORS.md). Those are operator-keyed data-source APIs
> (weather/finance/news) wired as chat tools. This framework is **per-user account
> connections** with OAuth/API-key credentials stored (encrypted) per user. The two
> systems share no tables and no code.

> **Privacy:** content from these accounts never reaches a free model. On OpenRouter it goes only
> to endpoints that do not collect user data; on a direct provider it follows that provider's terms
> (`server/src/ai/privacy/providerPolicies.ts`), and a platform key the owner has not confirmed gets
> none (`CONNECTOR_PROVIDERS_CONFIRMED`). Tool arguments sent elsewhere (image APIs, third-party
> MCPs, web search) are listed as known gaps. See [`DATA_CONNECTORS.md`, "Connected-account privacy and model routing"](./DATA_CONNECTORS.md#connected-account-privacy-and-model-routing-google-limited-use).

Adding a new connector = **implement one interface + register it**. No changes to core
routing, the DB schema, the sync runner, or the UI shell.

---

## 1. Stack (as built)

| Concern | Implementation |
|---|---|
| Frontend | Vite + React 19 SPA, React Router; view-state nav in `App.tsx` |
| API | Express (`server/src`), routers under `/api/...` |
| DB | Supabase Postgres, idempotent SQL in `server/sql/*.sql`, RLS |
| Auth (app login) | Supabase Auth (`requireAuth` → `req.user.id`) |
| Auth (connectors) | **Custom server-side OAuth 2.0 + PKCE** (this framework) |
| Encryption | AES-256-GCM via `server/src/lib/secureStore.ts` |
| Background sync | BullMQ + ioredis (`connectors:worker`), mirrors the ventures worker |
| UI | Tailwind + the "calm studio" `--ds-*` design tokens |

**Why custom OAuth (not Supabase social / not NextAuth):** we need multiple independent
per-service connections with incremental least-privilege scopes, our own refresh/revoke
lifecycle, tokens encrypted in our DB, and — critically — the **same abstraction must
also model API-key connectors** (Maps). Supabase social login conflates app identity
with data access and can't represent the API-key model at all.

---

## 2. Component map

```
server/src/connectors/
  types.ts          # AccountConnector interface + unified models + typed errors
  registry.ts       # ConnectorRegistry (register / get / catalog / syncable)
  base.ts           # GoogleOAuthConnector + ApiKeyConnector base classes
  oauth.ts          # Google OAuth 2.0 + PKCE (auth URL, exchange, refresh, revoke, userinfo)
  googleClient.ts   # centralized authed Google fetch: rate limit, backoff, 401/429 handling
  credentials.ts    # getValidAccessToken (auto-refresh, one at a time + reconnect marking), replaceCredentials
  store.ts          # Supabase persistence + token encryption (all tables), and the two halves of a sign-in under way
  catalog.ts        # client-facing catalog (merges code + DB enablement + configured? + oauthReady?)
  disconnect.ts     # delete a connection, and take a sign-in back at the provider
  retrieval.ts      # unified query interface (RAG block, structured rows, dashboard aggregates)
  index.ts          # >>> register connectors here (the ONE place) + seed catalog <<<
  connectors/
    gmail.ts          # Gmail (OAuth)            ┐
    googleDrive.ts    # Drive (OAuth, read-only) │ providerGroup: 'google'
    googleDriveSave.ts# Drive — save recordings  │ (drive.file only; Stream Studio uploads)
    googleCalendar.ts # Calendar (OAuth)         │ — one consent screen for
    googleSheets.ts   # Sheets (OAuth, on-demand)│   the whole suite
    youtube.ts        # YouTube own channel(OAuth)┘
    googleMaps.ts     # Google Maps (API key)
    github.ts         # GitHub (OAuth App or a pasted token): signs in, hands reads and writes to github/
  github/             # the GitHub engine: contract.ts states its rules; client, oauth, grants, reading,
                      # git (commits), pulls, runs + workflowFile + log (GitHub Actions), httpErrors.
                      # github.fake.ts is the in-memory GitHub the tests run against
  sync/
    queue.ts        # BullMQ queue (REDIS_URL)
    runner.ts       # one idempotent, resumable page per call
    worker.ts       # separate process: npm run connectors:worker
    trigger.ts      # enqueue (Redis) or run inline (no Redis)
    webhooks.ts     # Gmail/Drive/Calendar push seam (v1 polls)

server/src/routes/connectors.ts   # public OAuth callback router + authed control plane (which finishes a sign-in)
server/src/routes/connectorsDrive.ts # /drive/status, /drive/upload-session, /drive/disconnect (Stream Studio)
server/src/connectors/driveSave.ts   # Drive folder bootstrap + resumable-session init (bytes never hit the backend)
server/sql/account_connectors.sql        # schema (UP)
server/sql/account_connectors_down.sql   # schema (DOWN, reversible)

services/connectorsApi.ts                # client API
services/connectorSignIn.ts              # the sign-in window: open it, take its answer, finish with the server, say what went wrong
services/signInSecret.ts                 # the secret of one sign-in, the tab that keeps it, and how the answer finds that tab
services/signInReturns.ts                # what the app always carries: takes an answer out of the address, loads the two above when there is something to do
services/signInKept.ts                   # what every page always carries: whether this tab keeps a secret, and a window that gets no copy of it
live/driveUpload.ts, live/driveConnect.ts # Stream Studio's Drive window: opened by the first, waited for by the second
services/githubApi.ts                    # GitHub: approve a card, take a repository back, look at a run
components/connectors/ConnectorsPage.tsx # Connectors UI (Chat Studio settings tab; supports embedded mode)
components/connectors/ConnectDialog.tsx  # connect flow (OAuth popup / API-key form; GitHub has a body of its own)
components/connectors/useGithubConnect.ts, GithubConnectPanel.tsx, GithubRepositories.tsx
                                         # linking GitHub and the allowed repositories (page, account page and chat cards)
components/connectors/connectorIcons.tsx # icon + status visuals
```

---

## 3. The connector contract

```ts
interface AccountConnector {
  readonly metadata: ConnectorMetadata; // id, name, icon, category, authType,
                                         // requiredScopes, capabilities{searchable,
                                         // syncable, realtime, apiKeyBased}
  // Auth lifecycle (no-op paths for api_key connectors)
  initiate(input): Promise<InitiateAuthResult>;        // OAuth → redirect; api_key → completed
  handleCallback(input): Promise<HandleCallbackResult>; // OAuth code → tokens + account
  refresh(refreshToken): Promise<TokenSet>;
  revoke(tokens): Promise<void>;
  // Data lifecycle
  syncFull(ctx): Promise<SyncResult>;          // full backfill, paginates via cursor
  syncIncremental(ctx): Promise<SyncResult>;   // resumes from ctx.cursor
  fetch(input): Promise<unknown>;              // on-demand READ (Maps geocode, Gmail search, Calendar agenda)
  mutate?(input): Promise<unknown>;            // optional on-demand WRITE (Calendar create/update/delete/RSVP)
  normalize(raw): NormalizedItem[];            // raw → unified model

  // Optional. Leave them out and the connector behaves like the Google ones.
  oauthReady?(): boolean;                      // the provider's sign-in window can open on this server
  tokensMayNotExpire?: boolean;                // a token without an expiry is good until it is refused
  keepsMetadata?: boolean;                     // connecting the same account again keeps user_connections.metadata
  linkedMetadata?(current): Record<string, unknown>; // what to note in it after every connect (GitHub: when)
  scopesSuffice?(granted): boolean;            // when "every required scope by name" is not the right question
}
```

**Dual auth is first-class.** `GoogleOAuthConnector` implements the OAuth lifecycle;
`ApiKeyConnector` implements the no-op auth path + key validation. A connector extends
one base and supplies only its data logic.

**A connector may take both.** With `userProvidesKey: true` on a `user_oauth` connector the
person can sign in or paste a token of their own. GitHub does this. `POST /:id/connect` with
`{ apiKey }` answers `completed`; without it, `redirect`. The connection's `auth_type` and the
stored token's type say which way was used last. In the catalog, `configured` means "a person
can connect", and `oauthReady` means "the sign-in window can open", so such a connector is
configured before the operator has registered anything.

**Unified models.** Every connector maps raw payloads to `document | record | event`
(`NormalizedItem`). Downstream consumers never see connector-specific shapes.

---

## 4. Database schema

All tables are idempotent (`CREATE … IF NOT EXISTS`), RLS-enabled, and reversible via
`account_connectors_down.sql`. Status is a CHECK enum (project convention).

```
                         ┌──────────────────────────┐
                         │ auth.users (Supabase)     │
                         └────────────┬─────────────┘
                                      │ user_id (FK, cascade)
        ┌─────────────────────────────┼───────────────────────────────────────┐
        │                             │                                         │
┌───────▼────────┐         ┌──────────▼──────────────┐              ┌──────────▼─────────┐
│ connectors      │◄──────│ user_connections          │              │ connector_oauth_   │
│ (catalog)       │ id    │  id (PK)                  │              │ state (a sign-in)  │
│  id (PK,text)   │       │  connector_id             │              │  state (PK nonce)  │
│  auth_type      │       │  status (enum)            │              │  encrypted_verifier│
│  enabled,config │       │  account_identifier       │              │  expires_at        │
└─────────────────┘       │  granted_scopes[]         │              │  [deny-all RLS]    │
                          │  last_error, last_sync_at │              └────────────────────┘
                          └───┬─────────┬──────────┬──┘
            connection_id (FK)│         │          │ connection_id (FK)
        ┌─────────────────────▼──┐  ┌───▼──────────▼────────┐   ┌──────────────────────────┐
        │ connection_credentials  │  │ connector_sync_state   │   │ connector_items          │
        │  encrypted_access/iv    │  │  cursor (jsonb)        │   │  kind (doc/record/event) │
        │  encrypted_refresh/iv   │  │  status, last_sync_at  │   │  external_id, title,     │
        │  access_expires_at      │  │  last_full_sync_at     │   │  snippet, content_text,  │
        │  token_type             │  │  items_synced,last_err │   │  occurred_at, url, author│
        │  [deny-all RLS]         │  │  [owner SELECT RLS]    │   │  payload (jsonb)         │
        └─────────────────────────┘  └────────────────────────┘   │  [owner SELECT RLS, FTS] │
                                                                   └──────────────────────────┘
```

**RLS posture**
- `connection_credentials`, `connectors`, `connector_oauth_state`: **deny-all** to
  clients — service role only (secrets / server-managed).
- `user_connections`, `connector_sync_state`, `connector_items`: **owner read** (a user
  can read their own rows directly); writes are server-only via the service role.

**Why hybrid (typed columns + JSONB `payload`)?** The columns the three consumers filter
and sort on (owner, source, kind, title, timestamps, FTS over title/snippet/content) are
typed and indexed; everything connector-specific lives in `payload`. A new connector adds
rows with its own payload shape and needs **zero schema changes**. Fully-typed
per-connector tables would force a migration + new query paths per connector — the exact
coupling this design avoids.

**Indexes** cover the real query patterns: by user (`+ occurred_at desc`), by connector,
by sync status, per-connection, and a GIN FTS index over title/snippet/content_text.

**Apply:** Supabase project **"Comic"** (ref `bdjfmxfmhqhzvgrhbbzm`) via
`apply_migration` (name `account_connectors_framework`). Roll back with
`account_connectors_down.sql`.

---

## 5. OAuth + security

> **Operator setup:** exact, copy-paste provider runbooks live in
> [`connectors/`](./connectors/README.md) — start with
> [`connectors/google-setup.md`](./connectors/google-setup.md).

1. **Start.** The page opens the window, makes a random secret for this one attempt and sends its
   SHA-256 (`browserChallenge`) with `POST /api/connectors/:id/connect`; `wholePage: true` says that
   the browser blocked the window and the page itself goes. The secret stays in that tab, in its
   `sessionStorage` too until the attempt ends; the new window gets no copy. The connector's
   `initiate()` builds the consent URL with **PKCE (S256)**, `access_type=offline` and
   least-privilege scopes. A `connector_oauth_state` row, keyed by a random one-time `state`,
   keeps the PKCE verifier, the challenge, the page's address and `wholePage` **encrypted** for 10 minutes
   (`CONNECTORS_OAUTH_STATE_TTL_MS`). Only the exact configured `redirect_uri` is allowed, and a
   sign-in starts only on one of the app's own addresses, each by its full name: `APP_PUBLIC_URL`
   (and the comics host beside it), `CORS_ORIGIN`, `AUTH_LINK_ORIGINS` and Stream Studio's host.
   A preview address is not one (`400 wrong_address`). A pasted token or key needs none of this.
2. **Callback.** The provider returns to `GET /api/connectors/oauth/callback` (mounted **before**
   `requireAuth`; a redirect carries no app session). It uses the `state` row up and links
   nothing: it keeps the provider's code encrypted for 5 minutes and answers with a page that
   hands a one-time grant to the page that opened the window, at the address the sign-in started
   from only. That page closes the window. A window nobody closed within a second goes to
   `CONNECTORS_APP_RETURN_URL` on that same address, with the grant in the fragment of the link; a
   page that went to the provider itself (`wholePage`) goes there at once and says nothing to
   whoever opened its tab. [How the answer finds its tab](#how-the-answer-finds-its-tab) has the rest.
3. **Complete.** The tab with the secret sends both to `POST /api/connectors/oauth/complete`,
   which needs a signed-in user. Only the person **and** the browser that started the sign-in can
   finish it, once. The code is exchanged (PKCE), the account resolved, the tokens stored
   **encrypted** (`connection_credentials`) and the first sync triggered. The answer is
   `{ ok, connected, error? }`. Anything else, expired and used grants included, gets one and the
   same `410 invalid_or_expired_state`.
4. `getValidAccessToken` refreshes a near-expiry token automatically and persists it. On
   a revoked/expired refresh token it marks the connection `expired` so the UI shows a
   **Reconnect** prompt — never a silent failure. A refresh token can be single-use
   (GitHub's is), so a connection is refreshed by one request at a time and the others wait
   for its token. A refused refresh reads the stored tokens once more, in case another
   process was first, and saving new tokens is tried up to three times. Connecting again
   (`replaceCredentials`) waits for a refresh that is under way.
5. All Google calls go through `googleApiFetch`: per-host throttle, **exponential backoff
   with `Retry-After`** on 429 / 403-quota / 5xx, and a typed 401 → reconnect.
6. Disconnecting (`disconnect.ts`) deletes the connection and its tokens here first, then
   takes a sign-in back at the provider. A sign-in that a pasted token replaces is taken back
   too. A key or token the person made themselves is not revoked: it is theirs, and may be in
   use elsewhere.

Tokens are never logged; the credentials table is deny-all to clients.

**GitHub** ([`connectors/github-setup.md`](./connectors/github-setup.md)) uses the same
steps and the same callback route as Google: `GOOGLE_OAUTH_REDIRECT_URL` is the one registered
address for both. It asks for `repo`, `workflow` and `read:user`, and never for
`delete_repo`. Its access tokens last eight hours and are renewed with the refresh token; an
app whose tokens do not expire works too. A pasted token is checked against GitHub before it
is stored, and a classic one that lacks a scope is refused with the name of that scope. A
person can link several GitHub accounts; Chat uses a working one, the one linked last
(`metadata.github.linkedAt`).

### How the answer finds its tab

The challenge is also the attempt's name: the callback sends it back with the grant or the refusal
(`attempt`, `connector_attempt` in the fragment), so a tab takes the answer to its own attempt and
leaves every other one alone. Two tabs can each have a sign-in open. An answer without a name counts
only when it comes from the window that the attempt itself opened.

- **The link between window and page is cut.** The provider's page may have an opener policy
  (`Cross-Origin-Opener-Policy`). The window then ends up in the app, which offers the answer to the
  other tabs of the same address over a `BroadcastChannel`. The tab that waits for it takes it, finishes
  with the server and says how it went; the window closes, or says that it can be closed. When no tab
  takes it within two seconds the window says that it did not start the sign-in, and offers the answer
  again to a tab that loads later.
- **`popup.closed` is a hint.** A window that is cut off reads as closed while the person is still in it.
  So the page hears `closed` and is free again, but the tab goes on waiting: an answer that still comes is
  finished, with a notice, and the pages hear whose it was and whether it may have linked something
  (`onSignInReturned`): the lists read themselves again, "you can still finish" goes from that provider's
  place whichever way it ended, and only GitHub's own answer closes GitHub's dialog.
- **No timer and no click beside it closes a window**: the person may be typing a password in it. A page waits three
  minutes for Google and five for GitHub (the server keeps an attempt for ten), then is free again and
  says that the window can still be finished. GitHub's connect dialog stays while its window is open: "Stop
  waiting" is what cancels, and it says so (`cancel()`). Leaving the settings, the board, the account page or a
  card in the chat leaves the window open and its answer to the app (`leave()`), for Google and GitHub alike.
- **The page was reloaded**, or a phone dropped the tab. It finds the secret in `sessionStorage`, listens
  again and asks for an answer that came meanwhile (`watchSignIns` in `App.tsx`; Stream Studio's
  `resumeConsents` does the same for its Drive window, and says why when a late answer did not connect
  Drive; a sign-in for other Google services that comes back there is finished too, and is no failure of Drive).
- **The page that has the answer is reloaded**, by the person or because a part of it did not load. The answer
  is out of the address by then and waits in this tab's `sessionStorage`, for five minutes at most, until it is
  finished or turns out to be another tab's. It goes together with the secret as the request that finishes the
  sign-in leaves, so it is never sent twice.
- **The tab was copied**, and its secret with it. Both tabs hear the answer, and one of them finishes
  (`inOneTab`, a Web Lock named after the challenge). The other one waits for that and reads the lists
  again: it takes the account that works now, or says that another tab has finished it (`elsewhere`), which
  is not the same as a server that did not answer. In a browser without locks, a page that hears "expired"
  looks at the connections before it says that nothing was connected.

The sign-in code is not part of the first load of either page. A page loads it when its address has an
answer, when its tab keeps a secret, or with the button that opens a window; the window itself always opens
inside the click. An answer that comes while the code is on its way is held for it (`holdAnswers`).

The channel stays within one address, so a window that is cut off cannot reach Stream Studio on a host
of its own. The person then connects from the app, or tries again.

### Seamless multi-service Google connect

Connectors with `providerGroup: 'google'` (Gmail, Drive, Calendar, Sheets, YouTube)
render as **one "Google" card**. The user ticks the services they want and
`POST /api/connectors/google/connect { services, browserChallenge, wholePage? }` builds **one consent**
for the **union** of those services' least-privilege scopes.
`connector_oauth_state.connector_ids` records the selection; `/oauth/complete` exchanges the
single-use code **once** and materializes a connection per service from that one token
(incremental consent via `include_granted_scopes=true`). Re-opening the dialog lets the user
**add** services (re-consents incrementally) or **remove** them (disconnects) — settings are
changeable anytime. Target: one click in the dialog + one Google screen.

---

## 6. Data → Chat Studio (`retrieval.ts`)

One scoped surface, always filtered by `userId`:
- **RAG / context** → `buildConnectorContextBlock(userId, query)` returns a compact,
  delimited system block; wired into `server/src/ai/chat.ts` behind the opt-in
  `connectorContext` flag (fail-open, time-boxed — same contract as user memory).
- **Analysis** → `retrieveItems({...})` / `POST /api/connectors/query` (filter by
  connector, connection, kind, text, time range).
- **Dashboard** → `connectorDashboardData(userId)` / `GET /api/connectors/dashboard`
  returns typed per-connection counts + kind breakdown to chart.

Permission model: the Chat Studio can only read connections the requesting user owns —
enforced in code (every query takes `userId`) **and** by RLS.

### AI tools — the model can call the user's connected accounts

`server/src/ai/tools/connectors.ts` registers per-user **agent tools** so the chat model
can act on connected accounts live (not just via injected RAG context):
`gmail_search`, `drive_search`, `calendar_agenda`, `sheets_read`, `maps_lookup`, and
`connected_data_search` (unified RAG over everything synced). They are **contextual
tools** built per request with `ctx.userId` (threaded from `req.user.id` in
`routes/chat.ts`), so a tool only ever touches the **signed-in user's own** connections,
and degrades honestly: no user → "sign in"; not connected → "connect it in Connectors";
revoked token → "reconnect". Each has a `toolCatalog.ts` entry so the smart router
surfaces it on relevant intents ("my email", "my calendar", "my files", …).

**Calendar read + write.** `calendar_agenda` emits an interactive agenda artifact
(`CalendarAgenda.tsx`: agenda/week/month views, click-to-detail, addable as a dashboard
tile via `CALENDAR_TILE`). The write tools — `calendar_create_event`,
`calendar_update_event`, `calendar_delete_event`, `calendar_rsvp` — **never mutate from a
model turn**: they emit a `calendar_event_draft` confirmation card, and only the user's
explicit confirm calls `POST /connections/:id/mutate` → the connector's `mutate()`. That
route enforces ownership **and** a non-readonly grant (Google Calendar scope is now
`calendar.events`, up from `calendar.events.readonly`, so existing connections must
reconnect to consent before writes are allowed; read-only ones get an actionable
`insufficient_scope`). A dedicated `scheduling` agent bundles these tools. The same write
path backs the inline create/edit/RSVP/delete in the calendar widget (`services/calendarApi.ts`).

**GitHub read, write and run.** `server/src/ai/tools/github.ts` registers six `repo_` tools
over the engine in `connectors/github/`. Linking alone lets them read every repository the
account can see. They commit, run and open pull requests only in repositories the person has
allowed. What needs a yes (creating or allowing a repository, merging, opening an issue,
changing a workflow file) comes back as a `github_action` card, and only its button calls
`POST /connections/:id/mutate` with `action: 'approve'`. The allowed repositories are in
`user_connections.metadata.github.workspaces`, so there is no new table. The rules, the limits
and how a run works: [`features/github.md`](./features/github.md).

Refusals of the engine are answered in its own words with a fitting status
(`connectors/github/httpErrors.ts`): 403, 404, 409, 422, 429 with `Retry-After`, 502. A token
the provider no longer accepts is 401 on `/fetch` and `/mutate`, and marks the connection
`expired`.

These tools are deliberately **not** added to the outbound MCP allowlist
(`OUTBOUND_TOOL_NAMES` in `routes/mcp.ts`): that endpoint authenticates with a shared
bearer token, not a user session, so per-user connector tools can't be safely exposed
there without a user-binding step (a follow-up if external agents need them).

---

## 7. Background sync

- `runConnectorSyncPage` runs **one page** and persists the cursor → idempotent
  (`connector_items` upsert on `connection_id+kind+external_id`) and **resumable** after a
  crash/retry. The worker re-enqueues a follow-up while `hasMore`.
- With Redis: BullMQ jobs (`connectors:worker`, exponential backoff). Without Redis: the
  same runner executes **inline** (bounded), so the feature works in any deployment.
- **Webhook seam** (`sync/webhooks.ts`) is wired for Gmail/Drive/Calendar `watch`: a push
  maps to the owning connection(s) and triggers an incremental sync — the same path as
  polling. v1 polls; registering the `watch` channel is the only remaining piece.

---

## 8. How to add a new connector

1. **Create the connector** in `server/src/connectors/connectors/<id>.ts`.
   - OAuth source → `extends GoogleOAuthConnector` (or a new OAuth base for another
     provider). Implement `metadata`, `syncFull`, `syncIncremental`, `fetch`, `normalize`.
   - API-key source → `extends ApiKeyConnector`. Implement `metadata`, `validateKey`,
     `fetch`, `normalize`.
   - Map every raw payload to `document | record | event` in `normalize()`.
   - Pick least-privilege `requiredScopes` and accurate `capabilities`.
   - Another provider's OAuth, or a sign-in beside a pasted token → implement
     `AccountConnector` yourself; `connectors/github.ts` is the example.
2. **Register it** — add one line to `registerAll([...])` in
   `server/src/connectors/index.ts`. That's the only wiring.
3. **(Icon)** if you used a new lucide icon name, add it to the map in
   `components/connectors/connectorIcons.tsx`.
4. **Tests** — add `<id>.test.ts` next to the connector (normalize + sync via mocked
   endpoints + error paths), mirroring `gmail.test.ts` / `googleMaps.test.ts`.
   Tools that return the person's data also go in `CONNECTOR_DATA_TOOL_NAMES`
   ([`DATA_CONNECTORS.md`](./DATA_CONNECTORS.md#adding-a-connector-checklist-for-agents), step 6).
5. **Apply migrations?** — **No.** The schema already supports any connector. Catalog rows
   are upserted from code at boot.

You do **not** touch: routing, the DB schema, the sync runner, the registry internals, or
the UI shell. The catalog, connect flow, sync, retrieval, and Connectors page pick the new
connector up automatically.

---

## 9. Testing

- **Run:** `npx vitest run server/src/connectors` (unit + integration).
- **Full suite:** `npx vitest run`. **Typecheck:** `npm run typecheck` (client) +
  `npx tsc -p server/tsconfig.json --noEmit` (server).
- **Coverage targets:** ≥ 90% of the framework core (registry, oauth, googleClient,
  credentials, runner) and each connector's `normalize`/sync/error paths.
- **What's covered:** registry + **extensibility proof** (a dummy connector runs through
  the same path with no core edits); PKCE/state/redirect-URI; token exchange/refresh incl.
  `invalid_grant`; AES-256-GCM round-trip + key-rotation failure; `googleApiFetch` 401 /
  429-backoff-retry / 5xx-retry / quota; Gmail full+incremental sync, search, normalize,
  401→reconnect, empty/malformed; Maps validate/normalize/fetch/quota; runner
  idempotent/resumable, auth-terminal-no-retry, rate-limit-rethrow, skip-non-syncable,
  ownership; GitHub's sign-in, both kinds of token, the engine's rules, commits, pull
  requests and runs against an in-memory GitHub (`github/*.test.ts`,
  `connectors/github.test.ts`), its routes (`routes/connectorsGithub.test.ts`), a sign-in from
  start to finish (`routes/connectorsSignIn.test.ts`, `routes/connectors.callback.test.ts`,
  `services/connectorSignIn.test.ts`, `services/signInReturns.test.ts`, `App.signInReturn.test.tsx`,
  `live/driveConnect.unit.test.ts`), one refresh at a time
  (`credentials.test.ts`), and disconnecting (`disconnect.test.ts`).
- **E2E (follow-up):** Playwright isn't installed (repo standardizes on Vitest). The
  connect→consent→connected→disconnect browser flow is the planned Playwright follow-up.

### Self-verification checklist

Per connector, confirm:
- [ ] Appears in the catalog (`GET /api/connectors/catalog`) with correct `configured` and `oauthReady`.
- [ ] **Connects** (OAuth: consent → callback → complete → `connected`; API-key: key validates → `completed`) in ≤ 3 clicks.
- [ ] **Syncs** (if it syncs): items materialize in `connector_items`; `connector_sync_state.cursor` advances; re-running is idempotent.
- [ ] **Refreshes**: an expired access token is refreshed transparently mid-use.
- [ ] **Reconnect**: a revoked token flips the connection to `expired` and the UI shows Reconnect.
- [ ] **Disconnects**: revoke + cascade delete of credentials/sync/items.
- [ ] **Surfaces data**: results return via `/query`, `/dashboard`, and the RAG block.
- [ ] No edits were needed to routing / schema / sync runner / UI shell.
