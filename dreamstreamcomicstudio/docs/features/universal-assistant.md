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
