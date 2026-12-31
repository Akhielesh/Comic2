# One true price: one quote path, one formatter, real rates

Every price Comic Studio and the Images workspace show for a paid step is computed by one function from one price
book, and printed by one formatter. A Draw button, the Approve card it opens, the chip the director posts, the run
that draws it and the credit card that stops it all name the same figure. Planning, style ideas, the page re-check and
translation are priced from what those steps really cost. Governed people (DreamStream's allowance) still see only a
share of their usage, never `$` or cents, and no colour sits on or beside a price.

## 1. The price book

`shared/comic/priceBook.ts` `priceBookFromSources(sources)` (moved from the server's `models/pricing.ts`, which
re-exports it) builds one person's book:

| Figure | Rule |
| --- | --- |
| One image (`unit`) | max(live list + thinking + references, observed median): the person's last ≤ 20 same model / kind / resolution calls when n ≥ 3, else everyone's when ≥ 5 people (models.md §2.3). Null when there is no basis. |
| Page check (`qcUsd`) | max(the person's observed QC median when n ≥ 5, `QC_USD_PER_PAGE`). An observed median below the constant no longer lowers it. |
| Text rates (`text`) | the constants × max(1, observed factor) — §3. |

`sources` are the live catalog rows (merged with the registry), the observed medians, observed QC and the text rates.
The server loads them per request (`models/index.ts` `priceSourcesFor` → `createPriceBook`; bounded waits, never
throws: the registry list and the constants on any failure).

## 2. One quote path

- A unit price includes the model's thinking allowance (`thinkingUsd`, 1,000 tokens for Nano Banana 2.1 and 3: our
  judgement, `docs/MODEL_PROVIDERS.md` § Image generation).
- A comic quote includes the references a drawing of its kind usually sends (`expectedRefs`: page and cover 5, panel 4,
  edit 3, character sheet 2, place 1, style test 0; never more than the model takes). The counts are our judgement.
  Each costs the model's `perRefUsd`; a model whose maker publishes none (GPT Image) counts `REF_ALLOWANCE_USD`
  ($0.004, our judgement) and its basis says so. No caller counts references of its own, so every surface names one
  price. An observed median already includes them, so nothing is added to it. The run's endpoint limit
  (`jobs.ts` `unitQuoteUsd`) leaves them out: it bounds what an endpoint charges for the picture.
- `shared/comic/models.ts` `estimateJobs(jobs, tier, { …, prices })` is the image quote: Σ (unit + one check for page,
  edit and panel jobs) × count × markup unless own key. With a book each unit is the book's (`jobUnitUsd`, registry
  when it has no number) and the check is the book's (`jobQcUsd`); without one it is the registry quote byte for byte.
- `shared/comic/plan.ts` `quoteRenderPages`, `estimateDocJobs`, `unitPrice` and `summarizeBook` take `prices` and pass
  it through (anchor lines included). The server's `jobs.ts` `priceImageJobs` is exactly `estimateJobs` with its book.
- Text steps: `planUsd(pages, byok, prices)`, `styleDirectionsQuoteUsd`, `recheckQuoteUsd` (one vision pass at the
  book's QC) and the translation factor — server gates and chips, the director's summary and the client buttons.
- The director's summary prices pages, the cover and planning with the request's book when it is ready within 500 ms
  (`DIRECTOR_PRICES_WAIT_MS`), else the dated price list as before, so a cold catalog never slows a reply.

**The price sheet** — `GET /api/comic/models/prices` (owner bearer, text-limited, `private, no-store`) serves the
caller's sources as `PriceSheet { v: 1, at, sources }`: prices and bases only, never a note (notes are words, and
some name dollars). `services/priceSheet.ts` keeps one sheet per signed-in owner per page and builds the book with the
same `priceBookFromSources`. It reads when a view that quotes opens and the sheet is missing or older than 10 minutes,
and again after a drawing run settles (something was drawing, now nothing is: a new observation); concurrent asks
share one request, a failed read keeps the old sheet and waits 2 minutes, an account switch starts from nothing.
A run that settles while an older read is still on its way gets one more read once that one lands, so its costs are
never missed for ten minutes. Nothing reads on a timer. Until a sheet arrives a surface quotes the registry list, as
before.

`components/comicstudio/usage/useStudioPrices.ts` hands the book to every surface that quotes: the Pages tab (Render
all, Render selected, page and cover cards, the clip menu's Redraw / Make another cover / Write, the empty plan line), the Cast
and Style tabs, the page editor (draw, edit, re-check), the breakdown card, the progress card's Retry, the style
choice card, notice chips, the plan card, the chat's Cast card ("Draw N sheets"), the photo strip, drawer and card
("Make the sheet" / "Redraw sheet", `refs/refsModel.ts` `sheetHint`), the Format panel's redraw and per-page lines, the
Languages tab's "Redraw N pages" and "Textless cover", the timeline and version stack, History's quoted redraw, the
quality and style panels, and the model-status banner's "Try X instead" before any outage card exists (its per-image
figure and the redraw in its title: `reliability/options.ts` `bannerOptions` with the book, read only while the banner
prices its own options, so it names what the picker and the change_image_model approval will). The model picker's book (`models/priceBook.ts`) takes its numbers from the shared book over
the catalog rows. The Approve card (whole-book approval included), chips, the run and MA's credit card were already
server figures from the same book; translation's completion chips and the director's notes price the overlay redraw
and the textless cover with it too (`i18n/index.ts` `overlayFix`, `textlessCoverQuote`).

