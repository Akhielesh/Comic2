# Table read: the cast performs your script (TR-1)

Owner decision 23. A Table read is a performed reading of the finished script: a distinct AI voice for each character
and a narrator for the title, captions and sound effects, each line acted to its moment. It is made only when the
owner taps **Approve** on a sheet that shows what it will make and what it costs. It is never made by default, by the
Director, or as a step of a plan of work.

## Where it is offered

- **Read tab → Table read** (`data-action="table-read"`), once the story is settled: the page plan approved or a page
  drawn (`shared/comic/tableRead.ts` `tableReadOffered`). The sheet is `components/comicstudio/tableRead/TableReadSheet.tsx`.
- **The Director** may offer it with `offer_table_read` (the reader tool group, `server/src/comic/tools/reader.ts`). The
  tool only adds one chip, "Hear a table read" (`open_reader {tableRead: true}`), which opens the sheet. It is not
  offered while an approval, an unapproved plan of work or a draft is open, before the story is settled, when no voice
  key can record for this person, or with the flag off. It never records and never spends.
- The run's end message carries an "Open Table read" chip (the same client action).
- **Young and simple creators** read plain words everywhere it is offered: the Read tab's button is "Hear your story"
  (its title "Hear your story read by a cast of voices"), the sheet's title and intro are plain, and both chips read
  "Hear your story".
- With `COMIC_TABLE_READ` off (the kill switch; default `all`, `caps.tableRead`), the Table read button is the device's
  free Read to me with "Flag this line", exactly as before.

## The sheet

