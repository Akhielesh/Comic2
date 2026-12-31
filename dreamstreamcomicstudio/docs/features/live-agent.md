# Live agent: queue, steering and conflicts (Comic Studio)

**Status:**
- **Wave 0 landed (2026-11-04).** The contract, the flags and every seam, as stubs with their final names.
- **Wave 1 (S1) is integrated on `integ/s1`:**
  - A1 QUEUE: the "Up next" queue;
  - A2 TURN: the turn reservation, `POST …/steer` and the director's steer rounds;
  - A3 CONFLICT: the conflict guard, the conflict card, the DECIDED line and the contradiction questions.
- **Each part sits behind its flag (§1).** Flag defaults are unchanged, so steering stays off. The queue and the conflict guard are on for admins only (in code; production sets all three to `all` since ag-queue, §1).
- **Wave 2 (S2), A4 STEER-UI + PRESENCE (`live/a4`):** presence, set from `activity.where` and shown on the activity line
  and to the editor (§3.1); the "Send now" steer path checked against A2's refusal table (§3.2). It has no flag of its
  own and stays invisible until a server sends `where`.
- **Wave 2 (S2), B-TOOL (`live/b-tool`):** the dialogue writers call the guard (§5), and the director's tool activity
  carries `where` (§3.1). PE-SHELL and PE-INSPECT build the editor outline and the Layers badge that read presence.
- **Plan:** the agent-editor plan, Track A (§3), waves (§4), flags (§5).
- **Studio-reach, ag-queue (2026-12-18): on for every creator.** Production sets the queue, steering and the conflict
  guard to `all`, so every creator keeps talking while the Director works: the box never locks, phones get a compact
  Up next stack with "Add to this", notes wait while the device is offline, and a note never cancels a paid step
  (§21). The code defaults are unchanged; the way back is an env change (§1).

**What it is for:** the creator keeps working while the director works.
- Notes typed during a turn are queued, not lost.
- "Send now" can steer the running turn.
- When the creator and the director change the same thing mid-turn, the creator's edit wins and the director asks
  instead of overwriting.

## 1. Flags (stage defaults)

Each flag is a rollout stage, `off` | `admins` | `all`. `server/src/comic/access.ts` reads it once per request into the
studio caps (`studioCapsFor` → `liveCapsFromEnv`, `shared/comic/capabilities.ts`). The client reads only the caps
(`liveQueueOn`, `steerOn`, `conflictGuardOn`), never env. Parsing, synonyms and rollout criteria are in
`docs/infrastructure/ENV_MATRIX.md`, under "Comic Studio: live agent, dialogue, Pro editor v2".

| Env var | Cap | Default (unset) | Production | Turns on |
|---|---|---|---|---|
| `COMIC_LIVE_QUEUE` | `caps.liveAgent.queue` | `admins` | `all` (ag-queue) | The visible "Up next" queue (A1, §4) |
| `COMIC_STEER` | `caps.liveAgent.steer` | `off` | `all` (ag-queue) | `POST …/steer`, so "Send now" joins the running turn (A2, §3). Off: the route answers 501 `NOT_AVAILABLE`, whatever the body |
| `COMIC_CONFLICT_GUARD` | `caps.liveAgent.conflicts` | `admins` | `all` (ag-queue) | The conflict guard, the conflict card's answers, the DECIDED line and the contradiction questions (A3, §5) |

- **Production (since ag-queue, 2026-12-18):** the three are `all` in `api-proxy/wrangler.jsonc` `vars` (before, only
  `COMIC_STEER` was set there, to `admins`). The code defaults above are unchanged. **The way back is an env change:**
  set `admins` (or `off`) on that line and redeploy the API Worker. `tests/config/envMatrix.test.ts` holds the vars, the
  rows in `docs/infrastructure/ENV_MATRIX.md` and what a creator who is not an admin gets from them.

- A bare switch (`on`, `true`, `1`, `yes`) means admins only. Everyone needs an explicit `all`.
- An older server sends no `liveAgent` caps, which reads as off.
- With A1 and A3 built, the `admins` defaults mean admins get the queue and the guard as soon as this ships. Set
  `off` to keep either one dark.
- **What admins see on the first S1 deploy** (non-admins see neither): Up next (A1), and A3's director prompt changes in
  every turn: the DECIDED line, the ask-once rule (`CONFLICT_PROMPT_LINE`) and the four contradiction questions, so the
  director can ask Keep/Change questions it never asked before. Conflict cards cannot appear yet: no writer calls
  `guardUserEdits` until B-TOOL. To ship S1 with the director prompt unchanged, set `COMIC_CONFLICT_GUARD=off` (and
  `COMIC_LIVE_QUEUE=off` for nothing but DS-R0 visible) in the backend env for that deploy: an env change, not code.
- None of this spends: no part makes a model or image call of its own, and nothing bypasses the spend gate. The one
  exception is the steer screen, which is the capped safety classifier a chat message also gets.

## 2. The contract (wave 0) and who filled it

**Contract (`shared/comic/**`, all optional and additive; old comics normalize to the same object):**
- `events.ts`:
  - `SteerRequest {text, focus?}` and `SteerResponse {ok, msgId}`;
  - `STEER_LIMITS {inbox: 3, extraRounds: 2, whereLines: 20, noteChars: 6000}`;
  - `ActivityWhere` on the `activity` event (`where?: {pageId?, lineIds?}`);
  - `NOT_RUNNING` in `STREAM_ERROR_CODES`.
- `doc.ts`:
  - `Msg.steered?: true`;
  - the `conflict` card (`ConflictCard`, `ConflictItem`, `ConflictWhere`), `CONFLICT_LIMITS` and `normalizeConflictCard`;
  - `OptionVisual` `balloon` and `spot`, for pictures in questions.
- `ops.ts`: the free `resolve_conflict` action `{cardId, itemIds, choice: 'mine' | 'theirs'}`, in
  `NON_SPEND_ACTION_TYPES`.
- `conflicts.ts`: `EntityKey`, `entityKeys(op)` and `collidingKeys(a, b)`. A3 fills it with these keys:
  - `line:<id>`: words, kind, speaker, language;
  - `balloon:<id>`: the balloon box;
  - `lstyle:<id>`: the line's own style;
  - `panel:<id>`;
  - `order:<panelId>`: line order;
  - `letter:preset`, `letter:base`, `letter:kind:<kind>`, `letter:speaker:<id>`, `letter:margin`, `letter:auto`.

  Two of them are reset wildcards. `letter:*` collides with every `letter:` key. `letter:kind:*` (a preset switch
  without `keepOverrides`) collides with every `letter:kind:` key. Two balloons on one page never collide.
- `capabilities.ts`: `LiveAgentCaps`, `FlagStage`, `LIVE_FLAG_ENV`, `LIVE_FLAG_DEFAULTS`, `parseFlagStage`,
  `stageAllows`, `liveCapsFromEnv` and the readers.

**Server seams (A2 and A3 filled them in place):**
- `session.ts`:
  - `takeSteer()`, `pushSteer()`, `steerRefusal()`, `holdSteerSeat()`, `openSteer()`;
  - `reserveTurn()`;
  - `recentCommits(sinceRev)` and `recentCommitsComplete(sinceRev)`;
  - `RECENT_COMMITS_MAX = 300` and `RECENT_COMMITS_BYTES = 1_000_000`;
  - `LONG_MESSAGE_CHARS`;
  - the `takeSteerOf` / `openSteerOf` / `recentCommitsOf` helpers.
- `director.ts`:
  - `turn.startRev = doc.rev` at the start of a turn;
  - the steer drain points and extra rounds (§3);
  - `steerNoteText` and `unreadSteerReply`;
  - `conflictCardFor(turn)` after the loop, on a Stopped turn too;
  - the DECIDED line and the prompt rule while the guard is on (§5).
- `conflictGuard.ts`: `guardUserEdits`, `conflictToolNote`, `recordConflicts`, `conflictCardText` and `conflictCardFor`.
- `actions/conflict.ts`: `resolve_conflict`.
- `decided.ts`: `decidedLine`, `CONFLICT_PROMPT_LINE`.
- `replies.ts`: the four contradiction gaps.

**`reserveTurn` closes the BUSY race (G19) whatever the flags.** The stream route reserves the turn synchronously,
before its first await. A second message therefore answers BUSY instead of starting a second turn. The release is
idempotent, and it runs on every refusal or failure before the turn takes the lock.

**Client contract (`components/comicstudio/`):**
- `SendOutcome`: `'sent' | 'queued' | 'held' | 'refused'`;
- `StudioPresence`;
- `StudioController.send`, which returns `Promise<SendOutcome | void>` (void reads as `'sent'`);
- the optional `StudioController.presence`;
- the queue members of `StudioController` (§4);
- `asCaps`, which reads `liveAgent`: only a literal `true` turns a part on.

## 3. Steering a running turn (A2; `COMIC_STEER`)

**`POST /api/comic/projects/:id/steer` with a `SteerRequest` (`server/src/routes/comic.ts`).**
- The text is trimmed and screened like a chat message.
- With a director turn running, the note goes on the session's inbox. It is committed as a user message with
  `steered: true`, which reads "Added while the director was working" on the stream's `ops` event.
- The answer is a `SteerResponse` with that message's id.
- Every refusal keeps the note, and nothing is committed.

| Code | Status | When |
|---|---|---|
| `NOT_AVAILABLE` | 501 | Steering is off. Checked first, whatever the body. The client then takes D2: Stop, then send |
| `BAD_REQUEST` | 400 | Empty text or a malformed focus |
| `LIMIT` | 409 | Over `STEER_LIMITS.noteChars` (6000) characters. A long note goes as its own message, where a pasted script is saved as the source |
| `NOT_RUNNING` | 409 | No director turn reads the inbox. This covers the reserve, upload and screen phase before the first model call, and a turn that ended while the note was being screened |
| `BUSY` | 409 | The notes waiting plus the notes being screened already reach `STEER_LIMITS.inbox` (3) |
| `COOLDOWN` | 429 | The account is in a safety cooldown |
| `CONTENT_POLICY` | 422 | The screen blocked the note. Nothing is committed |

- **Seats.** `holdSteerSeat()` holds an inbox seat through the cooldown lookup and the screen. At most 3 notes per
  session are being screened or waiting, however many requests arrive at once. A note nobody will read is never
  screened.
- **The push decides the commit.** Push and commit are one synchronous step. A note is committed only once the running
  turn holds it, so every committed note is one the turn will read or answer for.
- **One number.** `LONG_MESSAGE_CHARS` (`session.ts`, = `STEER_LIMITS.noteChars`) is shared by three limits:
  - the pasted-script threshold;
  - the steer note cap (`MAX_STEER_CHARS`);
  - the longest text a "Send my note" chip says.
- **The director (`director.ts`):**
  - It drains the inbox after each tool round, before its next model call, into one user message:
    `(The user added while you were working:) …`. Several notes are numbered. Each note brings its Focus line and its
    safety note.
  - A note that arrives at the tool cap, or during the final answer, buys an extra round. There are at most
    `STEER_LIMITS.extraRounds` (2) extra rounds per turn, and each allows one more tool round. A turn therefore has at
    most `MAX_TOOL_ROUNDS + 2` tool rounds.
  - With no extra round left, the note stays unread. A turn that ends on a question (`ask_user`) never takes a note.
- **Unread notes are answered for.** This covers a turn that ended, a question, a failure, a Stop, and a crash after
  the loop.
  - The reply gets one honest line and plain `say` chips: "Send my note", or "Send my notes" when the combined
    message fits 6000 characters. Otherwise there is one "Send note N" chip per note.
  - The note chips go first. The exception is an outage or R5 turn, where they follow the first outage chip.
