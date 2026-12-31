# Settled cards (Comic Studio chat)

**Status:**
- **SETTLE-CORE (S2b) built the contract and the server stamps:** `shared/comic/settle.ts`, the gate outcome stamps in
  `server/src/comic/jobs.ts` and `server/src/comic/session.ts`, and the plan counts where `jobs.ts` posts a plan or
  breakdown card.
- **SETTLE-UI (S2b) built the client on it (§8):** the settled row (`cards/SettledCard.tsx`) chosen by
  `CardRenderer`, the settle index and prop wiring in `ConversationPane`, `MessageItem`'s compact rows, Assign on the
  latest message only, the fresh-only entrance (MO-2) and memoised rows (PF-7a), `GateCard`'s past tense from the
  stamp, A1's queue reading `isOpenQuestion`, and the QA scene `director-settled`.
- **The director part was a wave note, applied at the S2b integration** (§5), after B-TOOL (which owns `director.ts` and
  `tools.ts` in S2) merged.
- **Plan:** PROGRAM3 §3.2 rows SETTLE-0, SETTLE-SRV and SETTLE-UI; the lens spec is `settle.md` (Program 3 audit).

**What it is for.** The owner: users "should not be able to view/edit those options once the chat has moved forward".
Before this, every card in every old Director message stayed live: option chips, "Approve & render all", paid
"More options" and "Draw N sheets", recap editors. An old tap could still start a turn or a spend.

## 1. The rule (lead decision D3, CHANGED)

- **A settled card has NO controls and NO "Show details".** It collapses to one line of words:
  - "You chose Noir ink", then the question, muted;
  - a question nobody answered says how it closed ("You moved on", "Not now") and what it asked; one tap brings it back
    (§12);
  - "Approved · ≈2% of your usage · 6 images";
  - "Closed — a newer plan replaced it", and so on (§3).
