# Chat widget system (component library)

The chat renders typed "artifact" cards — weather, markets, maps, courses, itineraries —
instead of walls of text. This doc covers the full pipeline (server tool → renderer),
the design language, the Primitive Kit, dual density, resize, theming, the complete
artifact type table, and the checklist for adding a new widget.

## Pipeline: tool → artifact → renderer → frame

1. **A server tool returns artifacts.** Every tool implements `ChatTool.execute()` and
   may return `artifacts: ChatArtifact[]` on its `ToolExecResult`
   (`server/src/ai/tools/types.ts`). An artifact is just `{ type, data }`.
2. **The chat loop stamps origin.** `runChat` in `server/src/ai/chat.ts` collects
   artifacts from tool calls and stamps each with the call that produced it,
   `{ ...a, origin: { tool, args } }`, for models that call tools themselves and for those that write the call as JSON.
   The `origin` powers live refresh (see `docs/features/live-widgets.md`).
3. **The contract type.** `ChatArtifact` in `apiTypes.ts`: a `type`, its `data` (unknown) and the optional `origin`.
   `type` keys the client renderer; the loop and storage never
   change when a new artifact type is added.
4. **The renderer registry.** `ARTIFACT_RENDERERS` in
   `components/chat/artifacts/ChatArtifacts.tsx` maps each `type` string to a
   React component. `ARTIFACT_TYPES` is its key list, used by
   the gallery coverage test. A type that is not in it draws nothing.
5. **Boundary + frame.** Every artifact renders inside `ArtifactBoundary` (malformed
   `data` degrades to a small notice, never a blank message), then inside `LiveArtifact` (its live refreshes),
   which wraps the card in `WidgetFrame`.
6. **Layout.** `WidgetGallery` lays out all cards of one answer: side by side where they fit, the wide ones
   (`WIDE_IN_GALLERY`) under each other, and more than two rows as a row to swipe
   ([`widgets.md`](../design/widgets.md), "Several cards"). What to do next (`next_routes`) always stands under the others.

## Design language: calm, and part of the answer

The rules for widgets (flow, glance, type, motion) are in [`docs/design/widgets.md`](../design/widgets.md), the icons in
[`docs/design/icons.md`](../design/icons.md). The styles are in two files:

- `components/chat/studioDesign.ts`: the recipes for the whole chat shell (surfaces, `HAIRLINE`, `SHADOW_SOFT`, radii,
  `INK`, `MUTED`, `PANEL`, `PRIMARY_BTN`, `MENU`) and the ones for cards (`WIDGET_TITLE`, `WIDGET_LEAD`, `WIDGET_FIGURE`,
  `WIDGET_BODY`, `WIDGET_LABEL`, `WIDGET_CAPTION`). Each reads the `--ds-*` tokens of `index.css`, so light, dark and a
  skin follow by themselves.
- `components/chat/artifacts/kit/Surface.tsx`: the card shell every widget sits in: a light hairline, the panel radius
  and no shadow, optional header, right and footer slots, and a `plain` tone with no edge for a glance that reads as
  part of the answer. The `accent` prop is accepted and draws nothing: a card's identity comes from its content (series
  colours, status chips), never its edge.

**Do**
- Compose from `Surface` and the kit, and take type, ink and lines from the recipes.
- Use `SurfaceTitle` and `SurfaceSubtitle` for headers, `SurfaceBody` for the padding.

**Don't**
- No colour, radius, font size or layer written out in a card: use a token or a recipe.
- No legacy comic styles inside chat widgets: no `border-2 border-black`, no
  `shadow-comic`, no `font-display` / `font-comic`, no hard offset shadows, no
  brand-yellow.
- No charting libraries. Charts are inline SVG from the kit.

## Primitive Kit API

From `components/chat/artifacts/kit/index.ts`:

| Export | What it is |
|---|---|
| `Surface`, `SurfaceBody` | The card shell (header, right and footer slots, `tone`, `onOpen`) and the padding inside it. |
| `SurfaceTitle`, `SurfaceSubtitle` | Standard quiet header text (semibold ink title, small muted subtitle). |
| `Glance`, `GlanceRow`, `GlanceGrid`, `GlanceStrip`, `GlanceColumns`, `GlanceMeta`, `FactList`, `LongBody` | The parts of a glance and of a full card. They size themselves by the card, not by the screen (`widgets.md`, "The glance"). |
| `LinkGroup`, `PeekLine`, `usePeek`, `useLinked` | Parts of a card that light each other up, and the peek: a fact's detail in the place of the sentence above. |
| `useCardFrame`, `useSharedScale` | Where the card stands (an answer, a board, the expanded view) and one scale for cards that show the same quantity. |
| `Expandable` | Shared "More / Less detail" disclosure footer so every card expands identically. |
| `DensityProvider`, `useDensity`, `useCompact` | Widget density context (`'compact' \| 'detailed'`); `useCompact()` is the common branch (`kit/density.tsx`). |
| `WidgetDensity` (type) | `'compact' \| 'detailed'`. |
| `LiveDataContext`, `useLiveData`, `LiveDataApi` (type) | Live-refresh context — whether the card can be read again, when it was, `refresh` and `retry` (`kit/liveData.ts`). |
| `Chart` (+ `ChartPoint`, `Candle`, `ChartVariant`), `MultiLineChart`, `BarPlot`, `RangeBand`, `RangeBars`, `RangeTrack`, `ScatterPlot`, `PiePlot` | Interactive SVG charts that are all read the same way (see Charts below). |
| `Sparkline` | Mini line and shade without axes, for KPI tiles and table cells. `interactive` lets a pointer or the arrow keys read it; the card says the value. |
| `RadialGauge`, `LinearGauge`, `Compass`, `SunArc` | SVG gauges (UV/AQI/humidity/pressure, wind compass, sunrise arc); themeable, reduced-motion aware. |
| `RangeTabs` | Segmented control: the 1D/1W/1M timeline selector. |
| `SymbolLogo`, `WeatherIcon`, `DOMAIN_ICONS` | Company marks, weather signs and the drawn icons for a subject (`icons.md`). |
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
the card. One line under it, always the same height, says how fresh the numbers are, or that a refresh failed, with
"Try again". With a mouse its controls (Refresh, Add to dashboard, Expand, `compact` ⇄ `detailed`) show in that line while
the card is pointed at or focused; with a finger there is one 44 px More button.

- **Density-aware cards** implement a real glance layout by branching on
  `useCompact()` / `useDensity()`. They are listed in `DENSITY_AWARE_TYPES`
  (`ChatArtifacts.tsx`).
- **Everything else** still gets a working compact mode: the card's first whole lines, then a row that says what else is
  inside ("4 questions, 1 tip") and shows all of it (`kit/preview.ts`). So every widget has two sizes even before a
  bespoke compact design.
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
- `resolveTheme({ palette?, accent?, trend? })` (`theme.ts`): an explicit
  `accent` hex overrides the palette; a numeric `trend` auto-picks bull/bear/neutral
  (finance). Unknown palette names **fall back to brand instead of throwing** — the
  model supplies `palette` as a free string.
- The AI recolors a card by emitting `palette` (and/or `accent`) in the artifact data;
  cards pass it through `resolveTheme` and use the result for lines, fills and active controls.
- `withAlpha(color, alpha)` makes translucent fills for chart areas and soft tints: a hex
  becomes rgba, a token (or any other CSS colour) becomes a `color-mix()` over transparent,
  so a tint never needs a hex. Canvas games read the tokens' computed colours
  (`kit/game/useThemeColors.ts`), because a canvas cannot read a CSS variable.

## All artifact types

From `ARTIFACT_RENDERERS` in `ChatArtifacts.tsx`. **Glance**: the type is in `DENSITY_AWARE_TYPES` and draws a compact
version of its own. **Wide**: it is in `WIDE_IN_GALLERY` and takes the whole line beside other cards.
`tests/config/docsIndex.test.ts` compares this table with the three lists.

