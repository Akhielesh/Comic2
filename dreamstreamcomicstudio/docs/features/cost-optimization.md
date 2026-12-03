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
