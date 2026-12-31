# Credit safety: stop on an empty key, check before spending, the real balance

Comic Studio never keeps spending on a key that has run out, never starts a paid step that cannot be paid for, and
shows the person what their own OpenRouter key has left. Money is said in the payer's terms: dollars for the person's
own key, a percentage and plain words for DreamStream's included usage (governed people never see `$` or cents). Chat
shows the same for every key and source a person has (§ 5).

## 1. A drawing run stops when its key runs out

**What counts.** Only a confirmed refusal of the key, exactly as `server/src/comic/imageClient.ts`
`classifyImageError` classifies it, carries `creditRefusal` (`creditRefusalOf(err)`):

| Provider answer | Kind |
| --- | --- |
| 402, or 403 that says credit / limit / quota and is not a moderation refusal | `credit` |
| 429 or RESOURCE_EXHAUSTED with `limit: 0` (a Google project with no image billing) | `no_quota` |
| any other 429, rate limit or per-minute quota, 5xx, timeouts, bad keys, safety blocks | never |

**What the run does** (`server/src/comic/jobs.ts`, `RenderRun`):

- The refused route goes into the run's `refusedRoutes`. Every attempt checks it before dispatch and every request
  carries `excludeRoutes`, so neither the run nor the image client's own same-model fallback calls that key again in
  this run.
- **A refusal on the fallback counts too.** When the first route was only busy (a rate limit or an outage) and the
  image client's same-model fallback was refused for credit, the error reported stays the first route's (the job
  retries there) and carries the fallback's refusal (`fallbackRefusalOf(err)`: `{ route, refusal }`). The run notes it
  before it retries, so the next attempt excludes that key; if the first key is refused later, the stop card names
  both.
