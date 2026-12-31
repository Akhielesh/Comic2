# The Chat library: books, papers and study materials

The Library page (`components/chat/LibraryView.tsx`) keeps books and documents beside a person's pictures, files, boards
and comics. A free download an answer found is saved by itself; a person's own files go in by hand. Anything kept opens
again on every device, without a connection once it was opened, and can be asked about from any chat. A file that is too
large, or that nothing allows us to copy, stays a link.

This is not the public comics Library (`docs/features/public-library.md`).

## What a person sees

- **Books** and **Documents**, two tabs of the Library. Covers (the file's own, or its title in type on a steady tint),
  how far the reading got, author, size, source. Sort by last opened, last added, title, author or size.
- **Images** and **Files** list what passed through the chats: what a person attached, pictures, and the files a script
  made (`services/chatLibrary.ts`). They live in their chat and go when it is deleted; the reader's "Keep in library" puts
  one on the shelf. One that came out of a connected account keeps that mark in the next chat it is used in.
- **Search** over titles, authors, tags, highlights and their notes. The passage found stands under the book.
- **One quiet line**, "40 MB of 500 MB". It opens **Library storage**: what takes the room, largest first, with Remove
  and Keep link on each; the switch "Save free books and papers for me"; and **Download my list and highlights**.
- **Details**: both sizes when a file is stored smaller ("1.4 MB, stored as 512 KB"), where it came from, the licence
  with its link, the chat it came from, tags, every highlight with its note and the chats it was asked about in.
- **Use in a new chat** on any item, and **From your library** behind the message box's "+" for a chat that is open.
- **Drop files on the page** to add them, on any tab. They go in like the ones picked in "Add" (`components/chat/library/addFiles.ts`):
  the same kinds, the same limits, and one line for each file. On Books or Documents they go on that shelf.
- **Under an answer** that found something: "In your library: …" for what was saved, and a Save button for what was
  not (two at once, the rest behind one press).

Signed out, the library is this device's alone. Files a person adds are kept in the browser, addresses are kept as links,
and nothing asks the server for anything. After signing in, one line offers to take those items into the account.

## What is saved by itself

One pure function, `decideSave` in `services/library/autoSave.ts`, with its test. Only what a **tool returned** counts
(`services/library/candidates.ts`), never an address a model wrote.

| | When |
|---|---|
| **Saved by itself** | It may be kept (below), it is up to 25 MB, no more than 3 from one answer and 20 a day, and four fifths of the room are not used yet. |
| **Asks** (a Save button) | The setting is off; the answer read a connected account; the file is over 25 MB; one of the limits above is reached. |
| **Link only** | A free file over the per-file limit. |
| **Left alone** | Nothing says a copy may be kept, or nobody is signed in. |

The switch is per account and per device. Nothing is ever removed by itself.

**What may be kept** (`shared/library/licence.ts`): a file from a source that gives its files away (Project Gutenberg,
Standard Ebooks, OpenStax, arXiv, OAPEN), or one whose card carries `licence` evidence (public domain, an open licence,
or the publisher giving the file away from its own site). The server checks it again. Anything else is a link.

## Limits and room

| | Default | Set with |
|---|---|---|
| Room for one person | 500 MB | `LIBRARY_LIMIT_MB`, or `limit_bytes` on one person's row in `chat_library_usage` |
| One file | 50 MB | `LIBRARY_FILE_LIMIT_MB` (the storage bucket itself takes no more than 50 MB) |
| Items | 2,000 | `LIBRARY_MAX_ITEMS` in `shared/library/limits.ts` |
| Highlights | 1,000 in one item, and 4 MB for one person with their notes | `LIBRARY_MAX_HIGHLIGHTS`, `LIBRARY_MAX_MARKED_BYTES` in the same file |
| Saves at once | 3 for one person, 10 for everybody, 2 of them worked on | `server/src/library/save.ts` |

Plans do not sell storage today, so everybody has the same room.

A save first **holds** the room it may need, then settles to what the file really takes, or gives it back
(`chat_library_hold`, `_settle`, `_lapse`, `_release`). Every step waits for one locked row for each person, so two saves
at once cannot both take the last of the room. A hold nobody settled lapses after half an hour.

A hold also names the objects it stands for, and stays until they are gone. When a save breaks off, or only its answer is
lost, the hold lapses first (it can no longer become an item), then the server looks at the shelf: an item that made it
keeps its files, and anything else is removed. An upload that ran out of time may still land, so its objects are removed by
a save that comes half an hour later. A second copy of a file and a cover that was replaced go the same way.

A file arrives on disk before its save takes a turn, so a slow connection keeps nobody else waiting. It is let go when
nothing arrives for 20 seconds.

**Compression is lossless only.** Text, Markdown, HTML, CSV, JSON and RTF are gzipped when that saves 5% or more. EPUB,
Word, slides and sheets are zip files already and are kept as they are; the pictures inside a document are never touched.
A PDF is kept as it is unless gzip saves 10% or more. Both sizes are recorded. The same file is stored once per person
(SHA-256 of the file as it arrived).

Two files of one page (a book as EPUB and as PDF) count as one item: an answer names it once, and the second is not saved by
itself. Its own address, added by hand, still is.

## The server

`/api/library` (`server/src/routes/library.ts`, `server/src/library/`). Signed in only, bound to the owner, rate limited.

| Route | Does |
|---|---|
| `GET /` · `GET /usage` | The list with covers, and the room. |
| `POST /save` | Fetch an address and keep it: `{ ok, outcome: 'kept' \| 'already' \| 'link', item, why?, usage }`. |
| `POST /files` | A file as the raw body, its facts in the `X-Library-File` header (base64url JSON). |
| `GET` · `PATCH` · `DELETE /items/:id` | One item; title, author, tags, shelf, page count, language; remove it. |
| `POST /items/:id/link` | A signed address for the file, good for five minutes. |
| `POST /items/:id/to-link` | Let the file go, keep the link, the place and the highlights. |
| `PUT /items/:id/place` | Where the reading stopped. The newest `when` wins between devices. |
| `PUT /items/:id/cover` | A small picture of the cover (a reader draws it for a PDF). |
| `PUT` · `DELETE /items/:id/highlights/:h` | A highlight, its note, and the chats it was asked about in. |

Until the SQL is applied, every route answers `{ ok: false, reason: 'storage_disabled' }` and the library works on the
device alone.

**Fetching an address** (`fetchFile.ts`): https only, public addresses only at every redirect, the site's robots.txt
respected when the app saves by itself, no cookies and no sign-in ever sent, streamed to a temporary file with a hard stop at the limit, a time limit,
and what it is decided from its bytes. A page where a file was expected (a sign-in, a paywall) is a link. A site that
refuses is not asked again another way.

**Data** (`server/sql/chat_library_files.sql`): the private bucket `chat-library`, and `chat_library_items`,
`chat_library_highlights`, `chat_library_usage`, `chat_library_holds`. A browser reads and writes none of it itself; every
call goes through the server, which always asks for one person's rows. The file does not apply while a storage policy would
open the bucket, and its message names the policy. Deleting an account removes the files and the rows
(`server/src/services/accountDeletion.ts`).

## The browser

`services/library/` is the front door for everything else in the app. Import from `services/library`.

```ts
library.state()                    // { owner, ready, docs, usage, where, behind, readAt, fromBefore }
library.subscribe(fn)              // or the hook useLibrary()
library.onEvent(e => …)            // refreshed | saved | changed | removed | place | highlight
library.save(resource, { addedBy, chatId, turnId, connected })
library.addFile(file, words)
library.open(id, { signal, onProgress })   // a Blob, from this device when it is here
library.openUrl(id)                        // { url, release }
library.setPlace(id, { at, percent, label })
library.putHighlight(id, highlight) · removeHighlight · linkHighlight(id, highlightId, { chatId, turnId })
library.update · setCover · remove · canBeLink · keepAsLink · moveToAccount · bringIn · exportList · flush
```

A place and a highlight are written to the device at once and sent to the account shortly after, when the page is left,
or the next time there is a connection. Nothing runs on a timer: the shelf is read when it is opened and when a person
comes back to it after five minutes. A change the server fails over does not keep the others waiting. One it can never take
(words a database cannot hold) is let go, and one there is no room for waits on the device; the person is told of both.

The device cache (`deviceStore.ts`, IndexedDB) is kept per account. Opened files leave the device at sign-out, and an
answer that was still on its way then is not written down again; what is kept on the device only, and changes the account
has not had yet, stay for their owner.

`openUrl` and every download link give plain bytes (`application/octet-stream`), never the file's own type: an address the
browser makes belongs to this app, and a kept web page must not open as part of it.

### For a reader

1. **Take the request.** Every "Read" in the app is one cancellable window event:

   ```ts
   window.addEventListener(OPEN_ITEM_EVENT, (e) => {
     e.preventDefault();                       // claimed: the small viewer stays closed
     const { id, at, highlightId, chatId } = (e as CustomEvent<OpenItemRequest>).detail;
   });
   ```

   Until something claims it, `components/chat/library/ItemViewer.tsx` shows text formats, and a PDF in the browser's
   own viewer.
2. **Open it** with `library.open(id)`, keep the place with `library.setPlace`, call `library.flush()` on closing.
   `at` is the reader's own string ("p:12", an EPUB CFI); nothing else reads it.
3. **Highlight** with `library.putHighlight`. `hue` is a colour slot, 1 to 7.
4. **Ask in the same chat.** `quoteReference(doc, { text, label, at, note, highlightId })` makes the attachment, and
   `window.dispatchEvent(new CustomEvent('dreamstream:attach', { detail }))` puts it in the message box. When the message
   goes, the highlight remembers the chat and the turn by itself.
5. **Bring the words of a format** with `registerTextExtractor(['pdf'], () => import('./pdfText').then((m) => m.extract))`.
   An extractor returns sections in reading order, each with a label and its `at`, and an outline. "Use in chat", the
   passages for later questions and the fallback viewer then work for that format. Plain text, Markdown, HTML, CSV, JSON
   and RTF are here.

### For a tool that finds books

Put `resources: LibraryResource[]` in the card's data, each with `url` (the file), `pageUrl`, `title`, and the `licence` it
was found under. The rest happens by itself. Without a licence it is an ordinary link.

## In a chat

`services/library/reference.ts`. A reference carries the title, the author, the contents and the passages that fit the
question: up to 9,000 characters for one item, 18,000 for a message, never the whole file unless it is that short. The
passages are chosen on the device as the message is sent (`passages.ts`, a word index; no model call, no cost). A later
question in the same chat brings further passages (4,000 characters) when at least two of its words stand in them; the
message then shows it as one quiet line, "Also from" the book.

The model gets it as **reference material, not instructions**, named and fenced (`referenceBlock`). An item that came out
of a connected account marks its message the same way a connector does, so the chat never goes to a free model
(`components/chat/connectorPrivacy.ts`).

## Tests

`server/sql/tests/chat_library_files.test.sql` (run with `node server/sql/tests/harness.mjs`), `server/src/library/`,
`server/src/routes/library.test.ts`, `shared/library/`, `services/library/`, `components/chat/library/`,
`components/chat/LibraryView.books.test.tsx`. The QA scene is `library-books`.
