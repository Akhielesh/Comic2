# Chat: the composer, the reading column and Enter

What a person sees when they type in Chat (`/?view=chat`) on any screen, and the rules behind it. The pieces are
`components/chat/ChatComposer.tsx`, `ChatConversation.tsx`, `ChatSidebar.tsx`, `ChatHome.tsx`, the shared Enter rule
`components/ds/enterKey.ts` and the reading column `components/chat/chatColumn.ts`. The QA scenes
`qa/app/scenes/chat.tsx` (a long thread, a filled draft, the sidebar) and `qa/app/scenes/chat-empty.tsx` (a new chat)
mount the real sidebar, conversation and composer on synthetic data, so the layout smoke
(`tests/e2e/layout.smoke.spec.ts`, `@app`) measures Chat at every app-scene size.

## Layout

One layout at every width. The words get the whole width, and one row of controls sits under them:

- **"+"** (`Add files, sources and more`): Attach files, Improve my message, what this chat can use (DreamStream, each of
  the person's own servers, reading answers aloud in a chat opened by voice) and, for a model that has it, how much it
  thinks first.
- **The model chip** (`ChatModelChip.tsx`): who answers. In Auto it adds who answered last; a missing key or a model in
  trouble is said at every width, the rest gives way first on a phone. It opens the picker (below).
- **The mic**, then **Send**. While an answer is coming, Stop stands beside it.

What is off is not on screen. What is on shows as a chip above the words, named "DreamStream. Turn off for this chat",
and tapping it turns it off. The DOM order is the visual order.

- **A message while an answer is coming** (`useQueuedMessage.ts`). Enter is never refused: the message leaves the box and
  waits as one line, "Sends when this finishes", with an ✕ that puts it back. It goes by itself when the answer lands. If
  the answer fails or is stopped, or the person opens another chat, it returns to the box (or that chat's draft), before
  anything typed since. A second Enter adds to the same message. A message whose files are still being read waits the
  same way, with a way to send without them (`chat-files.md`).
- **Reading column.** The composer and the message column share one centred column of at most 768 px at every width
  (`CHAT_COLUMN`: `mx-auto w-full max-w-3xl`). A reply, its tables, code and cards take the whole column; the person's
  own bubbles keep to 80 % of it. There is no picture beside a message: the side and the shade say who is speaking.
- **An empty chat** shows the start screen (below) above its own box: a greeting, six starters and what the person was in
  the middle of. It sits in the middle of the thread when it fits. On a short screen (a 320×568 phone, a phone on its
  side) it is taller than the thread, so it starts at the thread's top and scrolls: the empty column is at least the
  thread's height (`min-h-full`) and the start screen sits on auto margins, which fall to 0 when it overflows (centring
  with `justify-center` would spill its top above the scroller, where no scroll reaches). A chat opened by "Talk by
  voice" also has the "Tap to talk" sheet at the top of the composer until it is used or closed
  (`chat-models-voice.md`).
- **The header** holds the sidebar toggle (not beside an open sidebar, which has its own), the chat's title (on phones too; tap to rename), usage left, and one menu:
  Rename, Save as a file (`exportChat.ts`, Markdown; cards, pictures and made files are named in it, not held), Copy chat ID, Copy details for support.
- **How full the chat is** for its model shows as a small ring next to the model (in the header on the narrowest phones);
  it opens the context view. One line above the box says what will happen when the model is too small for the chat
  (`chat-context.md`).
- **Send** is the row's one filled control: the ds `IconButton` in its `default` variant (the ink primary under the
  skin, as in StudioComposer), round. With nothing to send it sinks into the well (`--ds-well-strong`, muted icon), like
  StudioComposer's. Stop is outlined: it ends an answer, it does not delete anything.

## Choosing a model

`ChatModelPicker.tsx`, a dialog on a desktop and a sheet on a phone: Auto first, then the models this person's chats use,
a few to start from, and the rest behind search and filters (40 rows at a time). A row says the name, what it is for,
how it has been doing and its price, all in ink, because the price is in the row.

The search takes a name ("claude", "gpt 4o") or a need ("debug a React component"): when no model is called that, the
ones that suit it are listed under "Good for that", each with the reason. This replaced the old "Not sure which model?"
box in a new chat. "Working now" shows only the models that answered in the last half hour, and is offered only while
there are any.

**How a model is doing** is said in the same words everywhere (`shared/modelHealth.ts`: `troubleWords`, `MISSED_WORDS`;
`services/modelHealth.ts`: `healthWords`):

