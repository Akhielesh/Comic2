# The Director Dock: the Director in the thumb zone on a phone (dr-dock)

Release 8, studio-reach. On a phone the Board used to keep the Director behind a header button ("Ask") at the top of
the screen, out of reach of a thumb, and said nothing about what the Director was doing until you switched to the chat.
The dock puts the Director one thumb away while the Board is on screen, says in one line what is happening, and opens
the conversation over the Board without leaving it.

Code: `components/comicstudio/mobile/shell/DirectorDock.tsx` (the dock, its rail pill and the ask sheet),
`mobile/shell/dockModel.ts` (what it says and what a gesture does, pure), `mobile/sheets/snap.ts` `halfHeight` and
`BottomSheet.tsx` (the half detent), wired in `ComicStudio.tsx` and placed by `mobile/shell/StudioLayout.tsx`.

## 1. Where it shows

- **Phones only** (the `single` and `single-rail` layouts), **on the Board** (the board or page list), with the reader
  closed. The chat view has its own composer and live line, so the dock is not there; tablets and desktops show the
  conversation beside the board and have no dock.
- **Portrait** (`single`): a 52 px row (`PHONE_DOCK_PX`, `phoneChrome.ts`) directly above the tab bar, inside the
  layout's column, so the Board above it shrinks by exactly that much and nothing overlaps.
- **Held sideways** (`single-rail`, under 480 px tall): a pill at the foot of the navigation rail (`NavigationRail`'s
  `footer`, above the bottom safe area), the rail item's own shape: the Director's mark, one word ("Ask", "Working",
  "Waiting") and the Up next count on the mark. The full line is the pill's accessible name.
- **The keyboard:** the dock hides while the on-screen keyboard is up (`html.kb-open`), as the tab bar does. The rail
  pill keeps its mark and drops its word.
- **Toasts** sit above the row while it shows: the dock sets `--dock-lift` (52 px) on the root, which the ds Toast
  host adds to its tab-bar offset, so an Undo toast never covers the dock's line.
- **Safe areas and tokens:** the row sits above the tab bar, which carries the bottom inset; the rail footer adds
  `--sa-bottom-eff`. Surfaces are `--ds-surface-strong` with a hairline, like the tab bar (opaque, no blur: only the
  sticky header blurs). No spark: the dock is not a creation control.

## 2. What it says

One line, first match wins (`dockViewOf`):

