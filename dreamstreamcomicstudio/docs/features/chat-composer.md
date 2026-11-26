# Chat: the composer, the reading column and Enter

What a person sees when they type in Chat (`/?view=chat`) on any screen, and the rules behind it. The pieces are
`components/chat/ChatComposer.tsx`, `ChatConversation.tsx`, `ChatSidebar.tsx`, `ChatHome.tsx`, the shared Enter rule
`components/ds/enterKey.ts` and the reading column `components/chat/chatColumn.ts`. The QA scene
`qa/app/scenes/chat.tsx` mounts the real sidebar, conversation and composer on synthetic data, so the layout smoke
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
  wide (`CHAT_COLUMN`: `mx-auto w-full [@media(min-width:1440px)]:max-w-3xl`). Below 1440 both keep the pane's width;
  messages stay capped at 80 % of the column from `sm`.
- The toggles row above the box: Reasoning (a select inside its pill), **Web**, DreamStream and each MCP server. Each
  toggle is a real button with `aria-pressed` and an on/off word. On a coarse pointer under 40rem they are one row that
  scrolls sideways (no pill shrinks or cuts its words): 44 px pills would otherwise stack three rows deep on a 320 px
  phone and leave the thread a sliver. With a mouse, or from 40rem, they wrap.
- The header's model chip drops Auto's descriptive second line ("Auto · best per message") below 360 px instead of
  cutting it mid-word; a pinned model keeps its line, which can carry the no-key warning.

## Web

The Web pill shows when the chat's model can search the web (`features.webSearch`: OpenRouter models, or no model
yet) and turns the session's `webSearch` on and off (`onWebToggle`), so a chat pinned to a model can ground its answers
on the live web without knowing the `/web` command. The empty chat's suggestion "Summarize the latest on a topic (turn on
Web)" says "(turn on Web)" only while that pill exists and Web is off (`webSuggestion`).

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
  the rename).
- Used by ChatComposer, the ChatConversation title field and ChatSidebar's rename. StudioComposer keeps its own copy
  of the same rule for now; UniversalAssistant moves to the helper in its own package.

Text in the box is 16 px on every coarse pointer, so iOS never zooms into it.

## Touch targets

Under a coarse pointer every Chat control is at least 44 px (`DENSITY.coarse` / `DENSITY.coarseSquare`, or the ds
`IconButton`, which carries them): Send and Stop, Attach, Improve, each attachment's ✕ (a small ink dot inside a 44 px
button; the chips space out on touch so no ✕ reaches a neighbour), the Reasoning select (it fills its pill), the Web,
DreamStream and MCP pills, the message box, the empty chat's suggestions, "Not sure which model?", the header's chat-ID
button and caret, the title's Save and Cancel, "Jump to latest", the side panel's Full screen and Close, Chat home's
starter pills, and in the sidebar every nav row, menu row, project header, the account row, Collapse and the folded
rail's buttons (which now have names). The `⌘K` hint in the sidebar hides on touch.

## Where you left off

`ChatConversation` remembers each chat's reading position for the tab (`sessionStorage`, `ds.chat.scroll.v1`): a
`scrollTop`, or `'bottom'` when the person was reading the latest message.

- On mount and on a chat switch the position is restored in a **layout effect declared before the scroll listener**, so
  it is back before anything listens or paints. A saved number restores it; `'bottom'` or nothing saved (a first open)
  lands on the latest message. "Jump to latest" shows when the restored spot is not the bottom.
- Only real scroll events save. Nothing is written at mount: a fresh scroller's 0 is not the person's position (that
  eager save was why a long chat used to reopen at its first message).
- When the thread's pane changes height under the reader (the composer grows with a long draft or attachments, the
  phone keyboard opens), someone reading the latest message stays on it (a ResizeObserver on the scroller; never a
  timer). Someone reading further up is left where they are.
- A corrupt or missing store reads as nothing saved; private mode just doesn't remember.

## Chat home

The "Pick up where you left off" row on phones bleeds to the screen edge and snaps; `scroll-px-4` makes each card
snap to the 16 px gutter the rest of the page starts at (it snapped to x = 0).

## Code playground

`components/chat/artifacts/CodePlayground.tsx` (the `code_exercise` card): Run is a ds Button and Copy and Reset are
IconButtons, so all three are 44 px on touch; the "⌘/Ctrl + Enter" hint hides on coarse pointers; Reset is off until
the code changes, and then puts the starter back with an Undo toast (the app's one toast slot) that restores the
person's edit. The copied check reads `TONE_TEXT.success` and the Task label is ink.

## Tests

- `components/ds/enterKey.test.ts`: every branch of the rule, keyCode 229 and `nativeEvent`.
- `components/chat/ChatComposer.keys.test.tsx`: IME Enter (with and without the slash menu), fine and coarse Enter, the
  Web pill, the stacked and one-row classes, the reading column and the 44 px classes.
- `components/chat/ChatConversation.scroll.test.tsx`: the restore with mocked 5000/500 px metrics (bottom, an offset,
  nothing saved, a real scroll, an in-place switch, a corrupt store), the title's IME Enter, the web suggestion.
- `components/chat/ChatSidebar.touch.test.tsx`: sidebar and Chat home touch sizes, the rename's IME Enter, `scroll-px-4`.
- `components/chat/artifacts/CodePlayground.test.tsx`: Reset and Undo, the touch sizes, the hint, the success ink.
- `tests/e2e/chat.responsive.spec.ts` (the `shared-responsive` project, in `npm run test:layout`'s default projects): at
  320×568, 360×740 and 390×844 with touch the message box spans the composer with Attach and Send under it, the thread
  keeps at least 120 px, and Send, Attach, a remove ✕ and the Web pill own their 44 px; at 1440, 1920 and 2560 px the
  composer and the message column share one centred column of at most 768 px.
- `qa/app/scenes/chat.tsx` in the layout smoke at 320×568, 320×640, 360, 768, 1024, 1280, 1440, 852×393 and the Fold
  (light and dark, the Atlas skin, motion on), and in the declutter and overflow loops. The scene found five things in
  the thread itself that predate this work; they are known failures in `tests/e2e/allowlist.json` (`chat-reply-*`,
  `chat-code-block-*`): the Listen button's name, the reply action row's 16 px links and their overlap with the
  rating buttons on touch, and the code block's keyboard-unreachable scroller and 17 px Copy / Save.
