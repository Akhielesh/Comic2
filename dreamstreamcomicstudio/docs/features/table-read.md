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
limit) says so on the sheet: "This waits for your approval in the chat, with its cost." A dropped connection (the
phone slept while it recorded: the Approve's stream stays open for the whole run) shows nothing at all: the run carries
on on the server and the sheet's count and recordings show it once the studio catches up. A reason belongs to the state
it was said in and leaves when the sheet moves on (approved in the chat, recording, ready). The sheet works out its view
(the script walked, cast and priced) only while it is open; the Read tab walks an edition's script only while a reader
listens or flags are offered again.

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
- `table_read_redo {lang, keys, takes, quotedUsd}`: "Do these lines again" on the flags strip under the reader (flagged
  lines the cast recorded, at most 40). A small direct ask that states its cost and starts at once; the balance check
  still stops it. Only the flags heard in the edition on screen are offered (a flag remembers its edition). A flag also
  remembers the take it was heard in (`take`, the recording's `at`), and the tap stamps the take each line replaces and
  sends those `takes`: the server leaves out a line whose recording changed since ("Those lines were already recorded
  again. Nothing was spent."), so a second tap never records or pays twice. A flag leaves the strip once the comic
  shows its line recorded again (services/tableReadFlags.ts `retakenTableReadFlags`): after a redo that ran, also one
  whose answer the connection lost (the catch-up brings the new take), and after an Update. A line the redo could not
  record keeps its flag; a refusal (no credit, no key) or a wait for an approval keeps them all, with the reason on the
  strip. A dropped connection is no problem and shows none (owner decision 25).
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
`server/sql/tests/comic_private_audio.test.sql`) adds `audio/wav` to the private bucket's allowed types. It is
applied (2026-12-30); on a database without it the run says "The Table read can't save its recordings yet" before any paid call.

## Listening

Listen opens the owner's reader reading aloud (`ImmersiveReader.tableRead.clips`, tableReadModel `clipLookup`). While any planned page is still to
draw, the plan reader (`StoryboardReader`) opens instead, so the whole recorded script plays, not only the drawn pages;
once every page is drawn the normal reader plays it. Plain "Read the plan" stays as it was (the device's reading, no
flags): only a reader opened to listen has the recording and Flag this line. Read to me's machinery stays: the narration bar, the guided camera, the spoken
balloon, right to left, Skip sound effects, Space and Media Session. A line with a current recording plays it through
`services/speech.ts` `playClip`: one shared audio element in the same owner slot as the device's speech, so the cast and
the device voice never talk over each other. The element is unlocked for iOS inside a tap (`unlockSpeech`, and `Play`
again with recordings: `unlockClips`); its unlock is remembered on its own and only once the silent play was not
refused, and it works while the device's voice is reading a reply. The speed is the playback rate (the pitch kept).
Finding a line's recording signs nothing (`has`); the narrator asks for the link of the line in hand and the next two
(`clipFor`, `CLIP_AHEAD`), so only what is about to play is signed and renewed, never the whole book. A line whose link is
not signed yet, or ran out while the reader was paused, is `pending`: the narrator waits for it (up to `CLIP_WAIT_MS`,
8 s) and then plays the cast, instead of skipping the line or reading it with the device's voice. The next line is fetched
ahead (`preloadClip`, a blob URL). A line with no current recording is read by the device's voice, or skipped where the
device has no voice for its language (never read by a voice of another language); a link that will not play falls back
the same way for that link only (a renewed link is tried again). Recordings are signed only while a reader opened to
listen is open.
"Flag this line" stays; Send to the Director stays.

## Editions

The sheet works on the edition on screen. Each edition has its own clips, offered and charged separately; the cast is
shared (the voices speak every language).

## Readers hear the cast (shared and public readers)

The owner turns it on in the Read tab's **Reader look** ("Readers hear the cast", `reader.castAudio`; off by default,
shown while the cast Table read is on; free: the recordings already exist). It reaches readers at the next publish or
update ("changes since publishing" counts it, and a line recorded again since while it is on):

- **Publish** (`server/src/comic/publication/snapshot.ts` `planCastAudio`, `publication.ts` `copyCastAudio`): with the
  switch on and `COMIC_TABLE_READ` on, the current recordings of each published edition are copied into the
  publication's own opaque lane, `pub/<key>/audio-<sha12>.wav`, beside the published pages. Only lines readers get: the
  title, the tagline, the Meet the cast line and the lines of the published pages (a withheld page's never go out), and
  only recordings still current for the words being published, only from the comic's own private audio lane. A
  recording that cannot be copied is left out and the comic still publishes. The snapshot carries `castAudio`
  (edition → line → `{path, ms}` only: no hash, voice, cast or run), built by construction like everything else in it;
  the live doc never holds it. An update copies nothing again; an unpublish, a suspension and a new link remove or move
  the copies with the rest of the publication.
- **Only published comics serve audio**, at the rating the publish gate verified: the recordings exist publicly only
  inside a live publication, and shared links read the same snapshot. Read only: nothing a reader does writes, flags or
  spends.
- **The edge** (`api-proxy/src/publicComic.ts` `snapshotAudioPaths`) adds each recording's public URL to the payload's
  `urls`; a recording path outside the publication's prefix fails the whole payload closed, like any other path.
- **The reader** (`components/comicstudio/tableRead/castAudio.ts`, `PublicComicReader` → `ImmersiveReader.castAudio`):
  Read to me plays the cast for the edition being read, through the same narrator as the owner's (pending while a
  recording is fetched, just ahead of the voice, into a blob: the share page plays only same-origin, data: and blob:
  audio). A line with no recording, or one that could not be fetched, is read by the reader's device.
- **SQL**: `server/sql/comic_public_audio.sql` (test: `server/sql/tests/comic_public_audio.test.sql`) adds `audio/wav`
  to the public bucket's allowed types. Until it is applied a publish copies no recording (readers keep the device's
  voice).

