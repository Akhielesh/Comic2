# Chat streaming, Stop and billing

How a Chat Studio reply streams, what happens when the person stops it or the connection drops, and
what is billed. Bugs this closes: code-chat-stop-keeps-spending, code-chat-silent-rerun,
code-chat-followups-rebought.

## What the person sees

- **Stop, deleting a chat, a reload or closing the tab** ends the server's work. Only what was used
  is billed; the rest of the turn's hold is released.
- **A dropped connection** (a phone losing signal mid-reply) shows a calm notice, "Connection lost:
  The connection dropped before the answer could arrive.", with a **Retry** button. The reply is
  never paid for again behind the person's back, and a Retry ends any run of the same turn the
  server is still serving before it starts.
- **A reply that came back empty** shows "No answer came back" with **Retry**. On a medium or high
  thinking turn the Retry runs once with light thinking, and the card says so.
- **A regenerate cut the same way** shows the earlier answer again, with a short note under it
  ("…Your earlier answer is still here."). It is still the answer, with its versions, chips and its
  own Retry, and it is sent back as history.
- **An answer that fully arrived** is kept even when the connection drops in the moment before the
  stream closes.
- **Follow-up suggestions** ("You might ask") are paid for once per answer and kept with it.

## The server: a closed connection ends the turn

`routes/chat.ts` `stopOnClose(res)` gives every turn an `AbortController` that aborts when the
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
- **Tools that worked are kept.** When no model can write up what the tools found, the turn ends with the cards, an
  empty text and `partial: true`, and is billed for what it used. The lookups are not run again.
- **Tools have a deadline** (`ai/tools/toolDeadline.ts`): 12 s for a lookup, 20 s for a build or a lookup with a backup
  source, 30 s for a tool on someone's own server, 90 s for a Python script. The model is told there is no result. Tools
  that run models or render keep their own limits.
- **A script's 90 s has parts** (`services/pyodideRunner.ts`): up to 60 s in line, 45 s for its packages, and 15 s of
  its own that start when the script does. One whose turn was stopped is skipped if it is still in line. When the script
  before was somebody else's, a new Python starts first: about 2 s on the server, not part of the script's own 15 s, on
  top of the wait in line.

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
| `final` | The whole answer with its billing, plus `attempts`, `finishReason`, `partial` and `timings`. |
| `error` | Code, plain message, model, whether another try can help, and what would (`action`). |
| `refused` | A refusal found after the stream opened, with the status and body the JSON answer has. Nothing ran. |

- A live board is made, and said to be saved, only for a page that sends `clientContext.savesBoards: true`, in either
  version: saving is the page's job (`artifacts/LiveBoardCard.tsx`), and a tab from an earlier version cannot do it.
- A request that cannot be read is still a plain JSON 400: the stream opens only after the messages were checked.
- Leaving at `answer_done` still settles the turn. If the billing write itself fails, `final` is still sent and the
  failure is logged: the person has their answer.
- An empty answer is an `error` with the code `EMPTY_ANSWER`, not a blank reply.
- `/api/chat/swarm` sends version 1 events whatever the header says.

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
| `meta`, then the connection drops or goes silent, no answer on screen | `ChatInterruptedError('connection-lost')`: the turn becomes a "Connection lost" notice with Retry. Never re-run, including after `agent_step` tool activity. |
| `meta`, a partial answer, then the drop | The partial answer stays, with the note "The connection dropped, so the rest of this reply didn't arrive." and the answer's own Retry. Logged as `chat_turn_interrupted` (`partial: true`), not `chat_failed`. |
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

## Left out

- Ending the earlier run from a Retry served by another server process. The running turns are kept
  in each process's memory, so with several instances behind the edge a Retry that lands on another
  one does not end the first run (which then finishes and is billed as before). The Retry is always
  the person's own choice, never automatic.
- Handing a Retry the earlier run's answer instead of ending it: the earlier run is stopped and
  billed for what it had spent, and the Retry starts fresh.
- The signal inside each vendor image API of `generate_image`.
