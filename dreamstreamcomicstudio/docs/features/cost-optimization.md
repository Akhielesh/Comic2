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