| State | When | The line |
| --- | --- | --- |
| held | an approval waits (`shared/comic/attention.ts` `needsYouOf`: an open spend gate, or a plan of work waiting for its one Approve) | "Waiting for your OK" |
| working | the Director's turn, a job, a plan run, or renders still drawing | the chat's live line word for word (`ActivityLine.tsx` `activityLineLabel`, e.g. "Drawing page 3 of 6"), "Thinking…" before the first step |
| idle | a message from this tab did not go | "Your message didn’t go. Open to try again." |
| idle | the Director has said something | the last sentence of its latest reply (markdown, links and the side answer's Source line left out; at most 200 characters) |
| idle | nothing yet | "Ask the Director about this board" |

- **The live line is one rule.** `activityLineLabel` is what the chat's ActivityLine and the dock both say, so the two
  never disagree.
- **The clock.** While working, the row shows how long the current line has been the line ("· 0:42"), from the step's
  own start time when it has one. A new step, or a new label for it, starts it again. It is a local one-second timer
  that runs only while a step does and the tab is visible (cleared on hide and on unmount); it re-renders the dock and
  reaches nothing, so the backend stays sleepable. The clock is outside the button's name, so a screen reader is not
  told a new number every second.
- **Up next.** While notes wait in the queue (`live-agent.md` §21), the row shows "Up next · N" in plain ink on the
  well; the button's name says "N notes up next".
- **Money never shows on the dock.** No price, no money word, no share of usage, no Approve and no colour sits on or
  beside "Waiting for your OK" (the mark stays ink; the live dot shows only while working). A reply sentence that names
  a price, a percentage, cents, dollars, credits or "of your usage" is skipped; when every sentence of the latest reply
  is like that, the dock says "The Director replied. Open to read it." The price is stated once, in the person's own
  format (a share of usage for a governed person, never $), on the approval card in the sheet.
- **Screen readers.** A polite status line says the state when it changes ("Waiting for your OK", "The Director is
  working", or the idle line), never every step of a run. The button says it opens a dialog and whether it is open,
  and its description says "Opens the Director. Press and hold to talk." (without the second sentence where there is
  no voice input).

## 3. Gestures

The row is one target: the button's `::after` covers the whole 52 px row; the clock, the count and the chevron let taps
through. Pure rules in `dockRelease`:

- **Tap** (or Enter / Space): opens the ask sheet at its half detent.
- **Swipe up** at least 32 px (`DOCK_SWIPE_PX`), more up than across: opens it too.
- **Press and hold** 450 ms (`touch/pointerPolicy.ts` `longPressMs`, inside `longPressTolerancePx`): the mark lifts
  (`LIFTED`), the line reads "Let go to talk", and the one lift tick plays through `feel('lift')` (fn-feel; the iPhone
  app's haptic in its web view, nothing else calls the device). Letting go opens the sheet with its own box's mic
  listening, inside the release, which is the gesture the browser needs to open the microphone. Sliding away while
  held puts the mic down again; a second finger cancels the press; a long press never opens the browser's own menu.
- **Nothing sends by itself.** The take's words land in the sheet's box and wait. Only Send sends them, or Done when
  the person has "Send when I tap Done" on and the take is browser dictation (`services/dictation/autoSend.ts`, the
  rule every box follows). Where the mic cannot start (no voice input, the box locked), the box takes focus instead.

## 4. The ask sheet

`DirectorSheet`: the studio's BottomSheet, titled "Ask the Director", with two detents, half and full (controlled by
`ComicStudio`, so the host knows which is showing).

- **Half** shows the last three conversation entries (`ASK_SHEET_RECENT`) and the box. The entries are drawn exactly as
  the chat draws them: `ConversationPane`'s `useConversationRows` and `ConversationRows` (one model and one renderer for
  both), so a question's option chips are live and follow KID-1's chip policy, a gate's card keeps its own Approve,
  receipts, ratings and More all work. Ids built from a message id carry a `sheet-` scope (`MessageIdScope`), since the
  chat pane stays mounted behind the sheet. "Show the whole chat · N earlier" moves to full.
- **Full** is the whole chat. Drag up from half to get there, drag down to come back, drag down from half to dismiss
  (Escape, the scrim and the back gesture close it too).
- **A held approval** opens with its card brought into view and focused (the newest `[data-approval-open]` card, never
  its Approve button), reaching back past the last three entries when the card is older.
- **Otherwise** the latest is in view and focus goes to the messages, not the box, so the keyboard does not cover what
  was said. The list stays pinned to its end while a reply streams, unless the person scrolled back to read.
- **The box** is the studio's sheet composer with its own draft (`composer-drafts.md`, the `director-ask` surface) and
  Up next. Sending closes the sheet, and the dock then says what the Director is doing.
- **No second live line or Stop in the sheet**: the composer's Stop is the turn's, as in the chat.
- The sheet goes with the dock: leaving the phone layouts (a foldable opened, a tablet rotated), leaving the Board (a
  choice that opens the chat) or opening the reader closes it, since the conversation or the comic is on screen then.

## 5. The half detent (every sheet)

`snap.ts` `halfHeight(avail)`: half the room, at least 280 px (`HALF_MIN_PX`), never more than all of it. A phone held
sideways (about 380 px of room) gets 280 px instead of 190, enough for a header, a line of messages and the box.

- **Fitted when shorter.** BottomSheet measures what it holds (its header, its content's blocks and the bottom padding,
  watched with a ResizeObserver while a half detent is in play), and a half sheet whose content is shorter than half
  the room rests at the content's height: a short sheet is never padded out to half the screen.
- **Typing in a half sheet.** While the keyboard is up and focus is inside, a half sheet takes the whole visible height
  (`--app-h` less the top safe area), so the box and the last line stay above the keys.
- **Controlled.** `detent` (an index into `detents`) makes the detent controlled; a drag or the grabber still reports
  through `onDetentChange`.
- **Who uses it:** the ask sheet, KID-4's PicturePicker (now `['half', 'full']`: Look, Length and Friends open at half
  on a phone and pull to full), VIS-1's Panel sheet and VIS-2's Redraw tray (both already half and full), the effects
  drawer and the cost insights sheet.

