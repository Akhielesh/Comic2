# Coming back is seamless (RES-1)

Owner decision 25: a person who puts the phone down, switches apps or tabs, loses the network for a minute or comes
back the next morning finds the studio as they left it, catches up quietly, and never sees an error for something they
did not do. This page is the contract; `docs/features/live-agent.md` §11 (live work without polling) and §18 (tabs in
step) cover the streams it builds on. Outages (an image model that stays down for minutes or hours: Check now and a
"Wait and retry" that survives a closed page, dr-resume) are §6.

## 1. What the person sees

- **Nothing, most of the time.** A return that finds nothing new shows nothing and costs one small request.
- **"Reconnecting…"** under the conversation, only while the catch-up is still running after 2 s
  (`RECONNECT_GRACE_MS`). It goes away by itself.
- **"Offline — showing what you had"** while the device is offline (and the comic is on screen). The network coming
  back is a return, which reads once and clears the line.
- **"While you were away: pages 3–5 finished and 1 new message"** after a return that found changes: pages that
  finished drawing (consecutive ones as a range), the cover, new messages, or pages that changed. **"Updated on another
  device: page 2 and 1 message"** when the comic has a message this tab did not send (the person typed somewhere else):
  the pages, the cover and the messages that changed. One line, muted ink, `role="status"`, dismissable, gone after
  10 s (`AWAY_LINE_MS`; `live/awayLine.ts`, `ResumeLine` in `conversation/StudioNotices.tsx`). The person's own message
  coming back is never counted, and a change nobody would notice (a setting, a revision bump) says nothing.
- **One calm line** when a catch-up truly fails after its quiet retries: "Couldn't reach the studio just now. Your comic
  is as you left it." with **Try again** (`SYNC_READ`, info tone, never red). A first load with nothing to show keeps the
  ordinary error screen, and so does a comic that turns out to be gone or no longer this person's (404, 403, 401) even
  when the comic as they left it was on screen: that copy is dropped, never left up with a Try again that cannot work.
- **A message that may not have arrived** (its stream dropped while the person was away) waits in its bubble while the
  catch-up looks: when the server has a new message the person typed (as sent, with a note the server added after the
  words such as "[Photos assigned: …]", or hidden by the content rules) the bubble goes and that copy shows, when the
  Director is still on it the bubble stays and the attach stream brings the rest, and only when a read that answered
  finds neither does the bubble say "This didn't reach the Director. Try again." with the words kept. A read that
  failed says nothing about it: the bubble keeps waiting until the banner's Try again or the next return reads.
- **An action whose connection dropped after the studio took it** (a model switch, a redraw, a restore) is neither done
  nor failed: its card says "The connection dropped before the studio answered, so this may have gone through. Your
  comic will show it in a moment." (`LOST_ACTION_COPY`; the model switch says the same in its own words and asks to
  check the model before trying again), never "didn't go through" or "nothing was changed".
- **Try again after a reply that stopped part-way** continues that turn (§5).

## 2. One coordinator (`services/resume.ts`)

Before, every view listened to `visibilitychange`, `focus` and `online` on its own; a waking phone fired them all at
once, the studio read the whole comic, the art renewal re-signed what that read was re-signing, the side panel, the
usage line and My comics each read too, and the first of those usually met a backend still waking (a 503 or a fetch the
OS had not reconnected), each failure its own error.

- **One set of page listeners**: `visibilitychange`, `pagehide`, `pageshow`, `freeze`, `resume`, `blur`, `focus`,
  `online`. A return is the tab visible again, a back/forward-cache restore (`pageshow` with `persisted`), a frozen page
  resumed, the network back, or focus after a blur of at least 10 s (`FOCUS_RETURN_MIN_MS`). Everything a waking
  browser sends within 1.5 s (`RETURN_COLLAPSE_MS`) of the end of an absence is that one return. A hide in between
  starts a new absence: a quick double app switch is two returns, and the first one's catch-up (aborted by the hide)
  no longer holds the quiet window open.