- **The recent-commit ring.** It keeps the last 300 commits, bounded at 1 MB of ops; the newest commit is always kept.
  `recentCommitsComplete(sinceRev)` says whether the ring still covers a turn.
- **Presence (A4, wave 2):** `activity.where` names the page and at most `STEER_LIMITS.whereLines` (20) line ids the
  running tool is changing. The client side is built (§3.1); the server emit is B-TOOL's (`director.ts`, the two tool
  activity emits).

### 3.1 Presence: where the director is working (A4)

**What the creator sees.** While a director step names its place, the live activity line says it in words beside the
step: "Moving a balloon… page 2 · 1 balloon". The page editor outlines those balloons ("Director is editing this
balloon") and the Layers panel badges them; those two read `StudioController.presence` and are PE-SHELL's and
PE-INSPECT's. A step that names no place reads exactly as before.

**What the server sends (B-TOOL, wave 2).** The activity start and end events carry where {pageId, lineIds} (at most
STEER_LIMITS.whereLines) from activityWhere (server/src/comic/tools.ts), for set_line, edit_panel_text, dialogue_edit,
arrange_balloons, restyle_balloons and edit_page.

**The state (`studioReducer.ts`).** A `presence` slice of live entries, newest last, at most `MAX_PRESENCE` (8):
- **Set** by an `activity` start whose `where` names something. `presenceWhere` keeps the page id and at most
  `STEER_LIMITS.whereLines` (20) distinct line ids; ids that are not short strings are dropped. A `where` that names
  nothing usable is the same as none.
- **Cleared** by that activity's `end` (whichever stream delivers it), by its stream's `done` or `error`, by the stream
  closing without one (a dropped connection), and by Stop (`cancel_start`, before the streams close). A project switch
  starts empty.
- **Not set while Stop winds down.** A start that arrives after Stop and before the server sees the cancel (about one
  round trip) names no place, so the editor outline never shows while the activity line says "Stopping…". An end still
  removes its entry. Once Stop is over (`cancel_end`), new starts set it again.
- **Many streams.** Every open stream receives every session event, so one start can arrive twice. An entry lives until
  every stream that delivered its start has finished. A second message refused BUSY (another tab) also saw the start;
  its error does not clear the running turn's presence. A stream that never saw the start never clears it.
- **Shown:** `presenceOf(state)`, the newest live entry or null. It is the same object while the entry lives, so the
  panes that read it do not re-render for nothing.

**The controller (`useStudio.ts`).** `presence: StudioPresence | null`, with `{pageId?, lineIds, label, at}`
(`types.ts`). `label` is the step's label and `at` is when it started. It adds no timer and no fetch; a fake-timer test
pins that.

**The words (`studioReducer.ts`, shown by `conversation/ActivityLine.tsx`).** `presencePlace(doc, presence)` is pure and
sits beside the slice, so the board imports it without a conversation component (`ActivityLine.tsx` re-exports it).
It gives "page 2 · 1 balloon", "page 2" or "3 balloons". The page comes from the page id, or else from the page that
holds the first known balloon. A page the doc does not have yet is left out, never guessed. The words sit beside the
line the place came from, matched by label. They never sit beside a newer job's line ("Drawing page 3…"); in that case
they show on their own row under "+N". They are muted, visible text only, so the phone View button's name still starts
with what it shows. While Stop winds down, no place is named.

**For the editor (PE-SHELL, PE-INSPECT).** Read `studio.presence` (optional on the type: absent or null means nobody is
anywhere). Outline the balloons in `lineIds` on the page you show. `pageId` may be absent, and the line ids alone
identify the balloons. Reuse `presencePlace` from `studioReducer.ts` for words. Never treat it as a lock: the creator
can still edit the balloon, and the conflict guard (§5) settles a collision.

### 3.2 "Send now" with steering on: the path as built (A4 check)

S1 built the client half of steering; A4 checked it against A2's refusal table (§3) and its tests
(`useStudio.queue.test.tsx`):
- `useStudio` steers through `studioApi.steerStudio` (`DEFAULT_STEER`). It does so only while
  `caps.liveAgent.steer` is on (`COMIC_STEER`), which is off by default.
- `NOT_RUNNING`, `BUSY` and `LIMIT` put the note first in Up next without stopping the director. So does a note over
  `STEER_LIMITS.noteChars`, which never tries to steer. `COOLDOWN` keeps the note in its place. `CONTENT_POLICY` keeps
  it, with the reason. `NOT_AVAILABLE` and other failures fall back to D2 (Stop, then send) with a calm notice.
- A4 added two cases that were not yet covered. A note with photos stops the director instead of steering, because a
  steer carries text only. A `plan_pages` run is neither steered nor stopped; the note goes the moment the plan is in.
- **One fix (`QueuedMessages.tsx`).** After a refusal that keeps the director working, the note's button read
  "Stopping, then sending…" while nothing stopped. It now reads "Goes next, after this step". During a `plan_pages`
  run (the turn is locked, no message in flight) it reads "Goes once the plan is in", as its tooltip says, not
  "Sending next…" for the whole plan. "Stopping, then sending…" shows only while a Stop is really under way.

## 4. Up next: the message queue (A1; `COMIC_LIVE_QUEUE`)

`components/comicstudio/messageQueue.ts` holds the pure helpers. The state lives in the `studioReducer.ts` queue
slice, the logic in `useStudio.ts`, and the UI in `conversation/QueuedMessages.tsx`.

**`send()` outcomes.**
- `'sent'`: the stream started.
- `'queued'` / `'held'`: the note went to Up next.
- `'refused'`: nothing was sent or queued, and the composer keeps the draft.
- With the queue off, a send while a turn is in flight is `'refused'`: nothing is sent or queued, and an info notice
  says why (`BUSY_REFUSED_COPY`: "The director is still working on your last message, so this one is waiting in the
  message box. Send it when it finishes.").
- Three board call sites hand a refused text back to the message box with `keepRefusedInComposer`
  (`conversation/composerBus.ts`): the page editor's Ask AI, and "Write page N" in Pages and in the timeline. Before
  S1 those words were dropped without a word; on a phone the studio now switches to the chat, and the notice says
  why. The composer's own box is different: with the queue switched off (the kill switch), Stop takes Send's place
  while the director works and Enter does nothing, so the draft simply stays in the box until the turn ends (no
  notice). With the queue on (production since ag-queue), the box never locks and a send while the director works
  queues.

**The drain (D1).** When the reply lands, the notes go as ONE message: `(Sent while you were working:) 1. … 2. …`.
- A batch is split only by differing focus, or where it would pass a cap:
  - two or more notes join only up to 6,000 characters (`QUEUE_PASTE_CHARS`, the same number as
    `STEER_LIMITS.noteChars`). That is the server's pasted-script threshold (`LONG_MESSAGE_CHARS`): it saves any
    longer message as the comic's source script, replacing the one there, and the chat keeps only a stub;
  - 12 photos per message.
- A single note whose prefixed text would pass 6,000 characters (a deliberate long paste, or a full message requeued
  after BUSY) drains without the prefix, exactly as it would outside the queue: the saved script is the creator's own
  words.
- A note holds at most 59,969 characters (`QUEUE_NOTE_MAX_CHARS`), inside the server's 60,000-character message cap.

**Holds.** Every hold shows a line; none is silent (`holdLine`).

| Hold | Line | Way out |
|---|---|---|
| Stop | "Stopped. N notes are waiting." | Send now · Clear |
| A reload | "N notes were waiting." | Send · Clear |
| A failed message | "Your last message didn’t go. Try again or dismiss it first, or" | Send anyway |
| `plan_pages` | "Planning the pages — these go once the plan is in." | — |
| An open question or spend gate | "Answer the question above first, or" | Send anyway |
| BUSY from another tab or device | "The director is busy in another tab or on another device. Trying again shortly." | Try again |
| The device is offline (ag-queue) | "You’re offline. These go when you’re back online." | — (they go once the browser is back online) |

- **Reloads.** A restored queue is held and never auto-sent.
- **A failed message.** Try again goes before the notes, and Dismiss releases them. Send anyway, or Send now, first
  puts the failed words back in the message box ("Your message that didn’t go is back in the message box.").
- **BUSY.** The retries come at 8, 20 and 45 s (`QUEUE_RETRY_MS`; bounded, never an idle timer). After that the line
  reads "Still busy in another tab or on another device." with Try again.
- **A Stop hold with nothing waiting** ends with the turn it stopped.
- **Storage.** The queue is saved per project in `sessionStorage` under `comicstudio.queue.v1.<projectId>`, with
  every access in try/catch.

**Refusals, always with a notice:**
- Up next is full (10 notes);
- a note that is too long, or has more than 12 photos;
- script files or photos that didn’t upload (inline files cannot wait);
- a card answer while the turn is locked: "Answer that question once the director finishes this step.".

On a free turn, an options-card answer always goes out, even while notes wait. `OptionsCard` is disabled on
`studio.turnLocked ?? studio.messageBusy`. When an answer is refused, the card opens again and a typed answer goes
back in its box.

**Send now** moves the note to the front (`queue_express`).
- On a free turn it goes at once.
- While a director turn runs, with steering on and a note with no photos, it steers (§3). The refusals keep the note:
  - `NOT_RUNNING`, `BUSY`, `LIMIT`, or a note over `STEER_LIMITS.noteChars` (which never tries): the note goes first,
    as a message, when the turn ends, and the director is not stopped. BUSY and LIMIT say why;
  - `COOLDOWN` shows the message and keeps the note in its place;
  - `CONTENT_POLICY` keeps the note with the reason.
- While its steer call is open, the drain leaves that note out (`steeringRef` in `useStudio`). The turn can end before
  the call answers (the server pushed the note during the final answer), and the note must not also go as a new
  message. The answer decides: 200 removes it from Up next; `NOT_RUNNING`, `BUSY` or `LIMIT` send it once, as the next
  message; after `COOLDOWN` or `CONTENT_POLICY` it drains like any other note once the turn is free.
- `NOT_AVAILABLE` and any other failure fall back to D2 with a calm notice: "Couldn’t add it to this step, so the
  director stops and it goes next.".
- Steering off, or a note with photos: D2, which means Stop the director, then send.
- A `plan_pages` run is never stopped from here.
- The tooltips:
  - "Adds it to what the director is doing now";
  - "Send this note now — the director stops its current step first";
  - "Sends it as soon as the plan is in";
  - "Send this note now".

**Chips.** The latest reply's chips are live only while it is the newest ask and nothing has been sent (Q-SETTLE,
`docs/features/settled-cards.md` §9): a typed message, a tapped text chip or a question's answer takes them away, with or
without the queue. While a run holds the turn with nothing sent (`plan_pages`), a text chip tapped goes to Up next and
the row reads "You chose: … · Up next"; an action chip waits for the turn lock.

**Controller members:** `queue`, `editQueued`, `moveQueued`, `removeQueued`, `restoreQueued` (an Undo of a removal,
ag-queue), `sendNow`, `queueSteers` and `queueOffline` (ag-queue: the device says it is offline).
- `queueSteers` is true when the queue is on, `caps.liveAgent.steer` is on and a steer call exists. `useStudio`
  defaults that call to `studioApi.steerStudio`.
- What Send now does is one rule, `messageQueue.sendNowAction(note, { offline, locked, busy, steer })`: `wait_online`,
  `send`, `steer`, `next` (too long for a step), `stop_then_send` (D2) or `after_plan`. `useStudio.sendNow` acts on it
  and `QueuedMessages` reads it for the pill's words and tooltip ("Add to this" exactly for `steer`).
- The QA harness has a `queued` state (`testing/qaController.ts`) for screenshots of Up next, and a `conflict` state:
  a two-item conflict card (a balloon both sides changed, and a panel description too big to keep, "…and 2 more") on
  the last reply, with the conflict guard on (`qaConflictCard`). S1 measured it, with `share=live` and
  `share=live-public` (the Share sheet's link-first block), at 320 and 360 px with touch, reduced motion on and off: no
  horizontal overflow, every button and link at least 44 × 44 px, no request left the harness.

## 5. Conflict cards and the contradiction questions (A3; `COMIC_CONFLICT_GUARD`)

**The guard (`server/src/comic/conflictGuard.ts`).**
- A director write first asks `guardUserEdits` which of its planned ops touch an entity the creator committed (origin
  `user`) after the turn's `startRev`.
- It commits the allowed part, tells the model "Conflict: … so I left it", and records the rest on `turn.conflicts`.
- Ops are split as finely as their keys allow. For example, a restyle of five lines where the creator restyled one
  still applies to the other four.
- If the ring no longer covers `startRev` (`recentCommitsComplete` false), every planned entity is held back and
  `comic_conflict_ring_incomplete` is logged. Unseen edits never lose to the director.
- With the guard off, everything is allowed, exactly as before.
- Wave 2 B-TOOL: every director line, balloon and style writer goes through commitGuarded
  (server/src/comic/tools/lettering.ts). That covers edit_panel_text (create ops included), set_line, dialogue_edit,
  the automatic lettering-preset follow, set_lettering_style, restyle_balloons and every arrange_balloons action. The
  hold carries over to dependent ops: a balloon, line_style or line_move on a held line, and every op of a unit
  (edit_panel_text's line structure; a dialogue_edit reorder or swap). Those join the line's card item. The panel cast
  change is built after the guard, from the lines that commit. Results are worded from what committed.

**The card (D3).** The creator's edit always wins. The director applies the rest of its edit and asks with one
conflict card per turn.
- The card reads "We both changed page 2 · panel 1". Since ag-queue it asks like every other question (the OptionsCard
  v2 `TextOption` recipe): **Keep mine** and **Use the Director’s**, each with that version as the line under it,
  side by side when the card is wide enough (a container query, never the window), stacked when not; then one line
  that says what differs (`conflictDiff`: the words both sides share are trimmed, "Yours “…at dawn.” · Director’s
  “…at midnight.”", the whole versions in its title), and Show me. The diff line shows only when it leaves shared words
  out (`diffTrims`) or when a whole version is not shown below it (a too-big item offers Keep mine only); the line under
  each answer is the version alone, since the label already says whose it is. Here `mine` is the creator's current
  version and `theirs` the director's held-back version. Every version sits in a `bdi` (in the diff, under each answer,
  and in the read-only tiles), so right-to-left lettering reads in its own direction inside the English chrome; the
  choices are a grid in reading order.
- An entity held twice in one turn is ONE item. Its Yours / The director's describe all its held ops, so the card
  shows everything "Use the director's" applies.
- Lettering items are labelled from what the creator changed ("the shout lettering … which drops your look for
  shouts").
- A director line created on a panel the creator reordered is its own "· a new line" item.
- **Show me** opens the page and selects the balloon. `PageEditor` passes the `page_editor` selection to
  `useLetteringSelection({initial})`, which drops ids no longer on the page. An editor that is already open selects
  the balloon when Show me arrives.
- With `COMIC_CONFLICT_GUARD` off, the card stays readable and says: "Answering conflict questions is switched off
  right now. Your version stays as it is.".

**"Use the director's" (`server/src/comic/actions/conflict.ts`).**
- It re-sanitizes each item's stored ops against the current doc with the client patch sanitizer
  (`sanitizePatchOps`), so a server-only op can never come from a card.
- It follows a line the creator moved to another panel.
- It refuses, in plain words, a line that was deleted since or a `tooBig` item; the item stays open.
- It commits once, with origin `director` and the label "Use the director's version", so one Undo brings the
  creator's version back.
- A too-big item with no page to open (the page plan, the lettering) says "Ask the director to redo it if you want
  it" instead of pointing at Show me.
- Items are marked answered by rewriting the card's message, so a reload or another device shows the answer.

**Limits:** `CONFLICT_LIMITS = {items: 10, opsPerItem: 20, ops: 50, textChars: 300, labelChars: 120}`.
- An item's held-back ops are kept whole or not at all. An item over the per-item cap or the card's remaining 50-op
  budget, or holding anything that is not an op, keeps `proposed: []` with `tooBig: true`. "Use the director's" can
  never apply half an edit.
- Collisions past 10 items are counted in `more` ("…and N more I left alone"), never dropped silently.
- Labels and the two text versions are clipped to their caps.
- A malformed card is dropped on load, and a clean card normalizes to the same object.

**What the creator settled reaches the director (only while the guard is on).**
- The DOC SUMMARY's never-clipped tail carries the DECIDED line (`server/src/comic/decided.ts`, at most 600
  characters), before OPEN QUESTIONS. It lists the approved plan, the page count, the art style, the lettering preset
  and the comic's own looks, the image-model lock, and the pinned or locked balloons.
- The system prompt adds: "If a request contradicts DECIDED or a Conflict: result, ask once; never override
  silently."
- The four contradiction gaps (`replies.ts`) each ask one question:
  - `contradiction_pages`: a new page count once the plan is approved or pages are drawn;
  - `contradiction_style`: a lettering preset switch while the comic has its own looks;
  - `contradiction_pinned`: an edit aimed at a balloon the creator pinned or locked;
  - `contradiction_note`: a page count, audience or language that differs from an earlier brief note.
- The readers count a slot only with positive context ("make it 4 pages", "for teens", "write it in Hindi", "switch
  the lettering to manga"). Everyday mentions stay silent.
- Pictures in questions are live: `OptionsCard` draws a `balloon` visual (a crop of that balloon) and a `spot` visual
  (a page or panel cell highlighted).

## 6. Lead decisions

**Accepted 2026-11-04 (wave 0):**
- D1: queued notes drain as ONE combined message, split only by differing focus (and the size caps).
- D2: server steering is behind `COMIC_STEER`, default off. Off, "Send now" means Stop the director, then send.
- D3: the creator's edit always wins. The agent applies the rest and asks with a conflict card.
- D9: flags follow the stage pattern `off | admins | all`, read server-side into caps.
- The K3 bounds: `CONFLICT_LIMITS {items 10, opsPerItem 20, ops 50, textChars 300, labelChars 120}` and
  `STEER_LIMITS.whereLines 20`. Only `ops 50` came from the plan.

**S1 (wave 1):**
- **No idle-time prune of the recent-commit ring.** Plan §3 B2 reads the ring for "pages touched in the last two
  turns", so the ring keeps its count and size bounds only.
- **`queue_express` keeps lifting a Stop or reload hold for every note,** as the reviewer specified. After Stop,
  tapping a row's Send now while the director is still stopping lets the other notes drain after that note's reply.
  On a free turn they stay held. The reducer test pins this.
- **The bounds stay as built:** the ring's 1 MB, and the steer cap of 6000 (= `LONG_MESSAGE_CHARS`). Steer seats are
  per session.

**S2 (wave 2), A4:**
- **Presence has no flag of its own.** It shows only what the server sends in `where`, so B-TOOL's emit decides when it
  appears. It spends nothing and fetches nothing.
- **An entry outlives a stream only while another stream that delivered it is still open.** This follows the activity
  lines. The cost is rare: an action stream open beside a turn whose tool failed without an end keeps the place until
  that stream ends, as its activity line already does.
- **`StudioController.isUnsignable` (S2a PF-2 #7, landed on integ/s2a as a required member).** A4 keeps integ/s2a's
  member, its fixtures and its test, and adds two things in `useStudio.ts`: its identity renews whenever a path is given
  up on (the server declines it, the last allowed try fails, or the image keeps failing to load), so a tile re-renders
  out of its shimmer; and the last allowed try still in flight is not given up on yet, so a tile never flashes
  "Preview unavailable" before a late signature arrives.

## 7. What each package fills in

| Package | Wave | Status | Fills in |
|---|---|---|---|
| A1 QUEUE | 1 | Done (S1) | `messageQueue.ts`; the queue slice in `studioReducer.ts`; `send()` outcomes; the drain (D1); the holds; `sessionStorage`; Send now; the controller members (§4) |
| A2 TURN | 1 | Done (S1) | `reserveTurn` (G19); the steer inbox, seats and the recent-commit ring; `POST …/steer`; the director's drain, extra rounds and unread-note chips; `steerStudio` in `studioApi.ts` (§3) |
| A3 CONFLICT | 1 | Done (S1) | `entityKeys`; `guardUserEdits` and the card; `resolve_conflict`; the DECIDED line and the contradiction gaps; pictures in questions; Show me selecting the balloon (§5) |
| A4 STEER-UI + PRESENCE | 2 | Done (S2, `live/a4`) | The presence slice (`presenceWhere`, `presenceOf`) and `StudioController.presence`, set from `activity.where` and cleared on the activity's end, the stream's `done` or `error`, and Stop; the place in words on the activity line (`presencePlace`); the "Send now" steer path checked, with two cases added and one copy fix (§3.1, §3.2). Also `StudioController.isUnsignable` for the chat tiles (S2a PF-2 #7) |
| B-TOOL | 2 | Done (S2, `live/b-tool`) | Every line, balloon and style writer calls `guardUserEdits`, commits `allowed`, then `recordConflicts` and `conflictToolNote`. Also `offer_next` (up to 2 free chips, never a spend); offer_next is not core: buildTurnToolset gives it a seat the groups leave free (see `docs/features/dialogue.md`). Lead decision D13 at the S2b integration: the merge went ahead with the static Gemini schema check (`server/src/comic/tools.schema.test.ts`); the one paid admin turn stays the owner's call before the S2b deploy |

## 8. Tests

- `shared/comic/comic.contract.test.ts`, section "Live agent, dialogue and Pro editor v2 contract (K3)". It covers:
  - the union members round-trip;
  - `isStreamErrorCode('NOT_RUNNING')`;
  - the caps default off;
  - the conflict-card bounds;
  - `entityKeys` / `collidingKeys` of a balloon op (`balloon:<lineId>`);
  - the dialogue engine filled by B-RESOLVE.
- `server/src/comic/k3.contract.test.ts`. It covers:
  - env → caps in `access.ts` (a failed admin lookup fails closed);
  - `recentCommits` recording each commit;
  - `reserveTurn` refusing while a turn runs;
  - the conflict guard with the flag off;
  - `resolve_conflict` refusing `NOT_AVAILABLE` while the guard is off;
  - the director call sites.
- **A2:**
  - `server/src/comic/session.steer.test.ts`;
  - `server/src/routes/comic.steer.test.ts`;
  - `server/src/comic/director.steer.test.ts`;
  - `components/comicstudio/studioApi.steer.test.ts`.
- **A1:**
  - `components/comicstudio/messageQueue.test.ts`;
  - `studioReducer.queue.test.ts`;
  - `useStudio.queue.test.tsx`;
  - `conversation/QueuedMessages.test.tsx`;
  - `conversation/StudioComposer.queue.test.tsx`;
  - `conversation/keepRefusedInComposer.test.tsx`.
- **A4:**
  - `components/comicstudio/studioReducer.presence.test.ts` (set, each clear, many streams, the bounds);
  - `useStudio.presence.test.tsx` (the controller's `presence`, no fetch on a timer, `isUnsignable`);
  - `conversation/ActivityLine.test.tsx` (the place words);
  - `useStudio.queue.test.tsx` and `conversation/QueuedMessages.test.tsx` (the steer path cases).
- **A3:**
  - `shared/comic/conflicts.test.ts`;
  - `server/src/comic/conflictGuard.test.ts`;
  - `decided.test.ts`;
  - `director.conflicts.test.ts`;
  - `replies.test.ts`;
  - `actions/conflict.test.ts`;
  - `conversation/cards/ConflictCard.test.tsx`;
  - `OptionsCard.visuals.test.tsx`;
  - `board/PageEditor.showMe.test.tsx`.
- **Studio-reach ag-queue (every creator):** §21 lists them.

## 9. S1 wave summary (integ/s1)

S1 merged six packages onto the wave 0 base: PE-0, DS-R0, B-RESOLVE, A2, A1 and A3, in that order. Each package's
wave notes were then applied. Notes owned by a later package were carried to the S2 briefs. Every flag kept its
default. Where each package is documented:

- **A1, A2, A3**: this doc (§3–§5).
- **B-RESOLVE**, the dialogue engine: `docs/features/dialogue.md`. It stays dormant until B-TOOL.
- **PE-0**, the Pro Edit contract: `docs/features/pro-edit.md`. It is invisible.
- **DS-R0**, the names (Library, My comics, Assets) and one-step Library + link / Link only publishing: client copy and
  layout.

**Owner-visible layout change (DS-R0, lead decision: link-first for Link only, as built).** In the Share sheet, once
a comic is live (Link only included):
- The link block (copy, QR, Share…) comes first, above "Who can read it". It also sits above the "You’ve made changes
  since publishing … Update" banner, which used to be above the link card.
- On the phone sheet, the 640–1023 px dialog and the short-landscape side sheet, the QR (or "Show QR code" on phones)
  now sits in that first block instead of at the very end.
- The wide (≥ 1024 px) dialog keeps the QR in its left column.
- A listed comic adds "See it in the Library" under the block.
- On short side sheets, the choices may now need a scroll.

**Lead decisions recorded in S1:**
1. **DS-R0 layout:** link-first for Link only, as built (above).
2. **DS-R0 apostrophes:** typographic (’), as built. This covers the new Share wording and the Share sheet's and
   publish card's "That didn’t work" fallbacks.
3. **B-RESOLVE colours:** the shared `NAMED_COLORS` values, not the plan's B4 literals: red `#e63946`, yellow
   `#ffd60a`, "a bit see-through" `+b3`. See `docs/features/dialogue.md` §4.
4. **A2:** no idle-time prune of the recent-commit ring (§6).
5. **A1/A2:** `queue_express` keeps lifting a Stop or reload hold for every note (§6).
6. **PE-0 names:** `EXIT_PRESET_IDS` and `EASE_IDS` are accepted as named (`docs/features/pro-edit.md` §7).
7. **PE-0 reader motion:** a bare `on` (`true`, `1`, `all`, `everyone`) turns `COMIC_READER_MOTION` on for everyone.
   `admins` stays off, and any other value is off (`readerMotionStage`; `docs/infrastructure/ENV_MATRIX.md`).

**Not applied in S1, waiting for a lead decision:** PE-0's server sanitizer change, which keeps stored Pro lettering
on an undo after a rollback (`docs/features/pro-edit.md` §7). It is carried to S2 PE-SERVER.

## 10. Leaving a comic mid-turn (liveturn LT-2)

App renders Comic Studio only while the view is the studio, so Settings, My comics, Chat or another comic unmount it.
The Director's turn now keeps running in the browser while the person is away, and the comic shows it again on return.

- **One owner of live streams:** `components/comicstudio/live/studioStreams.ts`, page scope, never persisted, no
  network and no timers. Every message and action stream a studio starts goes through it (`begin`, `event`, `end`).
  Patch streams (silent saves) do not; they still flush on unmount.
- **Leaving** (`detach`): the streams keep reading with nobody watching. A small mirror per comic, folded with the
  studio's own `studioReducer`, keeps the doc, the reply so far (tail kept, `LIVE_LIMITS.draftChars`), the step list
  (`LIVE_LIMITS.activity`), the pending bubble, presence and signed URLs. A studio that has unmounted starts no new
  message or action stream, so a card's next step never runs after the person left.
- **Coming back** (`claim` at mount, `subscribe` once the doc has loaded): the studio adopts the mirror
  (`streams_adopt` in `studioReducer.ts`) and owns the streams from then on, so the live line (§16), Stop and Up next
  work as if the person never left, and every later event arrives exactly once. A mirror doc is used only when it is
  newer than the loaded one and for the same comic.
- **Work that ends while nobody watches** leaves a small leftover for the next studio of that comic, handed over once:
  the "not sent" bubble with the person's words, notes a BUSY answer put back in Up next, and the error.
- **Limits:** at most `LIVE_LIMITS.detachedComics` (3) comics are held with nobody watching; leaving a fourth aborts the
  oldest one's streams in the browser (the server keeps working) and they settle as `lost`. A sign-out or another
  account on the same tab aborts and drops every held entry of the previous account (`noteStudioAccount`, from a
  listen-only auth listener in `useStudio.ts`).
- **Moments** for alerts and other listeners: `subscribeStudioMoments(fn)` hears `replied` once per message stream and
  `settled` once per stream, with `outcome` done, failed, stopped, lost or busy, and the doc before and after. A Stop is
  reported as `stopped` from the studio's own Stop (`noteStop`), since the server ends a stopped stream with `done`.
  `useStudioWorking(accountId)` (`live/useStudioWorking.ts`) lists the comics with work in this tab.
- **A reload, a phone app switch or a dropped connection** still ends the browser's own stream; the server finishes the
  turn. Since fx-sleep the studio hears the rest by an attach stream as soon as it reads the comic again (on load, on the
  person's return, or the resync after the break): §11.
- **QA scene:** `/qa/comic-qa.html?surface=app&scene=live-turn` runs the real `useStudio` over a scripted fake transport
  (`?step=start`, `away` or `back` to open on a step). "Who is signed in" (ag-queue): "Live agent off" loads no caps;
  "A creator" (`&who=member`) is a creator who is not an admin on production's stages, with "Add a note while it
  works" and `?step=queued` / `added` (§21). Tests: `live/studioStreams.test.ts`, `useStudio.live.test.tsx`,
  `studioReducer.adopt.test.ts`, `qa/app/scenes/live-turn.test.tsx`.

## 11. Live work without polling (fx-sleep)

The backend container sleeps 15 minutes after the last request (docs/infrastructure/COST_RUNBOOK.md §2.0), so an open
comic reads nothing on a timer. Before this release a visible studio read `GET …/revision` every 45 to 60 s (every 8 s
while something drew or a draft was planning or "ready"), and five-minute private art was re-signed about every
4.5 minutes, so one open tab kept the container awake all day. Both are gone, and
`tests/config/sleepabilityGuard.test.ts` fails on any new timer chain that reaches /api (its allowlist is empty since
dr-resume: an outage no longer re-checks every minute, and a "Wait and retry" is started by the next request for the
comic, never by a timer; reliability.md §6).

**What the studio reads, and when.**
- On load, and once when the person comes back: `GET /projects/:id`. Never on a timer. Since RES-1 the return is the one
  resume coordinator's (`services/resume.ts`: the tab visible again, a back/forward restore, a frozen page resumed, the
  network back, or focus after a real absence, all one return), the read is the studio's one catch-up, asked `since` the
  revision on screen (a comic still there answers in one small line), and a backend still waking is tried again quietly
  (`docs/features/reliability.md`).
- `GET /projects/:id/revision` stays on the server for tabs still running an older bundle; the client no longer calls it.

**Work running elsewhere arrives by one attach stream.**
- `GET /projects/:id` carries `live: { turn, jobs }` (`StudioLive`, shared/comic/events.ts): whether a director turn holds
  the turn lock (a message, plan_pages or a director draft) and how many jobs the person started are in flight (renders,
  translations; `StudioSession.retain('job')`). A UI action (Draw, Redraw, Approve on a render card, a fixed panel) runs
  tracked (`ctx.track`) too, so a reload mid-render attaches to it like to the director's renders. The variant backfill is
  upkeep and never counts.
- When `live` shows work and the tab holds no message or action stream for the comic (its own or one adopted from the
  registry, §10), `useStudio` opens one attach: `POST /projects/:id/stream` with `{ kind: 'attach' }` (`STREAM_ATTACH`).
  The same route, so the same `requireActive` and owner check. The server (`server/src/comic/liveAttach.ts`) sends
  `hello`, subscribes the stream to the session without running anything (nothing is reserved, screened, priced or
  spent), and ends it with `done` once the turn, every job and every stream request have settled
  (`StudioSession.whenSettled`; a request is held as `retain('request')` until its last commit, so the closing allowance
  notice reaches the attach before its `done`, and `live` never shows it), at once when nothing runs, when the browser
  goes (also while the route was still loading the comic: a stream already closed is not waited for), or after
  `ATTACH_MAX_MS` (30 min) as a backstop.
- A tab that joins while the director writes gets the reply so far: the session keeps each running turn's streamed text
  (`StudioSession.replyDrafts`, dropped when the reply commits with its text and when the turn lock is released), and
  the attach's `hello` carries it as `drafts` (msgId → text) in the same tick it subscribes, so no word is lost or
  doubled. The reducer starts the bubble from that text (replacing a shorter part a dropped stream had brought, never a
  reply that landed), and the `delta`s that follow append to it. Before, a reload mid-reply showed a bubble starting
  mid-word. A `done` that leaves work running (the backstop) carries
  `live`, and the studio reads the comic once, quietly, and attaches again.
- The attach is an action stream with `actionType: 'attach'` in the live registry: steps, the reply so far, ops and
  signed URLs fold in like any stream's, the studio shows it as working (Stop works on it), leaving the comic hands it
  over and the next studio adopts it through `streams_adopt`, and it settles as a moment. A revision gap behind its
  `hello` refetches through the usual resync, which opens no second attach. While every open stream is an attach
  (`attachOnly`), the activity line says what the comic shows when no step is live ("2 images still drawing…", as with
  no stream at all), because the renders' start lines went out before the attach joined.
- A dropped attach shows no error (the person did nothing): it reads the comic once, which may attach again, and that
  read is quiet too (`StudioState.quietSync`): a backend waking is tried again quietly (RES-1), offline it shows the
  offline line, and only a read that still fails after its retries says one calm line with Try again. After `ATTACH_MAX_BREAKS` (3) breaks in a row it waits for the person to come back. A clean end resets
  the count. An attach's `done` leaves the last turn's spend and saving alone (it ran nothing), so "Free, done by the
  editor" from a reply beside it still shows.
- A resync that fails stops the chase (`refresh_error` drops the revision gap it was after), so a server that is down is
  not asked again in a loop; the next gap a stream shows, or the person's return, asks again.
- Every open stream of a comic hears the session's events, so a reply's words are taken from one stream only
  (`StudioState.draftFeeds`): an attach or an action stream beside a message stream never doubles them.
- Not streamed: work a second device starts while this tab's own stream is open and that outlives it. The next read on
  the person's return shows it.

**Five-minute private art** (`usePrivateUrlRenewal.ts`, used by `useStudio`, `useHistory` and the owner preview in
`PublicComicReader.tsx`) arms no timer. It renews protected links:
- when the person is here: the tab turns visible, focus, back online (a return), or a pointer press, touch, wheel or
  trackpad scroll, or key press (input: one look per `PRIVATE_INPUT_LOOK_MS`, 15 s), every link with less than
  `PRIVATE_RENEW_EARLY_MS` (2 min) left, in one call, so someone reading or working never sees art blank at the
  five-minute mark. A bare `scroll` event is not counted: a page can scroll by itself. The window sits below the point
  where the server's signer still hands back the link it signed before (`signedLinkReuseMs` in
  shared/comic/imagePaths.ts: half a link's life, 2.5 min for a 5-minute link), with `PRIVATE_RENEW_SKEW_MS` (30 s) for
  a device clock ahead of the backend's, so an early renewal always gets a new link. Offline it asks nothing (the
  network coming back is a return);
- when the links change, as a render would, those with less than 30 s left; `urlFor` still asks at render time and an
  `<img>` that fails still asks again;
- each link at most once per `PRIVATE_RETRY_GAP_MS` (15 s), and only at one of those looks. A renewal that did not land
  (the link is unchanged at the next look: the owner preview's quiet reload failing, say) is asked for again by input
  after 15 s, then 30 s, and after `PRIVATE_INPUT_RETRIES` (3) asks only by the person's next return, which starts the
  count over. So a failing backend is asked at most three times per return, never every 15 s. A link that ran out is
  hidden at the first look after it did. In the studio an early ask that fails does not count toward `MAX_SIGN_ATTEMPTS`
  (only an ask the link needs now does), so a few failed early tries in a tunnel never mark working art "Preview
  unavailable" or stop the return from renewing it. The owner preview, which reloads the whole comic to renew, relies
  on this back-off for a failed reload and asks nothing on a failing image until a reload lands (fx-readerchrome;
  `docs/features/comic-reader.md`).
- The studio renews only paths it handed out since their last renewal, and tells the hook which it asked for (the
  others stay due for the next look): a renewal that lands takes a path out of the set, and the new URL re-renders every
  view still showing it, which puts it back. A path whose view is gone is renewed at most once more. One whose renewal
  failed stays in, so the next look asks again. (`mobile/media/imageBudget.ts` is not wired into any view, so its
  observer is not the measure of "on screen".)
- The History list renews one request per moment, for at most `HISTORY_RENEW_ROWS` (8) moments per look, newest first;
  the rest are renewed at the next look, so one click on a long list sends no burst.
- An idle tab nobody touches asks nothing, so art that expired while it sat shows a placeholder for a moment when the
  person comes back, until the renewal lands.

**Tests:** `useStudio.sleep.test.tsx` (no /api in 30 idle minutes, private art renewal and a failed one asked again,
failed early renewals that never give up on a working link, the attach, a reload mid-reply, its backstop, a quiet failed
resync, no resync loop, the delta source, an attach's `done` and the saving note), `studioReducer.adopt.test.ts` (an
attach's `hello.drafts`), `conversation/ActivityLine.test.tsx` (the line while only an attach is open),
`useStudio.live.test.tsx` (a draft planning and a page drawing read nothing on a timer; work elsewhere streams in),
`usePrivateUrlRenewal.test.tsx` (the input back-off, wheel and touch, the paths a caller takes, offline, the early
window below the signer's reuse point),
`history/useHistory.renew.test.tsx` (a few moments per look), `ComicStudio.taskTarget.test.tsx` (opening from AI
activity keeps the task's tab), `server/src/routes/comic.attach.test.ts` (`live`, a cover drawn from the board, attach
closes at once or on settle and after the closing notice, the reply so far in `hello`, the backstop's `live`, a browser
gone before the stream opened, the gates) and
`tests/config/sleepabilityGuard.test.ts` (timer chains, including the React poll: a timer in an effect that its own
answer runs again).

## 12. Never lose a draft (G20)

The message box's words and files are the comic's draft for the account, kept outside the box
(`services/composerDrafts.ts`; the whole rule and every surface: `docs/features/composer-drafts.md`).

- **What survives:** leaving the comic (My comics, Library, Images, a recent comic), the API keys page's page load, a
  reload, and the phone Ask sheet closing (the sheet keeps a draft of its own). Words come back as typed; a photo
  already in the inbox comes back by path and shows the inbox copy; a photo still uploading when the box closed, or a
  file after a reload, is named once ("… was still uploading when you left. Add it again.").
- **Sends:** the outcomes above still decide when the box clears (a free turn at once, a queued note once `send()` says
  `queued`, a `refused` one never). They now write the draft, not the box: a note queued or refused after the person
  left the comic lands in the draft the next box shows, and nothing that went can come back.
- **Prefills never replace the draft:** `composeInStudio({ text })` (Breakdown, Recap, the empty state's starters) puts
  the words after the draft on a new line, and replaces only an earlier prefill nobody typed into. `append: true` marks
  the person's own words coming back (`keepFailedWords`, `keepRefusedInComposer`): after the draft, never replaced.
- **Edit on a failed message** puts its words after the draft and its photos and files back as chips through
  `StudioComposerHandle.restore`, each photo still assigned to who it was, before the failed bubble goes.
- **Seeds** (a new comic's idea, the assistant's notes for the Director) go into a draft once; a draft that already
  holds them never gets them again, and a note saved since goes in on its own (never the earlier notes a second time).
- **Photos back from a draft** remember whether this box uploaded their inbox copy: taking one out deletes that copy, a
  reused copy never.
- Tests: `conversation/StudioComposer.drafts.test.tsx`, `conversation/cards/OptionsCard.drafts.test.tsx`,
  `services/composerDrafts.test.tsx`.

## 13. Plan of work (kids-talk ag-plan)

**One Approve, then the Director carries the whole run.** Work of two or more steps is offered as one `work_plan`
card the creator approves once; the server then runs every step itself, one after another. A small direct ask
("redraw page 3") is unchanged: it starts at once and states its cost, and the balance check still stops it.

- **Where it lives:**
  - `shared/comic/workPlan.ts` (pure): the steps a comic still needs (`runStepsFor`: plan, cast sheets, pages, cover),
    `nextStep()` with its stop order (stopped > grew > price > budget > checkpoint > run; a free row such as "Ready to
    publish" skips the money stops, the ceiling included, since it spends nothing), `ceilingFor` (× 1.15 + $0.01),
    `progressOf`, the labels.
  - `server/src/comic/workPlan.ts`: prices the steps, offers the card (`proposeWorkPlan`), runs it (`runWorkPlan`),
    approve / decline / resume; `PLAN_KINDS` is the seam a later kind fills (KID-4's `book`).
  - `server/src/comic/actions/workPlan.ts`: `approve_work_plan`, `decline_work_plan`, `resume_work_plan` (no spend of
    their own). `doc.workPlan` holds the comic's one plan; the `work_plan` op is server-only.
  - **The one offer** (`docs/features/simple-creation.md` § One offer): until every page is drawn, a comic's plan is its
    Book card (kind `book`) in every voice, made and moved by `offerForReply`, `offerAfterPages` and `answerWithBook`, and
    priced again in place by `refreshOfferedBook`. The kind `run` below is what a finished comic still has to redraw, and
    every plan stored before that rule; both run the same way.
  - `propose_work_plan` (`server/src/comic/tools.ts`): a free Director tool, offered only on a turn that asks to draw or
    asks what it would cost. It posts nothing itself: it marks the turn, and the card comes with the reply, committed with
    it. Refused while a plan runs, and so are `plan_pages` and the book-wide `render_pages`. Director rule 4: "2+ steps →
    propose_work_plan, never beyond the approved plan".
- **The card** (`components/comicstudio/conversation/cards/WorkPlanCard.tsx`): every step in order, each Free or its
  price ("≈ $0.48, up to $0.60" when the writer's repair passes could cost more). A governed person reads a share of
  their usage, never dollars. Each paid row after the first has a "Show me first" checkpoint (off by default: the owner's
  rule is no further stop after the one Approve unless the plan grows). The footer shows the total, the at-most total
  and what is left ("62% of your usage left", or "$4.20 left on your key"). Then Approve, in ink, with Not now beside
  it. No colour sits on or beside a price. A long price (a share with its at-most) wraps inside its row on a phone
  rather than widening the card. Approve and Resume are named by exactly what they show, then what they cover ("Approve
  · ≈ $0.68, every step"; `spendButtonName`), so voice control can say the button a person sees (WCAG 2.5.3).
  Approve sends `{planId, quotedUsd: total, checkpoints}`. While it is
  offered, the stage strip's next step is "See your book" and opens this card (`review_work_plan`, place
  `approval`), never Plan or Draw on the Pages tab. Paused, it is "Resume your comic" (`resume_work_plan`, after
  an open approval and a credit stop): the paused card carries `data-approval-open` too, so the strip lands on its
  Resume and never on the Pages tab's Draw beside a paused plan.
- **Young words:** the young voice reads the card and the plan's messages in everyday words (`plainCopy`:
  "Character pictures (2)", "Story, pictures and words for every page"); prices are left as they are.
- **Approve, checked:** the server reads the plan again after every network read it waits on (fresh quotes, the
  balance), so a second tap, or Not now in another tab meanwhile, wins and nothing more starts. A free change that
  re-priced the offered plan meanwhile (a Book card pick, KID-4) does not run on the old rows: when the plan's rows no
  longer match the ones the card showed, nothing starts and a fresh card is offered, priced now. A fresh card offered at
  Approve (an old price, a grown plan, a short balance) keeps the checkpoints ticked on this one and may have a single
  row; when nothing is left to offer, the offer ends (its card reads "Ended") instead of refusing every Approve.
- **The run:** an awaited chain inside the request that approved (or resumed) it. Each step starts off the previous
  one's completion, so nothing polls and the backend stays sleepable; a dropped connection is not a Stop. Every paid step
  still goes through the ordinary entry points (`startAction → decideSpend → gateDecision`, `planPages` for the writer)
  with the plan's approval as its confirmation and the step's approved quote as `quotedUsd`, so the stale-quote, budget
  and balance checks run per step; on top of them the run never passes the approved ceiling. A row counts only its
  own spend toward that ceiling (`rowSpendOf`: the writer's call, its sheets, pages with their checks, or the cover);
  a Director chat or a direct ask meanwhile is the creator's own. Every message it posts carries `runAt = approvedAt`.
- **Stops:**
  - **Fresh card** (the rest of the plan, priced now; the old card reads "Replaced by a fresh plan…"), with the reason
    as its headline:
    - the plan grew (more pages, more cast, a step it did not have, or a character whose picture has to be drawn again
      before the pages or the cover that follow it);
    - a price moved past the approved quote × 1.15 + $0.01 (per step or in sum);
    - the payer's balance check says there is not enough ("Not enough … for drawing 6 pages", then the payer's own ways
      out: "Top up or switch key" on an own key, "Ask for a top-up or use your own key" on DreamStream's allowance,
      "Ask a grown-up for more" with "not enough drawing time" for a young creator);
    - a checkpoint the creator ticked.

    A step whose price moved at its own start opens no gate card of its own (`createGate` with `planStep`): the run
    stops before it and offers the rest on the one fresh card (or pauses at the budget cap), so there is never a gate
    card beside a plan card.
  - **Pause** (the message says why and points at the card; the budget cap adds "Raise the budget"):
    - Stop;
    - the comic's budget cap;
    - a step that failed.
  - **The paused card is the plan's one home:** it stays live under any later message and carries Resume (ink, priced
    with what is left; it carries on under the same approval and checks every stop again) and End plan. Resume sends the
    rest it shows as its quote: when the rest now costs more than that (past quoted × 1.15 + $0.01), nothing starts, the
    plan stays paused and the card re-reads the live rest (docs/features/cost-optimization.md § Every spend binds its
    quote). A Resume at a row the creator asked to see first (the plan paused there: Stop, the budget cap, a failure)
    is their go-ahead for that row (`passCheckpoint`), so it never stops at the same checkpoint for a second approval;
    a row that failed past its checkpoint is tried again. End plan stops
    for good and keeps what the run made; the card reads "Ended. Anything it already made is kept." There is no Resume
    chip: a chip goes as soon as anything else is posted.
  - A restart pauses a plan that was running (`session.ts` recovery) and says so in the conversation ("I stopped when
    the studio restarted. What is already drawn is kept."), dated to the run. A plan that was offered but whose card never
    reached a message gets its card, once.
- **Done:** "Your comic is finished." with what the whole comic cost. Pages the plan-fit check held back (too many words for their panels) were never
  drawn: the message ("I drew everything I could.") names them and their free fixes instead.
- **Live status:** the one ActivityLine (no second line component) leads with how many are done while a step draws several
  pictures ("5 of 12 pages drawn", `conversation/runNews.ts`, read from the stored doc) and with "Step 1 of 4 · Planning the
  pages…" on the other steps. The count is not read out page by page: the start and the end of a run are each said once
  (`RunAnnouncer.tsx`). It shows the run under it: a slim ink bar on phones (`single`,
  `single-rail`), a stepper of the rows on tablets and desktops. The line names the running row's own work (a drawing
  for a drawing row, the writer for the plan row); a Director edit beside the run waits behind "+1". Its Stop pauses
  the plan ("Pausing. What is being drawn now finishes and is kept…") when no Director turn is running; during a turn the composer's Stop is the turn's own
  and stops only the turn, so the line offers none. Every step runs under the plan's own Stop (the Approve or Resume
  request's controller; `RunActionOptions.signal`, ag-queue), never the session's abort as it is when the step starts:
  before, a note sent while the plan drew, once its turn was stopped, left the next step to start under that stopped
  controller and the plan paused. On the card the running row is a still ink dot, so the line stays
  the run's one live mark.
- **"Never ask" and the allowance:** on DreamStream's allowance (young creators included) approvals cannot be turned
  off. Settings offers only "Always ask" and "Ask for big spends only"; a stored "never" reads as big spends
  (`confirmPolicyFor`, `shared/comic/doc.ts`, which the server reads too: the gate card's words, and the translation
  tool and its Director rule, which then wait for Approve), and the server refuses the patch.
- **Where to see it:** Settings → Gallery → Comic Studio (`WorkPlanGallery.tsx`: offered on an own key and on the
  allowance, running with its stepper and bar, a checkpoint's fresh card, paused with Resume and End plan, closed). The
  QA scene `work-plan`
  (`?surface=app&scene=work-plan`, `&who=key`, `&state=running|paused`).
- **Tests:**
  - `shared/comic/workPlan.test.ts`: golden `nextStep` and each stop.
  - `server/src/comic/workPlan.test.ts`: propose, approve chain, every stop, Stop and Resume, End plan, decline, the
    Approve races, a one-row fresh card, own-spend counting, held-back pages at the finish, recovery.
  - `jobs.approvals.test.ts`: hold sums; the governed "never" refusal.
  - `oneOffer.test.ts`: the one offer (moved, kept, closed, declined, shown again), its races and waits, a restart.
  - `extensions.test.ts`: the tool's seat in the 30-tool budget.
  - `WorkPlanCard.test.tsx`, `WorkPlanGallery.test.tsx`, `ActivityLine.test.tsx` (§ plan of work),
    `SettingsPanel.confirm.test.tsx`, `qa/app/scenes/work-plan.test.tsx`.
- **Left out:**
  - A Balloons row: balloons are laid out free as each page lands, and the pages row says so.
  - Plans for handmade books: KID-4 adds the `book` kind.
  - A style-read row: STY-2.
  - A multi-job Redraw tray: VIS-2.
  - Planning issue N+1: PUB-2.

## 14. The voice and the hint (kids-talk KID-1)

The whole feature: `docs/features/simple-creation.md`. What it changes about the live turn:

- **The hint:** every message, retry, queued message and action (except a doc patch) carries a `StudioHint`:
  - `surface`: phone, tablet or desktop;
  - `input`: touch, pen, mouse, or `voice` when the words sent are the ones dictation just put in the box;
  - `viewing`: chat, board, `page:<id>` or reader;
  - `voice`: the account preference.

  The server validates it (`normalizeStudioHint`; a junk hint is ignored, never a 400) and keeps it on `ctx.hint` for
  that turn only. It is never stored or logged. A steered note (§3) rides on the running turn and its hint.
- **The read-back:** `input: 'voice'` streams one "I heard: …" line first. The studio's More fold never counts it.
- **Lengths:** the turn's voice and surface set its word budget (`voiceProfile`). The balanced row keeps the earlier
  surface lengths (80 words when acting; 220 on a desktop, 150 on a tablet and 80 on a phone when talking it through).
  Young and simple are shorter. Detailed allows 100 and 220 (120 on a phone).
- **More:** the stored message is the shown sentences (`Msg.text`) plus the rest (`Msg.more`). Prices, failures,
  safety changes and questions to the person always show.
- **The draft:** a draft still streaming folds the same way before it commits, so nothing jumps when the final message
  lands.
- **Chips:** never under an open question, gate, proposed plan of work, draft offer or conflict card, and capped by the
  voice (§6 of simple-creation.md). A queued note (§4) still drains as one message; it does not bring chips back under a
  question.
- **Side questions:** a real-world question mid-comic runs as a side turn with `look_up_fact` only, so the doc cannot
  change during it. That includes images carried from earlier messages: a side turn files no drawing as the look or a
  hero and asks no "Who's in these photos?"; they wait for the next turn about the comic.

## 15. Asking less and asking well (kids-talk KID-2)

The Director decides what it sensibly can, says what it picked in one clause and carries on. It asks only what it must:
at most one material question per reply. The voice rules (young, simple) are in `docs/features/simple-creation.md`
§ Asks.

### 15.1 Asking (ask_user v2)

- **One question, 2-5 options** (`voiceProfile(voice, surface).options`): young and simple 3; balanced and detailed 4 on
  a phone and 5 elsewhere. The default comes first.
- **Each option may say what picking it means** in one line (`OptionChoice.consequence`, ≤ 80 characters). A paid
  option's price is in those words, worded by the server for this person (`cost.approx`, joined with " · "): governed
  people read a share of their usage, never `$` or `¢`. The price always shows whole: the words are clipped first, so
  the line still fits what a stored card keeps on every load.
- **At most one option is "Recommended"** (`recommended: true`; `normalizeOptionsCard` keeps the first).
- **Pictures where a kind fits** (`optionVisualOf`): preset, pages, layout, cast, lettering, balloon, spot and
  `drawing` (a path of this comic only). An invalid visual is dropped and the option kept.
- **Must-ask** (`MUST_ASK` in `server/src/comic/tools.ts`): who is in a photo (`photo_person`), which edit wins
  (`contradiction`) and who says a line (`dialogue_target`). The studio reads which one applies (`mustAskOf`), not the
  model.
  - ask_user takes `why` (one of the three) to say the question is that must-ask. The card is tagged `about` only when
    the question is the one the studio found: a page count asked on a turn with a photo to ask about stays an ordinary
    question.
  - "Who or what is in this photo?" is a must-ask (`photo_person`) only when a person may be in it: the upload check
    said a person, or said nothing. For a place or a thing it is `photo_use`, and it offers You decide.
  - "Which line?" (dialogue_edit when a character has several matching lines) is a `dialogue_target` must-ask, capped
    at this person's option count (3 for young and simple). So is "Go ahead?" for a big plural: only the creator's own
    yes confirms it.
- **Young and simple before Approve** may ask only the must-ask the studio found, named by `why`. Anything else is
  answered "Decide this yourself and say what you picked in one clause, then call offer_choices.", plus which question
  to ask when a must-ask is open. Labels over 3 words are refused.
- **On screen** (`conversation/cards/OptionsCard.tsx`):
  - The title is the question. Each option shows its label, its consequence in muted ink and the word "Recommended".
    These are words, never a colour, and nothing coloured sits beside a price.
  - A question's text options are rows edge to edge in the card (`QuestionRows.tsx`), 4 at most on a phone. A card 32rem
    or wider puts what each one means in a column beside its name, so the choices compare; a narrower one puts it under.
    Options whose short names say it all are buttons side by side. On a phone, picture options that say what they
    mean are rows too, with the picture first; picture options with names alone keep their tiles. A Picked card's text options keep their grid.
  - One line of quiet actions ends the card: "You decide", "Something else", and "Not now" at the far end.
  - Arrow keys, Home and End move between the options. A number picks one while the card has focus, and typed in the
    message box it picks the same one, unless an option has a number in its own name.
  - Picture tiles are 88 px wide at 320, 104 px from 390, 128 px on a tablet and 160 px on a desktop. Three tiles sit
    in one row of three columns that shrink together when the card is narrower, so a young creator's three choices
    never wrap 2 + 1. A phone held sideways shows 4 across. `optionLayoutFor(ff)` reads the screen through the hint's
    own rule (`surfaceOf`).
  - The phone's cap of 4 keeps the picked, the chosen and the Recommended option (`capChoices`).
  - The sides are logical (`text-start`, `end-*`), so right to left mirrors.
  - The own-answer box waits behind "Something else" on every screen (the message box takes any answer too). It opens on
    its own when a draft is waiting.

### 15.2 Picked for you (`offer_choices`, `pick_option`)

- **`offer_choices {about, picked, options[]}`** is free. The Director has already decided. The tool applies the picked
  option's free action now (`use_preset`, or a sanitized `patch` of `format | settings | character | character_remove |
  letter_style | ref_add | ref_remove`) and posts a non-blocking options card (`blocking: false`, `picked`, `about`).
  - A spend action is refused.
  - The tool never ends the turn as a question.
  - There is at most one card per `about` per turn.
  - Young and simple: labels over 3 words are refused, and so is a card on a turn whose idea was over the rating (the
    SAFETY NOTE): that is adapted with one playful sentence, never options.
  - A layout option holds 2-6 panels (`PANEL_LIMITS.uiChoices`), the counts the Format panel offers.
- **The card** has 3-5 picture tiles (three share one row, as in §15.1). It is a `radiogroup` named by its question:
  - Each tile is a `radio`.
  - The picked tile is `aria-checked` and shows a check and the word "Picked", so a screen reader hears
    "6 pages, Picked".
  - Only the checked tile takes Tab.
  - Arrow keys move focus (mirrored right to left), Home and End go to the ends, and Enter, Space or a tap picks. A
    pick changes the comic, so moving never picks.
  - While a pick is on its way the tiles are `aria-disabled`, not `disabled`, so the focused tile keeps focus and a
    keyboard user stays on the card; a press does nothing until the answer lands.
  - A card of words (no pictures) sizes its columns by its own width, so it fits the chat column it sits in.
- **A tap** sends `pick_option {msgId, cardId, optionId}` (`server/src/comic/actions/pickOption.ts`).
  - It is free, with no model call. The check moves at once.
  - A tile's ops are read against the comic as it is now (`tileOps`): a character the card would create is skipped
    while it exists (a rename is kept), and one it would take away is kept once it has a drawn sheet.
  - The server re-checks that the action is free, runs it through the normal free-edit path and stamps `picked` and
    `answered`.
  - On success the app's toast reads "Picked “X”." with **Undo**. Undo is another `pick_option` back to the tile before,
    and focus returns to that tile.
  - A refusal puts the check back. The studio says why: "That choice was replaced — ask the Director to change it." or
    "That choice needs the Director — say it in the chat.".
  - A tile with no free action of its own sends its words to the Director instead.
  - A stamp counts only while the comic still holds the tile (`shared/comic/pickedTile.ts` `tileHolds`, one rule for
    the server and the card): an Undo from the reply's receipt, or any edit that took the pick back, leaves no tile
    checked, and a tap on that tile applies it again.
- **It never holds the chat:** no attention dot, no blocking of chips, and a typed message never answers it. It settles
  once the chat moves on ("Picked for you: 6 pages", or "You picked 8 pages" after a tap). A newer card with the same
  `about` settles the older one.
- **Drawings** (`server/src/comic/refs/carried.ts` `drawingsPicked`): a drawing (the upload check's `photo === false`;
  `RefAsset.photo` is server-only) is never met with "Who or what is in this photo?". The verdict is kept only when the
  check said yes or no: a check that said nothing leaves `photo` unset, so a photo is never taken for a drawing.
  - The studio files it with attach_refs as the look and on the lead, creating "Hero" when the comic has none.
  - It posts a Picked card: **Draw like this** (the look and the hero) · **Just the hero** · **Just the look**.
  - The look and the hero are set before the turn's receipt is built, so the receipt lists them with their own Undo.
  - A "Hero" the card made lives only while a tile uses it: **Just the look** takes it away again (the cast is as it
    was before the drawing), and the hero tiles bring it back. When the comic already has a lead, "Just the hero" names
    it ("Mira only; the look stays as it was").

### 15.3 You decide

- **Every open question offers "You decide"** (`offersYouDecide` in `shared/comic/chipPolicy.ts`), except a must-ask
  and a Picked card. It sends "You decide" naming no card.
- **The Director** takes its Recommended (or first) option, says what it chose in one clause and carries on. A typed
  "you pick", "surprise me" or "up to you" works the same (`isYouDecide`).
- **The card** shows "You let the Director pick." and its question settles once the reply lands.

### 15.4 Tricky ideas

- **An idea over the comic's rating:** young and simple get it adapted with one happy line and never options. Balanced
  and detailed get a Picked card with 2-3 ways forward while offer_choices is offered; when it is not (after the plan),
  the rule asks for the change in one friendly sentence instead (`contentPolicyBlock`, `choices: false`). The
  always-never list is unchanged.
- **A young creator's crisis words** get the young line ("please tell a grown-up you trust…") in place of the adult
  helpline line, on the block reply and on the turn that follows it (`crisisLineFor`, `crisisLineIn`).

### 15.5 Tests

- `server/src/comic/askLess.test.ts`: must-ask and `about` (with `why`, the page count refused on a photo turn,
  `photo_use` for a place), young refusals, 3-word labels, the SAFETY NOTE refusal, the whole price, layout counts,
  offer_choices (free only, one per about), pick_option (no model call, stale refusal), the drawing card's Hero.
- `server/src/comic/tools.dialogue.test.ts`: "Which line?" is a must-ask capped by voice.
- `server/src/comic/safety/index.test.ts` and `contentPolicy.test.ts`: the young crisis line, the photo verdict
  (yes, no or unsaid), the over-rating rule without offer_choices.
- `shared/comic/pickedCard.test.ts`: the stored card, settle, the chip table, `offersYouDecide`.
- `components/comicstudio/conversation/cards/OptionsCard.v2.test.tsx`: right to left at 320, 768 and 1440, tile widths,
  the three-tile row, arrows, the free pick with Undo, focus kept while a pick is on its way, a refused pick,
  Recommended and consequence with no colour, the rows and their keys, Not now, the phone cap, You decide (and none on a must-ask),
  Something else.
- `SettledCard.test.tsx`, `PickedGallery.test.tsx`, `qa/app/scenes/picked-card.test.tsx`.
- Golden runs: `kidAsks.golden.test.ts`.

## 16. Work receipts (kids-talk ag-receipts)

Full contract: `docs/features/work-receipts.md`.

- **One live line.** While a reply is on its way the log shows one line (`DirectorProgress`): the newest Director
  step under way ("Updating the cast…"; activity tagged `source: 'director'`, so a background job's line never shows),
  else "Thinking…". The five-step "Director activity" disclosure is gone. The docked
  `ActivityLine` (§13) still shows run status; the two never repeat each other: while the turn's line is in view (the
  list pinned to the latest, not the phone's board in its place) the docked line leaves the Director's steps and its
  "Thinking…" to it (`turnInView`) and shows only other work beside the turn (a plan's run, renders landing), else
  nothing. Scrolled up, the docked line reads as before.
- **The steps land in the receipt.** Once the reply commits, its row reads "Changed 4 things · Details" (one or two changes
  are the line itself, each with its Undo). Details list
  each change with its own Undo, the drawings the turn started ("Keep the previous version" once a redraw lands), and
  the steps, each Done or Couldn’t finish. The row sits under the reply, its More, its cards and its chips, and shares
  its line with the rating.
- **Built from the turn's own commits** (`server/src/comic/receipts.ts`): one listener per turn, released in the
  turn's `finally`; only the Director's commits made while a tool runs are recorded. No model call.
- **A Stop** after a change posts "Stopped." with its receipt. A Stop that changed nothing still posts nothing.
- **The why** is a VOICE line (§14): "Say why you changed it." on balanced and detailed turns that act; young and
  simple already say "say what and why".

## 17. Page layouts in chat (LAY-1)

Full contract: `docs/features/page-compositions.md` §7.

- **Never asked.** On a composed book the DOC SUMMARY's `Layouts:` line says the Director lays out every page itself
  (free) and never asks. `materialGaps` raises no layout gap, and `ask_user` refuses a question about page layouts
  (`layoutAskRefusal`, `server/src/comic/replies.ts`; `isLayoutQuestion` needs layout words tied to a page or panel):
  "Decide the layout yourself, never ask: each page already has a layout chosen for its moment. If one needs another,
  lay it out with the free layout tools when they are offered (set_page_layout, shuffle_layout) …". A story question
  that only shares a word ("Which flower arrangement should Mara pick?") is asked as usual. A must-ask is never refused
  this way, and a person who asked to choose a layout themselves ("show me some layout options for page 2") still gets
  the card.
- **Three free tools** join the `layout` group (`server/src/comic/tools/layout.ts`), each instant with Undo:
  - `set_page_layout {pages, layout?, feel?}`: undrawn pages in a named layout (one with the page's panel count; for
    kids only calm layouts from the kids families), or a feel (a beat) the chooser fills;
  - `shuffle_layout {page}`: the next best layout for one undrawn page;
  - `arrange_book {family?, variety?}`: the book's page family and variety; every undrawn page the Director laid out
    is laid out again (pages the person chose or laid out by hand, drawn pages, pages drawing now and hand-placed
    frames keep theirs; kids keep to Picture book, Quiet and Classic, plus a strip's or webtoon's own family, and Bold
    is kept Varied).
  A drawn page is refused in words, pointing to Layout on its tile; a page drawing now waits ("Page 3 is drawing now,
  so its layout waits. Ask again when the drawing is done."); a layout for another kind of book is refused with the
  ones that fit.
- **When the group is offered.** One `when`: a turn that names one panel of a drawn page (`PANEL_FIX_HINT_RE`, as
  before) or a turn about page layouts on a book with pages to lay out (`LAYOUT_HINT_RE`, never a handmade book). The
  group seats only the half the turn asked for: a fix-panel turn gets `fix_panel` alone and a layout turn the three
  layout tools, so neither takes the other's seats under `MAX_TOOLS_PER_TURN`. The prompt rule (`LAYOUT_RULE`) and
  the summary line (the family and each page's layout by name, "(theirs)" on the person's) come only with the layout
  half.
- **The card.** Each change posts one `layout_change` card ("Page 3: Big reveal" with its why line, or "Pages:
  Cinematic, varied") with Undo, the same card the sheets post. Undo restores the exact layouts and family before.
- **Conflicts.** The ops go through the conflict guard; a layout is keyed `layout:<pageId>`, so a layout the creator
  changed by hand while the turn ran wins and the Director's change to that page is dropped with a note.
- **Who it belongs to.** A layout set from chat is the person's ask, so it is marked `by: 'person'` and the chooser
  keeps it.
- **Tests:** `server/src/comic/tools/layout.compositions.test.ts` (the tools, the `when` and the halves, refusals,
  kids, the card), `server/src/comic/askLess.test.ts` (`layoutAskRefusal`), `shared/comic/conflicts.test.ts`
  (`layout:<pageId>`), `shared/comic/settle.turns.test.ts` (the card's summary).

## 18. Coming back, and tabs in step (RES-1)

Owner decision 25. The whole contract is `docs/features/reliability.md`; what touches the live agent:

- **One return, one catch-up.** The resume coordinator (`services/resume.ts`) hears the page come back once and runs
  the studio's catch-up first (`urgent`), the art renewal after it (`soon`) and the side panel, usage, My comics,
  dashboards and the bell last (`later`). The catch-up is `useStudio`'s only resync: one at a time, never while hidden
  or offline, `since` the revision on screen (the whole comic instead while the copy on screen may differ at its own
  revision: a dropped field clear, an unknown op, a History restore; `StudioState.fullRead`), quiet retries for a
  waking backend that end on hide or when the comic is left, "Reconnecting…" only after 2 s.
- **Streams that drop while away are not errors.** In the quiet window a dropped message, action or attach stream ends
  as `lost`; a message whose stream was lost waits in its bubble (`awaitingSync`) until the catch-up says whether the
  reply is there (any new message the person typed: the server may add a note after the words or hide them), still
  coming (`live.turn`: the attach brings it) or never started ("This didn't reach the Director. Try again."); a read
  that failed leaves it waiting. An action whose stream was lost hands its card calm words (`LOST_ACTION_COPY`), never
  a failure. The stream's 45 s idle watchdog rests while the page is away.
- **What changed while away** is one line under the conversation after a catch-up that found a newer comic
  (`live/awayLine.ts`).
- **Tabs in step** (`live/tabSync.ts`). One `BroadcastChannel` per account and comic (`ds-comic:<account>:<comic>`). A
  tab passes on each batch of ops its own streams brought from the server (revision, ops, origin, undo label; at most
  `TAB_SYNC_MAX_OPS`) and the signed links they carried (at most `TAB_SYNC_MAX_URLS`); another tab of the same comic
  applies the batch through the reducer's `server_ops`, with the same revision guard as a stream: a batch it already has
  changes nothing, a gap makes it read the comic once. A tab never passes on what it heard from another tab, so nothing
  echoes, and nothing here reaches the backend. Without `BroadcastChannel` the studio works as before.
- **Try again continues the turn.** A failed reply's Try again carries `resume: true`; the Director hears what was
  already done in two RESUME lines of its DOC SUMMARY (outside the VOICE block) and finishes only the rest, never
  quoting, approving or drawing again what is there (`server/src/comic/resumeTurn.ts`; reliability.md §5). A restart
  mid-turn leaves one line with the same Try again.
- **Tests:** `components/comicstudio/live/comingBack.repro.test.tsx` (before and after, two tabs, Try again),
  `live/comingBack.units.test.ts`, `services/resume.test.ts`, `useStudio.sleep.test.tsx`,
  `server/src/comic/resumeTurn.test.ts`, `server/src/routes/comic.routes.test.ts`.

## 19. The person's panel picks (VIS-1, USER-SET)

Full contract: `docs/features/direct.md` §6.

- **What is marked.** A pick in the Panel sheet sets `Panel.userSet` (`camera`, `mood`, `people`: only `true`). It is
  plan data only: never hashed, never in the parts, never published.
- **The summary line.** The Director reads one line after the focus line: "USER-SET (the person chose these in the
  Panel sheet; keep them unless they name that panel): p1 panel 2 camera, mood; …" (`server/src/comic/direct/userSet.ts
  userSetLine`). Nothing when no panel is marked.
- **The commit guard.** `directorTurnBody` records the turn (`session.directing`: the person's words and focus). On a
  Director commit (`origin: 'director'`), `respectUserSet` strips the protected fields from ops on marked panels the turn
  did not name (camera: shot, angle and the direction's lens; mood: the mood and the direction's light; people: the cast
  list, the direction's cast and off-panel voices), and logs `comic_userset_kept {projectId, n}`. A turn names a panel by
  its focus, "page N panel M", "panel M on page N", or "panel M" with one page in focus or a one-page book. The person's
  own edits, the sheet and other origins are never filtered.
- **Re-plans.** The writer's `normalizePlan` carries `userSet` (and so the marked fields) across a re-plan of the same
  page unless the Director's turn targeted that panel (`userSetTargets`).
- **Tests:** `server/src/comic/direct/direct.server.test.ts` (targeting, the guard on a real StudioSession commit, the
  writer carry, the summary line).

## What a message may change

The saved story changes when the person asks for it, not when they ask about it.

- **A question changes nothing** (`shared/comic/planAsk.ts` `onlyAsks`; `tools.ts`). On a message that only asks ("What
  is the story about?"), `update_brief` fills fields that are still empty and leaves the saved ones; `upsert_character`,
  `upsert_place` and `add_notes` change nothing. "Can you make Bo a blue dog?" is a request. The reading is English; in
  another language, or where it is wrong, the Director passes `change: true` for a message that did ask.
- **A change is told.** `update_brief` answers with what was there and what is there now, drops fields that say the same,
  and lists what may still be from the old story (title, places, people). A place described as another place is asked for
  its new name.
- **Nobody is taken out unasked.** `remove_character` and `remove_place` act on clear words that name them, or on somebody
  this very reply added. Otherwise they stay, and one free button, "Take Bo out", does it. On a drawn page there is no free
  button, because the page would need drawing again: the card says which words do it.
- **The chat is read as it is now.** The start form's own lines (format, style) in an earlier message are left out of what
  the Director reads, with a note that the doc has what holds now. Earlier plan cards are described with the page count
  they were posted with. Stored messages are never rewritten.
- Tests: `storySafe.test.ts`, `planReplace.test.ts`, `planAsk.test.ts`.

## Undo of server actions the person started (VIS-2)

An ops event may carry `undo: {label, forward?, inverse?, note?}` (`shared/comic/events.ts OpsUndo`). The server sends it
only when the change undoes exactly (`shared/comic/undo.ts undoOfCommit`: every client-patchable op inverts and the rest
is bookkeeping, or an explicit pair of client-patchable ops). The reducer queues such a batch in `undoInbox` whatever its
origin, and the studio records it on its one undo stack under that label (an explicit pair as is,
`useUndo.ts explicitUndoEntry`, replayed only while its drawing is current: `renderPairCurrent`). Wired today:
`use_preset`, `relayout_balloons` (a page check that ran with it is committed on its own) and `fit_render` the person
started, and a directed paid take landing (its Undo goes back to the earlier take for free; its notice says what was
spent stays spent, from the pill and Ctrl/Cmd+Z too). The reducer also remembers the directed takes that land while the
studio is open (`takesLanded`, `StudioController.takeLanded`): only those get the Change card. Tests:
`server/src/comic/direct/vis2.undo.server.test.ts`.

## 20. Directing in words and asking in pictures (VIS-5)

The `direct` group (docs/features/direct.md § 11): `direct_panel` makes the Panel sheet's own free edits from the
person's words, and starts one panel redraw at once only when their words asked for it now on a panel they named
(read by the server, never the model's say-so: a price question, a "should I…?" or a "don't spend" never counts), with
its cost in the reply; "try" stages it for the Redraw tray, and a second panel in the same turn waits for Approve.
`redraw_changes` quotes the tray: one job asked for starts, one asked about is only quoted, two or more point to the
tray's one Approve. Neither tool runs on a handmade book. ask_user can
show shot, mood, pose and face pictures (`{kind, id}`, vocabulary ids only; an unknown one is dropped and its option
stays). A redraw the Director started lands with the chat's Change card on its run's message.

## 21. Keep talking while it works, for every creator (studio-reach ag-queue)

Production turns the live agent on for everyone (§1): `COMIC_LIVE_QUEUE`, `COMIC_STEER` and `COMIC_CONFLICT_GUARD` are
`all`, read once per request into the caps for admins and creators alike. The client still reads only the caps. Nothing
here spends: a note is words, the steer screen is the capped safety classifier a chat message also gets, and every paid
step still waits for its own Approve.

**What the person sees, state by state:**

| State | What happens |
|---|---|
| Idle | Send sends. Nothing waits. |
| Busy, queue on | The box never locks (`StudioComposer` `canSend` reads no lock). Send, Enter or Queue puts the note in Up next; it goes as the next message when the reply lands (D1). |
| Busy, steering on | The first note's pill reads **Add to this** exactly when pressing it adds the note to the step the Director is on (§3): a director turn running, steering on and wired, a text note (no photos) of at most 6,000 characters (`STEER_LIMITS.noteChars`), and the device online. One rule decides both the words and what the press does (`messageQueue.sendNowAction`, read by `QueuedMessages` and `useStudio.sendNow`), so they never drift. Otherwise the pill reads Send now: D2 (the Director stops, then it goes), a plain send on a free turn, a note too long for a step (it goes first, as its own message, when the step ends; nothing stops), or offline (it goes first once back). |
| Conflict | The card asks like any other question: Keep mine / Use the Director’s, one-line diff, Show me (§5). Answers wait while the Director works ("You can answer once the Director finishes this step."). |
| Paid step running | A note never cancels it. A steered note joins the running turn and the drawing it started goes on; a note sent as the next message during an approved plan of work is its own turn, and its Stop leaves the plan running (§13: every plan step runs under the plan's own Stop). |
| Offline | Notes wait with the line "You’re offline. These go when you’re back online." and go by themselves once the browser is back online (`holdReason` `offline`, from `useConnectivity`; the controller's `queueOffline`). A note typed offline waits too; one typed on a free turn with nothing waiting (it would have gone at once online) goes by itself and exactly as typed, never under "(Sent while you were working:)" (`QueuedNote.asTyped`). A message that continues a stopped reply (`resume`, Try again) or opens a Simple start (`start`) is never turned into a note: it goes, and its failure bubble's Try again keeps every option. Send now while offline puts the note first ("You’re offline — it goes first when you’re back online."); it never steers or stops anything, and a Stop or reload hold stays on the other notes (`queue_express` `keepHold`), so once back online only that note goes. |
| Governed and own key | The same. Up next shows no price, money word or colour; a note never spends on its own. |

**Phones (`single`, `single-rail`):** Up next is a compact stack docked above the message box, never a sheet. Folded it
is ONE row, the height the old "Up next · 2" chip was (44 px on touch; its frame is a ring, which takes no room), so the
message list keeps its share of a 360 × 740 phone (the layout smoke's 45 % floor, `@composer`): "Up next · N", one
truncated line (what holds the queue when something does, such as "Stopped. 3 notes are waiting.", otherwise the note
that goes next) and the first note's **Add to this** / Send now pill. A tap on the row (`aria-expanded`; its tooltip
"Show all N") opens the full line with the hold's one tap out and every note with its edit, move and Remove controls;
the pill stays on the row, once. While the on-screen keyboard is up (`html.kb-open`) and the person is typing elsewhere,
the open part folds away, leaving the one row (`[html.kb-open_&:not(:focus-within)]:hidden`; editing a note inside it
keeps it open). The line is the stack's one live region. On a touch pointer the folded row (its first note) and each
open row can be swiped sideways to remove that note (`swipeRemoves`: at least 80 px or a third of the row, whichever is
more, and well more sideways than down, so vertical scrolling stays the browser's; a mouse, or a press that starts on a
control other than the row itself, is never a swipe, and a swipe never also counts as a tap). Remove stays as a button
for keyboards and screen readers. Every removal shows "Removed from Up next" with **Undo** in the app toast, which puts
the note back where it was (`StudioController.restoreQueued`; after a Stop the Undo keeps the Stop hold, so it never
sends what the person held). Targets are 44 px on touch; a swipe's removal and the Undo are felt through `feel()`
(`commit`, `undo`). The phone ask sheet keeps the plain list (`variant="inline"`).

**On the phone's Board (dr-dock):** the Director Dock above the tab bar says the chat's live line word for word while
the Director works (the same `activityLineLabel` the ActivityLine reads), "Waiting for your OK" while an approval
waits (no price, no colour, no Approve on the dock), and "Up next · N" while notes wait; a tap opens the ask sheet
with this Up next under its box ([`director-dock.md`](director-dock.md)).

**Tablets and split views:** Up next sits under the activity line as the full list (`data-up-next`), so the line that
says what the Director is doing stays the first thing in view.

**The way back:** set `admins` (or `off`) on the `api-proxy/wrangler.jsonc` line and redeploy the API Worker
(`docs/infrastructure/ENV_MATRIX.md`). With the queue off, Stop takes Send's place in the composer while the Director
works and Enter does nothing there, so the draft stays in the box until the turn ends; a send from the board, the
timeline or the lettering inspector is refused and says why (`BUSY_REFUSED_COPY`, §4).

**Left as it was, on purpose:**
- The code defaults (`LIVE_FLAG_DEFAULTS`) stay `admins` / `off`, so a local server or a new environment starts dark.
- Send now on a note with photos still means Stop the director, then send (D2); a steer carries text only, and the
  tooltip says the director stops first.
- An Approve or Draw tapped while a Director turn is running starts under that turn's Stop, as any action does; the
  composer's Stop during that turn reaches it.
- The server's Undo label for "Use the Director’s" stays "Use the director's version".

**QA scene:** `?surface=app&scene=live-turn&who=member` (§10): "Add a note while it works", then the note's "Add to
this"; `&step=queued` and `&step=added` open on each state.

**Tests:**
- `tests/config/envMatrix.test.ts`: production's vars are `all`; a creator who is not an admin gets the queue, steering
  and the guard; the way back.
- `components/comicstudio/conversation/StudioComposer.queue.test.tsx` ("every creator keeps talking while it works"):
  the real `useStudio` with a non-admin's production caps; Queue and Stop while the Director works, Enter queues, Add to
  this steers once and starts no second turn.
- `components/comicstudio/messageQueue.test.ts` (`sendNowAction`, an `asTyped` note) and `useStudio.queue.test.tsx`
  (offline: the drain waits, a typed note joins, the notes go once back online; a message typed offline on a free turn
  goes as typed; `resume` / `start` are never queued offline; Send now offline after a Stop or a reload sends only that
  note; Undo of a removal); `studioReducer.queue.test.ts` (`queue_express` `keepHold`).
- `conversation/QueuedMessages.test.tsx`: the phone stack folded to one row (no header, list or second row of controls;
  a ring, no border or vertical padding), a hold's words on the row, opening it, the `html.kb-open` fold, swipe on the
  folded and the open rows with Undo, a press on a control is no swipe, Add to this vs Send now (a note too long for a
  step and offline under a Stop read Send now), the offline line, the tablet placement.
- `conversation/cards/ConflictCard.test.tsx`: the options recipe, the one-line diff (only when it trims), the version
  alone under each answer, the container query, right to left (Arabic versions in `bdi` in the diff and under each
  answer, option order, no left/right classes), busy.
- Layout smoke `@composer` (`tests/e2e/layout.smoke.spec.ts`, "composer fits", queued) on smoke-360x740,
  smoke-360x740-atlas, smoke-320x568 and smoke-852x393, with no new allowlist entry.
- `server/src/routes/comic.steer.test.ts` ("a note that arrives while a paid step runs never cancels it"): a steered
  note during the Director's drawings is screened and read and every page draws; a note turn and its Stop during an
  approved plan of work leave the plan running to done.
- `qa/app/scenes/live-turn.test.tsx`.
