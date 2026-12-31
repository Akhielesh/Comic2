# MCP support (directory, registry & outbound endpoint)

DreamStream speaks MCP (Model Context Protocol) in both directions: users plug
external MCP servers into the chat agent (per-user registry + curated marketplace),
and DreamStream publishes its own tools as an authenticated MCP endpoint for external
agents (Claude/Cursor/…).

## Per-user server registry (server side)

`server/src/services/mcpRegistry.ts` persists a user's custom MCP servers in Supabase
(`mcp_servers` table) so they sync across devices instead of living in per-device
localStorage (`mcpRegistry.ts:1-4`). The table is server-only: the backend reads and
writes it with the service role, and `server/sql/mcp_servers.sql` revokes every
privilege from the `anon` and `authenticated` roles (the browser never queries it;
its own list lives in localStorage, below). Harness test:
`server/sql/tests/comic_shares_access.test.sql`.

- `listMcpServers(userId)` — newest-first, max 50 (`:33-42`). Rows carry
  `enabled`, `health: ok|error|unknown`, `lastCheckedAt`, `failCount` (`:14-19`).
- `saveMcpServer(userId, {name,url,headers,enabled})` — **SSRF-guards the URL on
  write** via `isSafeMcpUrl` (`:56-58`), upserts on `(user_id, url)` (`:67-84`).
- `enabledMcpConfigs(userId)` — enabled + still-safe servers as plain configs for the
  chat loop (`:45-50`).
- `checkMcpServer` — health check by listing the server's tools; after
  `AUTO_DISABLE_AFTER = 3` consecutive failures the server is auto-disabled so a dead
  endpoint stops adding latency to every chat (`:10-12`, `:94-125`). Re-enabling is a
  user action.

### SSRF guarding (`server/src/ai/tools/mcpClient.ts`)

User-supplied URLs go through four layers:

1. **String guard** — `isSafeMcpUrl`: https only; hostname must not match
   localhost/loopback/RFC1918/link-local/ULA patterns or `.local`. Only operator-configured
   servers may pass `allowInternal` (self-hosted sidecars): `buildMcpTools` grants it when the
   server carries `trusted: true` **and** its URL is one `envDesignMcpServers()` lists
   (`mayUseInternalHosts`). The flag alone never counts — it travels on objects a request body
   can shape (SEC-DS web-surface-1, 2026-11-05). Such a server is then sent exactly as the
   operator configured it: the env URL and its env `*_HEADERS`, never headers a request attached
   to a copy of that URL.
2. **DNS resolution guard** — `assertResolvedHostSafe`: resolves the host and rejects if
   **any** resolved IP is private/loopback/link-local/CGNAT/metadata/ULA (`isPrivateAddress`
   in `safeNet.ts`, which also decodes IPv4-mapped, NAT64 and 6to4 forms). Re-checked on
   every `tools/call`, not just at save.
3. **Pinned connection** — every untrusted request (MCP JSON-RPC and `fetchPublicUrl`)
   connects through `pinnedFetch` (`safeNet.ts`): node:http(s) with a `lookup` hook that
   resolves once, refuses any private answer and hands the socket only the addresses it
   checked, so a DNS-rebinding answer between layer 2 and the connect is refused too
   (SEC-DS N8). IP-literal hosts are checked up front (no lookup runs for them).
4. **No redirects** — MCP requests use `redirect: 'manual'` and treat a 3xx as an error;
   `fetchPublicUrl` follows at most 3 redirects and re-runs layers 1-3 on every hop.

Every JSON-RPC response is read with a byte cap (`MCP_MAX_RESPONSE_BYTES`, 8 MB after
decompression; an error body 16 KB, `cappedBody.ts`): a larger body — or a small gzip/brotli
body that inflates past it — fails the call as "too large" and its stream is cancelled.

`assertSafePublicUrl` packages 1+2, and `fetchPublicUrl` 1-4, for any other outbound fetch
of a user/model-supplied URL (reader mode, link unfurl, deep-research reads — all through
`fetchTextCapped({ publicOnly: true })` in `http.ts`).

### Routes — `/api/mcp` (`server/src/routes/mcp.ts`)

Mounted at `app.use('/api/mcp', systemRateLimit, mcpRouter)`
(`server/src/index.ts:192`), **behind the global `requireAuth`** (`index.ts:175`).