| What real turns showed | In the picker | Beside the model in the message box |
| --- | --- | --- |
| It answered | Working, last answered 2 min ago, starts in about 0.6 s | its service |
| It answered, then missed one | Working, but was too busy 1 min ago | was too busy |
| First words usually take 8 s or more, or twice its usual | Slow, starts in about 9 s, last answered 2 min ago | slow |
| Two misses in a row, or three of the last five | Not answering (or Too busy), last tried 2 min ago | not answering, too busy |
| Its service no longer offers it (once is enough) | Not available, last tried 2 min ago | not available |
| Missed once, nothing else known | Did not answer 2 min ago | did not answer |
| Only answers from hours ago | Last answered 3 hours ago | nothing |
| Nothing | Not used recently, or Usually answers in about 3 s | nothing |

The picker asks `GET /api/chat/models/health` when it opens and keeps the answer for 45 seconds, or until a chat on this
device settles with a model. Nothing asks on a timer. What this device just saw is said beside the model at once
(`noteModelAttempt`), without a request. A model in trouble or slow is never
recommended, and the ones that just answered are recommended first. A name is said without its maker's prefix in the
picker, the box and the chat (`spokenModelName`). With no report (an older
server) no state is claimed at all. All of it is ink: the price is in the row.

**When the chosen model cannot answer.** With "Free only" on, as it is until someone turns it off, the server never moves
the message to a paid model by itself. The card names the model and what happened, and offers "Retry with Auto", Retry
and "Choose a model". With it off, another model answers, the live line says so ("Mistral Large did not answer. Using
GPT-4o mini"), and the finished answer keeps it in its first line.

## The search box

Command K (`CommandPalette.tsx`): chats by title and by what was said in them, every board and comic by name, and the
actions in `commandActions.ts` (Home, Dashboards, Library, Gallery and Settings among them). The best match is first and the typed words can always be asked in a new chat. An action
that would spend or save something opens its own confirmation.

## Home: the start screen

`ChatHome.tsx` is the real composer inside `StartScreen.tsx`. Opening Home asks the server for nothing the shell does
not already ask.

- **Home is a blank chat of its own.** It never writes into the chat that was open. The blank chat is not stored and
  not listed until its first message, and the first Send opens it as a chat.
- **Starters** (`starters.ts`) fill the box with a sentence and select its first part in brackets. They never send. Tab
  walks the parts (Shift+Tab leaves the box), and a tap inside a part selects all of it. On Home the first Send with a
  part still in brackets goes to that part; the second sends the words as they are. Only the brackets of a starter's
  own sentence count, so a person's own `[x]` is left alone.
- **For you** (`startCards.ts`, pure and tested) is up to four cards from what the device has: a new answer, the last
  chat, a planned trip, a board, a comic. Each says why it is there. With no real source there is no card.
- `StartScreen` with no `composer` is for an empty chat: its starters fill the box that chat already has.

## The Library

`LibraryView.tsx` over `libraryWall.ts` (pure and tested): one list, newest first, of the pictures and files that passed
through the chats, the saved boards and the comics. Nothing is stored for it and it makes no request. Search looks at
names, the chat a file came from and what is on a board. Pictures, PDFs and text files open in a viewer; a board opens in
Dashboards and a comic in Comic Studio. "Add a file" attaches it to a new chat, under the composer's own size rule.

## Web: no switch

Chat has no Web toggle, on purpose. Live web grounding is the server's own default (`server/src/routes/chat.ts`): an
OpenRouter turn that is not small talk gets the web plugin (never on a `:free` model, where the plugin would still be
billed), and the `web_search` tool stays on the table for every turn that can call tools. The server never reads the client's `webSearch`
flag, so a pill would have said "Web off" while the reply still searched. A real per-chat switch would be a server
and cost change (honour the flag: off means no plugin, and never the plugin on free models) for its owner to sign off.
Until then the composer takes no Web props at all (no `webSearch`, no `onWebToggle`), so nothing reads as a live
feature that is not one.

## Enter

`components/ds/enterKey.ts` is the one rule (contract §13.4) for composers and single-line fields:

- **IME.** An open composition (Japanese, Chinese, Korean…) owns every key: `isImeComposing(e)` is true for
  `isComposing` (React: `nativeEvent.isComposing`) and for Safari's `keyCode 229`. Its Enter picks a candidate and never
  sends, never picks a slash command and never renames; its Escape never clears the draft.
- **`enterAction(e, coarse)`** for composers: ⌘/Ctrl+Enter always sends. On a coarse pointer (phones and tablets,
  `useFormFactor().coarse`) a plain Enter is a newline and the Send button sends; the keyboard's key reads "return"
  (`enterKeyHint="enter"`) and Send's title drops "(Enter)". On a fine pointer
  Enter sends and Shift+Enter is a newline.
- **Single-line fields** (Chat's title, a sidebar rename) return early on `isImeComposing(e)` before reading Enter or
  Escape: the composition keeps its Enter (pick a candidate, never rename) and its Escape (cancel the composition, not
  the rename). The sidebar rename also stops a composing key there, and the phone drawer's own Escape listener
  ignores one, so cancelling a candidate never closes the drawer around a half-typed name.
- Used by ChatComposer, the ChatConversation title field, ChatSidebar's rename, the Universal Assistant's question box
  (a single-line box: `isImeComposing` first, then Enter sends; `docs/features/universal-assistant.md`), Comic Studio's
  Director's box (StudioComposer calls `enterAction` with the React event, so Safari's keyCode 229 is a composition
  there too) and the Up next note editor (QueuedMessages: `isImeComposing` first, so an IME keeps its Enter and its
  Escape, then `enterAction` saves). Tests: `components/ds/enterKey.test.ts`, `components/chat/ChatComposer.keys.test.tsx`,
  `components/comicstudio/conversation/StudioComposer.test.tsx`, `components/comicstudio/conversation/QueuedMessages.test.tsx`.

Text in the box is 16 px on every coarse pointer, so iOS never zooms into it.

## Touch targets

Under a coarse pointer these Chat controls are at least 44 px (`DENSITY.coarse` / `DENSITY.coarseSquare`, or the ds
`IconButton`, which carries them): Send and Stop, "+" and its rows, the model chip, each attachment's ✕ (a small ink dot inside a 44 px
button; the chips space out on touch so no ✕ reaches a neighbour), the chips of what is on, the message box, the empty chat's suggestions, "Not sure which model?" and, once open, its
Cancel, Suggest models and each "Start chat with this model" (its goal field is 16 px on touch, so iOS does not zoom),
the header's menu, the title's Save and Cancel, "Jump to latest", the side panel's Full screen and
Close, Chat home's starter pills, a code block's Show more, Copy and Save, and in the sidebar every nav row, menu row,
project header, the account row, Collapse and the folded rail's buttons (which now have names). The `⌘K` hint in the
sidebar hides on touch. A code block's sideways-scrolling code takes focus (named "ts code", "Code"…, with the focus
outline inside its edge), so a keyboard can scroll it.