| State | What it shows |
| --- | --- |
| offer | The cast: each member's name and their voice in two plain words ("Mira — bright, lively"), with a short list of other voices to pick from (free: `table_read_voice`; no preview call and no sample assets, words only). "N lines · about M minutes · K voices" (the edition named when it is not the comic's own language), the cost through `useCostFormat` (a share of usage for DreamStream's allowance, never $ or cents), **Approve** (ink) and **Not now**. "Nothing is recorded until you approve." |
| ready | "Your table read is ready" and **Listen**. |
| changed | "N lines changed since it was recorded. Only those are recorded again." **Update N lines · cost** and **Listen** (unchanged lines play the cast; changed ones the device's voice). |
| recording | "Recording the table read — 34 of 120 lines" with a progress bar (the doc's run, kept current by the attach stream; no timer) and **Stop**, which stops only the recording (`table_read_stop`), never a Director turn or the pages drawing beside it. |
| no key | Nothing can record for this person (`caps.tableReadKey` false: an own-key person without a Gemini key, or no platform Gemini key for DreamStream's allowance). One calm line says why ("A Table read needs a Gemini key: add yours in Settings → API keys…", or "The voice cast isn't available right now…" for the allowance), nothing paid is offered, and the free reading stays: **Read it aloud on this device** (the device's voice with Flag this line), or **Listen** to a recording made before. |

Young and simple voices read "Hear your story read by a cast of voices." A refusal from the server (no voice provider,
the story not settled, not enough credit) comes back on the tap itself (the stream's closing `done` carries `refused`
for `table_read` and `table_read_redo`, `routes/comic.ts` `REFUSAL_REPORTED`) and shows in one calm line on the sheet;
nothing is spent. A spend that must wait for an approval in the chat (a price that grew past the quote, a spending
limit) says so on the sheet: "This waits for your approval in the chat, with its cost."

**Who can record** is the server's own rule (`tableReadKeyOf`), sent with the caps the studio loads
(`caps.tableReadKey`, `withTableReadKey` in `routes/comic.ts`'s caps). **The quote** uses the voice model the server
records with: `COMIC_TTS_MODEL`, when it names one, reaches the client as `caps.tableReadModel`, so the price the sheet
binds is the price the server checks (no stale-quote approval for a dearer model).

## Casting and acting (shared/comic/tableRead.ts)

- **The script** is the cover's title and tagline, the Meet the cast plate when the book shows it, then every page in
  page order, its panels in visual reading order (`readingOrder.ts` `panelReadingOrder`), each panel's lines as written.
  `scriptLinesOfPage` is the one per-page walk: Read to me's `narrationScript` builds on it, so the reader and the
  recording never disagree. A translated edition reads its own words (`localizeDoc`).
- **The cast**: the narrator (Sulafat, "warm, calm", unless picked otherwise) and each character with a line, in cast
  order, each with a distinct voice from the provider's 30 prebuilt voices. A stored pick always wins; otherwise the
  character's own words choose the range and age (`castHints`: "girl", "grandpa", "6", "old") and a hash of the comic
  and the character picks among the free voices, so a comic casts the same way on every device. The cast a run records
  with is stored (`tableRead.cast`), so a character keeps their voice from then on.
- **Acting**: each line gets one short direction: its kind (a whisper is whispered, a shout shouted, a thought inward, a
  sound effect performed as a sound, a caption narrated, the title announced), the panel's mood ("the moment feels
  giddy") and the character's own way of talking (`Character.voice`).
- **Current or changed**: a recording is current while its hash (words, kind, voice, direction, language) matches.
  Editing a line, recasting a voice or changing a mood makes only those lines changed.

## Recording (server/src/comic/tableRead/run.ts, actions/tableRead.ts)

- `table_read {lang, quotedUsd}` records the edition's missing and changed lines. It is refused from a Director turn, a
  plan of work's step and any unconfirmed ask. `runFeatureAction` gates it like every feature spend: the quote binds (a
  price that grew past it asks again), a budget cap asks, and the balance check runs on the Gemini key that records
  (`ActionHandler.payer`).
- `table_read_redo {lang, keys, quotedUsd}`: "Do these lines again" on the flags strip under the reader (flagged lines
  the cast recorded, at most 40). A small direct ask that states its cost and starts at once; the balance check still
  stops it. Only the flags heard in the edition on screen are offered (a flag remembers its edition), and they leave
  the strip only once the redo ran: a refusal (no credit, no key) or a wait for an approval keeps them, with the reason
  on the strip.
- `table_read_voice {id, voice}`: free.
- `table_read_stop`: free. Stop on the sheet stops only the recording running in this session (its own
  `AbortController`). The session's Stop (the activity line, `cancel`) stops it too, along with everything else.
- The run stores the cast with a 5-minute lease, holds the quote as spend under way, checks once per process that
  storage takes a recording (a tenth of a second of silence; storage that refuses stops the run before any paid call),
  then voices up to 3 lines at a time: reserve, voice (retried twice with back-off on 429, 5xx, a dropped connection or
  a time-out), settle to what the line used, store its WAV, and land its clip on the doc (four at a time). Every line
  outcome, landed or failed, renews the lease once less than half of it is left (no timer), so a slow or failing
  stretch never lets it lapse while the run still works. Progress is the live line. **Stop** lets the lines already
  being voiced finish and keeps them; nothing new starts and only what was made counts. A line the provider refuses
  costs nothing and is named ("2 lines could not be recorded just now; Table read offers them again"). No more credit
  stops the run and keeps what was recorded. A restart after the lease ends the run (`session.ts` `recoveryOps`) and
  keeps every recorded line. A re-recorded line's old audio is removed.
- **Tidy**: at a run's end and on a voice pick, recordings nothing reads any more go (`staleTableReadClips`): the clips
  of lines gone from an edition's script and every clip of an edition the comic no longer has; their files are removed
  once the doc no longer names them. Lines on trashed pages keep theirs (a restored page finds them). A deleted line
  brought back later is simply recorded again when the owner approves.
- One spend entry per run (`kind: 'table_read'`, "Table read: 34 lines"), and one assistant message.

## The voice provider (server/src/comic/tableRead/voice.ts)

Gemini text-to-speech through its REST `generateContent` (`responseModalities: ['AUDIO']`, a prebuilt voice), with the
direction in front of the words ("Whisper, quietly and close: Over here"). The model is `COMIC_TTS_MODEL`, default
`gemini-3.8-flash-tts`. The key is the comic's Gemini key (`keys.ts`): the platform's for DreamStream's allowance and
admins, the person's own for an own-key account; an own-key person without one is told "A Table read needs a Gemini
key" and nothing is spent. One small module, so another provider can take its place later.

## Audio and storage

The provider answers 24 kHz 16-bit mono PCM (or a WAV). Each line is stored as one WAV
(`server/src/comic/tableRead/wav.ts`): no pure-JS encoder is installed and the backend adds no dependency for this.
Recordings live in the private bucket at `u/<user>/p/<project>/audio/<id>.wav` (`shared/comic/imagePaths.ts`
`isAudioPath`, `AssetStore.saveAudio`). They are owner-only: `collectAssetPaths` lists them (GC keeps them; the owner's
`/urls` signs them for 5 minutes), they are never in the public snapshot (built by construction) and History never
rewinds them (`TOP_LEVEL_SECTIONS.tableRead: 'excluded'`). **SQL**: `server/sql/comic_private_audio.sql` (test:
`server/sql/tests/comic_private_audio.test.sql`) adds `audio/wav` to the private bucket's allowed types. Until it is
applied, the run says "The Table read can't save its recordings yet" before any paid call.

## Listening

Listen opens the owner's reader reading aloud (`ImmersiveReader.tableRead.clipFor`). While any planned page is still to
draw, the plan reader (`StoryboardReader`) opens instead, so the whole recorded script plays, not only the drawn pages;
once every page is drawn the normal reader plays it. Plain "Read the plan" stays as it was (the device's reading, no
flags): only a reader opened to listen has the recording and Flag this line. Read to me's machinery stays: the narration bar, the guided camera, the spoken
balloon, right to left, Skip sound effects, Space and Media Session. A line with a current recording plays it through
`services/speech.ts` `playClip`: one shared audio element (unlocked inside the first tap for iOS) in the same owner slot
as the device's speech, so the cast and the device voice never talk over each other. The speed is the playback rate
(the pitch kept). The next line is fetched ahead (`preloadClip`, a blob URL). A line with no current recording is read
by the device's voice, or skipped where the device has no voice for its language (never read by a voice of another
language); a recording that will not play falls back the same way. A
reader opened to listen waits until the recordings are signed. Recordings are signed only while such a reader is open.
"Flag this line" stays; Send to the Director stays.

## Editions

The sheet works on the edition on screen. Each edition has its own clips, offered and charged separately; the cast is
shared (the voices speak every language).

## Not in this release

- **Readers hear the cast** in shared and public readers: it needs the recordings copied into the publication lane,
  the snapshot allow-list and a public player. Shared and public readers keep the device's free Read to me.
- Voice samples in the sheet (words only; a preview call would spend).
- Compressed audio (WAV until an encoder can be added).

## Proof

`shared/comic/tableRead.test.ts` (order, acting, right to left, offered, cast stable and distinct, hints, current and
changed, hashes, older comics, price and its launch rate), `server/src/comic/tableRead/run.server.test.ts` (refused from
the Director, a plan step and the kill switch; the stale quote; no own Gemini key; recording, changed lines only, a
refused line, transient retries, Stop, no credit, storage refusing, Do these lines again, a voice pick, recovery,
`offer_table_read`, WAV and provider answers), `components/comicstudio/tableRead/TableReadSheet.test.tsx` (the sheet's
states, governed people see no $, Approve sends the price shown, the clip lookup),
`components/comicstudio/immersive/useNarration.clips.test.ts` (playback rate, preload, the one owner, fallbacks, an
edition the device cannot speak), `components/comicstudio/board/ReaderTab.castTableRead.test.tsx` (Listen on a partly
drawn book plays the plan reader, plain Read the plan has no flags, a refused redo keeps its flags, flags of another
edition, no voice key, plain words), `server/src/routes/comic.routes.test.ts` (a refused Approve and redo come back on
the closing `done`; `caps.tableReadKey`). The server tests also pin Stop on the sheet leaving the session alone, the
lease renewed through a failing stretch, the tidy at a run's end, the key and model caps, and the plain chip.
