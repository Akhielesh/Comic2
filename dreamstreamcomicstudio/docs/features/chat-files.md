# Files in a chat: from a file to words the assistant can use

Attach a PDF, a Word file, a book, a sheet or a page of code, and ask about it. The assistant reads it, says where each
thing stands, and a press on that place opens the reader there.

## What a person sees

- **Every way in**: the "+" menu, a drop anywhere on the chat ("Drop to attach"), a paste. No kind is refused at the box;
  a folder is, with a sentence. Up to 10 at once.
- **The chip** shows the first page of a PDF or the mark of its kind, "Reading" (with how far, for a long one), then what
  there is: "24 pages", "3 sheets", "A scan, 24 pages". Pressing it opens the reader.
- **Reading never blocks sending.** A message sent early waits as one line, "Sends when the file is read", with "Send
  without it": the words go now and the file comes back to the box.
- **A file that cannot be read** says why and what would help, in one sentence, and still goes. A scan offers "Choose one
  that can" when the model cannot look at pictures.
- **A file too large for a message** goes with its words only. The file stays on this device, and in the library when
  there is plenty of room there; one line says which.
- **A cited place** is a small mark, "p. 12" (with the file's name when the chat has several). Resting on it shows the
  passage with the sentence marked; pressing it opens the reader at that page with the words shown. A place that is not
  in a file of this chat stays plain words.
- **A later question** brings further passages of the file when they answer it, shown as one quiet line on the message
  ("Also from Lease.pdf, Page 12 and 2 more").

## How it goes

1. **On the device**, as soon as the file is attached: `services/chatFiles/drafts.ts` starts `read.ts`, which tells what
   the file is (`services/reader/identify.ts`) and takes its words out through the library's one door
   (`services/library/text.ts` `extractFrom`). A format whose reader registers an extractor there works here too, with
   nothing to add. The words are indexed and put at hand (`hand.ts`).
2. **As the message goes**, `send.ts` `attachmentsForSend` puts the name, the kind, the contents and the passages that
   fit the question on the message (`services/library/compose.ts`, the same as for a book). A small file goes whole.
3. **The request** (`request.ts` `filesForRequest`) names every file of the chat with all of its words, packed (JSON,
   gzip, base64); the bytes of small earlier files go again for a script; up to 4 pages without words go as pictures to
   a model that sees them.
4. **The server** (`server/src/ai/files/chatFiles.ts`) unpacks the words for the one answer. `filesBlock.ts` tells the
   model what each file is, what of it can be read and how to cite it. `read_file` (`server/src/ai/tools/readFile.ts`)
   gives any pages by number, a heading or a sheet by name, or every place with certain words. `run_python` finds the
   file at `/input/<name>`, or its words at `/input/<name>.txt`.
5. **The answer** cites `[Lease.pdf, p. 12]`: the file's name, a comma, then the mark above the passage.
   `services/chatFiles/cites.ts` finds the place; `components/chat/files/FileCites.tsx` draws the mark.

For the whole of a long book the model reads on with `read_file` as far as it needs, and says which part it read.

## After a reload, and on another device

The words are kept with the chat, packed, up to 400,000 characters a file (about 500 pages); the rest is read again from
the file where it still is (`hand.ts` `bytesOf`: the message, the reader's file store, the library). Where neither is
there, the model is told so and can say it.

## Limits

`shared/files/chatFiles.ts` and `shared/attachmentLimits.ts`, checked on both sides.

| What | Limit |
|---|---|
| Files of one request | 10 |
| Bytes on one message | 8 MiB as base64; more goes as words |
| Packed words, one file and all of them | 900,000 and 1,200,000 characters |
| Unpacked, one file and all of them | 8 MiB and 12 MiB, measured while it unpacks |
| Pages, sheets or headings of one file | 20,000; what comes after is left off, and the assistant is told how many there are |
| Words in one message | what its 24,000 characters leave; a long file's passages take up to 16,000 |
| Further passages with a later question | 4,000 characters |
| Pages as pictures with one question | 4 |

## Privacy and safety

- A file is read on the person's device. The server holds its words in memory for the one answer: not stored, not
  logged, not in a run kept for a resume.
- What a file says is reference material: named, fenced, and never read as the person's own words. The server leaves it
  out when it decides which tools a question needs (`shared/files/blocks.ts`).
- A picture from the web in an answer waits for a press in a chat that has files, and names its site
  (`components/chat/files/AnswerPicture.tsx`).
- A file out of a connected account keeps its mark (`file.connected`) on the message, on later passages and on the
  request, so the chat never goes to a free model.
- The estimate before an answer counts the words that are sent, not the whole file.

## Tests

`services/chatFiles/endToEnd.test.ts` takes one file of each format from a `File` to the text the model receives, then a
later question, a reload and another device. `components/chat/files/composerFiles.test.tsx` holds the message box,
`FileCites.test.tsx` the marks, `components/chat/context/materialBlocks.test.ts` the two sides of the fence,
`server/src/routes/chat.files.test.ts` the route, its limits and its logs, `server/src/ai/files/chatFiles.test.ts` what
the model is told and `read_file`.