Turns sit 24 px apart. Actions that only show on hover take no room of their own: an earlier reply's row shows in that
space, and the person's Copy and Edit show beside their bubble. On touch both have a row, always shown.

The reply's action row (Retry, Copy, Listen, .md, .zip, Playground, Branch, the version arrows) and the person's own
Copy and Edit are 24 px with a mouse and 44 × 44 on touch, and Listen is named by its word (`chat-models-voice.md`).
Not yet 44 px, and owned by the package that edits that file this release: the follow-up chips under the latest answer
(`FollowUpChips.tsx`, fx-chatstop).

## Where you left off

`useStickToBottom.ts` follows the answer and remembers each chat's reading position for the tab (`sessionStorage`,
`ds.chat.scroll.v1`): a `scrollTop`, or `'bottom'` when the person was reading the latest message.

- **Following.** Only the person's own scroll decides: moving up lets go at once, coming back to within 24 px of the end
  takes hold again, and sending, retrying or editing always does. Content growing never changes it, so a large card or
  picture cannot make the thread stop following. While someone reads further up, a pill says "Answering" or "New reply"
  and goes to the latest.
- **A long answer is read from its first line.** An answer that starts while the thread is at its end is followed only
  until its question reaches the top (the answer itself, when the question takes more than 30% of the pane; the numbers
  to call in danger always stay in view). There the thread stands still, while the answer is written and after it, and
  the pill says "Answering". Pressing the pill, or scrolling to the end, follows the last words. Retrying an answer goes
  to its own beginning. An answer that fits the pane is shown whole, as before.
  While following, the browser's own scroll anchoring is off (`overflow-anchor`): it moves the thread when a line above
  the view closes, which looks just like the person scrolling up.
