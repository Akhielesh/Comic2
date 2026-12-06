# Cost & Efficiency Optimization

Goal: lower token/API cost per comic without losing accuracy, using data we capture.

## What we capture (telemetry)

Every generation reserves + settles through the billing layer, writing a row to
`generation_cost_events` (and `token_ledger_entries`) with:
`operation, stage, provider, model, estimated_ct, actual_ct, billable_usd,
provider_cost_usd, is_byok, status, project/comic id`. For OpenRouter we record the
provider's **real** `usage.cost` (not a token estimate). See
`server/src/services/billingLedger.ts`.

## Analysis surface

`getComicCostReport(userId, comicId)` aggregates those events into
`{ totalActualCt, totalBillableUsd, totalProviderCostUsd, byStage, byModel, events }`.
The **Review/Export** screen now shows a **per-stage and per-model cost breakdown**
(sorted by cost) so the priciest stages/models are obvious — that's the optimization
analysis input.

## Optimization levers (ranked by expected impact)

1. **Batch panel generation** — generate multiple panels per image call (e.g. a 2×2
   grid) instead of one call per panel. Comics are mostly images, so this is the
   biggest lever (~up to 75% fewer image calls on dense pages).
2. **Trim per-stage context** — pass only the continuity each stage needs (relevant
   characters/world for the current scene) instead of the whole bible → fewer input
   tokens on script/world/panel/continuity calls.
3. **Right-size models per stage** — free/cheap text models for planning
   (script→scenes→panels→dialogue), premium image models only for final art / covers.
   The model selection + capability index already make this selectable.
4. **Cache & dedupe** — reuse identical sub-results (idempotency already exists for
   images); add prompt caching where the provider supports it.
5. **Avoid redundant re-analysis** — only re-run a stage when its inputs changed.

## Reading a handmade book (SpendKind `read`)

Reading a photographed book is one small text step (docs/features/handmade-books.md § Read), quoted by the same
function on the button and the server (`quoteHandmadeRead` → `estimateHandmadeRead`):

- **Image tokens are estimated per model** (`imageTokensFor`: Gemini 258 per 768 px tile with the 1120 floor, Claude
  w·h/750 after its resize, GPT 85 + 170 per 512 px tile), and `billedLlm` holds with that hint instead of the flat
  1100 per image. A 2048 px page flat on the reading model is 1,548 tokens.
- **Prices** are the dearest model of the vision role's chain ($0.825 in / $4.125 out per 1M tokens), locked to the
  server's text price table by a test. Per page about $0.013 provider (2,800 output tokens on a dense page), the cover
  about $0.007, the second look at unclear lines about $0.005, the order call about $0.003.
- **A book is read once**: each page's reading is keyed to its original, its cleanup recipe and the model, so a
  resume, Stop and pick up, or a second device never pays twice, and a page read again costs only that page. A
  picture page (no words) is a finished reading, a page too blurry to read is read again only when asked for by name,
  and the order call is skipped once the family has set the order.
- **Held while it runs**: the quote counts as spend under way (`holdPendingSpend`) until the read's one spend entry
  lands, so a budget is never crossed by a render started meanwhile.
- **The owner's example** (cover plus 7 dense pages): about $0.11 provider, about $0.14 charged (×1.3), worded
  *Read my book · ≈1% of your usage* for the allowance.

## A handmade book's cast and storyboard

