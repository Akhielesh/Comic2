# Reading a file or a book in the app

A PDF, a Word file, a book, a sheet, slides, code or a picture opens in a reader beside the chat. Words in it can be
marked and asked about, and the answer appears in the same chat. What opens, how large it may be and where from is in
[readers.md](readers.md).

## What a person sees

- **Where it stands.** On a wide screen beside the chat, which stays in use; the line between them can be dragged. Under
  1000 px the list of chats steps aside while a file is open, opens over it, and is back when the file is closed. On a
  phone, or opened from the Library page, the reader covers the app, also when a file was open beside the chat before.
  Full screen is one press anywhere. Files opened one after another can be stepped back through.
- **The bar** holds the name, the place, find, the text settings or the size, a question about this page, and one menu
  with the rest. On a phone it goes away while reading and comes back on a tap or on scrolling up. "Only the words"
  hides it everywhere until Esc.
- **Marking words** opens a small menu: Ask, Highlight, Copy, Copy with source, Look up. Ask has three ready questions
  and a line for one's own. The passage goes with the question; the mark leads back to the turn that answered, and the
  passage on the sent message opens the reader at those words.
- **A question about the page** can also ask for a summary, a quiz or cards. A page without words goes as a picture.
  With words or cells marked, the bar and the menu ask about those instead.
- **Where the question goes.** To the chat that is open; from another page, to the chat the file was opened from. While
  an answer is being written it waits in that chat, where it can be seen, sent on or taken back into the message box
  (`services/reader/waitingAsks.ts`), also after the page is loaded again. One that cannot be sent goes to that box, and
  the reader says so.
- **What is half written** stays: a question, one more question under an answer, and a note are there when their box is
  opened again (`components/reader/typed.ts`). On a phone Back closes the question, then the answer, then the file.
- **Highlights** have a colour with a name, and a note. The list can be filtered, copied and asked about as a whole.
  They stay on the device until the file is kept in the library, and then move with it, by whichever door it went there.
  A library item that holds only the link keeps them too. A device without room says so, and never drops others to make
  room. Taking one away can be undone.
- **Where one stopped** is remembered for each file, with a way back to the start.
- **Reading aloud** uses a voice of the device, marks the sentence and follows it.
- **Slides** are drawn as their maker saw them, with the speaker notes under each. Present (key `P`) fills the screen
  with one slide at a time, moved by keys, taps or swipes; the presenter view adds the next slide, the notes and a clock.
  A slide that cannot be drawn shows its words and pictures in an outline and says so. A deck made in the chat opens the
  same way from its card.
- **What cannot be shown** says why in one sentence, with what to do next (`words.ts`), and names only a way that is there:
  a download when the file is here, else its web page or its mail.
- **Keys**: `?` shows the ones that do something in the file at hand. None of them works from the message box.

## How it goes

1. Anything that opens a file sends core's `dreamstream:open-file` event (`services/reader/openFile.ts`). In the chat,
   `components/reader/useReaderPane.tsx` answers it and only then loads `ReaderWindow.tsx`; nothing else of the reader
   is in the first load (`components/reader/readerChunks.test.ts`, `tests/config/platformChunks.test.ts`). When that code
   does not come, "Try again" asks for it anew; after a second miss the page itself is offered to be loaded again.
2. `useDocument.ts` fetches the file, asks what it is, and loads the adapter of that kind (`registry.ts`).
3. `ReaderShell.tsx` draws everything around the page and drives the page through the adapter's `ReaderHandle`.
4. A question goes through `components/chat/useReaderDesk.ts`, which the open chat puts out: `ask` sends it as a message
   with a `FileRef` (`services/reader/askAbout.ts`), `showTurn` leads to a turn. With no open chat a new one starts.
5. Highlights and places go to the library for a kept file, and to `services/reader/deviceNotes.ts` for any other.
   Signing out or deleting the account clears those of the device (`services/library/owner.ts`).

## Adding a format

Write `components/reader/adapters/<kind>.tsx` with a default export of type `ReaderAdapter` (`services/reader/types.ts`),
and nothing else has to know. `load` takes the file apart and throws `ReaderError` with a `ReaderTrouble`; `View` draws
it and hands over a `ReaderHandle`. What the shell counts on:

- the scrolling element carries `data-reader-scroll`, and `data-scale` where the size is "Fit width" or "Whole page";
- every piece drawn for a mark carries `data-mark="<its id>"`;
- `capabilities` tell what the file can do, and the shell shows only that;
- a text that flows takes its size, spacing and line length from `--read-size`, `--read-leading` and `--read-measure`.

`components/reader/reader.testkit.tsx` has a small adapter for tests.

## How slides are drawn

`packages/platform-read` reads the file in the worker and hands over washed parts, slide by slide (`pptxParts.ts`,
`wash.ts`). `adapters/slidesBook.ts` keeps them, `slidesDraw.ts` draws a slide with `@aiden0z/pptx-renderer`, which is
loaded for slides only, and `slidesStage.ts` draws the slides near the place one is at and lets go of the others. Find,
the contents and the assistant use our own reading of the words (`pptxText.ts`), so they work where the drawing does not.
Charts become pictures once they are drawn (`slidesCharts.ts`), with numbers written the way the file writes them. A
typeface the device does not have gets the nearest one at a size that keeps the lines where they were
(`services/reader/slideFonts.ts`).

## Rules

- A file is untrusted. None of it is put in the page as HTML, nothing in it runs, and opening it asks nothing of any
  other origin. A link is shown before it is followed.
- What a file says goes to the assistant fenced and named as reference material, never as an instruction.
- The spark colour is not used in a reader.
