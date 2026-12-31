# Never lose a draft (G20)

What someone writes in a message box, and the files they add to it, outlives the box. Leaving a comic or a chat, a
switch to another chat, a phone sheet that closes, a reload, and a full-page jump to Settings all come back to the
same words. A prefill never replaces them, a send takes out only what went, and nothing is ever sent twice.

This is the composer's G20 rule ("Never lose a draft") as built. It covers the Comic Director's message box and its phone
"Ask the Director" sheet, an options card's own typed answer, Chat, and the floating assistant.

## The one store (`services/composerDrafts.ts`)

- **A draft** is `{ text, attachments, seeds, lost, at, waiting? }`. It belongs to an **owner** (`sessionIdentity.identityKey`:
  the account id, or `guest` signed out), a **surface** and the conversation it is for:

  | Surface | Box | Id |
  |---|---|---|
  | `director` | Comic Studio's docked message box | the comic |
  | `director-ask` | the phone Board's "Ask the Director" sheet, opened from the Director Dock (its own upload pipeline, so its own draft) | the comic |
  | `director-answer` | an options card's "Or type your own answer…" | `comicId:cardId` |
  | `chat` | Chat's composer | the chat |
  | `assistant` | the floating assistant's question box | `thread` |

- **Module memory holds the one copy every box renders** (`useComposerDraft`, a `useSyncExternalStore` slot per draft).
  A box that mounts again, a second box on the same draft and a send that answers after its box closed all read and
  write that copy, so a file that went can never come back beside it. Attachments, with their bytes, live here for this
  page only.
- **This tab's sessionStorage** keeps one record per owner, `ds.composer-draft.v1.<owner>` (registered in
  `sessionIdentity.IDENTITY_RECORDS`). Per draft: its text, when it last changed, the seeds already placed in it, and per
  attachment only `{ id, name, inboxPath?, owned? }` (`owned`: this box stored that inbox copy itself). **Never
  bytes.** Saves wait for a 400 ms pause in typing (one timer, local only: nothing here calls the network) and run at
  once on `pagehide` and when the page is hidden. Every storage call is in try/catch; past 1,000,000 characters, or on a
  full quota, the oldest drafts leave storage first (never the screen). Anything read back is sanitized.
- **After a reload** a surface rebuilds what it can from the refs: a Comic Studio photo already in the comic's inbox
  comes back by its path (if the inbox still has it), and shows the inbox copy. Everything else is named in `lost`, and
  the box says so once, calmly, by the name its chip showed: "“notes.pdf” wasn’t kept when the page reloaded. Add it
  again." (a long paste is "“Pasted text” …", never its internal file name).
- **A draft clears** when its box sends it (exactly the words and files that went), after **seven days** without an edit,
  and on an **account change**: `forgetOtherIdentities` drops the other owners' drafts from memory and storage, and a
  late write for an owner who left (a reply that answers after sign-out) is ignored. Deleting a chat drops its draft.
- **A question from the file reader** that waits for an answer is kept beside the drafts, `ds.reader.asks.v1.<owner>`, by the
  same rules (`services/reader/waitingAsks.ts`). One that is not sent joins the draft of its chat (`changeComposerDraft`).
- **No owner** (a test, the QA scenes): the box gets a memory slot of its own that goes with it, exactly as plain
  component state did.
- `withPrefill(draft, add, last)`: words go after the draft on a new line (a blank line between). The same words already
  at the end are not added twice, and a prefill takes the place only of the previous prefill while nobody has typed
  ("Change page 2: " then "Change page 3: "), keeping the person's words before it.

## Comic Studio

- `StudioComposer` reads its text and attachments from the draft (a drop-in for its two `useState`s). Comic Studio
  provides the owner (`DraftOwnerContext` in `ComicStudio`).
- **Leaving the comic** (My comics, Library, Images, a recent comic, the API keys page): the words and every photo
  already in the inbox stay. A photo still preparing or uploading cannot finish without its box, so it leaves the draft
  and is named next time ("“cat.jpg” was still uploading when you left. Add it again."). Kept photos drop their
  revoked `blob:` preview and show the inbox copy (`urlFor(inboxPath)`), or their own data. A photo this box uploaded
  keeps that on itself (`owned`, also through a reload), so taking it out of a draft that came back still deletes its
  inbox copy; a reused copy never is. The box lets go of the comic when it unmounts (the store keeps only its codec, for
  a late save), so a session that opens many comics holds none of their docs.
- **Sends:** a free turn clears the box at once as before; a refused send puts every word and photo back into the draft
  even if the box has gone meanwhile. A queued note clears once `send()` says it was queued, also after the box closed.
- **Seeds** (a new comic's idea, the assistant's notes for the Director, `ComposerSeed`) are recorded in `seeds`, so a
  draft gets each seed once: coming back to a draft that holds the notes (even edited, or cleared by hand) never adds them
  again. The notes seed also carries each note by id (`parts`): a note the assistant saved after the draft took the
  earlier ones goes in on its own, after the words, so no note and no heading is ever there twice. The notes still wait
  in `assistantStory` until a message goes (`keepUntilSent`).
