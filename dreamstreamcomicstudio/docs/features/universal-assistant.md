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
or your own API key in Settings → API keys), own keys never using the included usage, the assistant itself using none
but pausing while the usage is used up (the assistant minimum and the usage gate still stop a signed-in account with too
little left, and the panel says so in one of the 402 sentences under Errors; `routes/assistant.money.test.ts` pins the
answer to the gate),
ownership, and downloads (the owner's Reader tab: Share & export → PDF, or Download while reading full screen; a shared
link's readers use its Download menu). Its setup steps are the **Comic Director flow**: idea, script or drawing
("Make my comic"), the Director conversation, the page plan, Approve the drawing estimate, read, share or
publish from the Share sheet. It names **no money amount, currency, Comic Token (CT) figure or conversion rate** for
anyone, and no payment processor, stored payment method or credit packs (billing is off in production; there is
nothing to buy in the app). The legal pointers say only that DreamStream never stores raw card details.

## Money (people on the included usage never see it)

"Governed" is the rule `/api/usage/allowance`, the legacy reports and `services/costDisplay.ts` use: dollars (and CT,
which is dollars at a fixed rate) need a **positive** answer that no usage limit applies — a usage-exempt admin, an
exempt budget row, or metering off. Everyone else is governed, an unreadable usage status and a guest included.

- **Account summary** (`resolveSafeAccountSummary`, server-built; browser account claims are discarded): reads the
  profile, the billing plan, `isUsageExemptAdmin` and `getAllowanceStatus` in parallel.
  - Governed: `governed: true`, `usage: { isPremium }` and `allowance: { pctLeft, left, exhausted, resetsAt }` when
    the status could be read: the figure the usage meter shows, not the status's own decimal. `pctLeft` is the whole
    percent (floored, 0 once used up) and `left` the meter's words ("55%", "<1%" for a sliver, "0%" once used up), so
    the reply never says "55.5%" or "0.4% left" beside a meter that says 55% or used up. Never `availableCt` or
    `dailyRemainingCt`.
  - Ungoverned: `governed: false` and the CT figures as before.
  - An account on its own keys stays governed: its platform-funded calls still use the allowance.
- **Money rule** (`ASSISTANT_MONEY_RULE`, in the system prompt unless `account.governed === false`): when talking
  about DreamStream, never state a money amount, price, CT balance or rate; speak of usage as a share (the percent
  left as the meter shows it, `account.allowance.left`), and without a percent point to the usage meter. General questions about money in the world are unaffected.
- **Browser context** (`sanitizeAssistantContext(raw, { isAuthenticated, showMoney })`): the route resolves the account
  first and passes `showMoney: account.governed === false`. Without it, `reportSummary.cost` and money-named keys in
  the loose snapshots (cost, price, pricing, usd, currency, spend, wallet, balance, `…Ct`) are dropped. Chat's
  DreamStream connector sanitizes with no `showMoney`, so money never passes there.
- **Client** (`components/UniversalAssistant.tsx`): with "Include my workspace summaries" ticked, the active comic's
  cost is sent only when the usage status (read on that send, never polled) says no limit applies. The suggestion
  chip is "Usage & limits" ("How much of my usage is left, and how do limits work on my account?"), not "Tokens &
  limits".
- **The limit line** (`server/src/middleware/assistantLimits.ts`, the route's `limitInfo`, the panel footer): a
  signed-in account's assistant limit is read from its CT wallet and daily guardrail, which are money. Those figures
  stay on the request for the route; the `X-Assistant-Limit` / `X-Assistant-Remaining` headers carry only a guest's
  request count (5 an hour), the response's `limitInfo` keeps them only for an ungoverned account, and the 402 for an
  account below the assistant minimum says "The assistant has reached its limit on your account for now. Try again
  later." with no CT figure. The footer shows "{n}/{limit} left" for a guest only, in muted ink: a guest's five
  questions are an allowance, not a warning. Danger ink comes only with its words, at the last question ("1/5 left ·
  Last question this hour") and at none ("0/5 left · Sign in to keep going").

Tested by `server/src/routes/assistant.money.test.ts` (the real route behind the real assistant limits: a governed
"Tokens & limits" question sends no `$`, `USD` or CT balance to the model, and the body, headers and 402 carry no CT
figure; unreadable, billing down and guest stay governed; admins, exempt rows and metering off keep the figures),
`server/src/ai/assistantKnowledge.test.ts`, `server/src/ai/assistantPolicy.test.ts` and
`components/UniversalAssistant.money.test.tsx`.

## Workspace summaries and Comic Studio comics

A Comic Studio (v4) comic's listing row is a mirror (`server/src/comic/store.ts` `buildLegacyProjectState`) whose
classic step, scenes, panels and cast are always empty. The summaries describe it from what the mirror carries:

- `services/assistantRows.ts` `toAssistantProjectSummary` (pure, no reads): a v4 comic is
  `{ id, kind: 'comic_studio', title, logline, pagesPlanned, pagesDrawn, styleCategory, updatedAt }` from `name`,
  `overview`, `studioPages`, `studioRendered` and `styleCategory`; a classic project is
  `{ id, name, step, panelCount, generatedPanels, hasCover, updatedAt }`. A v4 comic carries no cover fact: the
  mirror's `coverImageId` is the cover or else the first drawn page, so it cannot say whether a cover exists.
- Chat's DreamStream connector (`services/assistantRows.ts` `buildDreamStreamContext`, used by `AIChatPlatform.tsx`)
  sends these rows for up to 30 comics; the server re-sanitizes them with no `showMoney`.
- The assistant's all-projects summary (`services/assistantContext.ts` `summarizeProject`) carries the same fields;
  the active v4 comic's snapshot is `assistantProjectSnapshot` (title, logline, pages planned and drawn, style), and
  it sends no classic panel plan and no classic storage counts (the mirror's 0 panels and its one thumbnail image).
- The server allowlist (`assistantPolicy.ts` `sanitizeProjectSummary`) keeps exactly those fields for a
  `kind: 'comic_studio'` row (a one-line logline of at most 160 characters, marked "…" when cut; whole non-negative
  page counts, drawn never above planned) and never its step, panel counts or a cover flag. The active comic's full
  logline travels in its snapshot.

Not sent (deliberately): the cast, the stage and an open approval. They live in the comic's doc, and reading it per
message would cost a read for every comic.

## Guardrails

- `sanitizeAssistantHistory` keeps the last 24 user/model messages, each trimmed to 2,000 characters.
- `sanitizeAssistantContext` allowlists what the model sees, drops sensitive keys (tokens, secrets, passwords, keys,
  billing, payment, card details and the like) and caps depth, keys and lengths. Guests send only the view and hints.
- The context JSON is redacted for keys and kept within 12,000 characters by `assistantContextJson`
  (`assistantPolicy.ts`), for the assistant and for Chat's DreamStream connector alike: the view, the account (the
  percent left) and the app snapshot (how many comics, the last one updated) come first and the project rows last,
  and rows that do not fit are left out whole from the end of the list. Thirty Comic Studio rows with long loglines
  fit; before, they ran past the cut, which fell mid-row and dropped the app snapshot after them. Only a context too
  long with no rows at all is cut.

## The thread (it keeps going across pages and reloads)

`components/UniversalAssistant.tsx` keeps no messages of its own. The conversation lives in
`services/assistantThread.ts`: one thread per identity (the account id, or `guest`), in module memory for the page and
mirrored to this tab's sessionStorage (`ds.assistant.thread.v1.<key>`), every read and write in try/catch, everything read
back sanitized (at most 80 bubbles, 20,000 characters each, 300,000 per stored thread). The thread and the Director notes
(below) share one per-identity store (`services/identityStore.ts`), and both load with the assistant or the studio, never
on first paint: App's eager code holds only `services/sessionIdentity.ts` (the record prefixes and the sweep).

- App mounts the assistant only on some views (`services/assistantChrome.ts`): a visit to Chat or a Comic Studio comic
  unmounts it. Coming back, or reloading the tab, shows the same thread (the panel itself opens closed).
- A reply on its way when the page changes is cancelled, and its question says **"Stopped before a reply."** in place, with
  **Ask again**. A late answer to a cancelled request is dropped. While a reply is on its way, Send is **Stop** (the same
  44 px button); Stop does the same. A reload (or a restored tab) runs no cleanup, so a thread read back from storage
  marks every question with no reply after it as stopped: nothing from the old page can still answer it.
- **New conversation** (and **Start fresh**, below) clear the thread. App forgets every other identity's thread and notes
  once auth has settled (`forgetOtherIdentities`, beside the new-comic idea drafts): the stores already loaded drop them
  from memory and the sweep removes their records from this tab, so a sign-out or another account never sees them.
- **The question being written** is a draft for the identity too (`services/composerDrafts.ts`, surface `assistant`;
  `docs/features/composer-drafts.md`): a visit elsewhere and a reload keep it, sending clears it, a sign-out drops it.
- **History** (`assistantHistoryOf`): the model hears answered pairs only. The app's own bubbles (below) and a question that
  got no answer (stopped, failed, refused) never go back as history. The server still keeps the last 24.

## Errors (one calm bubble, in the product's words)

`services/assistantErrors.ts` `assistantFailure(err)` turns a failed question into one bubble in the thread: plain ink on
the reply bubble (`role="status"`, no tone colour, never colour beside usage), with **Try again** where asking again now
can work (Try again removes the bubble and its question, and asks the same words). There is no "check your API key"
advice, no reason code and no money figure (`$`, cents, USD, CT) in any of them; the red status line under the box is gone.

| Failure | Bubble | Try again |
| --- | --- | --- |
| 402 `BILLING_LIMIT_EXCEEDED` | The server's sentence (the usage gate's percent-only words); for the ledger's raw "Usage limit reached (REASON)." or anything naming money: "You've used your DreamStream usage for now, so I can't answer this one. Nothing was spent." | no |
| 402 `BILLING_LIMIT_EXCEEDED`, reason `usage_budget_unavailable` (the gate could not read the usage) | The server's sentence ("We couldn't check your usage just now, so nothing was spent. Please try again in a moment…"); else "I couldn't check your usage just now, so nothing was spent. Try again in a moment." | yes |
| 402 `ASSISTANT_TOKEN_LIMIT_REACHED` (or another 402) | The server's sentence when it names no money; else "The assistant has reached its limit on your account for now. Nothing was spent — try again later." | no |
| 503 `ASSISTANT_BUSY` | The server's sentence ("…Nothing was spent — try again in a minute.") | yes |
| 503 `MISSING_ASSISTANT_API_KEY` | "The assistant isn't available right now. Nothing was spent — please try again later." (never the server's ops sentence) | no |
| 429, a guest | "Guests can ask 5 questions an hour. You can ask again at 3:15 PM, or sign in to keep going." | no; **Sign in** |
| 429, an account | "You've asked a lot in a short time. Wait a moment, then ask again." | no |
| Offline (status 0, a failed fetch) | "I couldn't reach DreamStream just now. Check your connection, then try again." | yes |
| 502 / 503 / 504 / 408 | "DreamStream is waking up. Try again in a moment." | yes |
| 401 | "Your sign-in has ended. Sign in again to keep chatting." | no; **Sign in** |
| Anything else | "That didn't go through. Try again in a moment." | yes |

A server sentence is shown when it is human copy (`services/apiErrors.ts` `isFriendlyMessage`, up to 480 characters here)
and names no money. Telemetry (`assistant_failed`) is unchanged. A note that says to sign in (a guest's hourly limit, an
ended sign-in) has an outline **Sign in** under it, in Try again's place: App's `onSignIn` (the sign-in page), and the panel
closes so it never sits over the form.

## Save to story (into the comic the reply was about)

`services/assistantStory.ts` `saveReplyToStory`, called by the assistant itself; App passes only its `updateProject` (as
`onUpdateProject`, for a classic comic's story).

- Every question records the comic on screen when it was asked (`projectId`), and so does its reply. A reply saves into
  **its own** comic, never into one opened later. No comic, a comic that is gone, an off-topic block or an app bubble: no
  action.
- **On screen** means the editor, the page studio or the reader (`assistantChrome.ts` `assistantSeesProject`). App keeps
  its last comic active after the person leaves it (a side panel's New comic or Library, the editor's Back), so on the
  dashboard, the Library or any other view the assistant treats no comic as open: a question asked there is tagged with
  none, its reply offers no save, and it never lands in the comic left behind.
- **Classic comic** ("Save to story"): appends to that comic's `state.creativeDirection` (read by the classic script
  analysis, world builder and drawing) through the project manager's `updateProject`.
- **Comic Studio (v4) comic** ("Save for the Director"): its Director reads only its conversation, so the reply waits as a
  note for that comic (per account, this tab's sessionStorage `ds.assistant.director-notes.v1.<account>`). The next time
  the comic opens, `ComicStudio` reads them (`useDirectorSeed`) and hands them to the message box's project-scoped
  first-draft prefill (`StudioComposer initialIdea`; a new comic's first idea from App comes first): the box opens with
  "Notes from my chat with the assistant:" and the notes, its prompt (the placeholder once cleared) reads "Your notes
  from the assistant are ready. Review them, then Send to the Director.", and nothing is sent and nothing spends until
  the person presses Send. The seed is
  `keepUntilSent`: the notes are forgotten only once a message from that box is sent or queued (a refused send keeps
  them), so a comic opened and left without Send opens with them again, and the reply's "Saved for the Director" stays
  true. The comic's listing row is never written. Notes for one comic stop at 4,000 characters (the studio saves any
  message over 6,000 as the source script); past that the reply says "There's already a lot waiting for the Director in
  <comic>. Open it and send that first." A single reply longer than that on its own (a long outline) says "This reply is
  too long to keep for the Director. Copy the part you need into the comic's message box." instead.
- The studio and the assistant are never on screen together (`assistantChrome`), so a note always waits for the next
  open; nothing goes through `composeInStudio` or the Up next queue (`COMIC_LIVE_QUEUE`, on for everyone since ag-queue).
- The saved mark ("Saved to story" / "Saved for the Director") is kept on the reply, so it survives a remount.
- **A different comic opens:** when the thread's last question was about comic A and comic B is open now, a line above the
  box says **"This chat is about A."** with **Start fresh**. A's replies keep saving to A, and their action names it
  ("Save to story · A"). Asking a question now tags the thread with B.

## Keys and the reply row

- The question box returns first on an open IME composition (`components/ds/enterKey.ts` `isImeComposing`: `isComposing`
  or Safari's keyCode 229), so the Enter that picks a Japanese, Chinese or Korean candidate never sends. Otherwise Enter
  sends (a single-line box, `enterKeyHint="send"`).
- A reply's Listen / Save / rating row reveals on hover or focus only where there is hover (`can-hover:`), so a touch
  screen of any width always shows it, and it stays while that reply is read aloud (its Stop never fades away under the
  pointer) or while a line under it says why a save did not go.
- Opening the panel lands on the latest bubble at once: a thread kept from another page can be long, and the panel never
  glides down all of it. A new bubble glides into view, or is there at once under reduced motion (the launcher and the
  panel already appear without travelling there).

Tested by `components/UniversalAssistant.thread.test.tsx` (remount and reload keep the thread; a pending reply on unmount is
stopped in place and its late answer dropped; a reload mid-reply comes back Stopped with Ask again; Stop; 402 and 503
bubbles; Sign in under a guest's limit and an ended sign-in; failure and rate-limit bubbles kept out of history; the
project-change line and Start fresh; Save into the reply's own comic; a comic left behind on the dashboard gets no save; a
too-long reply; IME Enter; the row stays visible while reading, from the CSS the app's Tailwind builds; a kept thread
opens on its latest bubble at once, a new bubble glides, and nothing glides under reduced motion),
`services/assistantThread.test.ts`, `services/assistantErrors.test.ts`, `services/assistantStory.test.ts`,
`services/assistantChrome.test.ts`, `components/comicstudio/conversation/StudioComposer.test.tsx` (a keep-until-sent seed
and its hint) and `components/comicstudio/ComicStudio.test.tsx` (the notes open in the box and wait for Send).

## Chat and Comic Studio as one (dr-chatlink)

Chat and Comic Studio share one truthful picture of a person's comics, and Chat can start one. Chat never spends,
publishes or shares a comic: everything that costs, publishes or shares happens in Comic Studio behind its Approve.

**Where a comic stands.** Every private save mirrors a small status onto the comic's `projects` row (`state.studioStatus`,
`shared/comic/chatLink.ts` via `server/src/comic/store.ts buildLegacyProjectState`): the SH-A stage facts (counts and
keys, `stage.ts`) and what waits on the person (`attention.ts needsYouOf`, its `why` key). No script, conversation,
prices or asset paths. A public row never carries it (anyone can read a public row's state): the merge drops it and
publishing removes it (`publication/store.ts mirrorState`). An older row without one keeps its page counts and never a
guessed stage. The library card carries it (`services/db.ts PROJECT_CARD_STATE_KEYS`), so Chat's DreamStream rows
(`services/assistantRows.ts`) add `stage`, `status` (the studio's own line, "Drawing · 6 of 12 pages drawn · Next: draw
the rest") and `needs`; the server allowlist (`assistantPolicy.ts`) keeps exactly those. What waits reads in the same
words as the alert toasts (`shared/comic/needsWords.ts`). A series or a collection has no stages: its row is marked
`state.setKind` and Chat never takes it for a comic.

**Two Chat cards** (free tools in `server/src/ai/tools/comicLink.ts`, catalogued in `toolCatalog.ts`, Gallery demos):
- `comic_idea` ("Make this a comic", `start_comic_idea`): title, logline, what happens in three to six
  parts (`beats`, laid out as the panels of the way it is told), the cast, and the choices New comic asks for: the way
  of telling, pages and feel (`artifacts/comic/kinds.ts`, held to `shared/comic/startLines.ts` by its test). *Open in
  Comic Studio* takes the changed choices along. The tap fills in New comic through `comicIdeaDraft`'s sessionStorage (`seedComicIdeaDraft`, never the URL)
  and opens it; Simple start reads the same idea. Words already typed there stay: their idea under the new one, and a
  title they typed (a title an earlier chat idea filled in is replaced). The text starts "Idea from a chat:" and the
  Director treats it as the source (save_source, one rule with a long pasted script). Nothing is created, planned or
  drawn until the person sends it.
- `comic_status` ("How's my comic going?"): one of the person's own comics with its cover, the five steps, every page
  as a small sheet in its state (`artifacts/comic/sheets.ts`; the status holds counts, so the sheets stand in groups and
  not in page order), what it waits on, *Open*, and the person's other comics with where each stands. It reads only while the chat's DreamStream switch is on (otherwise it reads nothing
  and asks the person to turn it on), only the person's rows, and only a few JSON-path columns. The card prefers the
  chat's own project list for the same comic (fresher status, the cover); when it shows its own snapshot instead, it says
  "As of …". *Open* for an id that is not one of the person's comics is refused.
- Both are ink and paper: no colour, no spark, no price. The cover sits beside the words at every width. App answers the cards' requests (`services/chatComicLink.ts`).

**From a chat.** The studio composer's + menu gains *From a chat*: the person's recent chats on this device; picking one
adds its words as a `.txt` script attachment through the composer's own file path. Answers that read connected accounts
stay in Chat, by the app's one rule (`components/chat/connectorPrivacy.ts turnCarriesConnectorData`: the server's mark,
or a connector tool among the turn's tool events, for older chats).

**Creator preferences.** Comic settings gains *For my next comics* with *Remember for my next comics* (never offered to a
young creator, by account or by an age said in the comic: owner decision 6). The server builds the rows from the comic's
look and format only (`shared/comic/creatorPrefs.ts`; never a voice, an age, an audience, a rating or the story) and
stores them as memory rows (product `comic_studio`, kinds `style`/`preference`, no embedding call), replacing the earlier
set: the new rows are written first and only then the old ones removed, so a failed save keeps the earlier defaults. The Director reads them once per turn, time-boxed (300 ms) and fail-open, as a CREATOR PREFERENCES block of at most
600 characters (never on a young turn), starts a new comic on them with free tools and says so. It reads them only while
they can still apply (`creatorPrefsCanApply`: the comic has no look yet, or no page planned yet); once it has both, a
turn makes no memory read and its prompt carries no block. New comic shows "Starts
with your saved defaults" exactly when the Director will read them (not for a young creator, not while memory is off).
Chat Settings → Memory lists what is saved in the account (All | Comic Studio) with Remove on every row; the server
always includes the comic defaults however many newer memories there are (`listMemoriesForSettings`), and removing one
makes New comic read its line afresh.