- **The cast and the look cost nothing**: the child's figures are cropped and adopted as their sheets (`artSource:
  'artwork'`), so no sheet is drawn or quoted for them; the board, the crops and the measured style are software only.
- **The storyboard** (SpendKind `plan`, docs/features/handmade-books.md § Storyboard) is quoted by `quoteHandmadePlan` →
  `estimateVerbatimPlan` on the button and the server: the writer chain's dearest prices ($2 in / $10 out per 1M
  tokens, locked to `textModels.ts`), 2,400 tokens a part plus 5 a word in, 560 a page out. The planner writes spans,
  never words, so the output stays small. A 1,800-word book on 15 pages in 4 parts is about $0.11 provider, about
  $0.15 charged. A repair round is rare and settles to actuals; the balance check before it starts asks for twice the
  quote (room for one repair a part), on the tap and on the director's and "Draft it for me" paths alike. A long scene
  is cut into parts of about four pages, so no reply outgrows its cap (a truncated reply would pay for a repair).

## Drawing a handmade book

- **Never a cover, never a sheet for the child's figures.** The drawing is one `render_pages` with `includeCover: false`;
  only people who appear only in the words get a drawn character card. The paper, the style meter and the reveal are
  software only ($0).
- **Page 1 first.** One Approve draws page 1 alone (≈ $0.054 provider, ≈ $0.07 charged on the default 2K model); the
  other 14 wait for a second Approve after the Style check (≈ $0.75 provider, ≈ $0.97 charged). Two text-only
  character cards add ≈ $0.14 charged. A whole book of about 15 pages is ≈ $1.15 provider, ≈ $1.50 charged with the read
  and the storyboard. The quotes are `quoteHandmadeDraw` → `quoteRenderPages` on the bench and the server's gate.
- **The page check reads the cover too**: one more image in the same vision call, `HANDMADE_QC_EXTRA_USD` ≈ $0.0005 a
  checked page, added to every quote of a handmade book's checked images (`plan.ts handmadeQcExtraUsd`).
- **No automatic paid retry.** A page that drifts from the cover's style says so and offers *Redraw closer to the
  cover* (≈ $0.07 charged), a direct ask; it is never redrawn on its own.

## Status

- ✅ Telemetry capture (per stage/model/provider, real OpenRouter cost).
- ✅ Analysis surface (per-comic byStage/byModel breakdown in Review/Export).
- ⏳ Flow changes (batching, context trimming) — these touch the generation pipeline
  and must be validated against output quality before shipping, so they are a
  **separate, tested increment**, not a rushed change to a production path.

When implementing the flow changes, measure before/after with the byStage/byModel
breakdown to confirm the cost drop and watch the continuity/accuracy tests.

## Chat Studio: no spend nobody asked for

Chat turns are held against the person's usage and settled at their real cost
(`routes/chat.ts`). Three rules keep a turn from spending after the person is done with it
(full detail: [`docs/chat/streaming-and-billing.md`](../chat/streaming-and-billing.md)):

- **Stop ends the spend.** Stop, deleting a chat, a reload or a closed tab closes the connection;
  the server aborts the turn there (`stopOnClose`, made before the turn is prepared and reserved),
  starts no further model call, tool round or agent, settles what was used and releases the rest of
  the hold. What was used is what the vendor bills: a streamed reply is cancelled and billed for
  what streamed (thinking included, and the prompt of one cut before its first token); a buffered
  call already sent is left to finish (cancelling it saves nothing at the vendor) and billed at its
  real usage. A phone that loses signal silently may not close the connection at once; its Retry
  carries the same turn id, and the server ends the earlier run of that turn first, so the two never
  run side by side.
- **No silent paid re-runs.** Once the server has taken a turn (its `meta` event), the client never
  re-runs it on its own — not after a dropped connection, a stall, tool activity or an empty answer
  (an empty swarm answer used to buy a second, buffered turn). The turn shows "Connection lost" or
  "No answer came back" with an explicit Retry; a regenerate cut this way shows the earlier answer
  again. An answer that is only an image or a card is an answer, never "No answer came back", and an
  answer whose `final` arrived is kept even when the connection drops before the stream closes. Only
  a turn the server never took falls back to the buffered endpoint.
- **Follow-ups once per answer.** The "You might ask" chips (`/api/chat/followups`, a metered helper
  call) are fetched once, right after a fresh answer finishes (only the chat's latest answer), and
  stored with it; opening, switching back to or reloading a chat never pays for them again.

## Honest prices on every button

Every button that spends says what it costs, and the spend it starts is held to that price. Planning says what it
uses before the tap. Nothing re-reads on a timer to keep a price fresh.

### Every spend binds its quote

- **The tap is the confirmation, at the price shown.** Every Comic Studio control that spends sends the figure it shows
  as `quotedUsd` on its `StudioAction` (`shared/comic/ops.ts`): the Pages board (a card's Render, Re-render, Retry and
  Redraw safer, the cover, the selection, draw-all, the clip menu's Redraw), the page editor, the Cast tab ("Render N
  sheets" and each sheet), the Style tab and panel, the refs drawer and card, the conversation's render tiles, the
  handmade gallery, the Languages tab (Translate, the overlay redraw, the textless cover) and the plan of work's Approve
  and Resume. Governed people read a share of their usage on the button; the quote sent is still the dollar figure behind
  it, which the server checks.
- **One price per draw, the one the server quotes.** A page's Draw or Redraw is the page plus the character sheets it
  still needs, which the server draws and bills in the same run (`pageDrawUsd` in `components/comicstudio/board/boardModel.ts`,
  the server's `quoteRenderPages`). The page card, its ⋯ menu row ("Draw this page" / "Redraw (new take)"), Redraw safer,
  the timeline's clip and its menu show that one figure and bind it, so the same draw never reads two prices on one
  screen.
- **Who pays is the server's answer.** Every board button (Pages, Cast, Style, refs, the timeline) prices and binds with
  the studio's `byok` (`studioByok`: the server's `caps.byok`), never a guess from an older spend entry; that guess is
  only the fallback while no caps have arrived. A person who drew on their own key and now draws on the allowance sees
  the allowance's price, and a tap does not open a "price changed" Approve the screen didn't cause.
- **A stale price opens Approve instead of spending.** The server re-quotes with its own price book (`quoteIsStale` in
  `server/src/comic/jobs.ts`): a fresh estimate past quoted × 1.15 + $0.01 starts nothing and opens the approval at the
  fresh price, with "The price changed since that button was shown" (the line `gate_stale`; with the voices on it reads
  in the person's voice and its wording rotates by the gate, simple-creation.md § Studio lines, always naming the new
  and the old price). Resume on a paused plan of work sends the rest it
  shows; a rest that now costs more stays paused and the card re-reads it (`server/src/comic/workPlan.ts`).
- **The guard reads the type, not a list.** `tests/config/spendQuoteGuard.test.ts` asks the type checker for every
  `StudioAction` member, treats each one that declares `quotedUsd` (and every `SPEND_ACTION_TYPES` member) as priced, and
  fails on any client object literal that builds a priced action without its quote (components, `App.tsx`, `qa/`). A later
  spend action, or a new quoted action, is covered without an edit there. Its pins are the QA fixture's stored gates: a
  gate is the approval and stores no quote.
- **"Render N sheets" follows the one-primary rule** (`drawButtonFor`): ink and primary on its own, a ghost while an
  approval is open, whose Approve is then the screen's one primary action.

### Planning states its cost

- "Draft it for me" on Home and "Draft page plan" in the studio carry a line under the idea, in ink, that the button reads
  as its description: "Planning 6 pages uses about 2% of your usage, up to 6% if the plan needs a repair." for a governed
  person (never $ or cents; "uses a little of your usage, more if the plan needs a repair" while the share is not known
  yet), "Planning 6 pages uses about $0.04, up to $0.12 if the plan needs a repair." on an own key, "Planning is free."
  when it is. Home has no line while the idea is empty.
- The bound is the server's: a whole plan takes at most `PLAN_WRITER_PASSES` writer calls (the pass, its repair round
  and a page-count repair; `shared/comic/priceBook.ts`, re-exported by `server/src/comic/writer.ts`). The balance check
  and the Director's draft offer ("≈ $0.04 for 6 pages (up to ≈ $0.12 if the writer has to repair the plan)") use the
  same bound, so the studio states one price for planning.
- The pages are the ones the draft will plan: a "Format: 12-page manga…" line, else a stated length ("an 8 page comic",
  "make it 9 pages"), else the comic's own count (Home: the default 6), never past the person's page limit (Home: the
  document limit, 40). One reading serves both sides: `shared/comic/draftLength.ts` (`draftPageCount`), which the server's
  draft (`server/src/comic/directorDraft.ts`) runs too.
- The price is the shared planning rate (`planUsd` in `shared/comic/priceBook.ts`: the book's observed rate per page, the
  platform markup unless the person's own key pays). `components/comicstudio/conversation/planningQuote.ts` turns it into
  the line with the person's cost words (`useCostFormat`). In the studio the payer is `studio.byok`. On Home it is
  `planningOnOwnKey`: planning is a writer call and text runs OpenRouter-first (`spendIsByok`), so it is the person's own
  key only when an OpenRouter key is on the account and the allowance does not cover the call (turned off, or used up
  with the automatic fallback). A Gemini-only key leaves the platform's OpenRouter key in place, so that person's
  planning is the allowance's and reads as a share. No status yet reads as the allowance.
- The Home help line no longer speaks of "model allowance": "The Director plans the story and chooses a look. Approve one
  drawing estimate, then read your private comic." The price is on the line beside the button instead.

### Make my comic: nothing spent before Make it! (kids-make KID-4)

- New comic's Simple start spends nothing: the drawings are made ready on the device and uploaded to the new comic's
  inbox (storage, not a model call). The first message's set-up (the book shape, the best sample look, or the drawings as
  the look) is free and on the receipt with its Undo. Its one Director turn is the usual chat turn.
- The whole book is priced once, on the Book card (`book` plan of work: the story, the character pictures, the pages,
  the cover), with each row's price under "What happens" and the total beside **Make it!**, the one Approve. A Look,
  Length or Friends pick is free and re-prices the offered book under the same plan (`refreshOfferedBook`), and so does
  a Director turn that changes the book in words, so Make it! always sends the quote it shows; the run's ordinary checks
  (15 % + $0.01, the balance) still stop it. Make it! starts only the rows the card showed: when a pick lands while it
  checks the balance and the rows moved, nothing starts and a fresh card is offered, priced now.
- The character pictures row's "at most" covers one extra friend (`room: 1`), so a friend the story adds does not
  stop the run for a fresh card.
- When the balance does not cover the book, the card offers the longest length that fits as a free tile. A young
  creator reads "Ask a grown-up for more", never a top-up or a price, and can never turn asking off, on any plan
  (`neverAskOffFor`).
- `GET /api/comic/caps` is read once per account per page session, only while New comic or the Settings card shows;
  nothing polls it (the backend stays sleepable).

### No surprise spend from a failed save

- Languages: "Redraw N pages" switches the lettering to overlay, then redraws. When that save fails (`onFailed` on the
  patch), the paid redraw is not started and the notice says so: "Lettering wasn't saved, so nothing was redrawn.
  Nothing was charged; try again in a moment."

### Nothing re-reads on its own

- Images: a refocused window no longer asks for the route again (the `focus` refresh is gone; an API key change, a
  settings change and Free-only still refresh). A refresh keeps the shown hint, such as "Add an image key", until the new
  answer replaces it; a different account or quality clears it at once, since the old answer is not about them.
- Settings, provider activity: the 12 s follow-up read is gone. While saved provider readings are refreshing, the panel
  says so ("Your saved provider readings are being refreshed.") with Check again, one read per tap
  (`components/usage/ProviderActivity.tsx`; the sleepability guard's pin for it is removed).

### Settings speak plainly

- The Generation Cost card says what Free-only does in a member's words: a step never quietly switches to a paid model;
  if no free model can do it, the step stops and says why; some image models look free but charge per picture, so they do
  not count. Model ids, `:free` suffixes, the NVIDIA tier and `nvapi-` keys are for admins only (`isAdmin`).
- The model picker's fallback line reads "Live models are unavailable right now, so Auto picks for you."; the
  "add an OpenRouter key, or set OPENROUTER_API_KEY" hint is shown to admins only (`ModelSelectionPanel admin`), in
  Settings and in the Model Library's Connections dialog alike (`ApiConfiguration admin`; Connections reads the role when
  it opens).

### Compact page cards

- A compact card (two columns on a 320 px phone) titles itself "PAGE 12" in the overline style where it has room and
  "P12" where it has not (a container query), and is read as "Page 12" either way. The select box sits over the art's
  top corner (beside the art, so its tap never opens the editor) with a 44 px touch zone from an `::after`; the wrong-shape
  note takes the other corner. The ⋯ menu is the header's only button there, so it keeps its small box and a centred 44 px
  `::after` takes the taps (`IconButton hit="overlay"` in `board/ui.tsx`). Large cards are unchanged.

### Tests

- `tests/config/spendQuoteGuard.test.ts`; `server/src/routes/comic.routes.test.ts` (a stale bound price opens Approve at
  the fresh price and draws nothing; the right price draws); `server/src/comic/workPlan.test.ts` (Resume at a stale rest);
  `components/comicstudio/board/PagesTab.test.tsx` and `components/comicstudio/timeline/BookTimeline.test.tsx` (a page
  that still needs sheets: its card, menu row and bound quote are the server's quote; an older own-key spend never
  prices a draw the allowance pays for); `components/comicstudio/board/tabs.test.tsx` (Render sheet, Render N sheets,
  the location sheet, style Retry and Explore bind the figure they show); `components/comicstudio/usage/onePrice.test.tsx`
  (`pageDrawUsd` is handed the price book on the board and the timeline).
- `components/comicstudio/conversation/planningQuote.test.ts`, `DirectorDraftControl.test.tsx`,
  `components/comicstudio/ComicIdeaForm.planning.test.tsx` (governed: no $, and the colour guards read the line as a
  price through `tests/config/priceDetect.ts`; the repair bound; an allowance-off person with only a Gemini key reads a
  share, never dollars).
- `components/comicstudio/i18n/LanguagesTab.test.tsx` (a failed lettering save starts no redraw),
  `components/images/ImageWorkspace.test.tsx` (focus asks nothing; a refresh keeps the hint),
  `components/usage/ProviderActivity.test.tsx` (no timer read; Check again reads once per tap),
  `components/AccountSettings.costCopy.test.tsx`, `components/ModelSelectionPanel.copy.test.tsx`,
  `components/comicstudio/board/CastTab.renderAll.test.tsx`, `components/comicstudio/board/PagesTab.test.tsx`
  (compact card).
