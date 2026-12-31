# Chat widget system (component library)

The chat renders typed "artifact" cards — weather, markets, maps, courses, itineraries —
instead of walls of text. This doc covers the full pipeline (server tool → renderer),
the design language, the Primitive Kit, dual density, resize, theming, the complete
artifact type table, and the checklist for adding a new widget.

## Pipeline: tool → artifact → renderer → frame

1. **A server tool returns artifacts.** Every tool implements `ChatTool.execute()` and
   may return `artifacts: ChatArtifact[]` on its `ToolExecResult`
   (`server/src/ai/tools/types.ts:21-39`). An artifact is just `{ type, data }`.
2. **The chat loop stamps origin.** `runChat` in `server/src/ai/chat.ts` collects
   artifacts from tool calls and stamps each with the call that produced it:
   `{ ...a, origin: { tool, args } }` — native function-calling loop at
   `server/src/ai/chat.ts:630`, JSON tool-protocol loop at `server/src/ai/chat.ts:545`.
   The `origin` powers live refresh (see `docs/features/live-widgets.md`).
3. **The contract type.** `ChatArtifact = { type: string; data: unknown; origin? }`
   (`apiTypes.ts:813-821`). `type` keys the client renderer; the loop and storage never
   change when a new artifact type is added.
4. **The renderer registry.** `ARTIFACT_RENDERERS` in
   `components/chat/artifacts/ChatArtifacts.tsx:42-69` maps each `type` string to a
   React component. `ARTIFACT_TYPES` (`ChatArtifacts.tsx:72`) is its key list, used by
   the gallery coverage test.
5. **Boundary + frame.** Every artifact renders inside `ArtifactBoundary` (a malformed
   `data` degrades to a small notice, never a blank message —
   `ChatArtifacts.tsx:146-155`), then inside `LiveArtifact` (live-data state,
   `ChatArtifacts.tsx:101-144`) which wraps the card in `WidgetFrame`.
6. **Layout.** A single artifact renders alone; multiple artifacts pack into a
   responsive grid where compact cards (quotes, charts, KPI boards, news) go two-up and
   types in `FULL_WIDTH` span both columns (`ChatArtifacts.tsx:161-175`).

## Design language: macOS "calm studio" glass

House style lives in two files:

- `components/chat/studioDesign.ts` — the token sheet for the whole chat shell:
  `CANVAS_BG` warm paper `#FAF9F5`, `GLASS`/`GLASS_STRONG` frosted surfaces,
  `HAIRLINE` (`border border-black/10` — the *only* border weight), `SHADOW_SOFT`
  ambient shadow, ink `#1a1915` / muted `#6e6a60` text, terracotta accent `#D97757`,
  radii (`rounded-2xl` panels, `rounded-xl` controls), and composites (`PANEL`,
  `PRIMARY_BTN`, `MENU`, …).
- `components/chat/artifacts/kit/Surface.tsx` — the card shell every widget sits in:
  the Atlas section-card recipe (`SECTION_CARD`: an opaque `--ds-surface`, a hairline,
  `--ds-shadow-soft` and the panel radius, no blur), optional header/right/footer
  slots. The `accent` prop is still accepted but no longer draws a strip: a card's
  identity comes from its content (series colours, status chips), never its edge.

**Do**
- Compose from `Surface` + kit primitives; hairline dividers `divide-black/5`;
  recessed wells `bg-black/[0.03]`; `tabular-nums` for columnar numbers;
  `transition-all duration-200` motion.
- Use `SurfaceTitle` / `SurfaceSubtitle` for headers (`Surface.tsx:49-55`).

**Don't** (enforced by convention, called out in `Surface.tsx:9-11` and `CLAUDE.md`)
- No legacy comic styles inside chat widgets: no `border-2 border-black`, no
  `shadow-comic`, no `font-display` / `font-comic`, no hard offset shadows, no
  brand-yellow.
- No charting libraries — all charts are dependency-free inline SVG.