| Type | Component (components/chat/artifacts/) | What it renders | Glance | Wide |
|---|---|---|---|---|
| `weather` | `WeatherStation.tsx` | Flagship weather station: animated sky, gauge grid, hourly chart, 7-day, AQ/pollen, sun arc, map. | yes | yes |
| `image_results` | `ImageResults.tsx` | Pictures found or made. The glance: a strip that fills the line, with how many, of what and from where, or one picture beside its words. The full card: rows that fill the width, each picture in its own shape with its space reserved and the first row loaded first, the source and its licence under each, and only those with a licence on request. A picture that does not load gives up its place and is named with its page. The viewer (swipe, pinch, wheel, keys) has the size, the page, the licence and author, "Copy credit", "Find more like this" and "Use in my next message" (a made picture is attached; one on another site goes in as its link, because a page may not read another site's file). Older turns' `images` become this card through `TurnImages.tsx`. | yes | yes |
| `screen_title` | `ScreenTitleCard.tsx`, `EpisodePlot.tsx`, `Trailer.tsx` | A film or a series. The glance: when the next episode is, or who made the film, beside its picture, with every episode's rating as a dot or the critics on one scale. The full card: the trailer in place (looked for only on a press, and only a video that calls itself a trailer of this title is played, in the shared player), all episodes compared by season with their list, who rated it and from how many reviews, where it was first shown and which services have a page for it (never a promise that it plays there), and the cast with their faces where the source has them. Answers saved before there were episodes and critics draw what they have. | yes | yes |
| `video_results` | `VideoResults.tsx` | Videos that play in the answer (YouTube and Vimeo, on the site that sets no cookies, only after a press). The glance: the best match, why it was picked, its chapters to scale with the one that was asked about, and the others in a slim row. The full card: a player with chapters, speed, wide view, corner picture and keys, what it covers in its maker's words, "Ask about this video", and all of them compared by length and age. One that is gone or stays on its own site says so before a press. One player for the whole app (`components/chat/video/playerStore.ts`): it goes on in a corner while the chat scrolls or another part of the studio is open. | yes | yes |
| `map` | `MapArtifactCard.tsx` | Interactive inline map with markers (expandable to side panel). | yes | yes |
| `directions` | `DirectionsCard.tsx` | The way between places: drive, walk or bike, with times and other routes on one map. | yes | yes |
| `news_results` | `NewsDigest.tsx` | Front page: a lead with its picture and how other outlets put it, the other stories in columns, one row per story with its outlets, live topic chips. Compact is three whole headlines. Resting on a headline shows its first lines; a story opens in the reading room (`ArticleReader.tsx`, `NewsReader.tsx`, parts in `news/`): own type and paper, find, listen, quotes with their source, save to the Library, and open versions of a story its site keeps closed. | yes | no |
| `places_results` | `PlacesResults.tsx` | Local-pack place list (photos, hours, distance) + map. In a saved chat, places from Foursquare are names and links with a press that looks them up again (`shared/places/keep.ts`). | yes | yes |
| `stock_quote` | `MarketCard.tsx` | Market quote: price, trend pill, interactive chart, fundamentals drawer. | yes | no |
| `stock_comparison` | `ComparisonChart.tsx` | Up to six shares, coins or commodities on one scale, and how much they move together. | yes | yes |
| `react_component` | `LiveComponentCard.tsx` | A small tool the model wrote, started right in the chat in a sandboxed frame. | yes | yes |
| `code_studio` | `LegacyCodeStudioCard.tsx` | Only in chats saved while the app had a code studio: says what the card was. | yes | yes |
| `swarm_trace` | `SwarmTraceCard.tsx` | Agent-swarm run trace: agents, findings, verifier confidence. | yes | yes |
| `agent_activity` | `AgentActivityCard.tsx` | What the assistant looked up for this answer, step by step. For developers in the gallery. | yes | yes |
| `chart` | `ChartCard.tsx` | Universal schema-driven viz: line/area/bar/pie/donut/scatter. | yes | no |
| `metric_board` | `MetricBoard.tsx` | KPI tiles with big compact numbers + sparklines. | yes | no |
| `data_table` | `DataTableCard.tsx` | macOS list-view table: sortable, typed cells (currency/percent/sparkline/badge). | yes | no |
| `market_heatmap` | `HeatmapCard.tsx` | Green→red tile grid, optional cap-weighted treemap sizing. | yes | no |
| `finance_terminal` | `FinanceTerminal.tsx` | Flagship composite terminal: focus quote, indices, watchlist, heatmap, news rail. | yes | no |
| `recipe_card` | `RecipeCard.tsx` | A saved job. The glance: what it makes, what it asks for and what a run counts as, before Start. The full card: its helpers, the tools and connections it uses, fields to fill in, and its instructions. | yes | yes |
| `recipe_run` | `RecipeRunCard.tsx` | A saved job that ran. The glance: what came of it. The full card: what it started with, what it did and how often, its sources, how long it took, and what it made; a run that failed says so in words. | yes | yes |
| `research_report` | `ResearchReport.tsx` | Deep-research header: depth, sub-questions, sources gathered/read. | yes | yes |
| `quiz` | `Quiz.tsx` | Questions of several kinds (one, several, true or false, order, pairs, a number, a word), one at a time or all. Each answer says why it is right, with its source; the result says what to look at again and offers exactly that; tries are kept. | yes | yes |
| `document` | `DocumentCard.tsx` | AI-authored document rendered inline with download/print (.md/.html/PDF). | yes | yes |
| `flashcards` | `Flashcards.tsx` | Spaced repetition: each card says when it comes back. Either side first, typed answers, keys and swipe, read aloud, and the days behind and ahead on one strip. | yes | yes |
| `sql_exercise` | `SqlPlayground.tsx` | An SQL editor on a database of its own on the server. Tables to look into, the rows compared with the answer in words, hints one at a time, a solution after a try. | yes | yes |
| `resource_bundle` | `ResourceBundle.tsx` | Multi-file kit with per-file and .zip download. | yes | yes |
| `files` | `FilesCard.tsx` | Files a script made (`run_python`), to keep: Excel, Word, slides, PDF, CSV, pictures, zip. A look inside each, one download per file or all as a .zip, and "Use in my next message". See "Files a script makes" below. | yes | yes |
| `deck_draft` | `DeckDraftCard.tsx`, `deck/` | A slide deck (`deck_create`). The model writes what each slide says and proves; one layout engine (platform-core `layoutStory`) picks and fills the layout, sets long words smaller or moves them to a second slide, and the same finished slides are drawn here, shown full screen and written to the PowerPoint and PDF files (`deck/deckFiles.test.tsx` compares the boxes). Nine looks to change at once; words changed on the slide; reorder, copy, leave out, delete, with undo; notes, the show with the next slide, notes and a clock; "Redo this slide" and "Add a slide" ask in the chat, and what comes back goes in the deck with one press. Changes stay in the browser (`ds.decks.v1`). Compact is the opening slide with what the deck argues, and a look through every slide. | yes | yes |
| `comic_idea` | `ComicIdeaCard.tsx` | A story in a few panels, ready to open as a new comic. | yes | no |
| `comic_status` | `ComicStatusCard.tsx` | A comic's pages as they stand, and what it waits on. | yes | no |
| `code_exercise` | `CodePlayground.tsx` | A small editor that runs JavaScript and Python in a sandboxed Web Worker, with checks in words, hints one at a time, an error that says its line and what it means, and a solution beside your own code after a try (Python via Pyodide, served from our own origin and pinned by hash — see "Python runtime" below). Run, Copy and Reset are 44 px on touch, the ⌘/Ctrl + Enter hint hides there, and Reset offers Undo, in its toast and in the button itself (it turns into Undo reset, so keyboard focus stays on it), until the next edit (`chat-composer.md`). | yes | yes |
| `generative_ui` | `GenerativeUICard.tsx` | Agent-composed layout from a whitelisted block tree of kit elements. | yes | yes |
| `design_3d` | `Design3DCard.tsx` | A physical object as named parts, drawn live in 3D with engine reports (`docs/features/design-3d.md`). Tool `build_3d_design`; opens in the side panel. | yes | yes |
| `dashboard` | `DashboardCard.tsx` | Customizable widget board on plain surfaces, light and dark, with live widgets you can drag. | yes | yes |
| `live_board` | `LiveBoardCard.tsx` | A board made in the chat: its tiles, and the way to open and keep it. | yes | yes |
| `learning_path` | `LearningPathCard.tsx` | The steps of a topic on one trail: where you stand, what is next and why. Each step opens its lesson, quiz or exercise in the chat (see `guided-learning.md`). | yes | yes |
| `itinerary` | `ItineraryCard.tsx`, `itinerary/` | One day out as a line of time: when to leave for the next stop, what is closed or too tight, what moves when you run late, rain, the map. Trips saved earlier keep their days (see `travel-planner.md`). | yes | yes |
| `ticker_tape` | `TickerTape.tsx` | Live scrolling market strip (marquee + readable rows); pauses on hover, static under reduced motion. | yes | yes |
| `market_sentiment` | `MarketSentiment.tsx` | Fear and greed gauge for crypto (alternative.me, set once a day) with the past month. CNN's index for shares is linked, not read; saved chats may still hold its gauge. | yes | no |
| `yield_curve` | `YieldCurveCard.tsx` | US Treasury par yield curve morphing today ↔ 1M ↔ 1Y ago; 2s10s spread + inversion badge. | yes | no |
| `portfolio` | `PortfolioCard.tsx` | Live-priced holdings: totals + day/total P&L, allocation donut, holdings table. | yes | yes |
| `whats_changed` | `WhatsChangedCard.tsx` | Agent changelog "since you last looked": weighted rows, kind icons, delta pills. | yes | no |
| `boarding_pass` | `BoardingPass.tsx`, `pass/` | What to do next for a flight, by the clock of each airport: when to be at the gate, seat and terminal large. The pass the airline sent can be kept on the device as a picture or its code and shown full screen at the gate; the card never draws a code of its own. | yes | no |
| `currency_converter` | `CurrencyConverter.tsx`, `currency/` | Type on either side, a table of handy amounts to keep or share, the year with where today stands in it, and what a card fee adds. | yes | no |
| `departure_board` | `DepartureBoardCard.tsx`, `departures/` | What leaves next and when to start walking: a line of minutes, filters by line and direction, the stops of a ride, delays against the timetable. Hidden once too old. | yes | yes |
| `flight_status` | `FlightStatus.tsx`, `flight/` | Where the flight stands: each time by its airport's clock, planned beside expected, gate and belt, how far it is, and which of its figures are estimates. | yes | yes |
| `flight_results` | `FlightResults.tsx` | Fares compared by price, time and stops. | yes | yes |
| `trip_budget` | `TripBudget.tsx`, `budget/` | What is left for each day, spending day by day against the plan, kinds that light each other up, and what was not counted and why. | yes | no |
| `trip_board` | `../trip/TripBoardCard.tsx`, `../trip/` | A whole trip: slide the dates, and fares, rooms, weather, opening hours, days and the budget follow (`travel-planner.md`). | yes | yes |
| `local_cheatsheet` | `LocalCheatsheet.tsx`, `phrases/` | Phrases by moment, said aloud by the device's voice or shown large to somebody, emergency numbers from the checked list and then Wikidata, plugs from Wikidata, and tips. | yes | yes |
| `loyalty_wallet` | `LoyaltyWallet.tsx`, `loyalty/` | Points and miles by programme: what runs out first, how far the next tier is, and what an award gives for each point beside the cash price. | yes | no |
| `widget_stack` | `WidgetStack.tsx` | A few live cards together: a line for each, opened with a press. | yes | yes |
| `world_clocks` | `WorldClocks.tsx` | Ticking analog+digital clocks per zone, sleep shading, "good time to call" window. | yes | no |
| `packing_list` | `PackingListCard.tsx` | Interactive packing checklist; check-offs persist locally (`ds.packing.v1`). | yes | no |
| `product_finder` | `ProductFinderCard.tsx`, `products/` | Models that fit a need, side by side: the budget and what matters are sliders, and the order moves at once with a sentence that says why the first leads and what the second does better (`shared/products/rank.ts`, the same code on the server). Each spec, quote and offer has its link; what no page says is said and counts neither way. With one product: where its price stands among the shops. Choices stay in the browser, for the account that made them (`ds.products.v1`); prices older than ten minutes are hidden and asked for again when the card is in view (`shared/products/keep.ts`). | yes | yes |
| `recall_watch` | `RecallWatchCard.tsx`, `recalls/` | Is something you own on an official recall list: notices by how well they fit, with the reason, the hazard, what to do now and the official link; a model typed on the card is compared at once; your own list of things checked with one press, kept on this device and not in the account. Compact is one answer to read, or one row a thing. | yes | yes |
| `medicine_leaflet` | `MedicineLeafletCard.tsx`, `medicines/` | The official US label of a medicine in parts, with the boxed warning always in view and the emergency number of the person's country on top. For two to five medicines, the exact sentences where one label names another, with a link and a date; silence is never shown as safe. A word to find in the labels, both versions and other makers' labels, the shortage list on a press, and the person's own list on their device. When no label has the strength, form or mix that was asked for, it says so and lets the person pick one. Compact is one part at a time, the strongest sentences of a pair, or a row for each pair. | yes | yes |
| `car_chooser` | `CarChooserCard.tsx`, `cars/` | Two to four cars, or one looked at closely. Sliders for the miles, the share in town and the prices of fuel and power move what each car costs a year at once, with a mark where the cheapest one changes and a line chart that crosses there (`shared/cars/cost.ts`, the same code on the server). Side by side: official fuel use, crash tests, recalls, owner reports. For the car pressed: which years to avoid, as bars by model year over a grid of parts, each count opening the reports behind it; recalls with links; crash stars by seat; what to ask a seller. A price, insurance or a fuel use nobody lists can be typed. Money is ink only. Compact is a bar for each car with the miles to slide, or the model years as bars for one car. | yes | yes |
| `rent_or_buy` | `RentOrBuyCard.tsx`, `homes/` | The first year buying comes out ahead of renting. Both paths are drawn as what an average month costs if you leave in that year, with the crossing marked; the three assumptions that move it most are sliders, each with how much it moves the answer and a mark where the answer turns (`shared/homes/rentOrBuy.ts`, the same code on the server). Every figure can be typed or dragged and says where it came from: yours, an official table with its date, a past average used as a guess for the years ahead, or a guess to change. Where no loan rate is known (outside the US) no year is named: the card says up to which rate buying costs less, and asks for the rate. Two more views use the same sums: what a month pays for, and one loan with extra payments. US income tax is a switch, off by default. Up to four sets of figures can be kept side by side. What is set stays in the browser and belongs to the account that set it (`ds.homes.v1`, `artifacts/ownRows.ts`; the rule is in `services/board/owner.ts`). Money is ink only, and nothing on it is advice. Compact is the answer with one or two sliders. | yes | yes |
| `sky_tonight` | `SkyTonightCard.tsx`, `sky/` | The sky over one place on one night: the whole sky as a map, or the way you face, exact to a small part of a degree and turned with the hour, by hand or with the arrow keys. A light that is pressed says in plain words where to look, how high in fists, and until when; a dashed line shows where it goes, and a small drawing shows what a telescope makes of it (how far the rings of Saturn are open, how much of Venus is lit, where the moons of Jupiter stand at that hour). Under the map the night lies on one clock: how dark, how much cloud, the best hour, and a line for everything that is up. Then the Moon, the lights, the space station, and dates ahead that open their own night. Every night is worked out on the device in a worker (`shared/sky/`, the same code on the server), so only another place asks the server again. How dark the person's own place is changes how many stars show and stays in the browser (`ds.sky.v1`). The map is dark in both themes, with its own inks in `sky/sky.css`. Compact is one sentence, the sky you face, the hour to drag and what is up. | yes | yes |
| `pnl_calendar` | `PnlCalendar.tsx` | Good and bad days on a calendar, with the best and worst. | yes | yes |
| `debt_clock` | `DebtClock.tsx` | The last published figure, an estimate counting on from it (said to be one), and who it is owed to. | yes | no |
| `game_deals` | `GameDealsCard.tsx`, `games/` | PC games with their art first. A bar for each price runs to the full price with a tick at the lowest ever, so a good sale is seen at once; the verdict is words made from those two known points, never a price line. A price ceiling, a rating and an order narrow the list as they move, and start where the question put them; what is set stays in the browser, for the account that set it (`ds.games.v1`). When the list has another edition than the one asked for the card says which, and games with a name like a missing one are offered to look up. A game opens in place with every store, its ratings, when the lowest was, and a target price to keep; the person's own list puts the games that reached their price first and is checked when it is opened, never in the background. Every link goes through CheapShark, which is credited. Prices are US prices and the card says so. Compact is the best few, or one game with its two prices. | yes | yes |
| `evidence_board` | `EvidenceBoardCard.tsx`, `evidence/` | What was found for a claim, against it and unclear, on one spine: every quote stands word for word on its page and opens it in the source panel, with who said it, when, what kind of source it is and why it carries that much. The answer, the strength and the order are plain sums (`shared/evidence/strength.ts`, the same code on the server); one story on many sites counts once, one government is one voice, a body on its own conduct is never rated strong, and a withdrawn paper never counts and is never quoted in the glance. A paper that could not be looked up is marked. A quote with a "not" or a "but" in it is never cut short. Kinds and strength can be narrowed down and a quote moved or left out, and the answer follows at once; those choices stay in the browser, for the account that made them and for that quote of that page only (`ds.evidence.v1`). When nothing of weight stands on the other side it says so and folds that side away. Compact is the answer in one sentence, a mark for every separate source, and the strongest quotes. | yes | yes |
| `book_finder` | `BookFinderCard.tsx`, `books/` | Books as a table of covers that narrows by length, language and free copies as the controls move; a book opens in its place with its editions (pick one by cover, year and language and the length, the day you finish and the links follow it), a free recording that plays here, and every honest way to get it. A free text opens in the app's reader, and says in which language it is and that it is free in the USA. For a remembered line it is a list of passages with the matching words marked. Compact is one book to start with and the next ones beside it. | yes | yes |
| `reading_shelf` | `ReadingShelfCard.tsx`, `books/` | The person's own shelf (`reading` in the personal data, `shared/board/data/reading.ts`): pages logged with a slider or typed, the day a book ends at the pace that book is read at (the first page typed is only the place to start from), a book read again as a new reading, boards of spines as thick as the books (put in order by dragging, by the arrows, or with Alt and an arrow key), what to read next by length and mood, pages by week and a goal for the year. What the assistant suggests waits for a press. | yes | yes |
| `cook_along` | `CookAlongCard.tsx`, `cook/` | One recipe to cook from: servings, or "I only have 300 g", scale every amount in the list and in the steps; as written, metric or cups, ingredient by ingredient; ticks, foods to avoid marked wherever they are named (a dish is never called safe), swaps for what is missing or for a diet, the official inside temperature with its link, and when to start to eat on time. The cook screen (the expanded view) shows one step at a time in large type, keeps the screen awake, reads aloud with the device's voice and runs several named timers that survive a reload and ring while the page is open and the screen is on, which the card says. What is missing goes to the shopping list of `my_kitchen`. For "what can I make" it is a list of real recipes that orders itself by what is missing. Choices stay in the browser (`ds.cook.v1`); no price, no server timer. Compact is the dish, or the step you are at with its timers. | yes | yes |
| `trip_countdown` | `TripCountdown.tsx` | Live D/H/M/S countdown hero with destination weather strip + prep list. | yes | no |
| `goal_tracker` | `GoalTracker.tsx` | A goal against its plan: the plan as a line, what you wrote down over it, days ahead or behind, the date at this pace, and steps to tick (`ds.goal.v1`). | yes | yes |
| `code_review` | `CodeReviewCard.tsx` | /code-review verdict card: severity-grouped findings, file:line chips, suggested fixes. | yes | yes |
| `live_monitor` | `LiveMonitorCard.tsx` | Something you follow. What changed since you last looked, each reading, and a figure to hear about. Reads again on Refresh or when you come back after its interval, never on a timer; the card inside follows the density. | yes | yes |
| `macro_tiles` | `MacroTiles.tsx` | Inflation, jobs and rates, with the next release date. | yes | yes |
| `econ_calendar` | `EconCalendar.tsx` | The releases coming up, and how the last ones came in. | yes | yes |
| `earnings_calendar` | `EarningsCountdown.tsx` | Which companies report next and what is expected. | yes | yes |
| `central_bank_watch` | `CentralBankWatch.tsx` | Interest rates on one scale, when they last moved and how far. | yes | yes |
| `company_filings` | `CompanyFilingsCard.tsx` | Sales, profit and cash as the company filed them, with every filing linked. | yes | yes |
| `clarify` | `ClarifyCard.tsx` | Questions answered with a press or in your own words. One question sends on the press; several open one after the other and can be changed before they are sent once. | yes | no |
| `next_routes` | `NextRoutesCard.tsx` | What to do when something could not be read: the best way as a button, the others as words after it. | yes | no |
| `launch_schedule` | `LaunchScheduleCard.tsx`, `LaunchRail.tsx` | The next rockets on one line of time, each as wide as its date is unsure. The first counts down in the reader's own zone, with the weather chance, the landing, and why a launch is on hold. | yes | yes |
| `sports_board` | `SportsBoardCard.tsx`, `SeasonStrip.tsx` | A club's season match by match (as tall as the goal difference) with its place in the table over it, the next match and the last meeting, results, and the table with everyone's last five. | yes | yes |
| `game` | `GameCard.tsx`, `games/` | Snake, brick breaker, 2048 and pairs: keys, swipe, pad or gamepad. Waits when it is out of sight, plays on the whole screen, keeps your tries. | yes | yes |
| `email_inbox` | `EmailTerminal.tsx` | Who waits for an answer, what is due, and the mail itself, opened in place. | yes | yes |
| `email_unread` | `EmailTerminal.tsx` | The same card with only the mail that is not opened yet. | yes | yes |
| `email_compose` | `EmailCompose.tsx` | A mail to go over: it says what is missing, and opens in the person's own mail. | yes | yes |
| `calendar_agenda` | `CalendarAgenda.tsx` | What is next, when to leave and where there is free time. | yes | yes |
| `calendar_event_draft` | `CalendarEventDraft.tsx` | An event shown in its day before it is added. Settles once it is (see "Acting cards settle"). | yes | yes |
| `email_draft` | `EmailDraftCard.tsx` | A designed mail as a computer and a phone show it, with every link and address to check. | yes | yes |

## The numbers to call (`HelpNow.tsx`)

When a message says that somebody took too much, may end their life, cannot breathe or is in danger, the numbers to call
stand right under it, above the answer. No model decides this: `shared/medicines/crisis.ts` reads the message in English,
Spanish, French, German, Portuguese and Hindi, so the card is there while an answer is slow, refused or failed, and for a
message that still waits to be sent. It never holds an answer back.

- **Numbers** live in `shared/medicines/emergency.ts` only, each with the official page it stands on and the day it was
  checked (`NUMBERS_CHECKED`). A country without such a page gets words, not a number. Read them again every year.
  The travel phrases card and the trip pages ask `shared/medicines/callNumbers.ts`: this list first, then Wikidata, never
  a number that was only told.
- **The country** comes from the time zone, then the language (`shared/medicines/place.ts`), is always named on the card
  and can be changed for the visit. When nobody can tell, the card says "your local emergency number".
- **Nothing is kept.** The card is worked out from the message each time it is drawn. Do not log it, store it or count it.
- **A new word** in the detector needs a line in both tables of `crisis.test.ts`: one that must bring the numbers up and
  one that looks like it and must not (a film, a saying, a question about history).
- A place that shows a message and its answer puts `<HelpNow text={message} />` between them and `<UnderHelp>` around the
  answer, so that a medicine card there does not say the same numbers twice.

## Files a script makes (`run_python` and the `files` card)

A script the assistant runs writes to `/output`; whatever it leaves there reaches the person.

| Piece | Where | What it does |
| --- | --- | --- |
| Tool | `server/src/ai/tools/runPython.ts` | Tells the model what works, collects the files, decides where each goes. Pictures alone are shown in the answer; anything else, or a mix, goes on the `files` card |
| Runner | `server/src/services/pyodideRunner.ts`, `services/python/` | One interpreter per turn, in a process of its own (`python/process.ts`) with a memory limit, no network and nothing of the server's. The scripts of one answer share variables, `/output` and `/work`; the next turn starts clean and the memory is given back |
| Packages | `server/assets/python/`, `services/python/packages.ts` | openpyxl, xlsxwriter, python-docx, python-pptx, reportlab, pypdf, seaborn and tabulate are our own files, with licences and SHA-256 in the README there. numpy, pandas, matplotlib, Pillow and lxml belong to Pyodide and are in the image too (`download.mjs`). All load only when a script imports them, also through `importlib` or because pandas needs them. A package that is not there is named, with what to use instead |
| Look inside | `services/python/harness.ts` (`look`) | Reads the finished file itself: rows and sheets, a document's opening, slide words, a zip's list. Plain totals in a workbook are worked out, since a file made by a script holds only the formula |
| Card | `components/chat/artifacts/FilesCard.tsx` | Names, kinds, sizes, the look, download, all as a .zip |

- **Where the bytes live.** In the artifact, as a data URI, like pictures and attached files: they are saved with the chat
  and still there after a reload or on another device. One answer holds about 6 MB. A file over that is named on the card
  with its size, and the model is told to make it smaller or to split it.
- **A corrected file replaces the first try** (`ToolExecResult.replaces`, `ai/tools/replaced.ts`), so an answer never shows
  both. A file of a script that stopped early is marked as possibly not complete until a later one succeeds.
- **Not on a board.** A board is kept in small browser storage, so the card does not offer it.
- **Tests.** `runPython.files.test.ts` (what goes where), `runPython.test.ts` and `pyodideRunner.test.ts` (the real
  runtime, every format), `services/python/packages.test.ts` (the shipped files against their hashes), `services/python/process.test.ts` (what
  that process can reach, and its memory limit),
  `FilesCard.test.tsx`, `chat.madeFiles.test.ts`.

## Python runtime (the `code_exercise` playground)

`CodePlayground.tsx` runs Python with Pyodide (CPython compiled to WebAssembly) in a Web Worker.
**The runtime comes from our own origin, pinned by hash. Nothing is loaded from a CDN.** It is built
and served the way the private voice model's engine is (`/ort/`, `voice-dictation.md`): no unpinned
third-party script runs in our origin.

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
   (`import { Surface, useCompact, resolveTheme, ... } from './kit'`). Follow the do and don't
   list above.
3. **Register it** in `ARTIFACT_RENDERERS` (`ChatArtifacts.tsx`). If it has a glance of its own, add the type to
   `DENSITY_AWARE_TYPES`; if it needs the whole line beside other cards, add it to `WIDE_IN_GALLERY`. Then add its row
   to the table above.
4. **Add a gallery demo** to `GALLERY_DEMOS` in
   `components/chat/ComponentGallery.tsx` with the `type` field and realistic
   sample data. This is mandatory. Dates come from `components/chat/gallery/demoDates.ts`
   (days from today), so a sample never reads as overdue or finished. People see it as a
   tile on the widget wall, so give the type a plain name, one line and what it helps with
   in `gallery/widgetCopy.ts`, and an example in `EXAMPLE_PROMPT` (`widgetStudioMeta.ts`).
   A settled or error state gets `state: true`, which keeps it in the Developer view.
5. **Coverage test:** `components/chat/gallery.coverage.test.ts` fails CI if any
   `ARTIFACT_TYPES` entry lacks a matching `GALLERY_DEMO_TYPES` entry (or vice versa).
   Run `npx vitest run components/chat/gallery.coverage.test.ts`.
6. **(If a model should emit it)** add the producing tool in
   `server/src/ai/tools/registry.ts` (returning `artifacts: [{ type, data }]`) and a
   catalog entry in `toolCatalog.ts` so smart-routing and the Tools dashboard know it.
7. **(If it's a pure live-data snapshot)** consider the refresh allowlist — see
   `docs/features/live-widgets.md`.

## Gotchas

- The `data` of an artifact is `unknown` end-to-end; renderers must tolerate partial payloads.
  `ArtifactBoundary` catches render crashes, but prefer defensive coercion.
- Density defaults to `'detailed'` outside a `WidgetFrame` (gallery panels, tests).
- localStorage writes are wrapped in try/catch everywhere (private-mode Safari):
  preferences silently don't persist, nothing throws.
