# Work receipts: what a reply changed, and an Undo for each change

Under a Director reply that changed the comic sits one quiet row: **Changed 4 things · Details**. Details list each
change in plain words ("Cast · Maya’s outfit is now “red jacket”"), each with its own **Undo**; the drawings the turn
started; and the steps it took, each **Done** or **Couldn’t finish**. The reply itself says *why* (the VOICE block asks
for a short why on turns that act); the receipt says *what*. Built on the server from the turn's own commits, never by a
model: no extra call, no extra cost. Release 1 (kids-talk), package ag-receipts. No SQL.

| What | Where |
| --- | --- |
| The stored shape, its normalizer and caps | `shared/comic/receiptDoc.ts` (`Msg.receipt`, normalized in `shared/comic/doc.ts`) |
| Grouping, labels, Undo per item, item states | `shared/comic/receipt.ts` |
| Wire helpers shared with the studio's Undo (`sendableOps`, `compactOps`, `sameWire`, `isNoopOn`, `waitsOnDrawing`) | `shared/comic/undo.ts` (re-exported by `components/comicstudio/useUndo.ts`) |
| Recording a turn's commits and steps | `server/src/comic/receipts.ts`, wired in `server/src/comic/director.ts` |
| The why clause | `server/src/comic/voice.ts` `voiceRules` |
| The row, Details, the phone sheet | `components/comicstudio/conversation/ReceiptRow.tsx`, rendered by `MessageItem.tsx` |
| The one live line while a reply is on its way | `DirectorProgress` in `components/comicstudio/conversation/ConversationPane.tsx` |
| Gallery demo, QA scene | `conversation/ReceiptGallery.tsx` (+ `receiptDemo.ts`), `qa/app/scenes/work-receipts.tsx` |

## 1. What the person sees

- **One or two changes are the line itself** (`ReceiptInline`): "Maya’s outfit is now “red jacket”" with its own Undo, nothing to open. That
  needs a reply that drew nothing, had no step fail and holds no more than it shows; anything else has the row.
- **The row.** "Changed 4 things", then "· Details" ("· Hide" while open). A step that could not
  finish adds "· 1 step couldn’t finish" in the readable warning ink; a reply that changed nothing but had a step fail
  reads "One step couldn’t finish · Details". A reply that changed nothing and finished every step has no row, and its
  rating shows exactly as before.
