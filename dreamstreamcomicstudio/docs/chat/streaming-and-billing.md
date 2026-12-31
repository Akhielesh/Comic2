# Chat streaming, Stop and billing

How a Chat Studio reply streams, what happens when the person stops it or the connection drops, and
what is billed. Bugs this closes: code-chat-stop-keeps-spending, code-chat-silent-rerun,
code-chat-followups-rebought.

## What the person sees

- **Stop, deleting a chat or signing out** ends the server's work. Only what was used
  is billed; the rest of the turn's hold is released. Signing out where an answer was only joined (another device asked
  for it) leaves it running for that device; **Stop** ends it from either.
- **A dropped connection, a reload or a closed tab** does not end it. The answer is kept for a while and comes back by
  itself where it stopped; see "Coming back to an answer". Nothing is asked, or paid for, a second time.
- **An answer that cannot be reached** shows "Connection lost" with what arrived so far and the steps that work:
  **Get the answer** while the server may still have it, **Continue** from the part that is there, and **Retry**. The
  reply is never paid for again behind the person's back, and a Retry ends any run of the same turn the server is still
  serving before it starts.
- **The server was asleep**: "Starting the server. Your message is sent as soon as it is up", and it is.
- **Offline**: the message stays, with "Send when I am back online". It goes once, and only after that tap. Several in one
  chat go one after the other, each after the answer to the one before.
- **"Try a faster model"** looks first and swaps then: the button says so meanwhile, a second tap does nothing, and an
  answer that lands during the look is kept.
- **A reply that came back empty** shows "No answer came back" with **Retry**. On a medium or high
  thinking turn the Retry runs once with light thinking, and the card says so.
- **A regenerate stopped or cut after some words** is a version of its own: the note says how it ended, and the arrows
  lead back to the earlier answer.
- **A regenerate cut before a word** shows the earlier answer again, with a short note under it
  ("…Your earlier answer is still here."). It is still the answer, with its versions, chips and its
  own Retry, and it is sent back as history.
- **An answer that fully arrived** is kept even when the connection drops in the moment before the
  stream closes.
- **Follow-up suggestions** ("You might ask") are paid for once per answer and kept with it.

## Coming back to an answer

A page sends a random `runId` with every streamed turn (`ChatRequest.runId`, version 2 only, also on
`/api/recipes/run`). The server then keeps the run in memory under that id and the signed-in person
(`server/src/ai/turnLog.ts`), and a closed connection no longer ends it.

| Route | What it does |
|---|---|
| `POST /api/chat/turns/:runId/resume` | The turn from its start in short form (`resumed`, then the words so far, the cards, the last status), then everything still to come. Free, starts nothing. 404 `TURN_NOT_KEPT` when it is gone or not this person's. |
| `POST /api/chat/turns/:runId/stop` | Ends the run. Stop, deleting the chat, signing out and sending the turn again end it too. |

- **Limits.** A run nobody is connected to ends after 10 minutes. A finished answer waits 15 minutes, at most 6 for one
  person and 24 MB for everyone. A restart of the server forgets them. It first gives running turns 17 s to finish and
  then stops them (`drainTurns`), so each is settled or released all the same.
- **The client** (`services/turnStream.ts` `followTurn`): after `meta`, a drop is followed by joining the same run once
  the network or the page is back (`services/resume.ts` `onReturn`: events, never a clock). Before `meta`, it first asks
  whether the server has the run, and only then sends the turn again.
- **After a reload** (`AIChatPlatform.tsx` `catchUp`): the question carries `pendingAnswer` (turn id, run id, start), and
  the words so far are saved on this device every few seconds. The page joins the run it finds there. When the server no
  longer has it, the part that arrived stays as an answer with **Continue**, or the question says it has no answer yet.
  Only its 404 means that: an overloaded or failing server is asked again, and then **Get the answer** stays on offer.
  What follows an answer (the summary of older messages, the chips, what to remember) is bought by the tab that asked,
  also after its reload (`services/askedRuns.ts`), and never by a page that only joined.
- **Another account signs in, or the person signs out.** The answer ends. Signing out waits up to 1.5 s for the server to
  hear that (`services/chatStreams.ts` `stopsHeard`), because the server ends a run only for a session that is still valid.
  The part that came is saved in its owner's chat. When the session was ended elsewhere (another tab or device), nobody is
  left to say so: the run ends by itself, at the latest after the 10 minutes above.
