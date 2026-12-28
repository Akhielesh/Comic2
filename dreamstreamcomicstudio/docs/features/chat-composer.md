# Chat: the composer, the reading column and Enter

What a person sees when they type in Chat (`/?view=chat`) on any screen, and the rules behind it. The pieces are
`components/chat/ChatComposer.tsx`, `ChatConversation.tsx`, `ChatSidebar.tsx`, `ChatHome.tsx`, the shared Enter rule
`components/ds/enterKey.ts` and the reading column `components/chat/chatColumn.ts`. The QA scenes
`qa/app/scenes/chat.tsx` (a long thread, a filled draft, the sidebar) and `qa/app/scenes/chat-empty.tsx` (a new chat)
mount the real sidebar, conversation and composer on synthetic data, so the layout smoke
(`tests/e2e/layout.smoke.spec.ts`, `@app`) measures Chat at every app-scene size.

## Layout

| Composer width | What it looks like |
| --- | --- |
| Under 40rem of content (every phone, and a tablet or desktop pane narrowed by the sidebar or the side panel) | The message box is its own full-width row. Attach, Improve (from 640 px of viewport, as before), the mic and its settings caret sit on a tool row under it, with Send (or Stop) at the right end. |
| 40rem and up | One row: the box first (at least 60 % of the row; the row wraps rather than squeeze it), then the tools, then Send. |

- The switch is a CSS container query on the composer box (`[container-type:inline-size]` and
  `[@container(min-width:40rem)]:…`), not a viewport breakpoint: at 1024 px with the side panel open the pane can be
  328 px wide, and a viewport rule would put a phone's squeeze on a desktop.
- The DOM order is the visual order in both layouts (box, tools, Send), so Tab and a screen reader meet them as they
  are drawn.
- **Reading column.** From 1440 px of viewport the composer and the message column share one centred column, 768 px
  wide (`CHAT_COLUMN`: `mx-auto w-full [@media(min-width:1440px)]:max-w-3xl`). Below 1440 both keep the pane's width
  and every turn is capped at 80 % of it from `sm`. Inside the 768 px column a reply (its tables, code and dashboards)
  takes the whole column beside its avatar (`CHAT_COLUMN_REPLY` on ChatMessageView's assistant turns, about 720 px),
  so it lines up with the composer instead of sitting at 614 px under it; the person's own bubbles keep the 80 % cap.
- The toggles row above the box: Reasoning (a select inside its pill), DreamStream, Speak replies in a chat opened by
  "Talk by voice" (`chat-models-voice.md`) and each MCP server. Each toggle is
  a real button with `aria-pressed` and one name whichever way it is set ("DreamStream", "Notes server"): the visible
  on/off word is hidden from assistive tech, so a screen reader says the state once ("pressed"), and the name is the
  start of the visible label, so a voice command for it works. On a coarse pointer under 40rem they are one row that
  scrolls sideways (no pill shrinks or cuts its words): 44 px pills would otherwise stack three rows deep on a 320 px
  phone and leave the thread a sliver. With a mouse, or from 40rem, they wrap.
- **A new chat** shows its welcome (the sparkle tile, "Chat Studio", the suggestions and "Not sure which model?") in the
  middle of the thread when it fits. On a short screen (a 320×568 phone, a phone on its side) it is taller than the
  thread, so it starts at the thread's top and scrolls: the empty column is at least the thread's height
  (`min-h-full`) and the welcome sits on auto margins, which fall to 0 when it overflows. A fixed-height box centred
  with `justify-center` spilled half its overflow above the scroller, where no scroll reaches (the tile vanished and
  the title sat under the header). A chat opened by "Talk by voice" also has the "Tap to talk" sheet at the top of the
  composer until it is used or closed (`chat-models-voice.md`; one 44 px row under 600 px of height); the thread is
  shorter then, and the welcome scrolls by the same rule.
- The header's model chip drops Auto's descriptive second line ("Auto · best per message") below 360 px instead of
  cutting it mid-word; a pinned model keeps its line, which can carry the no-key warning, and so does a model locked
  in Settings ("Locked · <service>", "Locked · no key"). The chip takes the room the one-line header really leaves (on
  a 320 px phone the toggle, the chip, and the context meter and chat-ID menu): its two lines stretch to its width, up
  to 120 px (170 px from `sm`), so "Steady Model" over "Locked · OpenRouter" is never cut there, and a longer name ends
  in an ellipsis without reaching the meter (QA scene `chat-voice`, held to no cut label at 320 px by the overflow
  probe).
- **Send** is the row's one filled control: the ds `IconButton` in its `default` variant (the ink primary under the
  skin, as in StudioComposer), round. With nothing to send it sinks into the well (`--ds-well-strong`, muted icon), like
  StudioComposer's. Attach and Improve are outlined squares; Stop keeps its danger fill.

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
flag, so a pill would have said "Web off" while the reply still searched. The empty chat's suggestion is plain
"Summarize the latest on a topic", and tapping it sends exactly those words. A real per-chat switch would be a server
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
  (`enterKeyHint="enter"`), the placeholder drops "(Enter to send)" and Send's title drops "(Enter)". On a fine pointer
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
`IconButton`, which carries them): Send and Stop, Attach, Improve, each attachment's ✕ (a small ink dot inside a 44 px
button; the chips space out on touch so no ✕ reaches a neighbour), the Reasoning select (it fills its pill), the
DreamStream and MCP pills, the message box, the empty chat's suggestions, "Not sure which model?" and, once open, its
Cancel, Suggest models and each "Start chat with this model" (its goal field is 16 px on touch, so iOS does not zoom),
the header's chat-ID button and caret, the title's Save and Cancel, "Jump to latest", the side panel's Full screen and
Close, Chat home's starter pills, a code block's Show more, Copy and Save, and in the sidebar every nav row, menu row,
project header, the account row, Collapse and the folded rail's buttons (which now have names). The `⌘K` hint in the
sidebar hides on touch. A code block's sideways-scrolling code takes focus (named "ts code", "Code"…, with the focus
outline inside its edge), so a keyboard can scroll it.

