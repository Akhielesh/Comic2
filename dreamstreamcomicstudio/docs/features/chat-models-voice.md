# Chat: models, handoffs, voice and Listen

What decides which model answers a chat and what the chat shows about it, how other parts of the app hand a draft or
a file to Chat, what "Talk by voice" opens, and how Listen reads a reply. The composer's layout and the Enter rule are
in `chat-composer.md`; dictation itself is in `voice-dictation.md`.

## Which model answers, and what the chat says

One rule decides the model of a message (`resolveRequest` in `components/chat/AIChatPlatform.tsx`, with
`services/chatModelResolve.ts` `applyLockedChatModel`):

| The chat | Who answers | The chip and the header pill | Features (pictures, Reasoning, context meter) |
| --- | --- | --- | --- |
| Pinned to its own model | That model, always (a Settings lock never replaces it) | Its name and service | That model's |
| Auto (or no pinned model) with a model locked in Settings | The locked model | The locked model's name, "Locked · <service>"; the pill reads "Locked · <name>" | The locked model's |
| Auto, nothing locked | Auto's pick per message (`pickAutoModel`) | "Auto", with who answered last ("best per message" in a new chat) | Auto's (below) |

- **Auto takes pictures** (`services/chatFeatures.ts` `deriveAutoFeatures`): Auto can see pictures when one of the
  models it may pick from (in scope, from the chat's Auto source when it has one; image generators excluded) reads
  images. A message that carries a picture, this turn's or one in the history sent with it, then goes to one of those
  models: Auto picks among them only and tells the recommender the turn needs vision
  (`services/chatSuggest.ts` `recommendModels(…, { vision: true })`), even when the words never say "image". Until the
  model list loads, or where no such model is in scope, Auto says it cannot take pictures, as before.
- **Auto is Auto.** A chat request says how it is routed in its body (`services/chatRouting.ts`: `routing`, and by name
  "Lock to one provider" and "Preferred default source" from Settings). The app-wide text model of the comic tools is no
  longer sent with it: left over from a library pick, it pinned every Auto chat to one model.
- **A source that cannot answer** (no key, switched off under Sources, its key turned down, a model that does not chat
  or cannot see the picture) hands the turn to one that can (`server/src/ai/turnSource.ts`), and the reply says so in
  one line: who answered, and on whose key or usage. A service that fails in the middle of a turn hands over the same
  way, once, before any words are shown (`server/src/ai/standIns.ts`), and stays on the purse the turn was held for: the
  person's own keys, or DreamStream's. Free only never becomes a paid call. Never left: a Settings lock, and **Only the model I chose** (a checkbox in the model picker, kept with the
  chat).
- **On a card's button, for one turn:** "Retry with Auto" goes past a Settings lock, and "Allow a paid model for this
  message" lets a paid model see a picture while Free only stays on.
- **No key:** when the locked model's service has no usable key, the chip reads "Locked · no key" (with a key icon,
  at every width) and the pill's detail "<service> · no key", instead of failing at Send.
- **The selector hidden in Settings** (Settings → General → "Show model selector in chat" off): the chip is not shown,
  and every way to choose a model, "Branch + new model" and a connected-data notice's "Use a standard model" when it
  needs a choice, opens Settings on General, whose first section is Model (`openModelChoice`). The picker is never
  asked for while it is hidden (that showed nothing, locked the page's scroll, stopped Escape closing the phone
  drawer, and popped the picker up later), and hiding the selector clears any request already made.

## Handoffs into Chat

- **The Library's "Use in chat"** always opens a NEW chat with the open chat's settings (tools, sources, model choice),
  never a blank chat that happened to exist (it could carry any model). A picture handed to a chat that could not see
  it (pinned to a model that cannot, Auto limited to a service with no model that can, or no model at all) opens the
  new chat on Auto over every service instead. The file travels with the chat as a composer prop
  (`seedAttachment`), so it is attached as the composer opens.
- **"Ask the chat" and "Add to calendar"** from QuickFinder (select text anywhere, or right-click) are queued
  (`services/chatStorage.ts` `queueChatSeed`, in sessionStorage so a reload on the way keeps it), never a timed window
  event: Chat takes the queue once its chats are loaded from IndexedDB however long that takes, and whenever something
  is queued while it is open.
  - Coming from another view (a cold open, Home, Library…): a new chat with the words as its draft. The last chat, and
    its draft, are untouched.
  - Reading a chat already: the words go after that chat's draft (`dreamstream:compose` with `append`), keeping the
    conversation's context.
- **In Comic Studio** the menu's "Ask the chat" reads "Ask the Director" and writes into the Director's composer, after
  its draft (`composeInStudio`), so the person stays in the comic and the Director knows which comic it is about. "Add
  to calendar" and the inline answer's "Open in full chat" still go to Chat (they need its calendar tools).
- Chats started on purpose (New chat, a handoff, a voice entry) survive the background cloud merge while still empty
  (it drops untouched placeholders when real history arrives).