- **Prefills** (`composeInStudio({ text })`: Breakdown's "Change page 3: ", "Add a page after…", "Change the cover: ",
  Recap's "Art style: ", the empty state's starters) go through `withPrefill`. `append: true` now means the person's own
  words coming back (`keepFailedWords`, `keepRefusedInComposer`): always after the draft, never replaced by a later
  prefill.
- **Edit on a failed message** (`ConversationPane`): `StudioComposerHandle.restore({ text, attachments, inboxPaths,
  attachmentTargets })` puts its words after the draft and its photos and files back as chips: inbox photos by path,
  inline ones and scripts with their data, each photo still assigned to who it was. The box's caps hold; what does not
  fit is named. Then the failed bubble goes (`dismissPendingMessage`).
- The options card's own answer keeps its draft per comic and card; it goes on Send, comes back on a refusal (also
  after the comic was left), and goes when a choice answered the card.

## Chat

- `AIChatPlatform` renders `<ChatConversation key={activeSession.id}>`: a switch mounts the next chat fresh, so a draft,
  its files, an open title editor or an Improve undo never follow into another chat (nothing can be sent to, or rename,
  the wrong one). Each chat's own draft comes back from the store when you return to it.
- **Send** (`ChatComposer.sendFromBox`): the composer gives the user turn its id (`onSend(text, files, { turnId })`;
  `handleSend` uses it and returns `false` when it refused). The words and files leave the draft at once. A `false`, or
  a failure for a turn the chat does not hold, puts them back (after anything typed since); if the chat already holds
  that turn (`hasTurn`), nothing comes back. This is the fix for PR #296's open review note: a pasted-text file
  restored on remount is never sent twice, because the remounted box reads the same store and the file is no longer in
  it, and a late answer is reconciled by turn id.
- **A new chat** lives only in memory until its first message, so a chat with a draft counts as in use: when Chat opens
  again (after a visit elsewhere, or a reload) on a chat that was never stored but still has a draft, it opens that chat
  again, blank, under the same id, with its words; and synced history arriving never drops it.
- **A message that waits for the answer in front of it** (`useQueuedMessage`) is kept with the draft (`waiting`). Leaving
  the chat puts it back in the box; so does a reload, before anything typed since. It is never sent by itself after either.
- A seed (`seedText`) is in the box from its first frame, after any draft (`initialText`). `dreamstream:compose`
  (Chat home's starters, a Learning path step) goes through `withPrefill` like Comic Studio's prefills: after the
  draft, taking only an untouched prefill's place; `append: true` (a handoff) always goes after and stays.
- Improve applies its polish only while the draft is still the text it polished, and only while that chat is on screen
  (a polish that answers after a switch leaves the chat the person left as they wrote it).
- A draft that comes back (a switch, a reload, a refused send put back, a prefill) is measured before it paints: the box
  opens as tall as its words, never one line with a scrollbar.
- A chat file's bytes stay on the page: after a reload the file is named, not restored.

## The assistant

The question box keeps its draft per identity (`assistant` / `thread`), like the thread itself
(`services/assistantThread.ts`): a visit to Chat or a comic (the assistant unmounts there) and a reload keep it; sending
clears it; a sign-out drops it with the thread.

## Left out

- Attachment bytes across a reload (storage never holds them); the box names each one instead.
- Chat's edit-a-sent-message box, Page Studio, an options card's multi-select picks, and the photos of a failed message
  that "Send anyway" replaces (its notice already says to add them again).
- The API keys chip still opens the keys page with a page load (`useStudio`); the draft survives it (`pagehide`).

## Tests

- `services/composerDrafts.test.tsx`: remount and A→B→A, two boxes on one draft, a write after the box closed, the
  first-frame seed, the debounced save, `pagehide` / hidden flushes, the reload round trip (never bytes), seven-day
  expiry, malformed storage, blocked storage and a full quota, a deleted chat, another account, `withPrefill`.
- `components/comicstudio/conversation/StudioComposer.drafts.test.tsx`: words and an uploaded photo through a remount
  and a reload, a photo still uploading named, per comic and per account, the Ask sheet's own draft, a late refusal
  after leaving, a seed placed once and a newer note added on its own, a photo back from a draft that still deletes the
  copy it uploaded (and keeps a reused one), prefills that append (and replace an untouched prefill), Edit restoring
  photos and files with their assignments.
- `components/chat/ChatComposer.drafts.test.tsx`: A→B→A with a pasted file, the title editor not following, a reload
  naming the file (as "Pasted text"), the box's height for a draft that comes back, a polish that answers after a switch,
  `dreamstream:compose` after the draft, the pasted file never sent twice through a remount and a late confirmation, a
  refusal bringing it back once, a late failure for a held turn bringing nothing back, a waiting message back in the box
  after a reload.
- `components/chat/AIChatPlatform.drafts.test.tsx`: a chat switch in the real platform mounts the next view fresh; a
  deleted chat's draft goes; a new chat's draft comes back with its chat after a remount and a reload (and synced history
  keeps it), while an empty new chat does not.
- `components/UniversalAssistant.drafts.test.tsx`, `components/comicstudio/conversation/cards/OptionsCard.drafts.test.tsx`.