**Render all holds overfull pages back**, in its figure and its count, exactly as the server's plan check does
(`quoteRenderPages(…, { holdBack: {} })`, PD-1): the Pages header and the plan card. The button counts what it draws
("Render 4 pages", "Approve and draw 4 pages", "Draw 4 pages") and the price line says which pages wait and why ("page
3 is held back: too much text for its panels"). When every page left is held back there is nothing to spend, so there
is no draw button and no price: one muted line ("Pages 3 and 5 are held back: too much text for their panels. Fit the
words, or draw them anyway from the page."), the free "Use the layout that fits page 3" when one exists (the breakdown
card's own fix, `shared/comic/layoutFit.ts`; a doc patch, nothing drawn) and "Open page 3" (`board/HeldBackNote.tsx`); a
page's own Draw is an explicit draw, which the plan check never holds back.

`quotedUsd` on a tapped step is that figure; the server re-quotes with its own book and re-gates only when the fresh
quote is more than 15 % + $0.01 above it, which the shared book now makes rare. Every client control that spends sends it
(`tests/config/spendQuoteGuard.test.ts`; [cost-optimization.md § Honest prices on every button](cost-optimization.md#honest-prices-on-every-button)).

## 3. Text rates from what is really paid

Every text operation tags its calls in the usage ledger (`metadata.textOp = { id, kind, units, baseUsd }`, ids and
numbers only; `server/src/comic/billing.ts`):

| Kind | One operation | `baseUsd` |
| --- | --- | --- |
| `plan` | one whole-book planning pass (outline and chunks; a fresh plan or every page rewritten in place), units = pages | `PLAN_USD_PER_PAGE` × pages |
| `style_directions` | one proposal call | `STYLE_DIRECTIONS_USD` |
| `translate` | one language (translator chunks and review) | the plan's token estimate (provider cost, uncalibrated) |

The base is always the constant or the token estimate, never a calibrated quote, so a rate never feeds on itself.
A rewrite of some pages (`revise_pages`, a written insert) is not tagged: it sends the whole brief, cast and source for
one or two pages, so its cost per page says nothing about a whole plan's. A repair round (`writer.ts`
`completeStructured` sends a reply back once with its problems, and a whole plan whose page count is still wrong gets
one targeted repair after it) rides its operation's tag marked `repair: true` and is left out of the operation's cost:
the rate is one pass, and the planning quote bounds the repairs on top ("up to `PLAN_WRITER_PASSES` (3) times this" for
a whole plan, in the balance check and the draft's budget check too; twice for a rewrite of chosen pages). Page checks and re-checks use the observed QC median
(`comic_image_calls` kind `qc`, already recorded); a handmade book's re-check adds the cover its check reads
(`recheckQuoteUsd(byok, prices, handmadeQcExtraUsd(doc))`, the same figure as the draw's quote).

`server/src/comic/models/textRates.ts` reads the newest ≤ 1000 tagged `SETTLE` / `BYOK_SETTLED` rows of
`token_ledger_entries` from the last 30 days, once per 10 minutes per process (single flight, 5 s bound, a failed
read keeps the last batch and is retried after 2 minutes; quotes wait at most 1.5 s, then use what is cached). Then:

- an operation counts only when **every** call reported its provider cost (our own guess for a cancelled or timed-out
  call is billed but marked `providerCostReported: false`);
- factor = Σ cost ÷ `baseUsd` (repair calls left out), clipped to [0.1, 10] on both sides alike: a cheap complete
  operation is as real as a dear one, and one bad row only moves the median one step;
- per kind: the median of the newest ≤ 20 factors — the person's own when they have ≥ 5, else everyone's when those
  come from ≥ 5 people, else nothing;
- quoted = constant × max(1, median). Few observations → the constant; cheaper than the constant → the constant.

Translation also keeps its in-process calibration: the factor is max(1, observed, calibration). The "% of usage"
unit (`standardPageProviderUsd`) stays on the constants: it is a unit both sides convert with, not a quote.

The tags ride on the ledger's existing metadata. The read has its own partial index,
`server/sql/token_ledger_text_ops.sql` (`created_at desc` where `metadata -> 'textOp'` is not null; additive and
idempotent, apply by hand, with `concurrently` on a large ledger): without it, a read across everyone is a sequential
scan of the whole ledger, and once that outgrows the 5 s bound every read fails, so planning, style ideas and
translations are quoted at the fixed figures again (never under them, but no longer at what they really cost). A
failed read logs `comic_text_rates_read_failed` at error level with the last good read's time.

Gates and budget checks read the text rates from their own source (`jobs.ts` `textRatesWithin`, the same bounded call
the price sheet and the translation quote route make), never through the whole book: on a cold image catalog the
translation Approve card and the draft's planning budget check still use the observed rate the Translate button and
the chips showed, not the floor. Free actions' chips still take the request's book only when it is ready within
800 ms (else the list and the constants), so a cold catalog never slows them.

## 4. One formatter

`components/comicstudio/conversation/cost.ts` `costFormat(ctx)` prints every price: dollars ("≈ $0.07") for admins and
the person's own key; a share of the usage ("≈2% of your usage", "uses a little of your usage" while unknown) for
governed people. The board's `costFormatFor().quote` is `costFormat(ctx).approx` (0 reads "Free" everywhere); money
already spent keeps the board's per-call precision. The credit card's own-key figures go through the same format.

## 5. The Images workspace

`components/images/ImagePrice.tsx`, under Generate: the book's `jobQuote` on the route's model at the size Generate
sends, kind `image` (no page check, no comic observed median), with its references and the thinking Nano Banana bills
on top, × markup unless the person's own key pays. The server's hold counts the same references (`routes/image.ts`
`listFloor`), so it never starts under the line. GPT Image bills references by the token without a count per picture,
so with references the line ends "plus a little for your references". "≈ $0.04 an image on your OpenRouter key" ·
"≈0.4% of your usage an image" (governed) · "Each image uses a little of your usage" (governed, share unknown) · dollars for admins. Generating is a small paid step the person asks
for directly, so it starts at once and states its cost; Generate is described by the line (`aria-describedby`, set
only while the line is there: `useImagePrice`), and a screen reader hears "Each image costs about $0.04 on your
OpenRouter key." Hidden until the route is known and while the sheet is on its way (the registry list only if the read
failed); an unpriced model shows nothing. Muted ink.

## Left out

- A balance check before a standalone image (credit-safety.md covers comic steps).
- The board's spent amounts keep their 3-decimal precision; only prices are unified.
- Insights' cost analysis (what this comic's pages have cost, what the next one would on its model) keeps its own
  comic-level figures: it is analysis, not a quote for a step.
- Consistency-anchor lines: the client quotes them only where it already did (the breakdown's consistency view); the
  run draws anchors only when `COMIC_CONSISTENCY_ANCHORS` is on, which it is not today.

## Tests

`shared/comic/priceBook.test.ts` (floors, the wire sheet, round trip, malformed sheets),
`server/src/comic/models/textRates.test.ts` (few, many, outliers on both sides, genuinely cheap operations, repair
calls, own vs everyone, unreported operations, the cache, a failed or slow read, the index matching the read),
`server/src/comic/textRates.quotes.test.ts` (plan, re-check, style and translation quotes, the ledger tag on a whole
planning pass, a repair marked, a one-page rewrite untagged, text rates read from their own source),
`server/src/comic/writer.test.ts` (the repair round is marked on its request), `server/src/comic/billing.test.ts` (the tag, a guessed cost not reported),
`server/src/comic/onePrice.parity.test.ts` (the studio's quote from the served sheet equals the server's gate, chips
and `priceImageJobs`, a Render all with a page held back included; translation's overlay redraw and textless cover),
`server/src/routes/comicModels.test.ts` (the sheet route; governed: no `$`), `services/priceSheet.test.ts` (when it
reads, no timer, account switch, a settle during a read), `components/comicstudio/usage/onePrice.test.tsx` (every
surface hands its quote helpers the book and never prices from the registry or constants directly; the Pages tab and
the plan card name the book's figure with a page held back; the chat's Cast card labels and sends the book's figure;
the model-status banner's "Try X instead" and its redraw are the book's; governed reads a share), `components/comicstudio/board/PagesTab.test.tsx` (held-back pages: the count, the words, the
all-held-back line), `components/comicstudio/conversation/cards/cards.test.tsx` (the plan card's held-back page),
`components/images/ImagePrice.test.tsx` and `ImageWorkspace.test.tsx` (Generate is described by its price only while
the line is there).

## The Table read (TR-1)

`estimateTableRead` (shared/comic/priceBook.ts) prices the lines a recording would make: each line's words in, its
expected audio out (`TTS_SECONDS_MARGIN` 1.25 over the reading time, `TTS_AUDIO_TOKENS_PER_SECOND` 25), at the voice
model's rates (`ttsRatesPerM`: gemini-3.8-flash-tts is $0.50/$9 per million tokens until 2027-01-01, then $1/$18; an
unknown model as the dearest, $1/$20), × PLATFORM_MARKUP unless BYOK. The sheet's Approve, Update N lines and Do these
lines again quote it with the server's voice model (`caps.tableReadModel` when `COMIC_TTS_MODEL` names one), so the
quote matches; the server re-quotes with that model and the stale-quote rule applies. Each recorded line
settles to the tokens it used (`ttsCallUsd`). See [table-read.md](table-read.md).
