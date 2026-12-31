# Live widgets (in-place data refresh)

Live-data widgets (weather, news, quotes, places, maps, videos) can re-fetch their own
data **without a model round-trip**: the server remembers which tool call produced an
artifact, and the client can re-execute exactly that call. This doc covers the origin
contract, the server allowlist + endpoint, the client flow, the NewsDigest reference
implementation, and how to make another widget refreshable.

## Origin stamping

Every `ChatArtifact` may carry the tool call that produced it:

```ts
// apiTypes.ts:813-821
export type ChatArtifact = {
  type: string;
  data: unknown;
  origin?: { tool: string; args: Record<string, unknown> };
};
```

The server's agentic loop stamps `origin` when collecting tool outputs:

- native function-calling loop: `server/src/ai/chat.ts:630`
  (`{ ...a, origin: { tool: r.call.name, args: r.args ?? {} } }`)
- JSON tool-protocol loop (non-OpenRouter providers): `server/src/ai/chat.ts:545`

The artifact (origin included) is persisted with the message, so refresh keeps working
on old conversations, not just the live turn.

## The allowlist: `REFRESHABLE_TOOLS`

Only tools whose artifacts are **pure live-data snapshots** — keyless, side-effect-free,
safe to re-run on demand — may be refreshed. The list is declared once in
`apiTypes.ts` (search `REFRESHABLE_TOOLS`) and shared by client and server:

```ts
export const REFRESHABLE_TOOLS = [
  'get_weather', 'get_news', 'get_stock', 'find_places',
  'crypto_price', 'exchange_rate', 'show_map', 'video_search',
  // live widget-platform tools
  'get_ticker_tape', 'get_market_sentiment', 'get_yield_curve',
  'build_portfolio', 'convert_currency',
  // key-optional live tools (read-only; live when the env key is set,
  // model-supplied otherwise — see docs/features/data-connectors.md)
  'get_national_debt', 'show_macro_tiles', 'get_econ_calendar',
  'get_earnings_calendar', 'get_flight_status',
  // keyless market intelligence (render through data_table)
  'get_predictions', 'get_funding_rates', 'get_stablecoins', 'get_cot_positioning',
  // what US-listed companies filed (SEC EDGAR)
  'get_company_filings',
  // books from Open Library (kept a day)
  'search_books',
  // products to buy; the card asks for prices alone when they are over ten minutes old
  'find_products',
  // official recall lists (each kept 6 hours to a day)
  'check_recalls',
  // the US label of a medicine (kept a day); which one is the person's own, so boards never pass it on
  'read_medicine_label',
  // cars: fuel use, crash tests, recalls and owner reports (kept a day to a week)
  'compare_cars',
  // PC game prices (kept 15 min); the card asks for prices alone when they are old
  'find_game_deals',
  // the night sky: worked out here, with cloud and storms (each kept 30 min) where they are known
  'sky_tonight',
  // what is next: launches (kept 15 min), matches (6 h), departures (30 s)
  'space_launches', 'sports_matches', 'transit_departures'
] as const;
```

The original rule was "keyless only"; it is now **keyless or key-optional,
read-only, idempotent** — a key-optional tool refreshed without its key simply
re-returns the model-supplied snapshot, which is safe.

(Historical note: the list once said `get_crypto_price` / `get_forex_pair`, which never
matched the real tool names `crypto_price` / `exchange_rate` — crypto cards silently had
no refresh button. Fixed when the widget-platform tools landed.)

