# Universal Assistant

A free, safe, in-app help chatbot for DreamStream.

## Model

- Runs on a **free OpenRouter model** through the gateway — `OPENROUTER_FREE_TEXT_MODEL`
  (default `google/gemini-2.0-flash-exp:free`). Because it's a `:free` model, it costs
  nothing whether it uses the user's BYOK key or the platform `OPENROUTER_API_KEY`.
- Change the model via the `OPENROUTER_FREE_TEXT_MODEL` env var (keep it a `:free` id).
- Implementation: `server/src/ai/assistant.ts` → `getProvider('openrouter').generateText`.

## Guardrails (why it's safe + accurate)

- **Off-topic blocking:** `routes/assistant.ts` runs `isPlatformScopedMessage`; non-platform
  questions get a canned `buildOffTopicResponse()` and never hit the model.
- **Context sanitization:** `sanitizeAssistantHistory` / `sanitizeAssistantContext` allowlist
  what the model sees; account summary is reduced to safe fields.
- **System prompt** (`ai/assistant.ts`): platform-only scope, never reveal/request secrets,
  no private data, and an explicit **anti-hallucination rule** — if the answer isn't in the
  platform knowledge or safe context, say so instead of guessing (no fabricated
  features/prices/limits/steps).
- **Policy module:** `ai/assistantPolicy.ts` (+ `assistantPolicy.test.ts`, 9 tests) defines the
  scope and off-topic handling.

## Key resolution

`req.apiKeys.openRouterKey` = the user's `X-OpenRouter-Key` header **or** the platform
`OPENROUTER_API_KEY`. If neither is set, the route returns a clear "add an OpenRouter key"
message. Billing is metered as provider `openrouter`; on a `:free` model the cost is ~$0.

## The thread (it keeps going across pages and reloads)

`components/UniversalAssistant.tsx` keeps no messages of its own. The conversation lives in
`services/assistantThread.ts`: one thread per identity (the account id, or `guest`), in module memory for the page and
mirrored to this tab's sessionStorage (`ds.assistant.thread.v1.<key>`), every read and write in try/catch, everything read
back sanitized (at most 80 bubbles, 20,000 characters each, 300,000 per stored thread).

- App mounts the assistant only on some views (`services/assistantChrome.ts`): a visit to Chat or a Comic Studio comic
  unmounts it. Coming back, or reloading the tab, shows the same thread (the panel itself opens closed).
- A reply on its way when the page changes is cancelled, and its question says **"Stopped before a reply."** in place, with
  **Ask again**. A late answer to a cancelled request is dropped. While a reply is on its way, Send is **Stop** (the same
  44 px button); Stop does the same.
- **New conversation** (and **Start fresh**, below) clear the thread. App forgets every other identity's thread once auth
  has settled (`forgetOtherAssistantThreads`, beside the new-comic idea drafts), so a sign-out or another account in the
  tab never sees it.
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
| 402 `ASSISTANT_TOKEN_LIMIT_REACHED` (or another 402) | The server's sentence when it names no money; else "The assistant has reached its limit on your account for now. Nothing was spent — try again later." | no |
| 503 `ASSISTANT_BUSY` | The server's sentence ("…Nothing was spent — try again in a minute.") | yes |
| 503 `MISSING_ASSISTANT_API_KEY` | "The assistant isn't available right now. Nothing was spent — please try again later." (never the server's ops sentence) | no |
| 429, a guest | "Guests can ask 5 questions an hour. You can ask again at 3:15 PM, or sign in to keep going." | no |
| 429, an account | "You've asked a lot in a short time. Wait a moment, then ask again." | no |
| Offline (status 0, a failed fetch) | "I couldn't reach DreamStream just now. Check your connection, then try again." | yes |
| 502 / 503 / 504 / 408 | "DreamStream is waking up. Try again in a moment." | yes |
| 401 | "Your sign-in has ended. Sign in again to keep chatting." | no |
| Anything else | "That didn't go through. Try again in a moment." | yes |

A server sentence is shown when it is human copy (`services/apiErrors.ts` `isFriendlyMessage`, up to 480 characters here)
and names no money. Telemetry (`assistant_failed`) is unchanged.

## Save to story (into the comic the reply was about)

`services/assistantStory.ts`; App passes `onSaveToStory(projectId, text)` → `saveReplyToStory`.

- Every question records the comic open when it was asked (`projectId`), and so does its reply. A reply saves into **its
  own** comic, never into one opened later. No comic, a comic that is gone, an off-topic block or an app bubble: no action.
- **Classic comic** ("Save to story"): appends to that comic's `state.creativeDirection` (read by the classic script
  analysis, world builder and drawing) through the project manager's `updateProject`.
- **Comic Studio (v4) comic** ("Save for the Director"): its Director reads only its conversation, so the reply waits as a
  note for that comic (per account, this tab's sessionStorage `ds.assistant.director-notes.v1.<account>`). The next time
  the comic opens, App hands the notes to the studio's own project-scoped first-draft prefill (`ComicStudio initialIdea`,
  after a new comic's first idea): the message box opens with "Notes from my chat with the assistant:" and the notes,
  and they are forgotten. Nothing is sent and nothing spends until the person presses Send. The comic's listing row is
  never written. Notes for one comic stop at 4,000 characters (the studio saves any message over 6,000 as the source
  script); past that the reply says "There's already a lot waiting for the Director in <comic>. Open it and send that
  first."
- The studio and the assistant are never on screen together (`assistantChrome`), so a note always waits for the next
  open; nothing goes through `composeInStudio` or the Up next queue (staged to admins by `COMIC_LIVE_QUEUE`).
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

Tested by `components/UniversalAssistant.thread.test.tsx` (remount and reload keep the thread; a pending reply on unmount is
stopped in place and its late answer dropped; Stop; 402 and 503 bubbles; failure and rate-limit bubbles kept out of
history; the project-change line and Start fresh; Save into the reply's own comic; IME Enter; the row stays visible while
reading, from the CSS the app's Tailwind builds), `services/assistantThread.test.ts`, `services/assistantErrors.test.ts`
and `services/assistantStory.test.ts`.