- **Outside a chat** (a recipe's run, the board's quick question) `components/chat/useOneAnswer.ts` does the same for one
  answer. Leaving the page ends that run: nobody would see its answer.
- **An expired sign-in** answers 401 `AUTH_TOKEN_EXPIRED`. `services/apiClient.ts` renews it and sends the request once
  more, for the same account only.

## The server: when a turn ends early

Without a `runId`, a closed connection ends the turn. `routes/chat.ts` `stopOnClose(res)` gives every turn an `AbortController` that aborts when the
response's connection closes before the response ended (`res.on('close')` with
`!res.writableEnded`). Each handler makes it first, before any await, so a Stop, delete or reload
while the turn is still being prepared and reserved is seen too. `'close'` fires once and is never
replayed, so `stopOnClose` also aborts at once when the response is already gone (`res.destroyed`
or its socket destroyed). (`req.destroyed` is no sign: it is true as soon as the request body was
read.) A turn stopped before the engine started runs nothing and its hold is released. It is used by:

| Route | What stops |
|---|---|
| `POST /api/chat/stream` (`streamChatTurn`) | the chat engine: provider requests, tool rounds, tool calls |
| `POST /api/chat/swarm` | the planner, every agent and the synthesis (`runSwarm`) |
| `POST /api/chat` (the buffered fallback) | the chat engine |
| `POST /api/recipes/run` | the recipe (`runRecipe`: chat, swarm or deep research) |

The signal (`ai/abort.ts`) reaches:

- **Every provider request** (`GenerateTextRequest.signal`, wired in the OpenRouter, Anthropic,
  NVIDIA and OpenAI-compatible providers). A stopped turn sends no new request: each request checks
  the stop before it goes out (`throwIfStopped`), never the "took too long" timeout copy.
  - A **stream** is cancelled (the vendor stops generating). It returns what had already streamed
    (answer text, thinking or a partial tool call), so the engine meters that partial call; a reply
    stopped while it was still thinking is billed for the thinking the vendor billed. One cut before
    its first token throws `TurnStoppedError` with `cutInFlight`, and the engine meters its prompt
    side (`ai/chat.ts` `meterCutCall`: the vendor had the prompt).
  - A **buffered** request already sent is left to finish: cancelling it saves nothing (the vendor
    completes and bills it either way) and would lose its usage. It returns, is metered at its real
    usage, and the turn ends right after (`throwIfStopped` after every call).
- **The engine loop** (`ai/chat.ts`): `throwIfStopped` before every model call, after every call
  (after metering), after the memory and connector lookups, and before every tool round. No model
  call, retry, tool round or closing answer starts once the turn stopped.
- **Tool calls**: every tool already receives the signal (most pass it to `fetch`; the meta-tools
  pass it into their own runChat). A tool that ignores it finishes its one call (a BYOK image call
  already sent is paid at the vendor either way); nothing starts after it.
- **Swarm, delegation and deep research** check between phases (after the plan, after the agents,
  before the synthesis).

### Billing a stopped turn

`runChat` (and `runSwarm`, `runDelegation`, `runDeepResearch`) throw with what they had spent
attached (`ai/usage.ts` `withSpentUsage`). The route sends a stopped turn to
`settleSpentOrRelease` with `stopped: true` in the metadata: a turn that spent settles exactly
that (recorded as stopped, never also `failed`), one that spent nothing releases its hold with the
route's stop reason (`chat_stopped`, `swarm_stopped`, `recipe_stopped`). A turn that finished just
as the connection closed settles at its real usage. In every stopped case nothing more is written to
the socket (no `final`, no `error`), the server's auto-memory write-back does not run, and the stop
is logged at info (`chat_turn_stopped`), not as an error. `/api/recipes/run` writes its events with
the same `openEventStream` as chat.

### A Retry ends the run it replaces