- **Same-payer continuation** (release 308's rule for standalone images, commit 336a3e63): when the same model has a
  route on a key of the same payer (`pickAlternateRoute`: the person's own OpenRouter and Gemini keys, or two platform
  keys, never one of each) that was not refused, the refused job is drawn there at once (`DrawOutcome` `reroute`) and
  the rest of the run follows. One info notice says so, posted with the completion ("Your OpenRouter key ran out of
  credit, so the rest of this run carried on with your Gemini key …"; a key with no image quota is named for what it
  is, "has no image quota (its Google project has no billing) … Turn on billing for that project", since a top-up
  would not fix it). Never another model. When the other key is refused too, that notice is dropped: the run stopped,
  and the stop card names both keys.
- Otherwise the run **stops**: `stopReason` is set, the refused job and every job not yet dispatched go back to their
  previous state (not started, never failed, no error on the tile), and their reservations are released ($0). Jobs
  already on the wire finish; a job waiting to retry does not retry; nothing is re-queued.
- The completion says `Stopped before …: your OpenRouter key ran out of credit (or reached its spending limit).
  Nothing more was charged.` (both keys: `your OpenRouter and Gemini keys ran out of credit …`; governed: `the drawing
  service ran out of capacity. Nothing more was used from your usage.`) and never suggests the next paid step. It
  carries **one** `credit` card and no other paid chip.
- The card is a **needs-you** of its own (`shared/comic/attention.ts` why `credit`, never a question): the "needs you"
  alert fires instead of "Pages are ready" ("Waiting for a top-up or another key": alerts carry no money word), the
  side panel's Your comics lists the comic under Needs you, and the comic's stage names the same step (`top_up` in
  `shared/comic/stage.ts`, at the conversation), so the stage strip, the My comics card and the panel agree until the
  chat moves past the card. The step is in the card's payer's words (`creditStepLabel`, the payer stored on the stage
  facts): "Top up or switch key" only on an own key; "See how to keep drawing" on DreamStream's allowance, whose card
  has no top-up of its own; "Ask a grown-up for more" for a young creator in the studio. A summary saved before this reason existed still reads "Answer the
  Director".
- **A model switch that redraws everything** draws the sheets first, then the pages and cover
  (`actions/models.ts` `chainAfterSheets`). When that sheets run stops on credit, its one card is the whole story: the
  switch posts nothing more and offers no paid chip. Once "Draw the rest" has drawn the sheets left on the new model,
  that run offers what the switch still owes, priced fresh: "Redraw 5 pages and the cover · ≈ $X"
  (`jobs.ts` `switchRedrawLeftStep`; the switch's own sheets run never offers it, since the switch starts the pages
  itself).

## 2. The balance check before spending

Runs on the server right before an approved paid step starts, never at quote time, on every path that starts one:

- `startSpend`: drawing runs, the whole-book approval of "Draft it for me" (its gate is approved through
  `approveGate`), and every small paid step a person taps directly (a confirmed chip or button).
- Text spends, paid by the text route's key (OpenRouter first), through `textCreditShort`: translate and the page
  detail pass asked for directly (`runFeatureAction`) **and approved** (`approveGate` runs the same check before the
  handler; most translations start from an approval, since the Director opens one for every translate it is asked
  for), and the page re-check (`startRecheck`, both ways).
- Planning, through `planCreditShort` before the writer runs (`planPages`): "Plan the pages", the planning inside
  "Draft it for me", `revise_pages` and a written new page (the clip menu's Write). The need is the quote's honest
  bound for the pages being written: a whole plan needs `PLAN_WRITER_PASSES` (3) passes (the pass, one repair round if
  the plan check sends it back, and one targeted repair if the page count is still wrong), a rewrite of chosen pages
  `REVISION_WRITER_PASSES` (2) (it keeps its pages by id, so it never needs the count repair). Each writer call is
  still reserved and checked on its own; a call refused for credit or budget part-way says so, never "try a different
  page count". A shortfall writes nothing and posts the card ("…haven't started the page plan…"); the draft stops as interrupted with
  its idea kept, so it can start again after a top-up.
- A model switch that redraws (`change_image_model` with redraw), before anything is switched: the whole redraw on
  the new model (sheets, pages and cover) against what its payer has left. Short: nothing is switched, so the book is
  never left half on each model (as with the budget check), one card, and the free "Switch without redrawing".

**What is left** is what the payer has left minus what this comic is drawing right now (`heldUsdFor`). A reading is
usually taken before such a run started, so without this a second step approved while the first draws would pass the
check and stop mid-run instead. The card then says "left after what's drawing now" (`held`). For an own key that is
the whole held quote (`pendingUsdOf`: a reading never includes calls still in flight). For DreamStream's allowance it
is only the part with no billing hold yet: the usage status a request reads already counts the hold of every image on
the wire (`inflight_usd`), so those are not set aside twice (`RenderRun.holdOnWire` counts a job's hold from its
reservation until it settles or is released).

**A reading that would refuse is read again first.** When an own-key reading says no and is more than 30 s old
(`RECHECK_REFUSAL_AFTER_MS`), the provider is read once more, past the 60 s provider cache, and the newer reading
decides. So "top up, then Draw the rest" (or Approve again) works at once instead of repeating the refusal on the
reading saved when the run stopped. If that read fails, the earlier reading (still under 15 minutes old) decides.

**The person's other key.** When the own key that would draw is known to be short and the same model has a route on
the person's other own key whose balance fits or is unknown (Gemini reports none), the run starts there instead
(`preferRoute`), with one line in the start message: "Your OpenRouter key has $0.05 left, so this run draws on your
Gemini key (the same model)." That is MN-1's continuation rule applied up front: a step is never blocked while another
of the person's keys could pay.

`server/src/comic/creditCheck.ts` `creditBudgetFor` reads what the payer has left:

| Payer | Compared with | Unknown (never blocks) when |
| --- | --- | --- |
| Own OpenRouter key | `spendableUsd` of the owner's last reading of exactly this key: the smaller of the key's remaining limit and the account's USD credits. `latestOwnKeyBalance` (services/accountProviderUsage.ts) uses the saved observation while under 15 minutes old (or the stricter `maxAgeMs` of the re-read above), else reads OpenRouter through the same code as `POST /api/keys/balance` (saved for next time). Bounded: one read in flight per key (checks meanwhile share it), at most 3.5 s of waiting, and after a read that failed or timed out no new one for two minutes, so a slow provider costs a paid step that wait at most once per two minutes. | no reading, a stale reading that could not be refreshed, a key with no reported limit or credits, no binding secret |
| Own Gemini key (and every dashboard-only provider) | nothing (no balance API) | always |
| DreamStream's allowance (governed) | `caps.usage`: the quote ÷ markup × the share one dollar takes (costText.ts) against `pctLeft`; exhausted never fits | the share of a dollar is unknown, the status was not read, admins and exempt accounts |

A known shortfall starts **nothing** (no reservation, no job) and posts one "Not enough credit" `credit` card. An
approval that was being approved stays open, so the person can approve again after topping up. The director reads
`Not started: not enough credit … Do not say the drawing is under way.`

**Draw what fits** (`drawWhatFits`): for `render_pages` only, the most leading pages (with the sheets they need, never
the cover) whose fresh quote fits, offered as a priced button. When the step included the cover (the whole-book
approval does), every page counts, so 6 pages that fit without the cover are offered as 6, and a one-page book can
draw its page; otherwise the biggest smaller run is one page fewer. The quote of the leading n pages never falls as n
grows, so the most that fit is a binary search (about eight quotes for a 200-page book). It is a direct, priced step:
it starts at once and the balance check runs again.

## 3. The `credit` card

`shared/comic/credit.ts` (type and `normalizeCreditCard`, run on every stored doc). Settles once the chat moves past
it (`shared/comic/settle.ts`). Rendered by `components/comicstudio/usage/CreditCard.tsx` (registered by the `usage`
feature module).

| reason · payer | Title | Actions |
| --- | --- | --- |
| stopped · own key | "Your OpenRouter key ran out of credit" / "Your Gemini key has no image quota"; both keys refused: "Your OpenRouter and Gemini keys ran out of credit" (mixed reasons: "Neither of your keys can draw right now", with what each needs) | Top up (the provider's funds page; one per key, named, when both are out) · Switch key (Settings → API keys) · Draw the rest (priced, what did not start) |
| stopped · allowance | "Drawing paused" | Use my own key · Draw the rest (in usage words) |
| short · own key | "Not enough credit": needs ≈ $X, key has $Y left, when it was read | Top up · Switch key · Draw what fits |
| short · allowance | "Not enough credit": about N% of your usage needed, M% left; ask for a top-up, or use your own key | Ask for a top-up (a mail to support, subject prefilled, nothing about the account) · Use my own key · Draw what fits |
| short · allowance, young creator | "Not enough drawing time" (none left: "Drawing time is used up"): "Ask a grown-up for more" | Draw what fits only (owner decision #3; simple-creation.md § Running out) |
| stopped · allowance, young creator | "Drawing paused", "Try again later." | Draw the rest only |

A young creator (an under-13 account, or a young age said in this comic) never sees a top-up, an own key or the word
credit on this card; the server's words for the same stop say "drawing time" too. The settled line for an allowance card
reads "Not enough usage left · nothing started".

What is left and what the step needs are stored in the payer's terms: `needUsd` / `leftUsd` on an own-key card,
`needPct` / `leftPct` on an allowance card (the normalizer drops the other payer's fields). The one dollar figure an
allowance card holds is the quote of the spend it offers again (`fits.usd` / `rest.usd`, charged USD, like a chip's
quote), kept so the button can be priced and re-checked; it is only ever shown through the viewer's cost format, so a
governed person reads a share of the usage. `stopped` own-key cards list `keys` when both of the person's keys were
refused. The share-of-usage words come from one helper, `creditShareWords`, on the server and the card. Every control
is ink: no colour on or beside a price or a control that spends.

## 4. The real balance of your own OpenRouter key

`services/keyBalance.ts`: the active OpenRouter key on this device (else the account's saved key), as one view of the
store in § 5, keyed by a fingerprint (never the key). It reads through `POST /api/keys/balance` (owner bearer, own key only)
when a view that shows it opens and the reading is missing or older than 15 minutes, after a drawing run settles
(something was drawing, now nothing is), and on a tap. Concurrent asks share one request. Nothing polls.

- **Studio header** — `components/comicstudio/usage/KeyBalanceSlot.tsx`, header slot `key-balance` at order 221
  (right after the usage meter): "$12.40 left · 5 min ago" on the desktop header; the tablet (split) header and phone
  headers from 560 px say "$12.40 · 5m" (phones in the flat icon family), so when it was read always shows, and an
  old reading that could not be refreshed reads as old ("· 3h"). Tap reads again and announces the result. Shown only
  while the comic draws on the person's own key and they have an OpenRouter key; hidden while the balance is unknown.
- **Phone headers narrower than 560 px** have no room for it (`KEY_BALANCE_PILL_MIN_WIDTH`, the History pattern: at
  360 px share, the spend chip, Ask and ⋯ already fill the header, and the pill pushed ⋯ off-screen). There the
  balance lives in the **Spending sheet** (`KeyBalanceSheetLine.tsx`, the spend chip or ⋯ → Spending): "$12.40 left",
  when it was read, Check now. The header slot still reads it when the studio opens and after a run settles, so the
  sheet opens on a current figure.
- **Settings → API keys** — `components/usage/KeyBalancePanel.tsx`, first under "DreamStream usage left": the figure
  large, when it was read (and "an older reading" past 15 minutes), the key limit, its usage and the account credits
  when reported, Check now, Add funds. When OpenRouter shares no balance for the key it says so (set a credit limit on
  the key, or check the credits there). One reading both ways: Settings' per-provider "Check provider" feeds the panel,
  and the OpenRouter card shows the panel's reading when it is newer than the saved one (`ProviderActivity.tsx`
  `PersonalProviderBalance`), so the page never shows two figures for one key.
- **Governed people** keep the "usage left" percentage in the header (`usage` slot) and in Settings.

## 5. What is left on every source, live, in Chat

**Where it shows.** One small chip (`components/usage/sources/SourceChip.tsx`) says who answers the open chat and what
is left there: "62% left" for DreamStream usage, "$12.40 left" for an own key. It sits beside the model from 768 px, in
the chat header below that (the message box has no room there), in the header of the other Chat views, and as a line
above the account in the side panel. Pressing any of them opens **Usage and balances**: one list, one row shape
(`SourceRow`): name, last characters, what is left, an ink bar when there is a limit, what was used, when it was read.
An opened row adds the facts, Check now, Add funds (only where buying links are allowed, else a plain link to the
provider's page) and the switch. `ChatSourcesHost` is the one owner of the reading; everything else only shows it.

**The store** (`services/sourceBalances.ts`). `listSourceCredentials()` lists every key: each one on this device (a
provider may have several), then the saved account key of a provider when it is a different one. A credential is known by
its provider and a fingerprint; people see its last four characters. A key is looked up only at the moment of its own
request. Readings go through the endpoints that already existed: `POST /api/keys/balance` for an own key,
`/api/admin/provider-balances` for the platform's. Who can be asked at all is `PROVIDER_BALANCE_CAPABILITIES`
(OpenRouter, DeepSeek, Z.ai, MiniMax). The provider report gained `keyQuotaUsd.usedToday` and `.resets` (OpenRouter), and
`refused: true` when the provider itself turned the key down (401), so a bad key is never mistaken for a silence.

**Live between readings** (`services/spendLedger.ts`). `followTurnSpend` is taken when a message is sent, so an answer is
counted on the key it was sent with even if the person switches while it is being written.

1. The answer's receipt says who paid and how much (`usage.providerCostUsd`, else `billing.settled.providerCostUsd`,
   marked as an estimate). It comes off the figure at once, which then reads "≈" and, in the list, "$0.03 counted here
   since that reading, until OpenRouter confirms it."
2. Twenty seconds after the answer the provider is asked once, never sooner than 61 s after the last question. Answers
   in quick succession share one question. In a hidden tab it waits until the person is back.
3. `reconcileSpends` takes what the provider has caught up with off the counted part and keeps the rest, up to 150 s.
   If anything is still open, another look is owed: the next return to the tab, view that shows it or answer takes it.
   No timer does (`tests/config/sleepabilityGuard.test.ts` forbids a timer that arms itself again on the way to `/api`).

A stopped or cut answer has no receipt: the figure is marked "≈" and looked up 75 s later, never guessed. Free answers change
nothing. A governed person's DreamStream usage has no amounts and is never counted here; it is read again once after an
answer, as before. **Nothing here runs on a timer**: it reads on open, on return when older than 15 minutes, after an
answer that spent something, and on Check now.

**Who answers** (`services/chatPayer.ts`) follows the server's own order: a key on this device, then the account's key
when DreamStream usage is off (or used up and the person agreed to go on with their key), then DreamStream. A provider
turned off in Settings answers nothing, on DreamStream's key either, and Auto passes over it. **The switch**
(`services/chatSourceSwitch.ts`) only uses settings that exist: another key of the same provider becomes the key in use;
an account key turns included usage off, or grants the hand-over once it is used up; "Answer with DreamStream" leaves the
device key at home for chat requests (`services/chatPayWith.ts`, read by `providerKeyHeaders`), for providers DreamStream
serves itself. It never applies outside the chat model routes, and belongs to the account on this device. A key of
another provider says that a model of that provider is needed and opens the model list. The button says what it changes
before it is pressed.

**Before it runs out** (`LowBalanceLine`, above the message box). At ten answers left or fewer: "Enough for about 7 more
answers like the last ones on your OpenRouter key. After that, paid answers on it stop until you add funds or choose
another source." The number needs three answers with a known cost on that key since the page was opened, and uses their
average; until then the line comes under $1 and names the amount only. Only the provider can say a key is empty: counting
down to nothing here reads as "about to run out". Put away, it returns when the key has run out or after a top-up.
DreamStream usage keeps its own strip (`AllowanceBanner`).

**Admins** also see *Platform keys* and *Data sources* (requests left today or this month against the budgets in
`server/src/lib/providerUsage.ts`), in the same rows under their own headings. An admin whose own usage is metered sees
neither: a governed person never sees the platform's money.

| State | In the row | Said |
| --- | --- | --- |
| Balance not shared by the provider | "Balance not shared" | what this app measured this month, and a link to the provider's page |
| OpenRouter key without a limit | "No limit set" | used today, and that a limit there makes the rest visible |
| Key turned off | "Turned off" | Turn it on in Settings |
| Key refused | "Refused" | Replace it in Settings |
| Signed out | "Signed out" | Sign in to see what is left on this key |
| Offline | the last reading, or "Offline" | the last reading, or read when you're back |
| Provider silent | the last reading, or "Not read" | didn't answer; Check again in a moment |

## Gotchas

- Follow-up chips and memory notes also spend a little on the key after an answer. They carry no receipt to the page, so
  they show up with the next reading, not at once.
- A spending cap set on a device key (`services/apiKeys.ts`) counts pictures, not chat answers.
- The check compares the **quote**, which is never under the real price (models.md §2.3; the one price book,
  [pricing.md](pricing.md)), so a run that would just fit at list price may be refused; Draw what fits covers that
  case. The card's own-key figures ("needs ≈ $X", "has $Y left") print through the studio's one cost format.
- A reading is HMAC-bound to owner, provider and exact key (`provider_balance_observations`); a server without
  `SUPABASE_SERVICE_ROLE_KEY` treats every own-key balance as unknown.
- No SQL: the observations table already exists (`server/sql/account_provider_analytics.sql`).

## Tests

`server/src/comic/imageClient.credit.test.ts` (classification, `excludeRoutes`, a busy first route whose fallback key
was refused), `server/src/comic/jobs.credit.test.ts` (the run stopping, same-payer continuation, both keys refused, a
no-quota key carried on, a fallback refusal never called again, the pre-spend check: fits, short, unknown, governed,
the open approval, an approved translation, the re-read after a top-up, the held quote of a run under way, governed
images on the wire counted once, the other key, planning and a page rewrite on an empty key, Draw what fits with the
cover and against a brute force), `server/src/comic/directorDraft.test.ts` (the draft's planning on an empty key),
`server/src/comic/actions/models.test.ts` (a switch the key can't redraw switches nothing; a sheets run that stopped
posts nothing more, and Draw the rest then offers the pages and cover), `shared/comic/workspaceActivity.test.ts`,
`components/comicstudio/panel/panelModel.test.ts` and `shared/comic/stage.test.ts` (the panel's and the stage's step in each payer's words), `services/alerts/copy.test.ts`,
`server/src/services/accountProviderUsage.latest.test.ts` (fresh, stale, the stricter re-read, the shared read and its
cooldown), `shared/comic/credit.test.ts`, `shared/comic/attention.test.ts`, `components/comicstudio/alerts/studioTransitions.test.ts`,
`services/keyBalance.test.ts`, `components/comicstudio/usage/{CreditCard,KeyBalanceSlot}.test.tsx` (the header by width,
the Spending sheet line, and the real StudioHeader at 360 px carrying it), `components/usage/KeyBalancePanel.test.tsx`
(and the OpenRouter card showing the panel's newer reading).

§ 5: `services/spendLedger.test.ts` (counting, reconciling, answers left, the low line), `services/sourceBalances.test.ts`
(several keys, one reading each, the look after an answer and its limits, hidden tabs, account changes),
`services/{chatPayer,chatPayWith,sourceView,dataSourceBudgets}.test.ts`, `components/usage/sources/sources.test.tsx` (chip,
list, switch, admin parts, low line), `components/chat/ChatConversation.sources.test.tsx` (where the chip and the line
sit), `server/src/services/providerBalances.test.ts` (refused, used today, the limit's period). Scene: `chat-sources`.

## The Redraw tray (VIS-2)

The tray (docs/features/direct.md § 10) never spends without a tap. One item tapped is a direct ask that starts at once
and states its cost; the server's balance check, the budget and a fresher price still stop it. "Redraw all" asks for one
Approve in the tray first whenever it is two or more jobs, past the big-spend line or under confirm 'always'
(`shared/comic/direct/tray.ts trayApproveReason`; a governed person's stored "never ask" reads as 'big'). The comic's
budget is never approved in the tray: only the server's budget gate can let a spend past it, so the run takes just the
jobs that fit under the budget, and when not even the first fits that one goes alone and the server's gate asks for it
in the chat (`trayRunPlan`): every job is asked about once. The approved jobs run one after another, each with its own
quote; a fresher price past the approved one by more than 15% + $0.01 stops the run before that job, and nothing more
starts. A job whose stream ends without an answer stops the run too: the next never starts beside one still drawing. Quotes come only from the shared price book
(`estimateDocJobs(panelFixJobs)`, `quoteRenderPages`). Prices sit in muted ink beside ink buttons; people on
DreamStream's allowance read a share of their usage. Going back to an earlier take is always free, and what was spent
stays spent.