- **Lanes.** `onReturn(fn, { lane })`:
  - `urgent`: the studio's one catch-up read (`useStudio`).
  - `soon`: after every urgent promise settled (at most 35 s, `SOON_MAX_WAIT_MS`): private art renewal
    (`usePrivateUrlRenewal`), which then only renews what the catch-up did not already renew.
  - `later`: 1.2 s after that (`LATER_GAP_MS`): the side panel's activity (`usePanelActivity`), the usage line
    (`useUsageAllowance`), My comics' stages (`useComicStages`), dashboards (`useRefreshWhenStale`) and the
    notification bell.
  With no urgent read under way (no studio open) the lanes run at once, in order. Hiding again cancels any lane not yet
  run. Each handler runs at most once per return.
- **Converted listeners.** Those six used their own `visibilitychange` / `focus` / `online` listeners and now take a
  lane. Their own rules stay: the panel reads on a return only when the network came back or `FOCUS_REFRESH_MS` passed,
  the dashboards only when stale, and the bell's own poll (not the backend) is unchanged.
- **Sleepable.** Nothing in it repeats on a clock (`tests/config/sleepabilityGuard.test.ts`, whose allowlist is empty
  since dr-resume); every timer is local and cleared; no request is made in it.
- **In every page's first load, paid for.** `services/apiClient.ts` and the status bar import it, so the coordinator
  rides in the entry (about 1.3 kB gzip). The release that brought it took the same and more back out of the entry: the
  publish text check (`shared/comic/safety.ts`, loaded on every page) reads a comic's editions through
  `shared/comic/i18nState.ts`, so the translation helpers and the language registry (`i18n.ts`, `languages.ts`) load
  with the studio and the readers instead. The first-load ceiling is unchanged, and `tests/config/platformChunks.test.ts`
  keeps those two out of the entry.

## 3. Quiet, never an error

- **The quiet window** (`isQuiet()`): while the page is hidden, until the urgent lane settled after a return, and for
  10 s after the page was shown again (`QUIET_TAIL_MS`). Hiding ends a return's settling (its catch-up aborts). In it:
  - `services/apiClient.ts` does not report "Couldn't reach the server" (nor while the device is offline);
  - `services/appStatus.ts` reports no failed image or script load;
  - a studio stream that drops (or meets a waking backend) ends as `lost`, with no error line: its message waits for
    the catch-up (§1), and the catch-up reads.
- **Aborts are never errors.** An `AbortError` (a view that unmounted, a page that hid, a Stop) is never an unhandled
  rejection in `appStatus` or `telemetry`, and the studio's catch-up treats one as "read again at the next return".
- **A backend waking up** (status 0, 502, 503, 504, or a network or lost-connection error: `isWakeError`) is tried again
  quietly with `quietRetry`: 1, 2, 4, 8 and 15 s (`WAKE_DELAYS_MS`), then one calm line. Hiding the page ends the
  read and its waits (the first read, every catch-up, Resync and Try again), and leaving the comic ends its catch-ups:
  nothing reads for a page nobody sees or a studio that is gone. A first read the page hid before it answered goes again
  on the return. A stream is sent again on a 502, 503 or 504 (it never reached a running backend); on a status 0 only the
  attach stream and silent saves are, and on a lost connection nothing is (a message or action may have reached the
  server: the catch-up finds out).

## 4. The catch-up

`catchUp` in `components/comicstudio/useStudio.ts`, the studio's only resync:

- **One at a time.** A second caller (a return, a dropped stream, a revision gap, Resync) shares the one under way.
- **Never while hidden or offline** (automatic ones): the return reads.
- **Conditional.** It asks `GET /projects/:id?since=<rev>` with the revision on screen. A comic still at that revision
  answers `{ unchanged: true, rev, caps, live }` (no doc, no signed links, `server/src/routes/comic.ts`); the studio keeps
  its own copy (never over a newer one a stream brought meanwhile), takes the caps and `live`, and attaches if work
  runs. Any other revision, or an older server, gets the whole comic. Resync, Try again and the fatal screen read the
  whole comic, and so does every read while the copy on screen may differ from the server's at its own revision
  (`StudioState.fullRead`): a batch whose field clear JSON dropped (`mayHaveDroppedClears`: a redrawn page's old error),
  an op this build does not know (a newer server), a History restore or switch, or a whole-comic read the page hid
  before it answered. An `unchanged` answer would keep those gaps.
- **Reattach.** `live` decides, as in live-agent.md §11: work running elsewhere arrives by one attach stream.
- **Private art** renews only if links expired or are about to (§2's `soon` lane, `usePrivateUrlRenewal`).
- **The comic as you left it.** The studio keeps the last doc of each comic in memory and in this tab's
  `sessionStorage` (`ds.studio.lastSeen.v1.<account>`; at most 1.5 MB, 24 h, per account, written once per change when
  the page hides; `live/studioSnapshot.ts`), so a remount or a page the browser discarded shows the comic at once while
  the read runs (`load_snapshot`, `refreshing`). It is one of the per-identity records (`services/sessionIdentity.ts`
  `IDENTITY_RECORDS.studioSnapshot`): the app's one sweep drops it on sign-out or another account, whether or not the
  studio was opened in this page. A comic the read finds gone or not this person's is forgotten (`forgetStudio`).
- **The tab you left, on another day.** Without that copy (a new browser tab, the next day) the board opens on the tab the
  comic was last on (`live/lastTab.ts`): one small record per account in `localStorage`
  (`ds.studio.lastTab.v1.<account>`; comic id, tab and when, the latest 50 comics), never anything of the comic. Kept is a
  tab the person chose, or Pages when their pages being drawn brought the board there after that; a tab picked by rule is
  not. Where something waits for the person (`needsYouOf`), and for a tab that is not there any more (History turned
  off), the comic's own state picks the tab as before (`initialTabFor`). It holds nothing back: pages being drawn still
  bring the board to Pages. A gone comic is forgotten; closed or full storage only means the rule.

## 5. Try again continues the turn (`server/src/comic/resumeTurn.ts`)

- **The record.** The comic keeps one private `lastTurn` (shared/comic/doc.ts, op `last_turn`, server-only): `running`
  from the person's message, cleared when the reply lands or on Stop, `failed` when a model failure, a crash or a studio
  restart cut the turn short, with what it had already done (`done`: the steps that went through, the drawings it
  queued as "page 2 drawn / drawing / queued", an approval it opened; at most 8 lines) and `drew` once it queued any
  drawing. Never in a public doc (`PRIVATE_DOC_KEYS`), never in History (`excluded`).
- **The chip.** A failed reply's Try again is `{ label: 'Try again', say: <the same words>, resume: true }`; the client
  sends the message with `resume: true`, and if that message itself fails, its bubble's Try again sends `resume: true`
  again (`PendingUserMessage.resume`). A restart mid-turn leaves one line ("I stopped part-way through that when the
  studio restarted. Try again picks up where I left off.") with the same chip (`interruptedTurnOps`, session recovery).
- **The route** honours `resume` only when the comic's last turn failed on the same words (`resumableTurn`); then it
  goes straight to the Director, never a free answer, a draft offer or a fast edit in its place.
- **The Director** reads the person's words as the failed turn did (its conversation before that message, so "yes"
  answers the same offer), never starts another take once that turn drew (`redraw` becomes `explicit`), and finds two
  RESUME lines in the DOC SUMMARY's tail, outside KID-1's VOICE block:
  - the rule: "Start your reply with one short sentence saying what is already done, then do only what is left. Never
    queue, quote or redraw a page, sheet or cover that is drawn, drawing or queued; never ask again what was answered; an
    open approval stays the one approval." (under the summary's 400-character line clip, so it is never cut);
  - what is done: "RESUME, already done and kept: …".
- **A client disconnect is not a Stop** (unchanged; `comic.routes.test.ts`): the turn finishes, commits and persists,
  and the person's return reads it.

## 6. Outages: Check now, and a wait that survives a closed page (dr-resume)

An image model that stays down (a provider outage, a breaker that opened) never makes the studio poll. Before, an open
tab re-read the model status every 60 s for up to 30 minutes, and "Wait and retry" lived in that page's memory only, so
a closed tab ran nothing later. Now:

- **The status** (`reliability/useModelStatus.ts`) is read once when trouble is first shown, again once per return while a
  watched model is unsteady or paused (the coordinator's `later` lane, after the studio's own catch-up; no listener of its
  own), and on **Check now**. Never on a clock. A model that is fine is never asked about again on a return.
- **Check now** sits on the outage card's status line and in the banner, and both run the one helper
  (`useModelStatus.ts checkNow`). It reads the status at once. With the card's wait armed, when the fresh status is no
  longer unsteady or paused, it also reads the comic once (`studio.refresh()`): that read is the request that lets the
  server start the wait. So the banner's Check now starts it too (the banner then hides), even with the card scrolled away.
- **Wait and retry** (`outage_wait`, free) asks the server to keep the wait on the outage card itself
  (`Card model_outage.wait`, `shared/comic/doc.ts` `OutageWait`): `waiting` with the moment asked (`runAt`) and the price
  bound then (`quotedUsd`: the blocked action's own quote, else the price now, `jobs.ts quoteSpendNow`). Every tab, device
  and reload read the same state, and a waiting card stays live in the chat (`settle.ts`) with **Don't retry**
  (`outage_wait` with `stop`), without counting as "needs you" (`attention.ts`: it waits on the model, not the person).
  A restricted account cannot arm one.
- **The next natural request starts it** (`server/src/comic/outageWait.ts` `tryOutageWaits`): opening the comic
  (`GET /projects/:id`, the catch-up `since` read included: a started wait is a newer revision, so the answer is the whole
  comic with its run in `live`, and the tab attaches), a message, a paid or approving action, or arming the wait itself.
  A quick free edit never tries one (its stream would be held open by a run). Arming and answering an approval
  (`approve_gate`, `approve_work_plan`) try it **after** their own action has started, everything else before. Per waiting
  card, oldest first: past a day (`OUTAGE_WAIT_MAX_MS`) it expires; a comic that now draws that work on another model
  refuses it; **while the person has an approval to answer** (an open gate, a plan of work waiting for its Approve; not the
  Book card, which stays up until the comic is drawn and only waits beside a question) it keeps
  waiting with no health read, because a retry that re-gates would take the one gate slot and close theirs ("a newer
  approval replaced it", and their Approve would fail); otherwise **one health read** per model. `ok` or `unknown` (nothing says it is still in trouble; the preflight lets both through too) claims it
  on the card (`started`) and runs the blocked action through `startAction` as the person's own confirmed tap, with the
  bound quote and `runAt`: the stale-quote re-gate (an Approve card when the price went up), the budget, the big-spend
  Approve, the balance check (credit-safety.md §2) and the money-safe preflight all apply, and its messages never pass a
  card asked since. `degraded` (a half-open probe that usually fails) and `down` leave it waiting. One try at a time per
  comic; a request that asks for the same work itself (or approves it) stops the wait instead (never twice). The account
  must be able to spend (not restricted, not in a safety cooldown, checked on open and right after arming too).
- **On open**, the run is the session's like any other: an earlier "Stop drawing" pressed with nothing running left the
  session's Stop signal tripped until the next stream request reset it, so the open resets it first (as a stream request
  does) and the run is not stopped before it draws; while a stream request is open the wait is left for a later one. The
  open then stays in the session's Stop scope until its run settles, as a stream request does: a note sent while it draws
  runs as a message turn under its own Stop and, once that turn ends, Stop ("Stop drawing") and stopping the whole
  account still reach the run. The
  run's usage notices (30/70/90% of an allowance) land on the open's request, which has answered by then: once the run
  settles they close it as one message carrying the wait's `runAt`, exactly as they close a stream request.
- **What the card says**, by the wait: waiting ("Waiting for {Model}. {What} will start once, by itself (by themselves
  for several), the next time you open or use this comic after it's back. You can close this page." and "waits up to a
  day"), started ("{Model} answered again, so {what} started once at 14:02."), refused ("{What} didn't start by itself." with one short reason:
  it waits for your OK in the chat, the comic draws with another model now, everything was already drawn), expired
  ("Stopped waiting after a day…"). While a wait is armed, nothing that would re-send the same work is offered (Try again
  now, the other route). The Director's history line names the wait, so it never offers it again or claims a start, and
  its paused reply offers it without a time ("free to wait"): the breaker's "about 2 min" would read as a start time, and
  nothing starts on a clock.
- **No page polls the backend any more.** With the outage loop gone, the last timers to `/api` went too: telemetry flushes
  only what a capture queued (no interval), the admin and ventures consoles read on open, after actions, on Refresh and on a
  return, and the last one-shot follow-ups (the studio's resync, the OAuth popup grace, the export size refresh) depend on
  the one fact that schedules them. `tests/config/sleepabilityGuard.test.ts` has an empty allowlist: any new timer chain
  to `/api` fails.

## 7. Tests

- `services/resume.test.ts`: one return per burst, lanes and their order, hiding cancels, the quiet window (and a quick
  double app switch that still catches up and lets it end), `quietRetry`, `isWakeError`, `shareRead`.
- `services/apiClient.reachable.test.ts`, `components/comicstudio/studioApi.test.ts` (the conditional read, the stream
  watchdog resting while the page is away).
- `components/comicstudio/live/comingBack.repro.test.tsx`: the reproduction (§7), the snapshot, the offline and
  reconnecting lines, two tabs, Try again sending `resume`.
- `components/comicstudio/live/comingBack.units.test.ts`: the away line (own message rewritten by the server), the
  snapshot store (one write per hide, the identity sweep, forgetting a gone comic), tab sync, the reducer (a failed
  read leaves the bubble waiting; a rewritten or hidden echo is arrival).
- `components/comicstudio/live/lastTab.test.tsx`: the last tab per account and comic, across a restart, with something
  waiting, with History off, after a switch of comic, and with storage that fails.
- `useStudio.sleep.test.tsx`: a waking backend tried again quietly; a backend that stays down tried a bounded number of
  times, then one calm line, never a loop; a dropped clear and an unknown op read the whole comic; a first read the
  page hid goes again on the return; leaving the comic ends its catch-up.
- `useStudio.test.tsx` and `models/ModelChangeConfirm.test.tsx`: a lost action's calm words, never "Nothing was
  changed"; Try again on a failed resume message still sends `resume`.
- `server/src/comic/resumeTurn.test.ts`: the helpers and the director golden (running, failed with what was done,
  RESUME after DOC SUMMARY and outside VOICE, nothing done twice, Stop and crash).
- `server/src/routes/comic.routes.test.ts`: the conditional read, `resume` parsing, Try again past free answers, and the
  disconnect test (the turn is `running` and `live` while the person is away, cleared after).
- dr-resume: `server/src/comic/outageWait.test.ts` (arming binds the price and changes nothing else; refusals; nothing
  starts without a try; down and half-open keep waiting; back starts it once, its messages carrying `runAt`; two tries at
  once start it once; unknown starts; a price that went up waits for Approve; expiry and a moved model; a restricted
  account; an open approval keeps it waiting; the same work asked now stops it), `server/src/routes/comic.routes.test.ts`
  § a waiting "Wait and retry" (nothing tries it between requests; opening the comic starts it once and answers with
  `live`; the `since` read; a restricted or cooling-down account; expiry; arming with the model back starts it, arming in
  a cooldown only waits; a message tries it, a free patch and a restricted message do not; an open Approve is never
  replaced and its Approve runs before the wait is tried; an earlier Stop does not stop a run started on open; Stop and stopping the account still reach it after a message turn
  came and went; the open's usage notices close it as one message), `reliability/useModelStatus.test.tsx` (no timer in a day of fake time, a
  re-read per return only in trouble, Check now), `reliability/OutageCard.test.tsx`, `ModelStatusBanner.test.tsx` (its
  Check now starts an armed wait),
  `conversation/ConversationPane.live.test.tsx` (the waiting card stays live from the doc), the shared settle and
  normalize tests, `services/telemetry.test.ts` and the sleepability guard.

## 8. The reproduction

In a real browser: the QA scene `coming-back` (`/qa/comic-qa.html?surface=app&scene=coming-back`,
`qa/app/scenes/coming-back.tsx`) runs the real studio over a fake server with three buttons (Send the sample message,
Put the phone down, Pick it up again) and a line listing what the studio asked for; `tests/e2e/studio.return.spec.ts`
drives it on the device projects (phone, tablet, desktop) and reads the record (`window.__qaComingBack`), and
`qa/app/scenes/coming-back.test.tsx` runs the same steps in jsdom.

`comingBack.repro.test.tsx` runs the real `useStudio` over a scripted transport: a message is sent, the page hides
mid-reply, the stream drops, the backend wakes with a 503, and the page comes back. Before this change (base
69e7be24): a read while hidden, two attaches and two error lines ("Connection lost — …", "Couldn't resync the comic. The
studio server is starting up…"), no reply and page 2 still "rendering". After: no read while hidden, one return (the
reads after it are the quiet retries of one catch-up), one attach, no error, the reply landed, page 2 ready, and "While
you were away: page 2 finished".
