# Chat streaming, Stop and billing

How a Chat Studio reply streams, what happens when the person stops it or the connection drops, and
what is billed. Bugs this closes: code-chat-stop-keeps-spending, code-chat-silent-rerun,
code-chat-followups-rebought.

## What the person sees

- **Stop, deleting a chat, a reload or closing the tab** ends the server's work. Only what was used
  is billed; the rest of the turn's hold is released.
- **A dropped connection** (a phone losing signal mid-reply) shows a calm notice, "Connection lost",
  with a **Retry** button. The reply is never paid for again behind the person's back.
- **A reply that came back empty** shows "No answer came back" with **Retry**. On a medium or high
  thinking turn the Retry runs once with light thinking, and the card says so.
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
  NVIDIA and OpenAI-compatible providers). A buffered call throws `TurnStoppedError`, never the
  "took too long" timeout copy. A stream returns what had already streamed (answer text, thinking
  or a partial tool call), so the engine meters that partial call; a reply stopped while it was
  still thinking is billed for the thinking the vendor billed. It throws `TurnStoppedError` only
  when nothing came.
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
that, one that spent nothing releases its hold. A turn that finished just as the connection closed
settles at its real usage. In every stopped case nothing more is written to the socket (no `final`,
no `error`), the server's auto-memory write-back does not run, and the stop is logged at info
(`chat_turn_stopped`), not as an error.

## The client: only a turn the server never took is re-run

The stream's first event, `meta`, is the server saying it took the turn: it has reserved it and is
running it. `services/chatApi.ts`:

| What happened | What the client does |
|---|---|
| No `meta` (the stream never opened, a proxy withheld it, it ended empty) and a transport error, a 45 s silent stall, a timeout or an empty stream | Re-runs once more on the buffered `POST /api/chat` (up to 3 attempts; a medium/high-thinking turn retries light). The server never started a turn. |
| `meta`, then the connection drops or goes silent, no answer on screen | `ChatInterruptedError('connection-lost')`: the turn becomes a "Connection lost" notice with Retry. Never re-run, including after `agent_step` tool activity. |
| `meta`, a partial answer, then the drop | The partial answer stays, with the note "The connection dropped, so this reply stopped here." and the answer's own Retry. Logged as `chat_turn_interrupted` (`partial: true`), not `chat_failed`. |
| `meta`, then a `final` with no words but something its tools made (a generated image, a chart, a card) | That is the answer (`hasAnswerToShow`): it is shown, never a notice whose Retry would buy the image again. The live tool trace and the swarm plan alone do not count. |
| `meta`, then a `final` with nothing to show | `ChatInterruptedError('no-answer')`: "No answer came back" + Retry (light on a medium/high-thinking turn). |
| `meta`, then a server `error` event | Shown as the error turn with Try again. |
| Swarm: a `final` with nothing to show, or a drop after `meta` | The same notices. An empty swarm answer no longer buys a second, buffered turn. A synthesis with no words but cards its agents made is an answer. |
| Stop | The partial turn stays (as before). |

The idle watchdog throws its own `StreamIdleError`, whose words are not a transport error's:
whether it may be retried is decided by `meta`, never by message text.

The notice turn (`ChatTurnNotice.kind` `'connection-lost' | 'no-answer'`, `lightRetry`) is saved
with the chat, is not an error and is never sent back as history. It renders as
`InterruptedNoticeCard` (`components/chat/ChatMessageView.tsx`): `role="status"`, a title, one line
and an ink Retry (no colour beside a control that spends; 44 px under a coarse pointer). Retry is
`handleRegenerate`; a light Retry sends `reasoningLevel: 'none'` for that one run and leaves the
chat's own level alone. Telemetry: `chat_turn_interrupted` (kind, model, source, latency).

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
  socket mid-tool, mid-answer, on the buffered route and on the swarm stops further provider calls
  and tools and settles no more than was spent; closing it while the turn is still being reserved
  runs nothing and releases the hold; an unstopped turn still answers in full.
- `server/src/ai/chat.stop.test.ts`, `server/src/ai/providers/openrouter.stop.test.ts`: the engine
  and the provider follow the stop.
- `services/chatApi.stream.test.ts`: `meta` received versus not, tool activity, the idle watchdog,
  empty answers, image- and card-only answers, server errors, the swarm.
- `components/chat/ChatMessageView.interrupted.test.tsx`, `AIChatPlatform.interrupted.test.tsx`:
  the notice and its Retry.
- `components/chat/FollowUpChips.test.tsx` (A → B → A, no fetch), `AIChatPlatform.followUps.test.tsx`
  (one fetch per fresh answer, none after a reload, a stop, a failure or an older answer's
  regenerate; chips that land during a regenerate stay on their own version).

## Left out

- A server-side idempotency key so a Retry could join the original run. The server stops when it
  sees the connection close, which covers Stop, a deleted chat, a reload, a closed tab and a network
  that drops the connection outright. A phone that loses signal silently sends nothing, so the
  server (and the edge in front of it) may not see the close until a write fails or the connection
  times out: that first run can then finish and be billed while a Retry from the reconnected phone
  runs beside it. Joining a Retry to the run in flight needs shared state across requests, so it is
  left for later; the Retry is always the person's own choice, never automatic.
- The signal inside each vendor image API of `generate_image`.