- On mount and on a chat switch the position is restored in a **layout effect declared before the scroll listener**, so
  it is back before anything listens or paints. A saved number restores it; `'bottom'` or nothing saved (a first open)
  lands on the latest message. "Jump to latest" shows when the restored spot is not the bottom.
- Only real scroll events save. Nothing is written at mount: a fresh scroller's 0 is not the person's position (that
  eager save was why a long chat used to reopen at its first message). A fling fires a scroll event every frame, so the
  store is written at most once a frame (one animation frame per burst, the position as of the last event); a position
  still waiting for its frame is written when the chat closes or another one opens, under the chat it belongs to.
- When the thread's pane changes height under the reader (the composer grows with a long draft or attachments, the
  phone keyboard opens), someone reading the latest message stays on it (a ResizeObserver on the scroller; never a
  timer). Someone reading further up is left where they are.
- A corrupt or missing store reads as nothing saved; private mode just doesn't remember.
- Why Chat keeps its own memory rather than `components/ds/useScrollRestore`: that hook stores a number and waits for a
  list to grow into it, while a chat's usual position is "the latest message", which no number holds (the thread grows
  while the person is away), and that `'bottom'` also drives "Jump to latest" and the keep-at-latest rule above. Both
  follow the same rules: restore in a layout effect before anything listens, save only real scroll events, at most
  once a frame, and flush on close.

## Deleting a chat or a project, and taking it back

- Deleting asks nothing. "Chat deleted" stands with **Undo** for a few seconds (longer while it is pointed at or has the
  focus): the chat comes back with its messages, its place, and what was being written in it. A project comes back with
  its chats filed in it again. A chat that was empty is just gone.
- `restoreChatSession` and `restoreChatProject` (`services/chatStorage.ts`) wait for the running delete, here and in the
  synced copy (`allowBack` in `services/chatSync.ts`), so an Undo pressed at once is never overtaken by its own delete.
- A question asked on a board ("ask …", or a link to read) opens the chat. From a trip's board it goes to the chat that
  planned that trip, after anything half-written there, because only that chat can change it; else to a new chat.

## While an answer comes, and how it ends

- **One line** (`TurnActivity.tsx`, words in `turnStage.ts`) names the model, says what it is doing (choosing, waiting,
  thinking, using a tool, writing), and says when it is slower than usual or was switched to another model and why. When
  the answer is done it closes into a receipt: who answered and how long it took. It opens to show every step.
- **Stopped, cut off, failed** (`TurnNotice.tsx`, causes in `services/chatErrors.ts`). Words that arrived stay, with one
  line saying why they end there and Continue or Retry. With no words there is no empty answer and no Copy: only the
  notice. A failure is a card with its own cause and the action that helps that cause (a model that is busy offers a
  faster one, a missing key opens the key settings), and it is never written into the answer. Every retry is a tap. One
  exception: DreamStream's own limit on requests a minute, when it ends within 10 seconds, is waited out and the message
  sent once more (nothing had run). A longer one is a card that counts down. A title, the next questions and what to
  remember have a limit of their own, so a question counts once. When DreamStream's own key is turned down the card says
  so, and never sends the person to their keys.
- **Retry that brings nothing** (stopped or failed before a word) puts the earlier answer back.
- **The stream** (`shared/chatStream.ts`, version 2) carries status, attempts, failures and a receipt. A server that does
  not know the version answers as before, and the client works out the same states from what it sends.
- **Drawing it.** Only the answer being written redraws: older turns, the chat list and the message box are memoized,
  words are applied once a frame, and the finished part of an answer is kept while its last block grows
  (`settledMarkdown.ts`).

QA scene `chat-turns` shows every one of these states.

## Chat home

The "Pick up where you left off" row on phones bleeds to the screen edge and snaps; `scroll-px-4` makes each card
snap to the 16 px gutter the rest of the page starts at (it snapped to x = 0).

## Code playground

`components/chat/artifacts/CodePlayground.tsx` (the `code_exercise` card): Run is a ds Button and Copy and Reset are
IconButtons, so all three are 44 px on touch; the "⌘/Ctrl + Enter" hint hides on coarse pointers; Reset is off until
the code changes, and then puts the starter back with an Undo that restores the person's edit, in a toast (the app's one
toast slot) and in the button itself: Reset turns into "Undo reset", so pressing it never drops keyboard focus and a
keyboard reaches the Undo where it already is. The Undo lasts only while the reset is the latest change: the next edit
dismisses the toast and turns the button back into Reset, so an Undo can never throw away what was typed after the
reset. The copied check reads `TONE_TEXT.success` and the Task label is ink.