A phone that loses signal may send nothing, so the server (and the edge in front of it) may not see
the connection close until a write fails or the connection times out. The client therefore sends
its id for the assistant turn (`ChatRequest.turnId`; the same id on a Retry, a regenerate and the
client's own recovery re-run). `stopOnClose(res, req)` keeps each person's running turns by user id
and turn id: a request for a turn this process is still serving for the same person aborts that
earlier run first, which stops and settles what it had spent, exactly as a Stop does. Another
person's request with the same id stops nothing, and a run that ended is forgotten.

## When a model does not answer: the next one, before any words

`ai/chatChain.ts` `runModelChain` asks the models of a turn one after the other, never two at once.

- **The order** is what the turn was planned and priced with: the chosen model, its free alternatives, then the
  paid net. A free turn's chain is free throughout, a connected-account turn's has no free model, and
  `onlyThisModel` leaves one. Nothing outside the reservation is ever added.
- **The wait for the first words** (while another model is left): 8 s for a small question on Auto, 15 s for a
  larger one, 20 s for a model the person picked, 45 s for a thinking model, and 5 s more when the web is searched
  first. `CHAT_FIRST_TOKEN_MS` replaces all of them. The last model keeps the provider's own timeout.
- **What moves on**: too slow to start, too busy, its service down, not available, an empty answer, or an unknown
  failure. **What never does**: a refused key, a key's or the platform's spending limit, a refusal to answer, a
  Stop, and anything after the first words are on screen.
- **Money.** Each attempt is metered on its own. An attempt that was cut is metered by what it had been sent and had
  written; a cut free attempt is $0. A second paid attempt starts only while the turn's budget still covers it.
- **After the first words**, a model that breaks off leaves its words on screen with `finishReason: 'cut'`.
- **Tools that worked are kept.** When no model can write up what the tools found, the turn ends with `partial: true`:
  with the cards and an empty text, or, when there is no card, with a plain list of what was found, its sources and what
  is still open (`ai/turnFindings.ts`). It is billed for what it used. The lookups are not run again.
- **An empty answer is asked for once more**, of the next model, or of the same one without thinking and without tools
  when there is no other or the person wants only this one. Two empty answers are an honest `EMPTY_ANSWER`.
- **A chat longer than the model can read** goes whole to one of the turn's models that reads more, or loses its least
  important parts for that call (old tool results first, never the question): `ai/contextFit.ts`. A refusal for length is
  answered once more the same way. What still does not fit is `CONTEXT_TOO_LONG`.
- **Tools have a deadline** (`ai/tools/toolDeadline.ts`): 12 s for a lookup, 20 s for a build or a lookup with a backup
  source, 30 s for a tool on someone's own server, 90 s for a Python script. The model is told there is no result. Tools
  that run models or render keep their own limits.
- **A tool that throws** is told to the model and shown on its step in one line, without keys, the query of an address
  or a path on the server (`ai/turnFindings.ts` `toolErrorLine`).
- **A run of several models that breaks** (the agents, the helpers, deep research) is a failed step like any other
  (`ai/agents/failedRun.ts`). The model may not start it again by itself. What the agents and helpers found reaches the
  model that puts it together marked as data, as the result of any tool does.
- **A script's 90 s has parts** (`services/pyodideRunner.ts`): up to 60 s in line, 45 s for its packages, and its own
  time, which starts when the script does: 30 s when nobody waits behind it, 15 s when someone does, and never more than
  what is left of the 90 s. One whose turn was stopped is skipped if it is still in line. A script that is stopped still
  hands over what it printed and saved.

## How a turn with tools ends

The loop in `ai/chat.ts` is the same for models with function calls and for those that write their calls as text. A turn
always ends in an answer made of what was found.

- **A call that did not work is a failed step** (`ok: false`), with the real reason in one line. That goes for a tool that
  throws and for one that says so itself (`failed`, `failure`, or an error notice with nothing to show). What the tool wrote
  stays marked as data; the person reads a plain line.
- **Arguments that arrive broken** are put right when nothing is lost (`ai/tools/repairToolArgs.ts`: a code fence, real
  line breaks, a comma too many). Arguments that were cut are never run on what is left: the model reads where they
  stopped and how much room it has.
- **The same call is not run twice** (`ai/toolLoopGuard.ts`): one that failed for good is refused, a lookup that worked is
  not paid for again, a tool that fails the same way twice gets a note with what to do instead, and one that failed in three
  rounds is off for the turn. Two rounds with nothing new end the lookups.
- **The rounds are counted out loud.** There are nine. The model is told when two and when one are left. After the last it
  may still name what is missing: that is not run, it is listed.
- **The time is limited** (`ai/turnClock.ts`). After 150 s no further round starts and the model writes the answer. After
  240 s a call that has not begun to write is given up; one that is writing is never cut. Agent runs, videos, pictures
  and trip plans keep their own limits and do not count. `CHAT_TURN_SOFT_MS` and `CHAT_TURN_HARD_MS` change both.
- **What the receipt says**: `finishReason: 'steps'` with `stoppedBy` (`steps`, `time` or `usage`) and `openTasks`, the
  lookups that were still wanted.
- **Continue does not start over.** `final.gathered` holds the finished lookups of an answer that is not complete, cut
  short. The page sends them back as `ChatRequest.gathered`; the server checks and shortens them again and gives them to the
  model as data in front of the question. Results from connected accounts and from someone's own tool server are never
  in it.
- **An answer that wrongly says the app can't do something** is asked for once more with the right tool
  (`ai/capability/secondLook.ts`, `CHAT_SECOND_LOOK`). A refusal is left alone: the check looks at what was asked, counts
  only an ability the answer names as missing, and the model may keep its answer. When the second call brings nothing,
  is cut or fails, the finished first answer comes back.
- **Money.** Every call above is metered. A second try, a longer model and the extra call after the last round start only
  while the hold of the turn covers them. A recipe with tools has the same hold and the same limit.
- **The platform's key at its limit.** A turn that has spent nothing is planned again from the start on free models, with
  its free tools. One that has spent something goes on from where it is, on a free model.

## Version 2 of the stream

A client that sends `X-Chat-Stream: 2` is told what the turn is doing. Without the header the stream is version 1,
unchanged: open tabs and the iPhone app keep working (`routes/chat.streamV2.test.ts` pins its bytes). The shapes are in
`shared/chatStream.ts`.

| Event | When |
|---|---|
| `status` `preparing` | The request was readable; the stream is open. `coldStart` when the server had just started. |
| `meta` | The turn is reserved (as in version 1). Nothing before it counts as started. |
| `status` `asking` / `thinking` / `writing` | Which model has the question. `expectedMs` only when real turns measured it. |
| `status` `tools` | The tools running now. |
| `status` `switching` | The model asked next, `from` which one, and the reason. |
| `attempt` | How one model's attempt ended, and how long it took. |
| `artifact` | A card, as soon as its tool is done. `final.artifacts` is the full list; `final.artifactKeys` says which announced card each one is. |
| `delta`, `reasoning`, `reset`, `agent_step` | As in version 1. |
| `answer_done` | The words are all there. Billing is written after this, so the person can go on typing. |
| `final` | The whole answer with its billing, plus `attempts`, `finishReason`, `stoppedBy`, `openTasks`, `gathered`, `partial` and `timings`. |
| `error` | Code, plain message, model, whether another try can help, and what would (`action`). |
| `refused` | A refusal found after the stream opened, with the status and body the JSON answer has. Nothing ran. |

- A live board is made, and said to be saved, only for a page that sends `clientContext.savesBoards: true`, in either
  version: saving is the page's job (`artifacts/LiveBoardCard.tsx`), and a tab from an earlier version cannot do it.
- A request that cannot be read is still a plain JSON 400: the stream opens only after the messages were checked.
- Leaving at `answer_done` still settles the turn. If the billing write itself fails, `final` is still sent and the
  failure is logged: the person has their answer.
- An empty answer is an `error` with the code `EMPTY_ANSWER`, not a blank reply.
- `/api/chat/swarm` and `/api/recipes/run` speak version 2 as well, plus `trace` for the agents at work. On a service the
  agent team cannot use, one model answers and the reply says so.
- `resumed` opens a joined run (`{ running }`): empty what was shown of the turn, it is told again from its start.

## Getting ready to answer

`prepareChat` starts the lookups a turn may need together (`startTurnLookups`): connections, saved tool servers, saved
agents, product documents, the model list and prices. Memory and connected accounts are looked up side by side for at
most 800 ms (2.5 s when the message is about the person), and not at all for a greeting.

- **Kept for a while:** the active price list (five minutes, cleared when prices are synced) and each tool server's
  list of tools. A tool server gets 800 ms; one that failed is left alone for one minute, doubling to ten. The person is
  told when their own server was left out.
- **Never kept:** the usage reservation, connections, saved tool servers and product access. They decide what a turn may
  read or spend, so each turn reads them fresh.
- **Documentation servers** (third parties) are contacted only when the last messages are about code, a library or a
  repository.

## Which models are answering

`ai/textModelHealth.ts` remembers how real turns ended, per model, for half an hour. No model is ever asked just to find
out. A refused key and a spending limit say nothing about a model and are not counted. Nor is a rate limit or a missing
model on someone's own key, or a missing model on a message whose connected content limits where it may go.

- The rules are in `shared/modelHealth.ts`. One answer is enough to say a model works. Two misses in a row, or three of
  the last five, are trouble; "no longer offered" is trouble at once. One miss alone is told as one miss. First words
  that usually take 8 s or more are slow. What the picker and the chat say of each is in `docs/features/chat-composer.md`.
- `MODEL_OVERLOADED` is a service saying it is too busy (503, 529). `MODEL_DOWN` is a service that failed or could not be
  reached (another 5xx, no connection). Both move on to the next model and both count.
- The platform's own key counts as the platform's, however it reached the call (`ai/gateway.ts`
  `resolveProviderContext`): its rate limits are news about the service, and its spending limit pauses the shared key.
- When OpenRouter goes past a model of the list and another one answers, that model is remembered as not available. It is
  not an attempt, so nothing about it is shown.
- Auto leaves a model in trouble alone for eight minutes, then tries it again. When every candidate is in trouble the
  first is used anyway.
- After a restart the memory is filled once, in the background, from the day's `chat_turn` and `chat_failed` telemetry:
  the model that answered and its wait, the one that failed last, and those asked in vain before (`missed`).
  That comes from browsers, so it is marked `seeded` and never keeps Auto away from a model.
- `GET /api/chat/models/health` (signed in) returns it from memory. It holds nothing about any person.

## The client: only a turn the server never took is re-run

The stream's first event, `meta`, is the server saying it took the turn: it has reserved it and is
running it. `services/chatApi.ts`:

| What happened | What the client does |
|---|---|
| No `meta` (the stream never opened, a proxy withheld it, it ended empty) and a transport error, a 45 s silent stall, a timeout or an empty stream | Re-runs once more on the buffered `POST /api/chat` (up to 3 attempts; a medium/high-thinking turn retries light). The server never started a turn. |
| `meta`, then the connection drops or goes silent, no answer on screen | Joins the same run again. Out of reach or no longer kept: `ChatInterruptedError('connection-lost')`, a "Connection lost" notice with Get the answer (`canPickUp`) and Retry. Never re-run, including after `agent_step` tool activity. |
| `meta`, a partial answer or cards, then a drop that joining does not mend | The part that arrived stays, with the note "The connection dropped, so the rest of this reply didn't arrive.", Continue and the answer's own Retry. Logged as `chat_turn_interrupted` (`partial: true`), not `chat_failed`. |
| `meta`, the whole `final`, then the drop before the stream closed | The `final` is the answer (with its citations, images and cards), handled as if the stream had ended cleanly. Also for the swarm. |
| `meta`, then a `final` with no words but something its tools made (a generated image, a chart, a card) | That is the answer (`hasAnswerToShow`): it is shown, never a notice whose Retry would buy the image again. The live tool trace and the swarm plan alone do not count. |
| `meta`, then a `final` with nothing to show | `ChatInterruptedError('no-answer')`: "No answer came back" + Retry (light on a medium/high-thinking turn). |
| `meta`, then a server `error` event | Shown as the error turn with Try again. |
| Swarm: a `final` with nothing to show, or a drop after `meta` | The same notices. An empty swarm answer no longer buys a second, buffered turn. A synthesis with no words but cards its agents made is an answer. |
| Stop | The partial turn stays (as before). |

The idle watchdog throws its own `StreamIdleError`, whose words are not a transport error's:
whether it may be retried is decided by `meta`, never by message text.

The interruption is saved with the chat in its own field, `ChatTurn.interrupted`
(`{ kind: 'connection-lost' | 'no-answer', lightRetry? }`, `services/chatStorage.ts`), which older
app versions ignore (a second tab or a cached install opening the same chat never breaks on it).
`AIChatPlatform.tsx` `toInterruptedTurn`:

- **A first answer that never came**: the turn is the card, and is also stored `error: true`, so it
  is never sent back as history and an older version shows it as a failed turn with Try again. This
  version renders `InterruptedNoticeCard` (`components/chat/ChatMessageView.tsx`): `role="status"`,
  a title, one line and an ink Retry (no colour beside a control that spends; 44 px under a coarse
  pointer), with no red avatar or border. Retry first moves focus to the turn itself (a
  `tabIndex={-1}` container with the focus ring), then runs `handleRegenerate`, so a keyboard or
  screen-reader user stays where the new reply arrives when the card gives way to it.
- **A regenerate**: the version that was shown comes back (`applyVariant`), still the answer and still
  history, with the card under it as a note (`INTERRUPTED_KEPT_COPY`) and no button of its own: the
  answer's Retry is right below it. Flipping versions or a new regenerate clears the note.

A light Retry sends `reasoningLevel: 'none'` for that one run and leaves the chat's own level alone.
The copy says what the person saw and never claims the server stopped (it may not have heard).
Telemetry: `chat_turn_interrupted` (kind, model, source, latency).

The connected-data notices (`ChatTurnNotice`, `'standard-model' | 'budget'`) are separate; their card
shows a kind it does not know with its copy and no actions.

## Follow-up suggestions: bought once per answer

`/api/chat/followups` is a metered helper call. `components/chat/followUps.ts`:

- `runGeneration` asks once, right after a fresh answer is finalized (not after a stop, an error, a
  notice or an empty answer), on the source the turn ran on, and only for the chat's latest answer
  (the one chips show under): regenerating an older answer buys none.
- The chips are stored on that answer version (`ChatTurnVariant.followUps`) and on the turn while
  that version is shown (`ChatTurn.followUps`, projected by `applyVariant`), saved and synced with
  the chat. A regenerated answer buys its own; flipping versions shows each version's chips; a
  regenerate that is stopped shows none, even when the earlier version's chips land while it streams
  (`withFollowUps` puts them on the turn only while its words are that version's).
- `FollowUpChips` only renders what is stored. It never fetches: opening, switching back to or
  reloading a chat costs nothing. Answers saved before this change have no stored chips and show
  none.

## Tests

- `server/src/routes/chat.disconnect.test.ts`: a real HTTP server and the real engine; closing the
  socket mid-tool, mid-answer, during a long buffered call, on the buffered route and on the swarm
  stops further provider calls and tools and settles what was spent (never $0 for a call the vendor
  billed, never more than the hold), recorded as stopped and not failed; closing it while the turn is
  still being reserved runs nothing and releases the hold as `chat_stopped`; a Retry of the same
  turn ends the earlier run (only that person's, only that turn); an unstopped turn still answers in
  full.
- `server/src/ai/chat.stop.test.ts`, `server/src/ai/providers/openrouter.stop.test.ts`: the engine
  and the provider follow the stop; a buffered call already out finishes with its usage, nothing new
  is sent, and a stream cut before its first token is billed for its prompt.
- `services/chatApi.stream.test.ts`: `meta` received versus not, tool activity, the idle watchdog,
  empty answers, image- and card-only answers, a `final` that arrived before the drop, server errors,
  the swarm.
- `components/chat/ChatMessageView.interrupted.test.tsx`, `AIChatPlatform.interrupted.test.tsx`:
  the notice and its Retry (same turn id, focus kept on the turn), the regenerate that brings the
  earlier answer back, a notice kind from a newer version.
- `components/chat/FollowUpChips.test.tsx` (A → B → A, no fetch), `AIChatPlatform.followUps.test.tsx`
  (one fetch per fresh answer, none after a reload, a stop, a failure or an older answer's
  regenerate; chips that land during a regenerate stay on their own version).

- `server/src/ai/chatChain.test.ts`, `server/src/ai/chat.partial.test.ts`,
  `server/src/ai/providers/openrouter.stream.failures.test.ts`, `server/src/ai/providers/nvidia.stream.test.ts`: which
  failures move on, what is metered, words and cards that are kept, and providers without native tools.
- `server/src/routes/chat.streamV2.test.ts`: both versions of the stream over real HTTP.
- `server/src/ai/textModelHealth.test.ts`, `server/src/ai/tools/toolDeadline.test.ts`,
  `server/src/ai/tools/mcpClient.test.ts`: health, tool deadlines and slow tool servers.

- `server/src/ai/turnLog.test.ts`, `services/turnStream.test.ts`, `components/chat/AIChatPlatform.resume.test.tsx`: who
  finds a kept run, its limits, joining after a drop and after a reload, and that nothing is asked twice.
- `components/chat/answerRun.test.ts`, `components/chat/TurnNotice.ways.test.tsx`: what stays of an answer that ended
  early, and the steps each card offers.
- `services/apiClient.renewSignIn.test.ts`: a sign-in that ran out, one renewal, never another account.

## Left out

- Ending the earlier run from a Retry served by another server process. The running turns are kept
  in each process's memory, so with several instances behind the edge a Retry that lands on another
  one does not end the first run (which then finishes and is billed as before). The Retry is always
  the person's own choice, never automatic.
- Handing a Retry the earlier run's answer instead of ending it: the earlier run is stopped and
  billed for what it had spent, and the Retry starts fresh.
- The signal inside each vendor image API of `generate_image`.