## Primitive Kit API

Everything exported from `components/chat/artifacts/kit/index.ts`:

| Export | What it is |
|---|---|
| `Surface` | The macOS-glass card shell (header / right / accent strip / footer slots). |
| `SurfaceTitle`, `SurfaceSubtitle` | Standard quiet header text (semibold ink title, small muted subtitle). |
| `Expandable` | Shared "More / Less detail" disclosure footer so every card expands identically. |
| `DensityProvider`, `useDensity`, `useCompact` | Widget density context (`'compact' \| 'detailed'`); `useCompact()` is the common branch (`kit/density.tsx:13-25`). |
| `WidgetDensity` (type) | `'compact' \| 'detailed'`. |
| `LiveDataContext`, `useLiveData`, `LiveDataApi` (type) | Live-refresh context — `{ canRefresh, refreshing, asOf, refresh(argsPatch?) }` (`kit/liveData.ts:12-31`). |
| `Chart` (+ `ChartPoint`, `Candle`, `ChartVariant`) | Interactive SVG chart with crosshair + tooltip; line / area / candlestick over the same data. |
| `Sparkline` | Mini line+area chart, no axes/hover — for KPI tiles and table cells. |
| `RadialGauge`, `LinearGauge`, `Compass`, `SunArc` | SVG gauges (UV/AQI/humidity/pressure, wind compass, sunrise arc); themeable, reduced-motion aware. |
| `RangeTabs` | macOS segmented control — the 1D/1W/1M timeline selector. |
| `TrendPill`, `Badge`, `Chip` | Status atoms: signed-change pill with arrow, generic colored badge, selectable chip. |
| `resolveTheme`, `withAlpha`, `PALETTES`, `BULL`, `BEAR`, `NEUTRAL` (+ `PaletteName`, `Palette`, `ThemeInput`, `ResolvedTheme` types) | Shared color system (see Theming below). |
| `compactNumber`, `formatPrice`, `formatPriceCompact`, `formatPercent`, `formatSigned`, `relativeTime`, `shortDate` | Shared formatters so number/date rendering is consistent across cards (`kit/format.ts`). |

## Comic Studio board pages: the shared layout pieces

Story, Cast, a character's or place's page, Cover, Assets and Languages are laid out with the same few pieces
(`components/comicstudio/board/boardLayout.tsx`), so they read as one place and use the width they are given. Sizes
answer to the pane (container queries), never to the window: the board can be 700 px beside the chat and 1700 px alone.
Demo: Gallery → Comic Studio → Board pages (`board/BoardPagesGallery.tsx`).

| Piece | What it is |
|---|---|
| `BoardPage` | The page: its padding, and the container everything on it is sized against. |
| `BoardHead` | What is on the page, a quiet note, and the one or two things to do there. |
| `BoardSplit` | The subject large with everything about it beside it; one column in a narrow pane. `reading`: the subject is text, so it stops at 42rem and the pictures take the rest. `subjectWidth`: the widest the picture gets. `below`: what goes under the subject, read after the facts on a phone. |
| `PictureWall` | As many equal columns as fit, from the narrowest a column may be. `balance`: large pictures, in the number of columns that leaves the fewest empty places in the last row (`wallColumns`). |
| `PictureCard` | One picture that opens, its name, one or two quiet lines, and at most one action. |
| `FactList`, `Fact` | Label and value on one line, edited in place. |
| `PageThumb`, `PageThumbs` | Pages as small pictures at the book's own shape that open the page. |
| `artTint` | One of the comic's own colours for a picture's box while it loads. |
| `Picture` (`board/Picture.tsx`) | A stored picture at the size it is shown: loads a screen ahead, keeps what was seen on screen while its link is renewed, shows it once decoded, and says so once, with Try again, when the file cannot be shown. `usePictureSource` + `HeldImage` are the same thing for a caller with its own frame. |

## Dual density: two versions per widget