## Not in this release

- Voice samples in the sheet (words only; a preview call would spend).
- Compressed audio (WAV until an encoder can be added).

## Proof

`shared/comic/tableRead.test.ts` (order, acting, right to left, offered, cast stable and distinct, hints, current and
changed, hashes, older comics, price and its launch rate), `server/src/comic/tableRead/run.server.test.ts` (refused from
the Director, a plan step and the kill switch; the stale quote; no own Gemini key; recording, changed lines only, a
refused line, transient retries, Stop, no credit, storage refusing, Do these lines again, a voice pick, recovery,
`offer_table_read`, WAV and provider answers), `components/comicstudio/tableRead/TableReadSheet.test.tsx` (the sheet's
states, governed people see no $, Approve sends the price shown, a dropped connection shows no problem, a reason leaves
when the sheet moves on, closed it works out nothing, the clip lookup signs one line at a time),
`components/comicstudio/tableRead/castAudio.test.ts` (readers' recordings fetched once, pending until they arrive, a
failed one is no recording, the edition read), `server/src/comic/publication/publication.test.ts` (Readers hear the
cast: off by default, on copies only the published current lines as pub/ copies, the kill switch, a failed copy, the
fingerprint), `api-proxy/src/publicComic.test.ts` (recording URLs, a recording outside the prefix fails closed),
`services/tableReadFlags.test.ts` and `services/speech.test.ts` (the clip player's own unlock),
`components/comicstudio/immersive/useNarration.clips.test.ts` (playback rate, preload, the one owner, fallbacks, an
edition the device cannot speak), `components/comicstudio/board/ReaderTab.castTableRead.test.tsx` (Listen on a partly
drawn book plays the plan reader, plain Read the plan has no flags, a refused redo keeps its flags, flags of another
edition, no voice key, plain words, a redo's takes, a dropped connection, a line not recorded keeps its flag, the
Reader look switch), `server/src/routes/comic.routes.test.ts` (a refused Approve and redo come back on
the closing `done`; `caps.tableReadKey`). The server tests also pin Stop on the sheet leaving the session alone, the
lease renewed through a failing stretch, the tidy at a run's end, the key and model caps, and the plain chip.