| Route | Behavior |
|---|---|
| `GET /api/mcp` | The user's saved servers (redacted) + the curated catalog (`mcp.ts:38-45`). |
| `POST /api/mcp` | Add/update a server; SSRF rejection → `400 MCP_URL_REJECTED` (`:48-64`). |
| `POST /api/mcp/:id/check` | Health-check (lists tools), returns `{health, toolCount, enabled}` (`:67-75`). |
| `DELETE /api/mcp/:id` | Remove (`:78-86`). |

Saved auth headers are **never echoed back** — responses expose only `hasAuth`
(`mcp.ts:24-35`).

## Client storage (legacy/local path)

`services/mcpServers.ts` keeps a localStorage registry
(key `dreamstream_mcp_servers`, `mcpServers.ts:8`) with add/update/remove and a
`dreamstream:mcp-servers-changed` window event for reactive UIs (`:9`, `:70-75`).
The key is stored on the config as an `Authorization` header, word for word as typed, or under the
header a ready-made choice names (`McpPreset.authHeader`), then as the bare key. `updateMcpServer`
keeps a new key in the header the old one was in. Enabled local
servers travel **in the chat request body**; the server-side registry (above) is the
synced successor — both sources are merged per request.

### Ready-made choices that need the person's own key

`RECOMMENDED_MCP` (`services/mcpServers.ts`) fills in the form in Settings → API configuration →
custom MCP servers (`components/ApiConfiguration.tsx`): Hugging Face and Context7 (an `Authorization`
header) and **Browser Use** (`https://api.browser-use.com/v3/mcp`, the bare key in
`X-Browser-Use-API-Key`, keys from <https://cloud.browser-use.com>). They are never one-tap toggles:
`BUILTIN_MCP_SERVERS` holds only public servers without a key.

Browser Use runs a real browser on browser-use.com and that person's account pays for it, so the panel
says so before anything is added, with no price: a run can take minutes, it can act on websites, and
passwords never belong in the chat.

- **Not tested against the live service** (2026-12-30): there was no key to test with, and its site
  could not be reached from where this was built. The address and the header were given for this change
  and agree with what a web search shows of its documentation.
- A tool call here waits 15 s for each request and 30 s in all. Its documentation, as that search shows
  it, has one tool that starts a run and one that is asked how the run is going, so a long run should
  outlast the call that started it: the answer can end before the run does, and the person asks again.
  If a tool of theirs waits for the whole run instead, it is cut off here while the run goes on, and is
  paid for, over there.
- The key is on this device, like every custom server's, and travels with the chat request to our
  server, which sends it only to that address (redirects are not followed).

**Not possible as shared servers.** Browser Use's own open-source server, `nexu-io/open-design` and
`nexu-io/codex-slides` were looked at too. Each runs on one person's own computer and speaks MCP over
stdio to a program on that same computer, so there is no address this app could connect to.

## How enabled servers reach the agentic loop

`prepareChat` in `server/src/routes/chat.ts:455-480` (OpenRouter provider only):

1. Collect request-body servers (localStorage clients) + the user's server-side
   registry (`enabledMcpConfigs`), merge + dedupe by URL, cap at **10 servers**
   (`:461-478`). When the user is already using tools, curated always-on reference
   MCPs (Context7, DeepWiki) and operator self-hosted design MCPs join the set —
   operator servers are `trusted` (may be http/internal), user servers stay strict;
   `buildMcpTools` re-checks the operator list itself, so a `trusted` flag on a
   request-body server is ignored.
2. `buildMcpTools(servers)` (`mcpClient.ts:301-333`) discovers all servers **in
   parallel** (`Promise.allSettled` — a broken server is skipped, never fails the
   chat), doing the MCP handshake (`initialize` → `notifications/initialized`,
   protocol `2025-06-18`, `:186-206`) and `tools/list` (cached 5 min per
   url+headers — keyed on headers so two users with different auth never share a
   tool list, `:208-234`).
3. Each remote tool is wrapped as a regular `ChatTool` named
   `mcp_<serverId>_<toolName>` (`mcpToolName`). Model services take only letters, digits, `_`
   and `-`, 64 at most, and one bad name fails the whole message, so a name outside that (the
   colon in `builtin:deepwiki`, a dot in a tool's name, a saved server's 36-character id with a
   longer tool name) is made safe: odd characters become `_`, the server's id is shortened
   before the tool's name, and `_x` with eight hex digits of a hash closes it, the same every
   time. Two servers that still meet on one name get the same mark on the later one. The call
   itself uses the tool's original name. A name that was fine is unchanged, and `mcp_nango_`
   always survives (the privacy rules know the connector by it). What people read goes through
   `plainMcpToolName` (`shared/mcpToolName.ts`). Description
   prefixed `[Server Name]`, max **40 tools per server** (`:297-299`). Execution
   proxies `tools/call` and maps the full MCP content array — text, images,
   resource links, `structuredContent` as fenced JSON (`:236-287`). Errors become a
   tool result + capability notice, not an exception.
4. The wrapped tools are appended to the turn's tool list
   (`routes/chat.ts:483`) and flow through the same agentic loop as built-ins
   (`server/src/ai/chat.ts:580-647`). Per-call timeout: 15 s (`mcpClient.ts:15`).

## Curated catalog — all 13 entries

Source of truth: `server/src/ai/tools/mcpCatalog.ts:22-140` (static, no network; all
https, keyless — `requiresAuth: false` across the board). Served to the client by
`GET /api/mcp`; mirrored in the Tools dashboard UI list
(`components/chat/ToolsDashboard.tsx:30-44` — keep the two in sync, `:18-19`).

| Id | Name | Category | URL | What it does |
|---|---|---|---|---|
| `deepwiki` | DeepWiki | docs | `https://mcp.deepwiki.com/mcp` | Q&A over any public GitHub repo — docs, architecture, code. |
| `context7` | Context7 | docs | `https://mcp.context7.com/mcp` | Up-to-date docs + code examples for thousands of libraries. |
| `huggingface` | Hugging Face | data | `https://huggingface.co/mcp` | Search models, datasets and Spaces on the HF Hub. |
| `microsoft-learn` | Microsoft Learn | docs | `https://learn.microsoft.com/api/mcp` | Q&A over official Microsoft/Azure documentation. |
| `cloudflare-docs` | Cloudflare Docs | docs | `https://docs.mcp.cloudflare.com/sse` | Cloudflare platform docs (Workers, R2, DNS, …). |
| `astro-docs` | Astro Docs | docs | `https://mcp.docs.astro.build/mcp` | Official Astro framework documentation. |
| `aws-knowledge` | AWS Knowledge | docs | `https://knowledge-mcp.global.api.aws` | AWS docs, API references, architectural guidance. |
| `gitmcp` | GitMCP | dev | `https://gitmcp.io/docs` | Explore any public GitHub repo's docs and code. |
| `semgrep` | Semgrep | dev | `https://mcp.semgrep.ai/sse` | Static analysis — scan submitted code for bugs/security issues. |
| `manifold-markets` | Manifold Markets | data | `https://api.manifold.markets/v0/mcp` | Prediction-market search + live forecast probabilities. |
| `livescore` | LiveScore | data | `https://livescoremcp.com/sse` | Live sports scores, fixtures, league standings. |
| `ferryhopper` | Ferryhopper | travel | `https://mcp.ferryhopper.com/mcp` | Ferry routes, schedules and booking information. |
| `subwayinfo-nyc` | SubwayInfo NYC | travel | `https://subwayinfo.nyc/mcp` | NYC subway/transit status — lines, delays, alerts. |

## ToolsDashboard marketplace UI

`components/chat/ToolsDashboard.tsx` (Settings → Tools) shows the built-in tool
catalog with local usage analytics, then the **MCP marketplace** card
(`:326-370`): entries grouped Docs & reference / Developer / Data / Travel & transit
(`:45-51`), each with an MCP badge, KEYLESS badge, blurb and URL. **Connect** calls
`addMcpServer({ name, url })` from `services/mcpServers.ts` (`:354`) — one click adds
it to the local store, which already flows into the agent's tool loop; the button
flips to "Connected" when a saved server matches the URL (`:339`). A "Custom MCP
servers" section below lists user-added endpoints (`:372-379`).

## Vetting & adding a new catalog entry

1. **Vet**: https-only public endpoint (the registry SSRF guard re-checks on save);
   prefer keyless read-only servers; confirm it speaks MCP Streamable HTTP
   (JSON-RPC POST, JSON or single-event SSE responses — the client doesn't do
   full streaming SSE or OAuth yet, `mcpClient.ts:7-9`); check its `tools/list` is
   sane (≤40 tools survive the cap) and that its data handling is acceptable
   (whatever the model sends as tool args goes to that third party).
2. Add the entry to `MCP_CATALOG` in `server/src/ai/tools/mcpCatalog.ts` with honest
   `scopes` (shown to the user before connecting) and `requiresAuth`.
3. Mirror it in `MCP_MARKETPLACE` in `components/chat/ToolsDashboard.tsx:30` (same
   id/url; the two lists are kept in sync by convention, `:18-19`). New categories
   need `MCP_CATEGORY_ORDER`/`MCP_CATEGORY_LABELS` updates (`:45-51`).
4. Server-side `category` currently allows
   `search | dev | productivity | data | docs | travel` (`mcpCatalog.ts:18`).

## Outbound endpoint — `POST /api/connect/mcp`

DreamStream's own tools published **as** an MCP server
(`server/src/routes/mcp.ts:88-170`), so external agents can call the registry over
JSON-RPC. Mounted at `app.use('/api/connect', systemRateLimit, mcpOutboundRouter)`
**before** the global `requireAuth` (`server/src/index.ts:169-172`) because it uses
its own auth: a static bearer token (`MCP_OUTBOUND_TOKEN` env). `outboundTokenOk`
(`mcp.ts`, through `tokenMatches` in `server/src/lib/tokenMatch.ts`, which the connector
webhook token check shares) compares SHA-256 digests of the presented and expected tokens with
`crypto.timingSafeEqual`, so both sides are always 32 bytes whatever was sent (multibyte or
any length is a plain no), inside a try/catch. For a rotation, set the variable to
`old|new`: either value is accepted until the old one is removed (blank parts are ignored, so
a token itself never contains `|`). Unset token → `503 MCP_OUTBOUND_DISABLED`; missing, blank
or wrong token → `401 MCP_UNAUTHORIZED`. Anything unexpected inside the handler goes to the
error handler (`next`), and the backend logs any unhandled promise rejection as one
`unhandled_rejection` line (error name and message only) and keeps serving
(`server/src/lib/processGuards.ts`, installed in `server/src/index.ts`, which also logs the
Node and OpenSSL versions once at boot). Tests: `server/src/routes/mcpOutbound.test.ts`,
`server/src/lib/tokenMatch.test.ts`, `server/src/lib/processGuards.test.ts`.

Published tools are the **read-only, side-effect-free subset only**
(`OUTBOUND_TOOL_NAMES`, `mcp.ts:95-104`): `web_search`, `get_news`, `get_weather`,
`get_stock`, `find_places`, `show_map`, `image_search`, `video_search` — never
the swarm or the `render_*` tools (`mcp.ts:92-94`).

Supported JSON-RPC methods (`:129-169`): `initialize` (protocol `2025-06-18`),
`notifications/*` (→ `202` with no body, as the Streamable HTTP spec requires —
strict clients like Claude/Cursor break otherwise, `:138-142`), `ping`,
`tools/list` (built-in specs converted via `toToolSpec`), and `tools/call`
(result as `{ content: [{type:'text',…}], isError }`). Anything else → `-32601`.

## Headers a server is sent

A person's server is sent its saved headers whatever their names, except those that belong to the
connection (`Host`, `Content-Length`, `Transfer-Encoding`, `Proxy-*` and the like) and any that no
request could carry (a space in the name, a line break in the value); those are left out
(`personHeaders` in `mcpClient.ts`). An operator's own server is sent exactly its environment's headers.

## Gotchas

- MCP tools are wired **only on the OpenRouter provider** (`routes/chat.ts:460`) —
  other providers' JSON tool protocol doesn't carry them.
- Two registries coexist: localStorage (`services/mcpServers.ts`, what the
  marketplace Connect button writes) and the server-side synced one (`/api/mcp`).
  Both are merged per request; dedupe is by URL (`routes/chat.ts:468-478`).
- The 5-minute tools/list cache (`mcpClient.ts:16`) means a server's new tools can
  take up to 5 minutes to appear mid-session.
- Artifacts/citations don't flow back from MCP tools — only text + images (+
  structured JSON as text). Rich widgets are built-ins only.
- Auto-disable after 3 failed health checks applies to the *server-side* registry
  only (`mcpRegistry.ts:10-12`); localStorage servers are skipped per-turn on failure
  but never disabled.