## 6. The phone header

The header's Ask button is gone on phones: the header is Back · Title · Share · ⋯ at heart (plus the wallet, the usage
meter, History and the Handmade book where they show). `headerFit.ts` now gives way in two steps, the wallet then Share
into ⋯ (`comic-studio.md` § Phone header).

## 7. Governed people and the iPhone app

- A governed person (on DreamStream's allowance) never sees $ or cents on the dock or in the sheet: the dock shows no
  money at all, and the approval card in the sheet uses the person's own format. There is no buy option anywhere on the
  dock or in the sheet.
- The iPhone app's web view (owner decision 30): safe areas through the shell's `--sa-*` variables, the keyboard
  through `html.kb-open`, haptics only through `feel()`.

## 8. Tests

- `mobile/sheets/sheets.test.tsx`: `halfHeight` (the 280 px floor, never more than the room), a half detent fitted to a
  short content (202 px for 52 + 150), the controlled detent, and the keyboard class only at half.
- `mobile/shell/dockModel.test.ts`: the four states and their order, the money sentences skipped, the replied line,
  markdown and the Source tail out, the clock key, the announcement, the swipe and hold rules, `formatElapsed`.
- `mobile/shell/DirectorDock.test.tsx`: the dock working (live line, live dot, clock), held (plain words, no $, no
  Approve, no dot), queued ("Up next · 2" and its words), idle; tap, swipe up, hold and let go, slide away, a second
  finger; the rail pill; the sheet at half with the last three entries, "Show the whole chat", full, focus on a held
  approval's card.
- `ComicStudio.dock.test.tsx`: the dock only on a phone's Board; press, hold, let go starts the sheet box's mic inside
  the release with the sheet at half and nothing sent; a held approval's dock words and the sheet's focus on its card,
  with no $ anywhere.
- `ComicStudio.test.tsx`: the dock sits right above the tab bar, opens the sheet at half, and sending closes it; the
  rail pill held sideways; no dock on a tablet; no Ask in the phone header at 320 and 430 px.
- `mobile/shell/headerFit.test.ts`: the name keeps 96 px at every width with no Ask; the wallet, then Share.
- QA scene `director-dock` (`qa/app/scenes/director-dock.tsx`, `?scene=director-dock`, `?open=working|held|queued|idle`
  opens that frame's sheet): the four states in phone-width frames and the rail pill, over the browser-safe controller;
  `qa/app/scenes/director-dock.test.tsx`. The layout smoke (`tests/e2e/layout.smoke.spec.ts`) opens the Ask the
  Director sheet from the dock on the phone devices.

## 9. Left out on purpose

- **Talk while held** (a walkie-talkie: listen while the finger is down, stop on release). Browsers open the
  microphone only from a gesture's end on iOS, and a take that stops when the finger lifts loses the words still being
  written down; press, hold, let go then talk keeps one rule for every box.
- **A price, an Approve or a colour on the dock.** The approval is one tap away, in the sheet, where the price is
  stated once.
- **The dock on tablets and desktops.** The conversation is already beside the board there.
- **A second Stop or live line in the sheet.** The composer's Stop and the dock's line are enough.
- **Device runs** of the layout smoke on phones (Playwright, through the slot): left to the review run.
