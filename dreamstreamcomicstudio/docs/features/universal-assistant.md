# Universal Assistant

The floating, in-app help chat: DreamStream questions, troubleshooting, settings guidance and ordinary questions.
It has no tools and takes no actions.

## Model and cost

- Runs on a **free OpenRouter model** picked from the live catalog (`server/src/ai/autoRouter.ts` `pickTextModel`,
  no hard-coded model id), through the gateway (`server/src/ai/assistant.ts` → `getProvider('openrouter')`).
- On the platform key it only ever runs free models with no paid retry, so its hold and settlement are $0 for guests,
  governed people and admins alike. A busy free model answers calmly ("Nothing was spent — try again in a minute").
  The user's own OpenRouter key keeps the paid safety net unless Free-only is on.
- Route: `POST /api/assistant/chat` (`server/src/routes/assistant.ts`). The public response carries token usage only.

## What the model is told

`buildAssistantMessages` (`server/src/ai/assistant.ts`, pure, tested) builds one turn:

1. **System prompt:** the brand persona, no tools, credentials never asked for or revealed, permissions enforced
   outside the conversation, the **money rule** (below), and the public knowledge block.
2. **Context message (data only):** the sanitized browser context plus the server-built account summary.
3. The history and the message.

**Public knowledge** (`server/src/ai/assistantKnowledge.ts`) speaks the way the product does. Its FAQ covers the
included usage (percent left and a plain estimate in the usage meter), the share a step shows before you approve it
("≈2% of your usage"), Approve before drawing (a small step you ask for directly starts at once and says what it
uses; the usage check still stops it), what happens when usage runs out (a top-up by replying to the welcome email,
or your own API key in Settings → API keys), own keys never using the included usage, the assistant itself using none,
ownership and the reader's PDF download. Its setup steps are the **Comic Director flow**: idea or script ("Draft it for
me" or "Work step by step"), the Director conversation, the page plan, Approve the drawing estimate, read, share or
publish from the Share sheet. It names **no money amount, currency, Comic Token (CT) figure or conversion rate** for
anyone, and no Stripe credit packs (billing is off in production; there is nothing to buy in the app).

## Money (people on the included usage never see it)

"Governed" is the rule `/api/usage/allowance`, the legacy reports and `services/costDisplay.ts` use: dollars (and CT,
which is dollars at a fixed rate) need a **positive** answer that no usage limit applies — a usage-exempt admin, an
exempt budget row, or metering off. Everyone else is governed, an unreadable usage status and a guest included.

- **Account summary** (`resolveSafeAccountSummary`, server-built; browser account claims are discarded): reads the
  profile, the billing plan, `isUsageExemptAdmin` and `getAllowanceStatus` in parallel.
  - Governed: `governed: true`, `usage: { isPremium }` and `allowance: { pctLeft, exhausted, resetsAt }` — the same
    figures the usage meter shows — when the status could be read. Never `availableCt` or `dailyRemainingCt`.
  - Ungoverned: `governed: false` and the CT figures as before.
  - An account on its own keys stays governed: its platform-funded calls still use the allowance.
- **Money rule** (`ASSISTANT_MONEY_RULE`, in the system prompt unless `account.governed === false`): when talking
  about DreamStream, never state a money amount, price, CT balance or rate; speak of usage as a share (the percent
  left), and without a percent point to the usage meter. General questions about money in the world are unaffected.
- **Browser context** (`sanitizeAssistantContext(raw, { isAuthenticated, showMoney })`): the route resolves the account
  first and passes `showMoney: account.governed === false`. Without it, `reportSummary.cost` and money-named keys in
  the loose snapshots (cost, price, pricing, usd, currency, spend, wallet, balance, `…Ct`) are dropped. Chat's
  DreamStream connector sanitizes with no `showMoney`, so money never passes there.
- **Client** (`components/UniversalAssistant.tsx`): with "Include my workspace summaries" ticked, the active comic's
  cost is sent only when the usage status (read on that send, never polled) says no limit applies. The suggestion
  chip is "Usage & limits" ("How much of my usage is left, and how do limits work on my account?"), not "Tokens &
  limits".

Tested by `server/src/routes/assistant.money.test.ts` (the real route: a governed "Tokens & limits" question sends no
`$`, `USD` or CT balance; unreadable and guest stay governed; admins, exempt rows and metering off keep the figures),
`server/src/ai/assistantKnowledge.test.ts`, `server/src/ai/assistantPolicy.test.ts` and
`components/UniversalAssistant.money.test.tsx`.

## Workspace summaries and Comic Studio comics

A Comic Studio (v4) comic's listing row is a mirror (`server/src/comic/store.ts` `buildLegacyProjectState`) whose
classic step, scenes, panels and cast are always empty. The summaries describe it from what the mirror carries:

- `services/assistantRows.ts` `toAssistantProjectSummary` (pure, no reads): a v4 comic is
  `{ id, kind: 'comic_studio', title, logline, pagesPlanned, pagesDrawn, styleCategory, hasCover, updatedAt }` from
  `name`, `overview`, `studioPages`, `studioRendered`, `styleCategory` and `coverImageId`; a classic project is
  `{ id, name, step, panelCount, generatedPanels, hasCover, updatedAt }`.
- Chat's DreamStream connector (`AIChatPlatform.tsx` `buildDreamStreamContext`) sends these rows for up to 30 comics.
- The assistant's all-projects summary (`services/assistantContext.ts` `summarizeProject`) carries the same fields;
  the active v4 comic's snapshot is `assistantProjectSnapshot` (title, logline, pages planned and drawn, style, cover),
  and it sends no classic panel plan.
- The server allowlist (`assistantPolicy.ts` `sanitizeProjectSummary`) keeps exactly those fields for a
  `kind: 'comic_studio'` row (logline ≤ 400 characters, whole non-negative page counts, drawn never above planned)
  and never its step or panel counts.

Not sent (deliberately): the cast, the stage and an open approval. They live in the comic's doc, and reading it per
message would cost a read for every comic.

## Guardrails

- `sanitizeAssistantHistory` keeps the last 24 user/model messages, each trimmed to 2,000 characters.
- `sanitizeAssistantContext` allowlists what the model sees, drops sensitive keys (tokens, secrets, passwords, keys,
  billing, payment, card details and the like) and caps depth, keys and lengths. Guests send only the view and hints.
- The context JSON is redacted for keys and capped at 12,000 characters.