- Home's starters, Dashboards' "ask", the palette's ask and the Gallery's "Try" hand their words over the same way
  (`composerSeed`), so they are in the box from the composer's first frame.

## QuickFinder's right-click

`components/QuickFinder.tsx` listens for `contextmenu` on the document. It stays out of the way when:

- the event's default was already prevented: a surface answered the right-click with its own menu (a timeline clip,
  a page card, an Android long-press, which fires `contextmenu`);
- the target is inside `[data-no-quickfinder]`: Comic Studio's board (`BoardPane`), the book timeline
  (`BookTimeline`), the classic reader's page art (`ComicReader`: the cover, the scroll grid of panels and pages,
  each flip page's art) and the whole v4 reader layer a signed-in person reads their own comics in
  (`StudioComicReader`, around `PublicComicReader`; `PaperTurnSurface` is untouched). The browser's own menu comes
  back there, so a reader can Save or Copy an image.

A text selection still gets the slim pill everywhere. Dialogs (the page editor, the immersive reader) were already
skipped.

## Talk by voice

The landing's "Talk by voice" (`AUTH_WORKSPACE_PATHS.voice`, `/?view=chat&voice=1`; `StudioDirectory` and the studio
guide) asks Chat for one voice entry.

- **Read once** (`services/voiceEntry.ts`): the first look takes `voice=1` out of the address bar
  (`history.replaceState`, keeping the entry's state), so a later visit to Chat, a reload, or the sign-in return never
  repeats it. A guest who signs in first keeps it until Chat opens.
- **A voice chat:** a new chat with spoken replies on (`ChatSession.spokenReplies`, where the browser can speak), whose
  composer opens on a **"Tap to talk"** sheet: a 96 px round mic button (focused), one line of help, and "Type instead"
  (or Escape) to close it and go to the box. The browser opens the microphone only from a gesture, so the tap starts
  the composer's own take inside that tap (`DictationButton`'s `controlRef`) and moves the focus to the mic, which
  now reads "Finish dictation" (the sheet closes, and focus must not fall to the page). The words land in the box for the person
  to send (sending spends, so a take never sends by itself here); in a voice chat focus then moves to Send rather than
  the box, so a phone keyboard does not spring up. On a short screen (under 600 px tall: a 320×568 phone, any phone on
  its side) the sheet is one row, a 44 px mic with "Tap to talk" and "Type instead", with its help kept as the mic's
  description: stacked, it took about 270 px, more than a phone on its side has under the chat's header, and pushed
  the box and Send off the bottom of the screen.