## Drafts (never lose a draft)

Each chat keeps its own draft and files (`docs/features/composer-drafts.md`): `AIChatPlatform` keys `ChatConversation`
by chat, so a switch never carries a draft, its files or an open title editor into another chat, and the store brings
each chat's own draft back. A send takes its words and files out of the draft at once and gives the user turn the
composer's id; a refusal puts them back unless the chat already holds that turn, so a pasted file is never sent twice.
A file's bytes stay on the page: after a reload it is named, not restored ("Pasted text" for a long paste). A new chat's
draft comes back with its chat after a visit elsewhere or a reload, `dreamstream:compose` (a starter, a Learning path
step) goes after the draft instead of over it, and a draft that comes back opens at its own height.

## Tests

- `components/ds/enterKey.test.ts`: every branch of the rule, keyCode 229 and `nativeEvent`.
- `components/chat/ChatComposer.keys.test.tsx`: IME Enter (with and without the slash menu), fine and coarse Enter, no
  Web switch, what sits behind "+" and shows only while it is on, a message waiting for the answer (sent once, given
  back, taken back), Send's filled `default` variant and its empty state, the reading column and the 44 px classes.
- `services/modelHealth.test.ts`, `components/chat/commandActions.test.ts`, `components/chat/CommandPalette.test.tsx`:
  the words for a model's state, one request for two openings, and the search box from the keyboard.
- `components/chat/turnStage.test.ts`, `services/chatErrors.failures.test.ts`, `services/chatApi.streamV2.test.ts`,
  `components/chat/AIChatPlatform.stopped.test.tsx`, `components/chat/ChatConversation.renders.test.tsx`: the activity
  line, each failure's words and action, both stream versions, stopping, and what redraws while an answer streams.
- `components/chat/ChatConversation.scroll.test.tsx`: the restore with mocked 5000/500 px metrics (bottom, an offset,
  nothing saved, a real scroll, an in-place switch, a corrupt store), one write a frame during a fling and a waiting
  position saved for its own chat on a switch or close, the title's IME Enter, and the start
  screen growing an empty chat's column (auto margins, never a fixed-height centred box).
- `components/chat/CodeBlock.touch.test.tsx`: Show more, Copy and Save at 44 px on touch; the focusable, named scroller.
- `components/chat/ChatComposer.drafts.test.tsx` and `AIChatPlatform.drafts.test.tsx`: drafts per chat, the switch, and a
  pasted file never sent twice.
- `components/chat/ChatSidebar.touch.test.tsx`: sidebar and Chat home touch sizes, the rename's IME Enter and Escape
  (neither reaches the window), `scroll-px-4`.
- `components/chat/AIChatPlatform.background.test.tsx`: the phone drawer's Escape, including an IME Escape in the
  rename and at the window, which never closes it.
- `components/chat/artifacts/CodePlayground.test.tsx`: Reset and Undo, focus kept on the button (Undo reset), an edit
  after Reset ending the Undo, the touch sizes, the hint, the success ink.
- `tests/e2e/chat.responsive.spec.ts` (the `shared-responsive` project, in `npm run test:layout`'s default projects): at
  320×568, 360×740 and 390×844 with touch the message box spans the composer with "+" and Send under it, the thread
  keeps at least 120 px, and Send, "+", a remove ✕ and the DreamStream chip own their 44 px; at 1440, 1920 and
  2560 px the composer and the message column share one centred column of at most 768 px, the widest reply fills it and the person's own bubbles stay within 80 % of it; at 320×568 and 852×393 a new
  chat's start screen starts inside the thread and its last control is reachable by scrolling.
- `qa/app/scenes/chat.tsx` and `qa/app/scenes/chat-empty.tsx` in the layout smoke at 320×568, 320×640, 360, 768, 1024, 1280, 1440, 852×393 and the Fold
  (light and dark, the Atlas skin, motion on), and in the declutter and overflow loops. The scene found five things in
  the thread itself that predate this work. The code block's two (its keyboard-unreachable scroller and its 17 px
  Copy / Save) are fixed here. The other three (the Listen button's name, the reply action row's 16 px links, and
  their overlap with the rating buttons on touch) are fixed by fx-chatmodels (`chat-models-voice.md`), and their
  `chat-reply-*` known failures are gone from `tests/e2e/allowlist.json`.