The `create_monitor` tool (`/loop` skill) builds on this allowlist: it wraps ONE
refreshable call into a `live_monitor` artifact — see
`components/chat/artifacts/LiveMonitorCard.tsx`. Its `intervalSec` (30s–1h, clamped
server-side) is a cadence, not a timer: nothing calls `/api` on a clock (CLAUDE.md "Keep it
sleepable"; one visible tab polling kept the backend container awake all day). The card
reads again through this same endpoint:

- on **Refresh** (the strip reads `Updated 3m ago · Refresh`, or `Couldn't refresh · from 40m ago · Try again`
  after a failed read, which keeps the last snapshot and says how old it is on screen, `40m ago` when compact; a
  screen reader hears the failure once, with the age at that moment); the control is the ds `Button` (44 px under a
  coarse pointer, and it keeps keyboard focus while it reads);
- on its first view, on window focus and on the tab becoming visible, once the snapshot is
  older than the cadence, and only while the card is on screen (`useRefreshWhenStale`,
  components/ds; it shares useInViewPause's one IntersectionObserver);
- through the wrapped card's own controls (news topic chips), whose arg patches stick.

A read the hook starts counts for staleness until the data's time moves, so a source that keeps failing is asked
again at most once per cadence however often the person switches tabs or scrolls back; Refresh and Try again never
wait. Data that goes back to none (a new account) reads at once.

A monitor in an old chat, scrolled away or in a background tab asks for nothing. The only
clock is visual: a 30 s re-render keeps "Updated …" honest. The Gallery demo passes
`refreshOnReturn={false}`, so opening the Gallery makes no call.

Custom dashboards (`components/chat/DashboardsView.tsx`, `components/chat/board/`) follow the same rule per tile: a
tile reads when it first comes on screen, on Refresh or edit, and on focus or visibility once its data is older than
its tool's cadence (a price: one minute) while it is on screen. There is no board-wide refresh timer. Tile state lives
in `board/tileStore.ts`, keyed by what the tile asks for, so an edit during a load is never answered by the old
question; the last good card is kept in IndexedDB (`services/board/tileCache.ts`), apart from the saved boards.

Where boards are kept (`services/customDashboards.ts`, `services/board/sync.ts`):

- **In the browser** under `ds.dashboards.v2`. The older `ds.dashboards.v1` is read once per board and never written, so
  a page still open from before keeps its own copy and cannot change the new one.
- **In the account** once `server/sql/user_space_docs.sql` has been applied (with the current
  `server/sql/account_deletion.sql`, both before the server that uses them). Until then boards stay in the browser, and
  the board says so: "in your account" is only said after a save there has succeeded.
- **By a person or by the page.** A board that tidies itself, or writes down a new tile's words, moves the board's
  revision but not `editedAt`. A person's change or removal on any device wins over those, and they wait until the
  account has been read once (`services/board/accountCopy.ts`).
- **From chat** (`upsertLiveBoard`, `components/chat/artifacts/LiveBoardCard.tsx`): a board planned again changes only the
  tiles marked `by: 'ai'`, leaves a locked board alone, and goes into the board's history, so Undo takes back that
  answer only.

How the board's parts are joined, all in `board/BoardView.tsx`:

- **One line per tile** (`board/boardSummaries.ts`) feeds the brief, the suggestions and the command bar. Live tiles
  come from the tile store, the person's own tiles (`my_*`) from their datasets, and mail or priced holdings from what
  the tile itself says while it is on screen (`board/data/tileSays.ts`, memory only). A tile that is still loading is
  left out.
- **What each of the person's own tiles is** (views, names, sizes, dataset) is one list: `shared/board/tileKinds.ts`.
  Their view is `tile.view`; a view in the arguments is moved there when the tile is added.
- **What was said when a tile was asked for** ("a note: buy milk", "a trip to Lisbon") goes into the person's data once,
  when the tile first shows (`services/board/seeds.ts`), and leaves the tile's arguments.
- **Signals** (`services/board/signals.ts`): an open, a refresh of one tile, a change made inside one of the person's own
  tiles, and a failure that is the tile's own. Being offline or signed out never counts against a tile.
- **What is due**: "what is due this week" or "what's next" in the command bar is answered on the device from the dates
  of every tile (`services/board/agenda.ts`), so the person's own dates never leave it and it works offline.
- **Receipts**: the command bar and the suggestion strip show their own, with Undo. The board only shows one for changes
  made on the board itself.
- The grid has 2, 4, 6 or 12 columns by the board's own width; 12 from 1536 px, so a wide screen shows three large tiles
  across. A tile the packing grew to close a gap is drawn for the room it got (`roomSize`), not for its saved size.

Settings → Tools (admins) reads provider usage on mount, on Refresh, and on focus or visibility once the reading is
older than 30 s. A failed read keeps the last reading and says `Couldn't refresh · showing the reading from …`; a
first read that fails (a backend still starting) still shows the panel, with `Couldn't load provider usage` and
Refresh. A screen reader hears either from one polite live region the dashboard mounts from the start (its words are set
when the read fails, so the 30 s label tick never repeats them).

Cost Centre → Platform provider balances re-reads saved readings only on opening and on **Check again** (shown while
the server says it is refreshing them in the background; a re-read that is still refreshing says "Still refreshing").
When a re-read finds them current the notice and its button go: focus moves to the readings (unless it has moved on
elsewhere) and the panel says "Saved readings are up to date."

It is enforced server-side (the endpoint 400s for anything else) and mirrored
client-side to decide when to show the refresh button
(`components/chat/artifacts/ChatArtifacts.tsx:106`).

Deliberately excluded: composition tools (`create_learning_path`, `plan_trip`,
`render_chart`, …) whose artifacts are model-composed, and anything with cost or
side effects.

## Server endpoint: `POST /api/chat/tool-refresh`

Handler: `server/src/routes/chat.ts:751-788`. Mounted under
`app.use('/api/chat', textRateLimit, chatRouter)` (`server/src/index.ts:183`), which
sits **behind the global `requireAuth`** (`server/src/index.ts:175`) — so a valid app
session is required, plus the text-tier rate limit. No billing reservation and no
model call are involved (`server/src/routes/chat.ts:747-749`).

**Request**

```jsonc
{
  "tool": "get_news",                  // must be in REFRESHABLE_TOOLS
  "args": { "topic": "business" },     // the origin args (possibly patched)
  "clientContext": { /* optional: timezone, locale, units, location */ }
}
```

Behavior (the `/tool-refresh` handler in `routes/chat.ts`):
- Non-allowlisted tool → `400 { error: { message: 'This widget cannot be refreshed.' } }`.
- `clientContext` is sanitized; if it has no location, the server uses the approximate
  place the API Worker attached from Cloudflare's own request data (`X-DS-Geo`, main host
  `/api/chat*` and `/api/recipes/run` only; `api-proxy/src/geoHeader.ts`, read with
  `withEdgeLocation`), so "near me" tools keep working. No IP is looked up.
- The single tool is resolved via `resolveTools([tool], ctx)` with that context and
  executed with a **20-second timeout** (`AbortSignal.timeout(20_000)`).

**Response (200)**

```jsonc
{
  "artifacts": [ { "type": "news_results", "data": { ... }, "origin": { "tool": "get_news", "args": { ... } } } ],
  "asOf": "2026-06-10T12:34:56.000Z"   // server timestamp of this refresh
}
```

Fresh artifacts are re-stamped with the (patched) origin (`:782`), so subsequent
refreshes reuse the *new* args — a news widget switched to "business" stays on
business.

**Errors**: tool unavailable → `400 { error: { message: 'Tool unavailable.' } }`;
execution failure/timeout → `502 { error: { message: <reason> } }` (`:785-787`).

## Client flow

1. **API helper** — `refreshArtifact(tool, args)` in `services/chatApi.ts:69-79`
   gathers fresh `clientContext` and POSTs to `/api/chat/tool-refresh`.
2. **State** — `LiveArtifact` (`components/chat/artifacts/ChatArtifacts.tsx:101-144`)
   holds the freshest version of one artifact:
   - `canRefresh` = artifact has an `origin` *and* `origin.tool` is allowlisted (`:106`);
   - `refresh(argsPatch?)` calls `refreshArtifact(origin.tool, { ...origin.args, ...argsPatch })`,
     picks the returned artifact matching the current `type` (falling back to the
     first), and swaps it into state with the new `asOf` (`:108-127`);
   - failures keep showing the last good snapshot (`:120-121`).
3. **Context** — those four values are provided via `LiveDataContext`
   (`components/chat/artifacts/kit/liveData.ts:12-31`); any card reads them with
   `useLiveData()`. Outside a chat message (gallery, panels) a no-op context applies,
   so cards never special-case.
4. **Frame button** — `WidgetFrame` renders a refresh button (spinning `RefreshCw`,
   tooltip shows the `asOf` time) whenever `live.canRefresh` is true
   (`components/chat/artifacts/WidgetFrame.tsx:137-147`). Cards get a refresh control
   for free; consuming `useLiveData()` directly is only needed for richer UX.

## Reference implementation: NewsDigest topic chips

`components/chat/artifacts/NewsDigest.tsx` is the pattern for **arg-patching**
refresh — re-querying the producing call with different arguments:

- A static chip row (`TOPICS`) mirrors the server `get_news` topic enum.
- The row renders only when `live.canRefresh`, i.e. only inside a chat message with a
  refreshable origin: the same component in the gallery shows no chips.
- Choosing a chip runs `live.refresh({ topic, query: undefined })`: patch the topic, clear
  the free-text query so the feed becomes topical.
- The active chip derives from the *data* (`data.topic` when there is no `query`), so it
  stays correct after the swap. While a refresh is on its way the chip that was asked for
  shows as chosen (`live.patch`) and the stories are dimmed. The header names the service
  that answered (`data.credit`) with the time from `live.asOf`.
- A list the server kept from earlier (`data.stale`) says so, with a Try again that is the
  same `live.refresh()`.

## How to make another widget refreshable

1. **Check the producing tool is safe**: keyless, read-only, no cost, idempotent —
   re-running it on a button press must be harmless.
2. **Add it to `REFRESHABLE_TOOLS`** in `apiTypes.ts:828`. That single edit lights up
   both the server gate (`routes/chat.ts:750`) and the client button
   (`ChatArtifacts.tsx:106`) — the refresh button appears on every widget that tool
   produces, with zero card changes.
3. **(Optional) consume `useLiveData()`** in the card for bespoke controls:
   `live.refresh()` for same-args refresh, `live.refresh({ ...patch })` to re-query
   with different arguments (NewsDigest pattern), `live.asOf` for an "updated" stamp,
   `live.refreshing` for in-flight styling.

## Gotchas

- `refresh()` replaces the artifact **in component state only** — the stored chat
  message keeps the original snapshot. Reloading the conversation shows the original
  data until the user refreshes again. This is intentional (history stays honest).
- The endpoint executes exactly **one** tool per request; a multi-artifact tool result
  is filtered to the matching `type` client-side (`ChatArtifacts.tsx:115`).
- Args patches persist across subsequent refreshes only because the server re-stamps
  `origin` with the patched args (`routes/chat.ts:782`) and `LiveArtifact` prefers
  `current.origin` over the original prop (`ChatArtifacts.tsx:105`).
- Adding a tool to the allowlist that needs an API key or has per-call cost would let
  any signed-in user hammer it from a button — keep the list to keyless data tools.