- **Shares its line with the rating.** The reply's thumbs (`ReplyRating`, `docs/features/reply-ratings.md`) sit at the
  end of the same row and wrap under it on a narrow screen; the rating's note takes a full line of its own when it
  opens (`basis-full` on the row's `[data-reply-rating=noting]` child), so it never squeezes beside the words.
- **Where it sits.** Under the reply, its More, its cards and its chips; never inside the reply's words or its More. A
  reply still streaming shows no row. A reply that changed something and then only asked (no words of its own) keeps
  its row once the chat moves past the question: the question settles away, the receipt and its Undo stay
  (`assistantRowEmpty` in `MessageItem.tsx`).
- **Tablet and desktop.** Details open inline under the row (`Collapse` + `RISE_IN`, at once under reduced motion),
  marked by a hairline at the start edge.
- **Phone.** The row is 44 px (`DENSITY.touch`) and opens a bottom sheet titled "What changed"
  (`mobile/sheets/BottomSheet.tsx`; focus returns to the row when it closes).
- **Each change** reads "Target · what changed" with one button on the end:
  - **Undo** while the change is still what the Director left. A free, undoable patch (`studio.patch`): the studio's
    own Undo then takes the press back ("Undid: take back the cast change.").
  - **Redo** once it is undone (the line says "Undone.").
  - No button when something changed it since: "Changed since, so it can’t be undone here." An Undo never runs part
    of a change, and never lands on a newer edit.
  - "Waiting for a drawing to finish." while the Undo would touch a picture that is drawing.
  - No button and no line for a change that cannot be undone on its own (a page added, a plan written).
  - **What a press says.** One polite status line per Details (`role="status"`, read by screen readers, not shown)
    says "Undone." or "Brought back." once the press shows in the comic, and "Couldn’t save that. Try again." when the
    save fails (that one also shows on the item). Keep the previous version moves focus to "Using the previous
    version." once the picture is back.
- **Drawings** have no money Undo: a drawing is never refunded from here. First drawings group into one line
  ("Drawing · Pages 1–4 and the cover"). A redraw of something that had a picture reads "New version of page 1"; once
  it lands it offers **Keep the previous version** (the free `restore_render`, the timeline's own restore). Before
  that it says "Drawing…", after a failure "Couldn’t finish.", and "Using the previous version." once it is back. A
  redraw drawn again since (a newer picture in front of the one this turn drew) reads "Changed since." with no button:
  the restore only ever brings back the picture this turn replaced, never past a newer one.
- **Steps.** Below the changes, the turn's tool steps in order ("Updating the cast · Done"). A step that failed and
  then succeeded on a later try at the same thing in the same turn (the model fixing its own arguments) counts as
  done; a later success on something else does not (page 3 drawn after page 2 failed leaves page 2's step "Couldn’t
  finish"). "The same thing" is the call's locator arguments (page, panel, line, cast member, place, language:
  `callTarget` in `server/src/comic/receipts.ts`, kept on the turn log); a failed call that named nothing (broken
  arguments) is retried by any later success of that tool. The question a reply asks is the reply, not a step.
- **No amounts, no colour.** A receipt never adds an amount, and for a governed person the server runs every label
  through `governDollars` (`buildReceipt`'s `words` hook), since a label can quote the person's own words. Ink only;
  the one warning reads in `TONE_TEXT.warning`, always as words.
- **Young and simple voices.** The server writes labels, targets and step names through `plainCopy` (young reads
  "picture", never "panel"; "Lettering page 2" reads "Words page 2"), except the person's own words: a quoted value, a
  title, a name (a character called "Panel") stays exactly as written. The client shows the stored words as they are,
  so one receipt never mixes two voices.
- **A Stop.** A turn stopped after it changed something still posts "Stopped." with its receipt: what changed before
  the stop is never silent. A Stop that changed nothing still posts nothing.

## 2. The live line

While the reply is on its way, the log shows one line in `DirectorProgress`: the newest Director step under way
("Updating the cast…"), else "Thinking…". Only the Director's own steps count: `director.ts` tags its activity events
`source: 'director'` (`shared/comic/events.ts`; kept by `studioApi.ts` and `studioReducer.ts`), so a background
drawing's line ("Drawing page 3") never shows there. The earlier five-step "Director activity" disclosure is gone: the
steps land in the reply's receipt. The docked `ActivityLine` stays the one status line for runs (ag-plan's plan of
work), and never says the same step twice: while this line is in view (the list pinned to the latest, not the phone's
board in its place), the docked line leaves the Director's steps and its "Thinking…" here (`turnInView`) and shows only
other work beside the turn (a plan's run, renders landing), else nothing. Scrolled up, it reads as before.

## 3. How a receipt is built (`shared/comic/receipt.ts`)

- **Recording** (`server/src/comic/receipts.ts` `watchTurnCommits`): one session listener per turn, released in the
  turn's `finally`. Every `ops` event moves the tracked doc on (the creator's edits too); only the Director's commits
  made while a tool runs (`during(() => tool.execute(args))`) are recorded, each with the doc right before it, and so
  is the turn's own last change after the tools (`record`: the look and hero a drawing set, decided before the receipt
  is built, so they are on it with their Undo). A
  commit is *exact* when its rev follows the tracked doc's and nothing landed between; a nested commit from another
  listener breaks that, and its item keeps its words without an Undo. Drawings are recorded from `render` ops that
  queue a target (first per target), with the picture the target had.
- **Grouping:** one item per thing changed: the story (`brief`), notes, format, settings, script (`source`), style,
  cover, lettering, the plan, each cast member and place by id (with their photos), each page by id (lines, panels,
  balloons, its own version switches), page inserts, deletes and moves, each language, the glossary, the book, the
  reader. Labels are short and specific ("Title is now “The Spice Run”", "Maya now whispers “…”", "2 lines changed in
  panel 3", "Added page 7", "Planned 3 pages").
- **Undo per item:** the item's ops inverted one by one against the doc right before each (`inverseOps`, the studio
  Undo's own inverse), reversed, made sendable and compacted. An item is undoable only when every commit was exact,
  every op is client-patchable and has an exact inverse, the undo really changes something, `check` (the inverse
  of the undo on the item's after-doc, "still in effect" proof and Redo) holds on the doc the turn ended with, and the
  undo then `check` gives that doc back exactly. The undo of an added page takes it out for good (the studio Undo's
  inverse), which has no inverse of its own, so there `check` is the change itself; a page drawn or written on since
  fails the round trip and stays. Undo work on a cast member or place the same item removes is dropped
  (an added-then-edited character's undo is one removal). An add whose removal would also reach into another item (a
  character added and put in a panel in the same turn: removing a cast member also takes them out of every panel) has
  no Undo.
- **State against the live doc** (`receiptItemState`, pure, read on every render and again at the press): `live` while
  `check` changes nothing, `undo` would, and the undo then `check` gives the doc back exactly; `undone` the other way
  round (`check` then the undo gives it back); `changed` otherwise; `waiting` while either would touch a picture that
  is drawing; `fixed` without an undo. The round trip is what keeps an Undo inside its own item: removing a character
  the turn added also strips them from a panel added since, so that item reads `changed` until the panel is gone
  again. Drawings: `drawing`, `failed`, `drawn` (Keep the previous version, only while the picture this turn replaced
  is the newest in the history), `changed` (drawn again since), `previous`, `done`, `partial`, `gone`. Nothing is
  stamped on the server when a person presses Undo: every device reads the same state from the doc.
- **Caps** (`RECEIPT_LIMITS`): 12 items (the rest counted as "And 3 more changes."), 12 steps, labels 140 characters,
  60 ops per undo, 4000 bytes per item and 12000 per receipt (past them a change keeps its words without an Undo), 60
  drawing targets. `normalizeReceipt` drops junk on read; older messages have no receipt. A change to how the pages are
  built (a split, another format for the whole comic) is one item with one Undo, because its pages only make sense
  together: 260 ops and 48000 bytes, or 200000 for the whole comic in another format (forty regrouped pages, with what
  each says about itself).
- **Never fails a reply:** `turnReceipt` catches any error (logged as `comic_receipt_failed`, no content) and the reply
  goes out without a receipt.

## 4. The why (VOICE block)

`voiceRules` adds one clause on turns that act: "Say why you changed it." for the balanced and detailed voices. The
voices that never ask before Approve (young, simple) already say "choose, say what and why, say it can change" in the
same breath. Talking it through (discuss, side) has no why clause. Every VOICE block stays at most 450 characters
(`server/src/comic/voice.test.ts`). Rules 2, 3 and 8 of the Director prompt still defer to VOICE (KID-1).

## 5. Left out, and why

- **Replies outside a Director turn** (the dialogue fast path, "talk simpler", a plan-of-work run's messages) carry no
  receipt: they have their own Undo chip, are a setting, or report their drawings in the plan's card.
- **Amounts on drawing items:** the reply and the approval already said the price; a receipt stays free of money for
  governed people and of colour near a price.
- **Shrinking old receipts:** a receipt is at most 12000 bytes of ops and sits inside the doc's own size guard; old
  ones are kept as they are.

## 6. Tests

- `shared/comic/receipt.test.ts`: a golden item per tool kind; Undo per item (live → undone → redo, changed since,
  deleted since, a change overwritten within the turn, an inexact commit, waiting on a drawing); an Undo never reaches
  past its own item (a character added and cast in the same turn, a panel or place set on them later, an undone
  removal whose redo would strip a new panel); drawing states (a redraw drawn again since reads `changed`); the young
  voice keeps quoted values and names; `normalizeReceipt` (junk, caps, round trip through `normalizeDoc`); the undo
  stack's label.
- `server/src/comic/receipts.test.ts`: only Director commits made during a tool are recorded, with the right befores;
  drawings once per target with their previous picture; a nested commit is inexact; `turnSteps` (a retry counts only
  on the same target); every live-line activity of a Director turn is tagged `director`; `turnReceipt` never
  throws and passes labels through the reader's words; a Director turn with scripted tool calls posts a reply with a
  receipt whose Undo really works on the session; a Stop after a change posts "Stopped." with it, a Stop with no change
  stays silent.
- `server/src/comic/voice.test.ts`: the why clause on acting turns, never on talk; every block ≤ 450 characters.
- `components/comicstudio/conversation/ReceiptRow.test.tsx` at 1024 px and 320 px: one or two changes with their own Undo and
  no Details; the row shares its line with the
  rating; inline Details on a tablet; the 44 px row and the sheet on a phone; Undo → Undone → Redo; changed since (no
  button, and a press on a row drawn before the change does nothing); Keep the previous version (focus lands on
  "Using the previous version."); a redraw drawn again since ("Changed since."); the status line ("Undone.", "Brought
  back.", "Couldn’t save that. Try again."); the rating's note on a full line; no row while streaming; stored words
  shown as written.
- `ConversationPane.test.tsx`: the single live line, which ignores a background job's line. `studioApi.test.ts` and
  `studioReducer.test.ts`: the activity `source` survives parsing and updates. `ReceiptGallery.test.tsx` and
  `qa/app/scenes/work-receipts.test.tsx`.

## 7. Gallery and QA

- **Gallery** (Settings → Gallery → Comic Studio → Work receipts): four synthetic replies (inline Details; a change
  made since with a step that could not finish; the phone row; the young voice while still drawing). Undo works on the
  demo's own copy of the comic.
- **QA scene `work-receipts`** (`?surface=app&scene=work-receipts`, `&state=landed|drawing|changed`,
  `&voice=young|simple|balanced|detailed`): the real reply rows over the browser-safe QA controller; an Undo is a
  real patch recorded in `window.__qaOps`.