Every artifact is wrapped by `components/chat/artifacts/WidgetFrame.tsx`. The frame never draws over
the card. With a mouse, a small bar sits on the card's top edge (Expand, Add to dashboard, Refresh,
`compact` ⇄ `detailed`); with a finger there is one 44 px More button in a row under the card. That row also
says how fresh the numbers are, or that a refresh failed, with "Try again".

- **Density-aware cards** implement a real glance layout by branching on
  `useCompact()` / `useDensity()`. They are listed in `DENSITY_AWARE_TYPES`
  (`ChatArtifacts.tsx:77-95`).
- **Everything else** still gets a working compact mode: the frame clamps the card to
  `CLAMP_HEIGHT = 210px` with a fade + "Show more" scrim. So every widget has two sizes even before a bespoke compact design.
- **AI hint:** the model can pre-pick a mode by emitting `density: 'compact' |
  'detailed'` inside the artifact `data`. `LiveArtifact` reads it
  and passes it as `densityHint`; the person's saved choice for that card wins over the hint.
- **Persistence:** size and density are saved per *card* (its type and what it is about, so two stock cards
  keep their own) in localStorage key `ds.widget.prefs.v2` (`kit/widgetPrefs.ts`). The old per-type keys are
  still read as a starting point.
- The gallery's global compact/detailed switch uses the `forcedDensity` prop, which
  hides the per-card controls.

## Resize behavior

Detailed mode only (compact is fixed-small by design):

- The handle under the card adjusts its **height** (width is owned by the grid), clamped to 140–1400 px. Arrow
  keys move it too.
- Double-click the handle (or Home) goes back to the automatic height; `Escape` cancels a drag.
- Toggling density drops a manual height, so the new layout sizes naturally.

## Charts

One core draws every chart in `components/chat/artifacts/kit/`, so they are all read the same way:

- `useScrub` reads a chart with a mouse, a finger (sideways is the chart's, up and down is the page's), two
  fingers or a pressed drag to measure between two points, and the arrow keys.
- `useChartMorph` moves the drawing from the shape on screen to the new one, values and scale together, straight
  onto the paths with no React render per frame.
- `scale.ts` picks the range: a line fits its own values, bars always stand on zero, `yFromZero` on a chart
  artifact asks a line to include it. `shared/downsample.ts` (LTTB) thins long lines to what the width can show.
- `Chart` (one line or candles), `MultiLineChart`, `BarPlot`, `ScatterPlot`, `PiePlot`, `Sparkline` and
  `treemap.ts` are built on it. Use these for a new chart; do not hand-roll an SVG with its own hover code.
- `MetricTile.goodWhen` (`up`, `down`, `neutral`) says which way is good news. Without it a change takes no colour.

## Theming / AI customization

`components/chat/artifacts/kit/theme.ts` is the one color system:

- 7 named palettes (`brand`, `bull`, `bear`, `ocean`, `sunset`, `violet`, `mono`) each
  resolving to an `accent` + multi-series chart ramp, all design tokens: the series take
  the colour layer's hues in `CHART_HUE_ORDER` (a named palette leads with its own hue:
  ocean sky, sunset magenta, violet violet), `mono` takes the ink steps `--ds-chart-1…5`,
  the accent is the ink (or that palette's hue), and `BULL` / `BEAR` / `NEUTRAL` are the
  readable status inks (`--ds-success-text`, `--ds-danger-text`, `--ds-muted`). A colour
  the model puts on one series (`s.color`) is content and is drawn as given.
- `resolveTheme({ palette?, accent?, trend? })` (`theme.ts:55-64`): an explicit
  `accent` hex overrides the palette; a numeric `trend` auto-picks bull/bear/neutral
  (finance). Unknown palette names **fall back to brand instead of throwing** — the
  model supplies `palette` as a free string (`theme.ts:56-58`).
- The AI recolors a card by emitting `palette` (and/or `accent`) in the artifact data;
  cards pass it through `resolveTheme` and use the result for lines, fills and active controls.
- `withAlpha(color, alpha)` makes translucent fills for chart areas and soft tints: a hex
  becomes rgba, a token (or any other CSS colour) becomes a `color-mix()` over transparent,
  so a tint never needs a hex. Canvas games keep their own fixed colours
  (`kit/game/useThemeColors.ts`), because a canvas cannot read a CSS variable.

## All artifact types

From `ARTIFACT_RENDERERS` (`ChatArtifacts.tsx:42-69`). Density-aware =
`DENSITY_AWARE_TYPES` (`:77-95`); full-width = `FULL_WIDTH` (`:161`).

| Type | Component (components/chat/artifacts/) | What it renders | Density-aware | Full-width |
|---|---|---|---|---|
| `weather` | `WeatherStation.tsx` | Flagship weather station: animated sky, gauge grid, hourly chart, 7-day, AQ/pollen, sun arc, map. | yes | yes |
| `image_results` | `ImageResults.tsx` | Pictures found or made: rows that fill the width with each picture's space reserved, the source under each, a full-window viewer (swipe, pinch, wheel, keys). Older turns' `images` become this card through `TurnImages.tsx`. | yes | yes |
| `video_results` | `VideoResults.tsx` | Video grid; YouTube/Vimeo play inline in the side panel. | yes | yes |
| `map` | `MapArtifactCard.tsx` | Interactive inline map with markers (expandable to side panel). | yes | yes |
| `news_results` | `NewsDigest.tsx` | News digest: lead story + divided rows, sentiment, live topic chips. | yes | no |
| `places_results` | `PlacesResults.tsx` | Local-pack place list (photos, hours, distance) + map. | yes | yes |
| `stock_quote` | `MarketCard.tsx` | Market quote: price, trend pill, interactive chart, fundamentals drawer. | yes | no |
| `swarm_trace` | `SwarmTraceCard.tsx` | Agent-swarm run trace: agents, findings, verifier confidence. | yes | yes |
| `chart` | `ChartCard.tsx` | Universal schema-driven viz: line/area/bar/pie/donut/scatter. | yes | no |
| `metric_board` | `MetricBoard.tsx` | KPI tiles with big compact numbers + sparklines. | yes | no |
| `data_table` | `DataTableCard.tsx` | macOS list-view table: sortable, typed cells (currency/percent/sparkline/badge). | yes | no |
| `market_heatmap` | `HeatmapCard.tsx` | Green→red tile grid, optional cap-weighted treemap sizing. | yes | no |
| `finance_terminal` | `FinanceTerminal.tsx` | Flagship composite terminal: focus quote, indices, watchlist, heatmap, news rail. | yes | no |
| `recipe_card` | `RecipeCard.tsx` | A reusable parameterized agent workflow (goose-style recipe) summary. | no | yes |
| `recipe_run` | `RecipeRunCard.tsx` | Record of a recipe run: params, mode, outcome, structured JSON. | no | yes |
| `research_report` | `ResearchReport.tsx` | Deep-research header: depth, sub-questions, sources gathered/read. | yes | yes |
| `quiz` | `Quiz.tsx` | Self-grading interactive quiz (single/multi/short/true-false). | no | yes |
| `document` | `DocumentCard.tsx` | AI-authored document rendered inline with download/print (.md/.html/PDF). | yes | yes |
| `flashcards` | `Flashcards.tsx` | Flip-card deck with known/review marking, shuffle, persisted progress, CSV export. | yes | yes |
| `sql_exercise` | `SqlPlayground.tsx` | Runnable SQL editor against a sandboxed server-side sql.js database. | no | yes |
| `resource_bundle` | `ResourceBundle.tsx` | Multi-file kit with per-file and .zip download. | no | yes |
| `made_files` | `MadeFilesCard.tsx` | Files a Python run wrote for the person: a line per file with Download, all of them as a .zip, the first lines of a table, text or code, and a web page shown on the page card. A file over the limit (4 MB each, 6 MB and 20 files a run) is named with the reason. The bytes are in the chat, so the card is never pinned to a board. Pictures stay on `image_results`. | yes | yes |
| `code_exercise` | `CodePlayground.tsx` | JS/Python playground in a sandboxed Web Worker (Python via Pyodide, served from our own origin and pinned by hash — see "Python runtime" below). Run, Copy and Reset are 44 px on touch, the ⌘/Ctrl + Enter hint hides there, and Reset offers Undo, in its toast and in the button itself (it turns into Undo reset, so keyboard focus stays on it), until the next edit (`chat-composer.md`). | no | yes |
| `generative_ui` | `GenerativeUICard.tsx` | Agent-composed layout from a whitelisted block tree of kit elements. | no | yes |
| `design_3d` | `Design3DCard.tsx` | A physical object as named parts, drawn live in 3D with engine reports (`docs/features/design-3d.md`). Tool `build_3d_design`; opens in the side panel. | yes | yes |
| `dashboard` | `DashboardCard.tsx` | Customizable widget board on plain surfaces, light and dark, with live widgets you can drag. | no | yes |
| `learning_path` | `LearningPathCard.tsx` | Progress-tracked guided course (see `guided-learning.md`). | yes | yes |
| `itinerary` | `ItineraryCard.tsx` | Day-tabbed trip plan with map + budget (see `travel-planner.md`). | yes | yes |
| `ticker_tape` | `TickerTape.tsx` | Live scrolling market strip (marquee + readable rows); pauses on hover, static under reduced motion. | yes | yes |
| `market_sentiment` | `MarketSentiment.tsx` | Fear & Greed gauges (stocks: CNN + components, crypto: alternative.me) with history. | yes | no |
| `yield_curve` | `YieldCurveCard.tsx` | US Treasury par yield curve morphing today ↔ 1M ↔ 1Y ago; 2s10s spread + inversion badge. | yes | no |
| `portfolio` | `PortfolioCard.tsx` | Live-priced holdings: totals + day/total P&L, allocation donut, holdings table. | yes | yes |
| `whats_changed` | `WhatsChangedCard.tsx` | Agent changelog "since you last looked": weighted rows, kind icons, delta pills. | yes | no |
| `boarding_pass` | `BoardingPass.tsx` | Wallet-style flight pass: 3D flip to details, status edge glow, QR of the confirmation drawn on the device as inline SVG (`live/monitor/qr.ts`, no QR service). | yes | no |
| `currency_converter` | `CurrencyConverter.tsx` | Live ECB converter: editable amount, ⇄ swap, 30-day trend + verdict. | yes | no |
| `world_clocks` | `WorldClocks.tsx` | Ticking analog+digital clocks per zone, sleep shading, "good time to call" window. | yes | no |
| `packing_list` | `PackingListCard.tsx` | Interactive packing checklist; check-offs persist locally (`ds.packing.v1`). | yes | no |
| `trip_countdown` | `TripCountdown.tsx` | Live D/H/M/S countdown hero with destination weather strip + prep list. | yes | no |
| `goal_tracker` | `GoalTracker.tsx` | /goal tracker: milestone timeline with persisted check-offs (`ds.goal.v1`), metric, next actions. | yes | yes |
| `code_review` | `CodeReviewCard.tsx` | /code-review verdict card: severity-grouped findings, file:line chips, suggested fixes. | yes | yes |
| `live_monitor` | `LiveMonitorCard.tsx` | /loop wrapper: reads one refreshable tool again on Refresh or when you come back after its cadence (never on a timer); embedded card inherits density. | yes | yes |

## Built in the answer: pages, games and slides

Not artifacts: a fenced block of the answer is the thing itself, and `CodeBlock.tsx` shows it as what it is
([ADR 0011](../decisions/0011-build-in-the-answer.md)).

| Block | Component | What it does |
|---|---|---|
| ` ```html ` (a whole page) | `WebsiteCard.tsx` | The page in a closed sandbox at desktop or phone width, its code, full size, download. A game gets **Play**. A page written in front of the person is tried out first (`pageTrial.ts`, `usePageTrial.ts`), and the card says what was tried or offers **Fix it** |
| ` ```html-edit ` | `CodeBlock.tsx` | "Updating the page" while a change arrives; the server puts it into the page |
| ` ```slides ` | `SlidesCard.tsx` | Every slide drawn from the Markdown deck (`shared/slideDeck.ts`), speaker notes, and the PowerPoint file made on the device. Layouts: cover, points, table, chart, quote, steps, timeline, one large number, a full-colour statement, and the chat's pictures. Each theme draws its own cover, and the last full-page title repeats it. A deck in Arabic or Hebrew is laid out from the right, on the card and in the file |

The sandbox (`websitePreview.ts`) never gets `allow-same-origin`, and its policy lets a page load Google's fonts, and
pictures, sound and film from any https address, nothing else. Each frame signs what it sends with a word of its own,
and the card listens to nothing else. What comes back is code a model wrote speaking: `readProbe` checks every part, and
it is only ever text. A page that sends itself to another site comes back once and then rests with **Open it again**;
after a press in the page it comes back every time.

**The trial** opens the page out of sight of the person's own copy, presses its start button, keys and buttons, drags on
a canvas, fills in fields and follows links inside the page. The card claims only what was tried. What the sandbox
itself refuses (a database, a live address, an embedded site) is named as that, with no **Fix it**; print, alert,
confirm, prompt and a form that goes to an address are named as something only the downloaded file can do. A start
screen without an English start word is begun with its largest button. A script or stylesheet that would have to lie
beside the page is reported as missing. Errors are also heard after a page has written itself anew with
`document.write`. A canvas that stays empty is excused only while the page waits for what the trial does not do (a
finger, a wheel, a dropped file). Trying a page out, and following its links, never scrolls the chat.

**Pictures.** A page or a deck names a picture of its chat by address (`picture:1a2b3c4d`, `shared/pagePictures.ts`),
and `chatPictures.ts` puts it in for the preview, the full size and the download. The code view and Copy keep the short
address, and Copy says that the pictures (and the 3D code) are only in the downloaded file. A page whose picture is
still being drawn opens when the answer is complete.

**A long chat.** Sound starts with a press in the page, never by itself. A version that a newer answer has followed
stops far from the screen and starts again when it is scrolled to; the newest one keeps running.

**3D.** A page may import three.js and the addons in `shared/pageModules.ts` by their usual names (`from 'three'`).
`pageLibraries.ts` puts the code of what it imports into the page as an import map of `data:` addresses, so the page
runs with no network, in the sandbox and as the one downloaded file (about 850 KB). The files come from the npm package
on our own origin, never a CDN, and are fetched when the first such page is opened; `smallPageModules()` in
`vite.config.ts` makes them smaller. A page that names a copy on another site gets ours, unless it asks for a release
before 155, whose lights were counted differently: that page stays as written. The sample is `gallery/sampleScene.ts`.

## Python runtime (the `code_exercise` playground)

`CodePlayground.tsx` runs Python with Pyodide (CPython compiled to WebAssembly) in a Web Worker.
**The runtime comes from our own origin, pinned by hash. Nothing is loaded from a CDN.** It is built
and served the way the private voice model's engine is (`/ort/`, `voice-dictation.md`). The owner's
rule is that no unpinned third-party script may run in our origin; until 2026-11-13 the worker did
`importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js')`, so whatever that CDN
served ran with the page's origin.

| Piece | Where | What it does |
|---|---|---|
| The pin | `services/pyodideRuntime.ts` (`PYODIDE_RUNTIME_PIN`) | The version (314.0.0, Python 3.14) and, for each of the five files the browser loads, its SHA-256, size, content type and first bytes. |
| Source | `node_modules/pyodide` | The same npm package the backend sandbox uses (`server/src/services/pyodideRunner.ts`), an exact version in `package.json`, locked by `package-lock.json`. Its files are byte-identical to the upstream 314.0.0 release. |
| Build | `vite.config.ts` `pyodideRuntime()` | Copies exactly the pinned files to `dist/pyodide/<version>/`. **The build stops** if the installed version or any byte differs, and prints what is installed. Also serves the files in `vite dev` and `vite preview`. |
| Edge | `functions/_middleware.ts` `servePyodideRuntime` | The only thing that answers under `/pyodide/`: a pinned file (first bytes checked, its own `Content-Type`, `immutable` caching, no CORS grant, `Cross-Origin-Resource-Policy: same-origin`) or a 404. Never the SPA's `index.html`. It is the voice engine's own serving code (`serveCheckedRuntimeFile`, shared with `/ort/`; `voice-dictation.md`). |
| Runner | `services/pyRunner.ts` → `services/pyRunner.worker.ts` | A same-origin **module** worker (Vite builds it to `/assets/pyRunner.worker-<hash>.js`; no `blob:` URL). It imports `/pyodide/<version>/pyodide.mjs` and gives Pyodide every URL explicitly, so nothing falls back to Pyodide's default CDN. |
| Licence | `scripts/licence-check.mjs`, `dist/THIRD-PARTY-NOTICES.txt` | The copied files count as browser code: the gate judges `pyodide` (MPL-2.0) by the browser rules and the notices list it. |

Things to know:

- **Size.** Five files, 13.5 MB on disk, about 6 MB over the wire, loaded on the first Run only and
  then cached for a year. The largest is `pyodide.asm.wasm` at 9.6 MB (Cloudflare Pages refuses a
  file of 25 MiB or more).
- **Standard library only.** Pyodide's optional packages (numpy, pandas, …) are not shipped. A
  program that asks for one gets a clean `ModuleNotFoundError`; the loader looks in our folder,
  gets a 404, and never tries another host. Shipping a package means adding it to the pin.
- **Edge config.** `public/_routes.json` must not exclude `/pyodide/*` (Pages would serve the
  folder itself and answer a missing file with `index.html`), and `public/_headers` must hold no
  rule for it (Pages applies that file to the fallback page too).
- **CSP.** The page needs nothing new: `worker-src 'self'` already covers the worker file, and
  jsDelivr was never on the list. A file worker takes its policy from its own response, and
  `/assets/*` sends none.
- **Updating Pyodide** changes the browser and the backend together: set the new exact version in
  `package.json`, `npm install`, read the release notes, run `npm run build` (it stops and prints
  the new hashes), copy them into the pin, then run the tests below. The folder name carries the
  version, so the old files' year-long cache never serves the new runtime.
- **Tests.** `tests/edge/pyodideRuntime.test.ts` (the pin against the installed package, the build
  gate, the Function, `_headers` / `_routes.json`, the CSP, the built site) and
  `tests/e2e/python.runtime.spec.ts` (real Python in a browser with every request watched;
  `node scripts/layout-smoke.mjs` runs it on pull requests).

## Acting cards settle (CHAT-0)

Cards that act for the user record what happened, so a reload, a remount or another device never offers the same
action twice.

- `calendar_event_draft` and `clarify` record their outcome on `ChatTurn.artifactState` through
  `ArtifactTurnsContext` (`components/chat/artifacts/ChatArtifacts.tsx`). `artifactState` is an additive persisted
  field and rides `chat_sync`.
- An outcome belongs to what the card would do, not to where it stands (`components/chat/artifacts/cardOutcomes.ts`):
  an event by its calendar, name and start, an edit, a delete or an RSVP by its event, questions by their words, a
  board change by its id. So a card that moves while the answer is arriving, a Retry, another answer version and a list
  that repeats an added event all show it as added. Outcomes saved before this name only their place and are read
  through the card that stands there. A new card that acts gets its identity in `cardIdentity`.
- Add all holds every event of its run from the first write to that event's own (`beginArtifactWrite`), so another card
  of the answer never offers one that is still waiting its turn.
- Calendar writes `pending` before each write and the outcome after it, so an N-row batch makes N+1 saves.
- Inside a chat, a batch card reads its rows from the turn whenever it is not adding rows itself. A card remounted
  while an earlier view's Add all still runs shows "Adding n/N…" and never offers a row that view added, may have
  added, or is adding.
- A write whose answer never came back reads "may already be in your calendar".
- A settled card is one line (`SettledArtifactLine`) with no controls and no widget chrome (D3). The line wraps (never
  an ellipsis). It takes focus when its card settles from its own action (Confirm, Add all, Send answers), unless
  focus has moved elsewhere (settle §5.8).
- The settled calendar line keeps one plain "Open" link to the event (navigation only, no action; lead decision S2a,
  reading D3's renders/media allowance onto calendar cards).
- Content widgets never settle.
- With no chat view mounted, a chat stays hot only while a write may still arrive.
- The gallery (`components/chat/ComponentGallery.tsx`) shows every settled state, plus the "still adding from an
  earlier view" state.
- Deferred (S2a lead decision): an idempotency key on the connector write route
  (`POST /api/connectors/connections/:id/mutate`) is ask-first connector write behaviour and is not built; until then
  the `pending` mark is what stops a second write. The rest of the settle work (edit confirm and Undo, Retry on the
  last turn only, a compact agent activity line) is DS-5.

## How to add a new widget — checklist

1. **Declare the data type** in `apiTypes.ts` (an `XxxArtifact` interface; include
   optional `palette?` and `density?: 'compact' | 'detailed'` if the AI should style it).
2. **Build the renderer** under `components/chat/artifacts/`, composed from the kit
   (`import { Surface, useCompact, resolveTheme, ... } from './kit'`). Calm-studio
   style only — see the do/don't list above.
3. **Register it** in `ARTIFACT_RENDERERS` (`ChatArtifacts.tsx:42`). If it has a real
   compact layout, add the type to `DENSITY_AWARE_TYPES` (`:77`); if it's large or
   interactive, add it to `FULL_WIDTH` (`:161`).
4. **Add a gallery demo** to `GALLERY_DEMOS` in
   `components/chat/ComponentGallery.tsx` with the `type` field and realistic
   sample data. This is mandatory. Dates come from `components/chat/gallery/demoDates.ts`
   (days from today), so a sample never reads as overdue or finished. People see it as a
   tile on the widget wall, so give the type a plain name, one line and what it helps with
   in `gallery/widgetCopy.ts`, and an example in `EXAMPLE_PROMPT` (`widgetStudioMeta.ts`).
   A settled or error state gets `state: true`, which keeps it in the Developer view.
5. **Coverage test:** `components/chat/gallery.coverage.test.ts:9-18` fails CI if any
   `ARTIFACT_TYPES` entry lacks a matching `GALLERY_DEMO_TYPES` entry (or vice versa).
   Run `npx vitest run components/chat/gallery.coverage.test.ts`.
6. **(If a model should emit it)** add the producing tool in
   `server/src/ai/tools/registry.ts` (returning `artifacts: [{ type, data }]`) and a
   catalog entry in `toolCatalog.ts` so smart-routing and the Tools dashboard know it.
7. **(If it's a pure live-data snapshot)** consider the refresh allowlist — see
   `docs/features/live-widgets.md`.

## Gotchas

- `artifact.data` is `unknown` end-to-end; renderers must tolerate partial payloads.
  `ArtifactBoundary` catches render crashes, but prefer defensive coercion.
- Density defaults to `'detailed'` outside a `WidgetFrame` (gallery panels, tests) —
  `kit/density.tsx:21-22`.
- localStorage writes are wrapped in try/catch everywhere (private-mode Safari):
  preferences silently don't persist, nothing throws.
- `FULL_WIDTH` only matters when a message carries ≥2 artifacts; a single artifact
  always renders full width (`ChatArtifacts.tsx:163-175`).