- **Spoken replies:** the answer that was being written when the chat's generation ends (a new one, or an earlier one
  retried in place) is read aloud once, if it finished normally (it has its response time) and the chat is on screen
  (Listen's `autoPlay`). An answer the person stopped, a cut-off or failed one and a notice are never read by
  themselves, and coming back to the chat never reads one again. While it is on, a chip above the message box says
  "Reads answers aloud" and turns it off; "+" turns it on again. Other chats never asked and show neither. Starting a take stops a reading (the mic must not hear it).
- **Where the browser cannot listen** (no microphone API), the landing does not offer "Talk by voice" (only "Start a
  chat" / "Open chat"), and Chat shows no sheet (`services/dictation/support.ts`, which imports nothing).

## Listen

`components/chat/ReadReplyAloud.tsx` with `services/readAloud.ts`, speaking through the app's one speech channel
(`services/speech.ts`, `voice-dictation.md` § Speaking back): starting one reading stops any other (another reply, a
comic's Read to me, a speaker on choices), and the mic stops it. Comic Studio's Director replies have the same Listen.

- **Only when the answer is finished:** only the answer being written now hides Listen (`ChatMessageView`'s
  `generating`, from `ChatConversation` `generatingTurnOf`: the assistant turn the running generation started last,
  after the person's newest message, while it has no response time). Every other answer, the last one while an earlier
  one is retried, a stopped answer, a notice or an older saved one, keeps Listen and any reading of it while another
  streams. A reading stops only on Stop, when its reply leaves the screen, or when another version of the reply is
  shown (`resetKey`), never because the reply re-rendered.
- **Plain spoken text** (`toSpokenText`): a fenced code block is "Code block."; inline code is its text; a link reads
  its words, a bare address its site's name; an image its alt text; headings, list items and table rows end as
  sentences, and a table reads "Header: cell, Header: cell." per row; emphasis, quotes, rules, HTML, citation markers
  ([1], [^n]) and footnote lines go.
- **Sentence-sized pieces** (`speechChunks`, at most 220 characters, Intl.Segmenter sentences with a fallback): each
  starts when the last one ends, so Stop is immediate and a long reply never stalls.
- **Language** (`readAloudLang`): the reply's own when its text makes it clear (its script: Cyrillic, Greek, Hebrew,
  Arabic, Devanagari, Thai, Hangul, kana, Han; or the common words of English, Spanish, French, German, Portuguese,
  Italian and Dutch), in the reader's regional form when the browser lists one; else the browser's language; else the
  page's `lang`. A word several of those languages use often ('de', 'en', 'la', 'a', 'in', 'is') counts for each of
  them, so only words of a language's own decide, and a tie is unsure (the browser's language reads it): a short
  Spanish reply full of 'de' and 'en' is no longer taken for Dutch, nor a short English one read in the browser's
  Spanish voice. A bare address keeps the sentence's full stop after it, so the pause stays. Only voices on this device are used (`pickReadAloudVoice`: the exact locale, then the same language).
  When the reply's language is clear and no local voice speaks it, it says "Install a <Language> voice on this device
  to listen to this reply." rather than read it in the wrong accent.
- **The action row:** Retry, Copy, Listen, .md, .zip, Playground, Branch and the version arrows (and the person's own
  Copy and Edit) are 24 px tall with a mouse and 44 × 44 on touch (`REPLY_ACTION`), with no `::after` hit area spilling
  onto the ratings under the row; Listen is named by its visible word ("Listen", "Stop"), with a title that says what
  it does. Branch's menu opens above its button.

## Tests

- `services/chatFeatures.auto.test.ts`: Auto's vision, and the vision need with a picture.
- `components/chat/ChatModelChip.locked.test.tsx`: "Locked · <service>" and "Locked · no key".
- `tests/e2e/overflow.spec.ts` on the QA scene `chat-voice`: the locked chip's name is not cut at 320 px. A phone
  shows a lock beside the name; "Locked · <service>" joins it from 640 px, and "Locked · no key" shows at every width.
- `services/chatHandoff.test.ts`: the seed queue (order, once, storage blocked) and the voice flag read once.
- `components/QuickFinder.menu.test.tsx`: a prevented right-click and `[data-no-quickfinder]` get no menu (the latter
  keeps the browser's), and "Ask the Director" in the studio. `components/ComicReader.studio.test.tsx`: a right-click
  inside the v4 reader gets no QuickFinder menu and keeps the browser's.
- `components/chat/ChatComposer.voice.test.tsx`: "Tap to talk" starts the take in its tap, the one-row sheet on a short
  screen (its help still the description), Type instead / Escape, no
  sheet without a microphone, the "Reads answers aloud" chip, focus to Send after a voice take, the Library picture in Auto,
  and a handoff appended after the draft.
- `components/chat/AIChatPlatform.models.test.tsx` (the real platform over a fake IndexedDB): the Library picture in a
  new Auto chat sent to a model that sees, also from an Auto chat limited to a service with no model that sees; the hidden selector opening Settings, no stale picker; the lock in the pill,
  features and request; a pinned chat keeping its own model; a seed queued during a slow load; a seed while the
  Library is open; the voice entry read once.
- `components/chat/ChatConversation.spoken.test.tsx`: a voice chat reads the answer that just finished once; a typed
  chat never does; coming back to the chat does not read it again; a stopped answer is never read, nor read again when
  the next answer fails; a retried earlier answer is the one read, while the last answer keeps its Listen.
- `components/chat/DictationButton.test.tsx`: a take started through `controlRef` has the focus on the mic ("Finish
  dictation").
- `services/readAloud.test.ts`, `components/chat/ReadReplyAloud.test.tsx`, `components/chat/ChatMessageView.listen.test.tsx`:
  the spoken text (a bare address keeps its sentence's full stop), pieces, language (short Spanish, French and
  English replies on a Spanish or French browser; a tie goes to the browser) and voice; no stop on a re-render, stop on
  another version; autoPlay once; Listen hidden only on the answer being written, a reading of a stopped answer going
  on while a follow-up streams; the action row's sizes.
- `components/comicshost/landing/StudioDirectory.test.tsx` and `StudioGuide.test.tsx`: "Talk by voice" only where the
  browser can listen.
- `qa/app/scenes/chat-voice.tsx` (new): a voice chat answered by a locked model, with the "Tap to talk" sheet, the
  "Reads answers aloud" chip and one finished exchange, in the layout smoke's app scenes.
- The layout smoke's Chat scene (`qa/app/scenes/chat.tsx`) no longer needs the three `chat-reply-*` known failures (the
  Listen name, the action row's size and its overlap with the ratings on touch); they are removed from
  `tests/e2e/allowlist.json`. Checked with `node scripts/layout-smoke.mjs --project smoke-320x568 --project
  smoke-1440x900 -- --grep @app`: every app scene, light and dark, 0 findings (none new, none allowlisted).
- The voice scene on a touch screen in Chromium at 320×568, 320×640, 360×740, 568×320, 740×360, 852×393, 1024×768
  and 1440×900: "Tap to talk", "Type instead" and Send all on screen, no sideways scroll; the one-row sheet under
  600 px of height leaves the thread 40 px at 568×320, 97 px at 740×360 and 130 px at 852×393.