The reply's action row (Retry, Copy, Listen, .md, .zip, Playground, Branch, the version arrows) and the person's own
Copy and Edit are 24 px with a mouse and 44 × 44 on touch, and Listen is named by its word (`chat-models-voice.md`).
Not yet 44 px, and owned by the package that edits that file this release: the follow-up chips under the latest answer
(`FollowUpChips.tsx`, fx-chatstop).

## Where you left off

`ChatConversation` remembers each chat's reading position for the tab (`sessionStorage`, `ds.chat.scroll.v1`): a
`scrollTop`, or `'bottom'` when the person was reading the latest message.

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
  Web switch, the toggles' stable names and `aria-pressed`, Send's filled `default` variant and its empty state, the
  stacked and one-row classes, the reading column and the 44 px classes.
- `components/chat/ChatConversation.scroll.test.tsx`: the restore with mocked 5000/500 px metrics (bottom, an offset,
  nothing saved, a real scroll, an in-place switch, a corrupt store), one write a frame during a fling and a waiting
  position saved for its own chat on a switch or close, the title's IME Enter, the empty chat's suggestions sending
  only their own words, and its welcome growing the column (auto margins, never a fixed-height centred box).
- `components/chat/CodeBlock.touch.test.tsx`: Show more, Copy and Save at 44 px on touch; the focusable, named scroller.
- `components/chat/ChatModelSuggester.touch.test.tsx`: the open suggester's controls at 44 px and its 16 px field.
- `components/chat/ChatComposer.drafts.test.tsx` and `AIChatPlatform.drafts.test.tsx`: drafts per chat, the switch, and a
  pasted file never sent twice.
- `components/chat/ChatSidebar.touch.test.tsx`: sidebar and Chat home touch sizes, the rename's IME Enter and Escape
  (neither reaches the window), `scroll-px-4`.
- `components/chat/AIChatPlatform.background.test.tsx`: the phone drawer's Escape, including an IME Escape in the
  rename and at the window, which never closes it.
- `components/chat/artifacts/CodePlayground.test.tsx`: Reset and Undo, focus kept on the button (Undo reset), an edit
  after Reset ending the Undo, the touch sizes, the hint, the success ink.
- `tests/e2e/chat.responsive.spec.ts` (the `shared-responsive` project, in `npm run test:layout`'s default projects): at
  320×568, 360×740 and 390×844 with touch the message box spans the composer with Attach and Send under it, the thread
  keeps at least 120 px, and Send, Attach, a remove ✕ and the DreamStream pill own their 44 px; at 1440, 1920 and
  2560 px the composer and the message column share one centred column of at most 768 px, the widest reply fills it
  (the column less its avatar) and the person's own bubbles stay within 80 % of it; at 320×568 and 852×393 a new
  chat's welcome starts inside the thread and its last control is reachable by scrolling.
- `qa/app/scenes/chat.tsx` and `qa/app/scenes/chat-empty.tsx` in the layout smoke at 320×568, 320×640, 360, 768, 1024, 1280, 1440, 852×393 and the Fold
  (light and dark, the Atlas skin, motion on), and in the declutter and overflow loops. The scene found five things in
  the thread itself that predate this work. The code block's two (its keyboard-unreachable scroller and its 17 px
  Copy / Save) are fixed here. The other three (the Listen button's name, the reply action row's 16 px links, and
  their overlap with the rating buttons on touch) are fixed by fx-chatmodels (`chat-models-voice.md`), and their
  `chat-reply-*` known failures are gone from `tests/e2e/allowlist.json`.