- **A settled renders or media card** shows that line plus one plain link to where the pictures live: the board, a
  page, the cast, the style or Assets (the media tab's visible name). It mounts no `<img>`.
- **There is no details model** and no per-card browser storage.
- **Derived, not stored.** `cardSettle(doc, msgIndex, card, {pending})` is a pure function of the stored doc and this
  tab's sending message. A reload, a second tab and another device all agree. Legacy docs need no migration.

## 2. When a card settles (§5.1, §5.2)

- **passed(card):** the conversation moved on past the card's message (Q-SETTLE, §9): a committed user message comes
  after it, this tab's message is sending, or a later assistant message starts a new turn (`movesOn`).
  - A steered note (`Msg.steered`) is a user message, so it passes the cards before it.
  - A message that failed before the server took it passes nothing.
  - An info-only notice message (only `notice` cards without fixes, no next steps) passes nothing.
- **Exception, picked by sending:** if the sending message is this card's own answer, the card settles as `picked`
  (`pending: true`), not `skipped`. The answer is either:
  - the card the client named (`pending.card`), when the answer fits it;
  - or text that `matchChoices` finds on the most recent unanswered, not-passed options card.
  This mirrors what the server records.
- **A committed message never picks by text.** Only the server's `answered` does. Production's 10 unanswered cards
  stay unanswered (one quiet line each, §12), even where the next message happened to equal a choice.
- **Live views settle on "newer" too.** No later card may have the same kind key (`kindKeyOf`):
  - `plan` and a `breakdown` without `gateId` share `book`;
  - `style_choice`, `cast`, `recap`, `style_presets`, `share` and `renders` key by type;
  - the rest key by what they show: `refs:<owner>`, `versions:<target>`, `translation:<languages>` and
    `history:<view>`.
- **Never settled by passing:**
  - **an open gate** (`doc.gate.id === card.gateId`, status `open`): it is the one live approval, and the redesign's
    Approval bar mirrors it;
  - **a running render**: a target queued or rendering keeps live only the **latest renders card that includes
    it**. "Redraw page 1" or "Render all" never brings back every earlier renders card with those pages: an older card
    stays settled and its line counts them as "being redrawn";
  - **a running publish** (`status: 'running'`);
  - **an outage card with a waiting "Wait and retry"** (`card.wait.state === 'waiting'`, kept on the card by the server
    since dr-resume, so every tab and device agree);
  - **the latest translation card** for its languages while the director works and an edition is unfinished
    (`opts.working`). An older card for an edition that never finished (failed, abandoned) stays settled.
- **States:** `open` (a question or approval to answer now), `live` (a current view), `settled` (the line). Outcomes:

| Card | Settles when | Outcome |
|---|---|---|
| `options` | answered, or over (§12) | `picked` · `answered` (typed) · `skipped` (`closed` says why) |
| `conflict` (A3) | every item resolved, or passed | `resolved` · `left` (the creator's edit stands) |
| `gate` | its gate closes or is replaced | `closed` (the line reads the stamp, §4) |
| `breakdown` with `gateId` | its gate closes | `folded`: nothing renders, the gate's line covers it |
| `style_choice` | the person's next message, pages, characters or the cover start drawing, or a newer looks card; words the studio says after it leave it open, so the looks can be compared | `passed` · `newer` |
| book, `cast`, `recap`, `refs`, `versions`, `share`, `history`, `renders` | passed, or a newer card of the kind | `passed` · `newer` |
| `review` | the person's next message, or a newer review; what the studio says after it (a panel drawn again) leaves it open, so the list can be worked through | `passed` · `newer` |
| `style_presets` | passed, or a newer one; a pick marks it and it stays while it is the newest | `picked` · `passed` · `newer` |
| `publish` | done or declined, or passed (never while `running`) | `done` · `passed` |
| `notice`, `model_outage`, unknown types | passed | `passed` |

## 3. The line (`summaryOf`)

- **Signature:** `summaryOf(card, doc, settle, cost)` returns `{ text, tone, link?, folded? }`, or null while the card
  is open or live.
- **Words only.** `tone` is `done` (a ✓: picked, approved, published), `quiet` (muted: skipped, closed, replaced) or
  `plain` (the card's own icon).
- **Prices go only through `cost`,** the viewer's formatter: the client's `conversation/cost.ts` `useCostFormat()` or
  the server's `costFormatter()`, which both have `approx`.
  - Governed users read a share of their usage, never `$` or `¢`.
  - Without a formatter the line names no amount.
- **Gate lines (bug B3).** A close the studio made never reads as the creator's "Not now":

| Stamp | Line |
|---|---|
| `approved` | "Approved · ≈ $0.42 · 6 pictures" (governed: "Approved · ≈2% of your usage · 6 pictures") |
| `declined` by the user | "Not now · nothing spent" |
| `declined`, by the system or unknown | "Closed · nothing spent" |
| `nothing_to_draw` | "Nothing left to draw · nothing spent" |
| `replaced` | "Closed · a newer price replaced it" |
| `superseded` | "Closed · a newer request covered it" |
| `expired` | "Closed after a day · nothing spent" |
| none, and not the current gate (legacy) | "An earlier approval" |

- **Other lines:**
  - **options:** "You chose Noir ink and Crayon"; a typed answer reads "You answered “…”", clipped to 60
    characters at a word.
  - **Picked for you** (`blocking: false`; KID-2): "Picked for you: 6 pages", or "You picked 8 pages" after a tap.
    It stays live, with every tile one free tap away, until the chat moves on or a newer card with the same `about`
    replaces it. A typed message never answers it. A tap reads the tile against the comic as it is now, so a later
    edit (a rename, a drawn sheet) is never undone by an older tile.
  - **conflict:** "Kept yours (2) · used the director’s (1)", or "Left as yours".
  - **book:** "Page plan · 12 pages · 38 panels" from the stamped counts. Legacy: "An earlier page plan". Replaced:
    "Closed · a newer plan replaced it".
  - **renders:** "Drew 6 pages and the cover · 1 didn’t finish · 1 being redrawn", tallied from current statuses:
    ready or stale counts as drawn; queued or rendering (a newer run is drawing it) reads "being redrawn"; failed,
    never started or gone reads "didn’t finish". When everything is busy again: "Being redrawn: 2 pages". The link is
    "Open the pages" (several targets, or the cover, which lives with the pages), "Open page 3", "Open the cast" or
    "See the looks".
  - **looks:** "Your book uses Noir ink", or "4 looks" when none was used, with "See the looks".
  - **picture cards** (`versions`, `refs`, `style_choice`, `cast`) keep one link as well; photos and places open
    "Open Assets" (`open_tab: 'media'`). Every link is a `ClientAction` (`open_page`, `open_tab`): it changes nothing.
  - **review:** "Review · found 3 things", what it found when it was posted (some of it may be fixed by now), or "Review ·
    nothing noted", with "Open the pages".
  - **notice:** its text (≤ 200 characters), plus "· 2 fixes offered".
  - **outage:** "{Model} was paused · 3 pages waited". No status fetch.
  - **publish,** by mode, never claiming a change that did not happen (no Copy link under D3):

| Mode | Done | Failed | Declined, or passed while pending |
|---|---|---|---|
| `publish` | "Published" | "Didn’t publish" | "Not published" |
| `update` | "Updated" | "Didn’t update" | "Kept the published version" |
| `unpublish` | "Unpublished" | "Didn’t unpublish" | "Still published" |
| `regenerate` | "New link made" | "Didn’t make a new link" | "Kept the current link" |

  - **unknown:** "Earlier card", never silent and never interactive.
- **Feature cards** may give their own words through `CardRegistration.settledSummary`
  (`components/comicstudio/extensions.ts`). It returns null to keep `summaryOf`'s line.

## 4. Server stamps (§5.6)

Two facts the live doc forgets are stamped on the card with `message_patch`. Each stamp is at most about 120 bytes.

- **The gate outcome, `closed`:** `{ status, by, usd?, imageCount?, model?, at }`.
  - `status` is one of `approved`, `declined`, `nothing_to_draw`, `replaced`, `expired` or `superseded`.
  - `by` is `user` only for the creator's own Approve and "Not now".
  - The quote (USD, image count, model clipped to 24 characters) is kept only for an approval.
- **Every gate write goes through `commitGate(ctx, gate, origin, write)` in `jobs.ts`.** It writes the `gate` op and,
  in the same commit, the stamp (`gateStampOps`):

| Site | Write | Stamp |
|---|---|---|
| `approveGate`, stale quote: re-quoted | close | `replaced`, by the system |
| `approveGate` | close | `approved`, by the user, with the quote |
| `approveGate` → `reopen()` (the run never started) | reopen | **cleared**, so it never reads "Approved" |
| `approveGate` → `close()` (nothing left to draw) | close | `nothing_to_draw`, by the system |
| `declineGate` (`decline_gate`: GateCard, the board, a chip the creator taps) | close | `declined`, by the user |
| `createGate` | open | the open gate it replaces: `replaced`, by the system |
| `startSpend`: a newer spend makes the gate moot | close | `superseded`, by the system |
| `startRecheck`: the same | close | `superseded`, by the system |
| `session.ts` `recoveryOps`: open for longer than `GATE_EXPIRY_MS` (a day) | (gate op + stamp) | `expired`, by the system |

  A gate card the conversation does not show yet (a director turn still collecting its cards) is not stamped.
- **"Write the pages again"** and **"Bring back the 12-page plan"** are never stamped: whether they still apply is read
  from the comic (`planAsk.ts` `planButtonPassed`). The question's words stay and its button goes once the pages were
  replaced; the chip goes once another plan is the kept one.
- **Plan counts, `counts`:** `{ pages, panels }`, set by `withPlanCounts(card, doc)` where `jobs.ts` posts a book card:
  - the plan breakdown after `plan_pages`, and its unchanged-inputs reply;
  - the status breakdown of a "nothing to draw" reply.
  The cards `tools.ts` (`render_pages` with nothing to draw) and `tools/breakdown.ts` post carry them too (wave note 3,
  applied at the S2b integration): `breakdownCardFor` stamps them, so `intents.ts` and `actions/breakdown.ts` get them
  through it.
- **Types without touching `doc.ts`.** `doc.ts` is frozen in S2, so:
  - `GateCardStamped` (`Extract<Card, {type:'gate'}> & { closed? }`) and `BookCardCounted` are declared in
    `settle.ts`;
  - they are read through `gateClosedOf` / `planCountsOf`, which validate (`isGateClosed`, `isPlanCounts`);
  - `normalizeCards` keeps gate, plan and breakdown cards exactly as stored.
  Folding the types into `doc.ts` waits for its next owner slot.

## 5. Server agreement (§5.7): applied at the S2b integration

`director.ts` belongs to B-TOOL in S2, which could not see `settle.ts`, so this was a wave note; the S2b integration
applied it after B-TOOL merged (`server/src/comic/director.settle.test.ts`). It applies when
`settledCardsOn(ctx.caps?.admin)` (the route's `recordOptionAnswer`, `runDirectorTurn`'s own fallback call and its
`conversationForDirector(..., { outcomes })`), so a viewer who still sees live cards keeps today's behaviour:
- **`answerByRef` returns `'kept'`** for a card whose message is followed by a user message. Nothing is written, and
  the message is handled as ordinary text, so an old tab can no longer reopen a settled question.
  (`recordOptionAnswer` runs before the user message is committed, so the current message does not count.)
- **`resolve_conflict` is refused on a passed conflict card** (`actions/conflict.ts`, added at the S2b ship review):
  a card followed by a committed user message is settled "left" (the creator's version stands, and the director was
  told so), so a late tap from a stale tab or a replayed answer gets "That question has moved on: your version stands.
  Nothing was changed." and changes nothing (`server/src/comic/actions/conflict.settled.test.ts`). Gate cards were
  already safe (the single `doc.gate` slot and its id check).
- **`recordOptionAnswer`'s text match** considers only cards after the last user message (not passed), through
  `settle.matchChoices`. The director's own `normalizeAnswer` and `pickedChoices` are removed.
  `server/src/comic/settle.parity.test.ts` pins that both give the same ids today.
- **`cardText` adds the outcome** (`settle.outcomeForModel`): "[asked: … — options: …; no option picked]",
  "[asked: … — options: …; answered: Noir ink]", "[asked the user to approve a spend; approved]". "no option picked",
  not "skipped": the next message may still answer the question in free text ("the noir one"). An open card's outcome
  is empty and adds nothing. It names no amount: a governed user's director never sees a dollar figure to repeat.
  A conflict card adds its outcome inside its bracket the same way.
- **dialogue_edit's confirm gate** (`tools.ts` `confirmAnswerOf`) still reads `card.answered` as choice ids, which
  `commitAnswer` keeps writing (B-TOOL wave note 10, checked at the integration).

## 6. Flags and decisions

- **`SETTLED_CARDS`** (`'off' | 'admins' | 'all'`, a code constant in `settle.ts`) is **`'all'` since R00** (the owner
  asked for old questions to close for every creator, not only admins). It was `'admins'` in S2 and S2b.
  Every creator now sees an old card as its one line, and the server keeps a late tap or typed answer to a passed card
  (options: `kept`; conflict: refused with `SETTLED_TEXT`), so an old question changes nothing. `settledCardsOn` reads
  `studio.caps.admin` only for the `'admins'` stage, so `capabilities.ts` is untouched. **Rollback:** `'off'` is the kill
  switch (every card live again, as before S2); it is a code constant, so off is one commit and a redeploy, and
  `'admins'` goes back to the S2b stage. `components/comicstudio/conversation/settledCards.off.test.tsx` pins what
  `'off'` gives back.
- **The stamps are written for everyone.** They are data only, and the existing GateCard keeps reading `doc.gate`.
- **`SETTLE_COURTESY_MATCH = false`** (lead decision D14 at the S2b integration: it stays false; turn it on only after
  the admin week shows misses). settle.md D7 ("Noir ink, please" picks Noir ink: a courtesy suffix only, never a
  fuzzy guess) has no recommended default. `matchChoices(card, text, { courtesy: true })` already does it, for when
  the owner decides.

## 7. Tests

- **`shared/comic/settle.test.ts`:**
  - heist-12p's `o1` settles as skipped;
  - the production-shaped fixture (10 passed option cards) is all skipped;
  - a tapped card is picked, and a sending message equal to a choice is picked (pending);
  - an open gate that was passed stays open, and a running render and a waiting retry stay live;
  - "Redraw page 1" keeps only the newest renders card live: the old one reads "· 1 being redrawn", never
    "didn’t finish";
  - only the latest translation card stays live while the director works;
  - a running publish stays live, and every publish mode reads honestly;
  - latest-of-kind works across plan and breakdown cards, and within one message;
  - an unstamped replaced gate reads "An earlier approval";
  - every gate line, and a governed line has no `$`;
  - `isOpenQuestion` equals A1's `openQuestion` on A1's cases;
  - the stamp size and guards.
- **`server/src/comic/jobs.gateClosed.test.ts`:**
  - approve stamps `approved` with the quote;
  - a new gate stamps the old card `replaced`, and a stale re-quote does too;
  - `nothing_to_draw` is stamped, and so is the user's "Not now";
  - a moot gate is stamped `superseded`, by a newer spend and by a confirmed re-check;
  - the reopen clears the stamp;
  - expiry stamps `expired`;
  - `plan_pages` posts counts, and so do its unchanged-inputs reply and a "nothing to draw" status breakdown.
- **`server/src/comic/settle.parity.test.ts`:** `matchChoices` equals the director's `pickedChoices`.

## 8. The client (SETTLE-UI)

### 8.1 Who sees it

- **Settled rows are behind `SETTLED_CARDS`** (`'all'` since R00; `'admins'` in S2 and S2b): `ConversationPane` builds
  the settle index only when `settledCardsOn(studio.caps.admin)`, which is now true for every viewer. With `'off'` every
  card is live again (`settledCards.off.test.tsx`).
- **For everyone** (they change no card, only how the conversation is drawn and when the queue waits):
  - the fresh-only entrance (MO-2, bug B24) and the memoised rows (PF-7a, perf F9);
  - A1's queue no longer waits on a question the creator moved past (§8.6);
  - `GateCard`'s closed copy reads the stamp (§8.5), so a close the studio made never reads "Not now" (bug B3).

### 8.2 The row (`components/comicstudio/conversation/cards/SettledCard.tsx`)

- **Anatomy:** one row, 28 px high (44 px on coarse pointers), no `CardShell` frame, at the card's place in the reply.
  - A 14 px mark: a ✓ in `TONE_TEXT.success` for a `done` line (picked, approved, published); a muted dot for a
    `quiet` one (skipped, declined, closed, replaced); otherwise the card's own icon (options, gate, plan, renders,
    cast, style, recap, versions, photos, translation, publish, share, outage, History, notice).
  - The words from `summaryOf` (`settledSummaryFor` adds a feature card's own `settledSummary` words), 13 px,
    `--ds-ink`, or `--ds-muted` for a quiet line. They wrap at any width. A notice's words clamp to 2 lines
    (`line-clamp-2`, §5.2), so an old error stays a compact log line at 320 px; the words stay whole for screen
    readers. Every other line wraps whole.
  - **At most one plain link**, for renders and picture cards: "Open the pages", "Open page 3", "Open the cast",
    "Open the style", "Open Assets". It is an `<a>` whose click runs the controller's `runClientAction` (`open_tab`,
    `open_page`): navigation only, never a change. Without a controller to run it, the link is left out.
- **Never a control:** no `<button>`, input, toggle or "Show details" (D3). Nothing is `disabled` or `inert`; there is
  nothing to disable. A settled card mounts no `<img>`.
- **Accessibility:**
  - the row carries `aria-live="off"`, so collapsing old cards when the creator sends is not announced by the log
    (`role="log"`, `aria-live="polite"`, `aria-relevant="additions"`);
  - an error notice keeps `role="alert"` only while unsettled: a settled notice is its row, so a reload never
    re-announces an old error;
  - **focus on settle:** when focus was inside the live card as it settled (the creator just tapped an option, its
    button is gone), the summary takes focus (`tabIndex=-1`, `preventScroll`), so a screen reader hears "You chose
    Noir ink" instead of losing focus to the page. It shows `FOCUS_RING` (`:focus-visible` only): a keyboard user who
    picked with Enter sees where focus went and Tabs on from there (WCAG 2.4.7); a tap never rings it. A card that
    mounts already settled, or settles while focus is elsewhere, never takes it;
  - no animation on the row; the link's hover ink is `motion-reduce:transition-none`.

### 8.3 Choosing live or settled (`CardRenderer`)

- With a `settle` from the index and `state === 'settled'`, `CardRenderer` renders `SettledCardView` and **never
  mounts the live component**: no option chips, "Approve & render all", paid "More options" or "Draw N sheets", no
  render thumbnails or their signing requests, no History fetch (`HistoryCard`), no model-status request or
  re-check on a return (`useModelStatus`), no per-revision `summarizeBook` / `quoteRenderPages` / `applyOps` in old notices.
- A gate's own breakdown (`outcome: 'folded'`) renders nothing and takes no room: the gate's line covers it.
- A card type this client does not know reads "Earlier card": never silent, never interactive.
- Without a `settle` (SETTLED_CARDS off, older hosts, tests that render a card alone) every card renders live,
  exactly as before.
- The error boundary starts over when a card settles (it is keyed on live/settled), so a live card that failed still
  gets its one line instead of "This card couldn't be shown" for ever.

### 8.4 The conversation (`ConversationPane`, `MessageItem`)

- **The index:** `buildSettleIndex(doc, { pending, working })`, memoised on the doc revision, this tab's pending message
  and whether the director is working (a waiting "Wait and retry" is on its card in the doc). Each reply gets the index;
  each card its settle.
- **Picked at once:** tapping an option sends the answer with the card's ref; the pending message is "sending", so the
  card reads "You chose Noir ink" in the same tick, before the server has the message, and its choices are gone. Any
  other message the creator sends closes the question: one quiet line (§12).
- **Compact log:** consecutive settled rows in one reply stack 4 px apart (`data-settled-slot`), not the reply's
  12 px; live cards keep 12 px.
- **Assign:** the user bubble's "Unassigned · Assign" and the per-photo assign button show on the latest committed
  user message only (none while this tab's message is sending). An older unfiled photo reads "Not filed yet".
- **Fresh-only entrance (MO-2; styles.md M3 with C17):**
  - the pane seeds, once per doc, the newest server `at` present on its first render (`seedEntrances`, a module-level
    map in `MessageItem`). Only a message whose `at` is newer rises in: the server clock on both sides, so a device
    clock that is off changes nothing;
  - this tab's sending bubble and a reply streaming in before it is committed rise as they appear; their committed
    copies (the same id, or the same words for the bubble) never rise a second time, and a remount never replays;
  - a fresh user message gets `ds-rise-in`; a fresh reply's column gets `ds-stagger`, so its words and first 12
    cards arrive one after another. `styles/ds-motion.css` turns both off under reduced motion;
  - the old `studio-reveal` on every row and card (which replayed on every mount) is gone.
- **The work receipt (kids-talk ag-receipts; `docs/features/work-receipts.md`):** a Director reply that changed the
  comic ends with one row, "Changed 4 things · Details", after its cards and chips. It shares its line with the reply's
  rating and never sits inside the reply's More. Settled cards above it are unchanged. A reply still streaming has no
  row.
- **Memoised rows (PF-7a; perf F9):** the pane renders `UserMessageRow`, `AssistantMessageRow` (React.memo) and
  `PendingMessageRow`. `useRowStudio` keeps the controller's identity while only `drafts` changes, so a token delta
  re-renders only the row it streams into. Any other change (a doc revision, busy, caps, …) is a new controller and
  re-renders every row, so the memo never hides fresh state.

### 8.5 `GateCard`'s past tense

The live `GateCard` (settled cards off, or a gate card rendered alone) reads a closed gate's sentence from the stamp
(`gateClosedCopy`):

| Stamp | Sentence |
|---|---|
| `declined` by the user | "Not now. Nothing was spent." |
| `declined` by the system | "Closed by the studio. Nothing was spent." |
| `superseded` | "Closed. A newer request covered it, and nothing was spent here." |
| `expired` | "Closed after a day without an answer. Nothing was spent." |
| `nothing_to_draw` | "Nothing left to draw. Nothing was spent." |
| `replaced` | "This approval was replaced by a newer one." |
| `approved`, and a newer gate followed | "Approved · ≈ $0.42 · 6 pictures." (governed: a share of their usage) |
| `approved`, still the current gate | "Approved. Drawing now." |
| no stamp (older cards) | today's words |

### 8.6 A1's queue

`messageQueue.openQuestion(doc, pending?)` is `settle.isOpenQuestion`, and `holdReason` takes an optional `pending`.
A question that is over (§12) no longer holds Up next. Before, a director turn that ended without a reply left the old
question holding every note behind "Answer the question above first".

### 8.7 QA scene

`qa/app/scenes/director-settled.tsx`, as an admin (`caps.admin`) over the QA controller:
- **`?surface=app&scene=director-settled`** (what the DS-1b layout smoke measures): the reply column, through the
  pane's own rows and the same settle index, on heist-12p plus three more turns a little later
  (`directorSettledHistoryDoc`): "Render all" approved and stamped, every page done, the cover question answered.
  Every card is its line: an unanswered question, a replaced plan, an approval with its quote, a resolved conflict,
  renders tallies with their link, notices, the recap, picked answers.
- **`…&pane=1`**: the same chat one step earlier (`directorSettledDoc`) in the real `ConversationPane`: the old
  cards are lines while the open "Render all" gate, the running renders and the last question stay live.
- The smoke runs `--grep @app` at 320 to 1440 px, light and dark. The pane view is for a manual look: its live cards
  and composer are the studio scenes' to measure (two pre-existing findings there are wave-noted: the stale render
  tile's accessible name, and `transition-all` controls under the skin's reduced-motion check).

### 8.8 Tests (each fails without the client code; mutation-proven)

- `conversation/MessageItem.settle.test.tsx`: heist-12p has no enabled control inside any settled card (control:
  with settled cards off, o1 keeps its tiles and Done); the long chat keeps the open gate, the running renders and
  the open question live, mounts no image in a settled row, and reads the stamped approval, the answer and the
  conflict; the QA scene's history is settled rows only; rows are `aria-live="off"` and stack 4 px apart; Assign only
  on the latest user message, and on none while this tab's message is sending.
- `conversation/ConversationPane.live.test.tsx`: through the pane's own wiring, a waiting "Wait and retry" (on the card
  in the doc) keeps its passed outage card live with "Don't retry", which asks the server to stop, and a stopped wait
  settles the card;
  the real flow (tap "Wait and retry", then send something else) keeps the cancel; a translation stays live while
  the director works and settles once it stops.
- `conversation/cards/CardRenderer.settle.test.tsx`: a settled renders card mounts 0 `<img>` and keeps one link; a
  settled history card makes no `api.list` / `api.compare` call; a settled outage card makes no status request;
  `role="alert"` only while unsettled; a notice clamps to 2 lines; folded breakdowns, unknown types, governed gate
  lines, feature words.
- `conversation/cards/CardRenderer.boundary.test.tsx`: a live card that threw reads its settled line once the chat
  moves past it.
- `conversation/cards/SettledCard.test.tsx`: the marks and inks, no control and one link, no animation, the 28 px row
  and its 44 px coarse target (row and link), only a notice clamped, and the focus hand-off (to the summary,
  `preventScroll`, with a focus-visible ring; never stolen).
- `conversation/cards/OptionsCard.settle.test.tsx`: a tap reads "You chose …" before the server answers; multi-select
  and typed answers; any other message closes the question; with the flag off, today's locked chips.
- `conversation/cards/GateCard.stamp.test.tsx`: the stamp's past tense; a studio close never says "Not now".
- `conversation/MessageItem.entrance.test.tsx`: 20 stored messages give 0 animated nodes and a new one gives 1; a
  fresh row keeps its class when it re-renders mid-animation; the server clock decides; no replay on remount; the
  sent bubble and a streamed reply rise once.
- `conversation/ConversationPane.memo.test.tsx`: a token delta re-renders only the streaming row and no user row
  (flag on and off); a doc revision still re-renders.
- `messageQueue.test.ts`: a passed card does not hold the queue.

### 8.9 Decisions recorded here (lead decision D3, CHANGED)

- **No "Show details", no details body, no `settledDetails.tsx`**, so the row's "except Show details", "lazy width-160
  images once opened" and "static option visuals" tests fall away (s2b-collisions C-6).
- **No Copy link on settled publish and share rows**: D3 says no controls; the line says what happened, and the live
  Share sheet keeps the link.
- `OptionsCard`, `NoticeCard` and `ConflictCard` needed no edit: a settled card never mounts them, so the options
  card's locked state, the notice's live region and A3's resolve buttons simply are not there once settled.
- `GateCard`'s "embedded breakdown only while open" was already true (settle.md V.5).
- **One test edit outside the row's Owns:** `conversation/registryCards.test.tsx:47` finds a registry card's slot by
  `[data-card-slot]` instead of `[data-role="assistant"] .studio-reveal`, because MO-2 removes the replaying
  `studio-reveal` class from card slots. One selector, no assertion changed; no other S2a or S2b package touches the
  file. Recorded for the S2b integration.

## 9. Q-SETTLE: the options vanish once the creator has answered

The owner asked, many times, that the agent's options disappear once the creator replies or picks one. The rule now
holds everywhere: **options are live only while they are the newest ask and nobody has answered them.** Settled state is
still derived from the stored conversation (and this tab's message on its way), so a reload and another device agree.
The full inventory of cards and chip rows, with where each settled before and after, is in the wave notes.

- **A later assistant turn moves the conversation on** (`settle.ts` `movesOn`). Actions and jobs answer with assistant
  messages: the progress message a tap posts, a job's outcome, "Locked …" after a style pick. Before, only a user
  message passed a card, so the question above a tap's result stayed open. Now any later user message, and any later
  assistant message that offers next steps or carries a card other than an info-only notice, passes every card before
  it. An info-only notice (a history budget notice, an archive eviction) is not an ask and passes nothing, so it never
  closes a question the creator is about to answer; the queue still holds on that question (`isOpenQuestion`).
- **Questions have their own rule since §12.** The bullets below still say when every other card settles; an options card
  the Director waits on and a conflict follow `shared/comic/questions.ts`.
- **Background work moves no other card past what was asked while it ran.** A message that background work posts on its own
  carries `runAt`, when that work started (`Msg.runAt`): every message of a render run (`jobs.ts` `RenderRun.message`:
  its progress, its late progress message, its outcome), a translation run's start and result (`i18n/index.ts`), a
  publish result (`actions/publish.ts`) and the request's closing allowance notice (`routes/comic.ts`). Such a message
  passes a card only when the work started at or after the card's message, or when it asks something itself (a question
  with choices, a conflict, an approval, suggested looks; `carriesAsk`). So a render the director started in the same
  turn, or one already running, never settles the suggested looks, a pending publish or an outage card (a question or a
  conflict closes once that work reports its result, §12); the progress and the result of a tap made after the card still do.
  Messages without `runAt` (older docs, a tap's direct answer) move on as before.
- **Work the person confirmed earlier carries the confirm time** (`RunActionOptions.runAt`). Two runs start later than
  the moment they were confirmed, and used to post as if they were new: the redraw a model switch chains after its
  sheets (`actions/models.ts` `chainAfterSheets`: the pages and cover start once every sheet is ready on the new model),
  and a "Wait and retry automatically" that starts once the model is back. Now every message they post carries the
  confirm time as `runAt`: the switch's lock time for the chained redraw (both runs and the chain's own "the sheets
  weren't redrawn" / "couldn't start" notices), and the moment the person armed the wait for its run (since dr-resume the
  server starts it itself, from the card's `wait.runAt`, on the next request for the comic: reliability.md §6; the
  stream request still accepts `confirmedAgoMs`, a duration a client may send for an action confirmed earlier, kept up
  to 24 hours and stamped as `runAt = arrival − ago` through `deliver`, `commitWithMessage` and `RenderRun.message`). So
  a card the Director posted while the sheets drew, or while the wait waited, stays live after the redraw lands. A
  tap made now ("Try again now") is still a fresh turn. Tests: `actions/models.test.ts` (a question asked while the
  sheets draw stays open; the chain's notice carries the switch time), `routes/comic.routes.test.ts` (`confirmedAgoMs`
  parsing), `outageWait.test.ts` (the wait's messages carry its `runAt`).
- **The server's answer rule is unchanged** (`isPassed`, user messages only): a typed answer that matches a choice of
  the newest unanswered question since the creator's last message still records on it, and the card then reads
  "You chose …". The director's history reads outcomes by that same rule (`cardSettle(..., { passedBy: 'user' })`):
  "no option picked" only once a user message followed the question, so a question the chat already hides is still
  shown to the model as asked while the creator's next words may answer it.
- **Looks nobody picked leave nothing** (`isHiddenSettle`): a reply that was only those, with no words of its own, leaves
  no row. A choice keeps its line ("You chose Noir ink"), and since §12 so does a question nobody answered.
- **Next-step chips** (`ConversationPane`, `NextStepChips`):
  - they show under the newest reply only while nothing has been sent: the live queue no longer keeps them while the
    director works on the creator's message (they went to Up next before);
  - a tap on a chip that sends words or runs an action collapses the row at once to "You chose: Make the cover" (a
    spinner while it runs, no price on the line); the message it posts then takes the row away; a refused tap brings
    the chips back; navigation chips (Read it, See the pages) never collapse it;
  - a text chip already waiting in Up next keeps the row at "You chose: … · Up next";
  - a free edit chip (`patch`: "Use the layout that fits page 3", "Switch to Standard quality") posts no message, so the
    doc remembers the choice: once its edit is in the comic the whole row reads "You chose: …", its alternatives
    gone, read from the live doc (`cards/patchState.ts`, shared with the notice; it also reads `settings` and `format`
    switches), so a reload agrees. A free edit whose page is gone is not offered;
  - chip keys come from the offered row, so a chip retired by a doc update never shifts the key of the one running.
- **Keep it** under a picture drawn again is answered on this device (`conversation/keptTakes.ts`, shared with the Change
  card's Keep, for this visit): the row says "Kept.", that chip and the Try again or Go back beside it leave, and the comic's
  own next step comes up. Focus moves to the note. While a live Change card asks the same thing, no chips show.
- **The offered book** (`work_plan`, kind `book`): a reply that changes the book moves the card into it, so the earlier
  one folds to "A newer price replaced this one". After "Not now" the line reads "Your book · not now" and keeps one free
  button, **Show my book** (`offer_book`), as long as it is the comic's last offer, nothing is up and something is left
  to draw (`canShowBookAgain`). A run that ended reads "Done · 4 steps" or "Stopped here. What is drawn is kept."
- **Notice fixes are alternatives** (`NoticeCard`): once one is taken (tapped and running, a free fix in the comic, a
  paid one drawing), the other fixes for the same page are not offered any more; a fix for another page stays.
- **Unchanged on purpose (open for a decision):** an open gate stays the one live approval after a typed reply or a
  later turn (no text path approves a spend, and on a phone the chat card is the approval in view; the board's
  `GateBanner` mirrors it only where the board shows); a stale gate is settled and its Approve is never mounted.
  Settling an open gate once moved past, or closing it on the server when the creator writes, changes how a paid step
  waits for Approve, so it waits for the owner. A running render, a running publish and a waiting "Wait and retry" stay
  live as before.
- **A reply that renders nothing takes no slot** (`MessageItem` `assistantRowEmpty`): the pane leaves it out entirely,
  so an old one never leaves an empty offscreen wrapper holding room in the log.
- **The main chat is not this rule.** The Chat studio's clarify card (`components/chat/artifacts/ClarifyCard.tsx`)
  follows the chat's own settle model (CHAT-0) and reads "Not answered, you moved on"; following this rule there is a
  separate decision for that surface.
- **The guard:** `CARD_SETTLE_RULES` (`settle.ts`) names the rule of every card type and is typed by `Card['type']`,
  and `settleWith`'s switch ends in a `never` check, so a new card type does not compile without a rule in both.
  `shared/comic/settle.turns.test.ts` drives every type through a tap, a typed reply, a later turn and a reload, and
  checks that exactly the types whose rule declares `staysLive` stay live under their condition (and settle without
  it); `conversation/settleRules.guard.test.ts` fails when a feature registers a card type without a rule.
- **QA scene:** `?surface=app&scene=chat-moved-on`.

## 10. Picked cards (kids-talk KID-2)

- **What it covers:** a settled options card that is a Picked card (`settledV2DetailOf` in `SettledCard.tsx`). A question
  carries itself on its own line instead (§12).
- **What the row shows:**
  - The title, in muted ink above the line.
  - The line itself.
  - The picked option's consequence and "Recommended", in muted ink after the line ("· Page 1 opens in the woods ·
    Recommended").
- **Its ✓ is ink, not the success colour.** A paid option's consequence carries its price, and nothing coloured sits
  beside a price.
- **Still no control:** no button, no toggle, no "Show details".
- **Tests:** `SettledCard.test.tsx` ("a settled Picked card").

## 11. While it draws (fn-premiere)

The free "While it draws" card (`type: 'finishing'`: `{ id, titles? (≤3), blurb? (≤600), skipped? }`, kept to those
fields by `normalizeCards`) offers a book's finishing touches while its pages draw. Everything on it is free and made by
software; it never shows a price and never suggests the Library. The finish line it leads to (Meet the cast, the
premiere) is in `docs/features/comic-reader.md` § The finish line.

- **When it arrives** (`server/src/comic/finishing.ts`): only when the person asks for title ideas (`TITLE_ASK_RE`).
  - A run no longer posts it by itself: the title page, the end and the back cover are chosen on the Book card before
    anything is drawn, and a run's reply shows its own result only (`comic-studio-v4.md` § One calm reply). A card an older
    comic already has stays where it is and works as before.
  - The free tool `offer_finishing { titles, blurb }` is offered on that turn when the comic has pages, is not a handmade
    book, has not premiered, and nothing waits for Approve (no approval open, no book offered). A turn shows one card
    (`collectTurnCard`). It lives in the timeline tool group.
  - Title ideas all go through one function, `shared/comic/finish.ts titleIdeas`: trimmed, wrapping quotes and a final
    full stop dropped, at most 4 words for a young creator or a young or simple voice (8 otherwise) and 60 characters
    (an idea over either is dropped, never cut), no duplicates, never the current title, at most three.
- **The card** (`components/comicstudio/timeline/FinishingCard.tsx`, registered with the timeline feature). Every tap is
  ONE free studio patch with the timeline's Undo toast:
  - **Grown-ups:** "Finishing touches while your pages draw." Title ideas as chips plus "Keep “{the title it had}”"
    (or a "Give me title ideas" chip that asks the Director, once); the book pages Title page, Meet the cast (disabled,
    with the reason, until a cast member has a drawn sheet), “The End” page and Back cover (showing the suggested blurb,
    which it uses when switched on); the inside-cover line (`ReaderSettings.dedication`, ≤140); the page turn, with the
    paper-turn preview.
  - **Young creators and the simple voice** (`kidsCardFor`, the same rule as the premiere's steps): "Who is it for?"
    (writes the dedication as “For {name}”, or keeps a sentence the child wrote, ≤140: `dedicationFor`) and "Pick a
    title" with up to three short picks (labels of at most four words). No book-page switches, no page turn, no price.
  - **"Give me title ideas"** works the whole time the pages draw: it waits only for a Director turn in flight
    (`studio.messageBusy`, the composer's own rule, `titleAskWaits`), never for the drawing itself, whose live work
    keeps `studio.busy` on until the last page lands.
  - **Skip / Done:** the card's one server call, `skip_finishing { cardId }` (free): it stamps the card `skipped: true`
    with a message patch, so a reload and another device read the same settled line. It reads Done once anything on
    the card is set.
- **Settling** (`shared/comic/settle.ts`): a live view until Skip/Done (`skipped`), the book's premiere (`done`), a
  newer finishing card, or the conversation moving past. The line, words only and read from the doc (so an Undo or a
  change on the Pages tab shows): "Finishing touches · “{title}” · title page · Meet the cast · The End · back cover · a
  dedication" (the title only when it is one of the card's ideas; Meet the cast only while the page shows, so not with
  no drawn sheet), else "Finishing touches · skipped" or "· none yet", with one link to the board. The Director is told
  what the creator chose (`finishingPicks`): "done: {picks}" after Done, or "skipped" only when nothing was set; the
  Skip/Done action's own message says the same, and neither card is offered again. A part a new comic starts with by
  itself is not a pick: the line and the picks count only what the person switched (the part left `book.auto`), and the
  last page is named by what it says (The End, or To be continued).
- **Tests:** `server/src/comic/finishing.test.ts` (a run posts none and keeps an older one; the tool's offer, ideas and
  fold; it waits for Approve on a plan of work),
  `tools/timeline.test.ts`, `shared/comic/finish.test.ts` (`titleIdeas`, `dedicationFor`), `settle.turns.test.ts` (settles,
  lines, Meet the cast only when shown, the Director told the picks), `comic.contract.test.ts`, `timeline/FinishingCard.test.tsx` (each tap one patch with Undo, Skip and Done,
  the kids card, no price and no Library), and the Gallery demo `premiere/PremiereGallery.test.tsx` ("The finish line":
  the grown-up and kids cards, a pick renaming the demo's own comic with Undo).

## VIS-2

No new chat card: the Redraw tray and its Change card live on the board and in the page editor
(docs/features/direct.md § 10). The Change card in the chat is VIS-5's.

## 12. When a question is over (`shared/comic/questions.ts`)

The owner opened a published comic that had even been translated since, and the studio still said "Next: answer the
Director" over an old question with all its choices. One pure rule now says whether a question is still open, and every
surface reads it: the card, the strip, the side panel, My comics, notifications and Up next.

- **A question is open only while it is the last thing between the person and the Director.** It covers an options card the
  Director waits on and a conflict, never a Picked card. It closes (`QuestionClose`) when:
  - they answer it: a tap, typed words, a voice message, or the thing it asks about;
  - they tap **Not now** (`not_now`), which every live question shows;
  - they send anything else (`sent`);
  - they do anything else on the comic (`acted`): draw, translate, publish, an edit, a look, an added picture. Looking at
    something, or stopping work, is not doing something. Something that was refused is not either;
  - work finishes under it (`work`), also work that was already running when it was asked. "Drawing 8 pages" is not a
    result, so the Director can still ask while it draws;
  - a newer question takes its place (`newer`), so there is one at most;
  - what it asks about is gone (`gone`), such as a page that was removed;
  - the comic was published after it was asked, or the person comes back to a published comic in a later visit
    (`finished`; `components/comicstudio/questionVisit.ts`: a page load, or half an hour away).
- **What is stored.** Everything is read from the conversation, except what leaves no message: "Not now" and a tap or an
  edit. For those the server stamps the question's own message, `Msg.closedAsks[cardId] = { how, at }`
  (`server/src/comic/actions/questions.ts`; the free action `close_question`, and the stream and upload routes). Older
  docs need nothing.
- **Never "Next", never "Needs you" on a finished comic** (`attention.ts`, `stage.ts`): with every page drawn, or the
  comic published, the next step is its own (Read, Share, the next issue). Approvals, plans and failures keep their own
  rules. The saved summary a list reads is put right when the comic is opened (`store.ts` `listingToFill`: same revision,
  same place in the list, one write), and `services/comicWorkspaceActivity.ts` reads an old question on a published comic
  as none.
- **On screen:** one line, what became of it first and then the question, muted: "You chose Plan the new layout",
  "Not now", "You moved on", "The comic moved on", "Replaced by a newer question", "No longer needed", "Closed when the
  comic was published". One that was never answered is a single tap target that brings the question back, on that screen
  only (`CardRenderer`, `canReopen`); "Not now", an answer or any new message folds it again. Its answer names the
  question ("About “Which look”: Crayon"), because other talk came between, and the server records it on that card
  (`reopened`). A conflict comes back until the person's next message, as the server takes its answers.
- **The Director does not ask again** (`server/src/comic/asked.ts`): it reads what was asked and what became of it in one
  line (ASKED BEFORE), a repeat of a question in other words is refused unless the person brought it up, it asks one
  thing at a time, and it does what is free and can be undone instead of asking.
- **Tests:** `shared/comic/questions.test.ts` (one per way a question closes), `server/src/comic/asked.test.ts`,
  `server/src/routes/comic.questions.test.ts`, `components/comicstudio/questionVisit.test.ts`,
  `conversation/cards/CardRenderer.settle.test.tsx` (coming back).
