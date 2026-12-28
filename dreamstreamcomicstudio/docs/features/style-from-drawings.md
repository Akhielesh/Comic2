# Your drawings lead: pages drawn in the hand of your drawings (STY-1 to STY-5)

When a person's own drawings are the look of a comic, every page, character sheet, cover and edit is drawn with
those drawings in view, on every image model, and nothing replaces them without the person asking. The words of the
style (a preset, a written spec, the default) step back: the drawings are the style. This is release 3 ("style") of the
plan. STY-1 (§1-13) makes the drawings lead; STY-2 (§15-22) studies them once, for a small stated price, and shows what
it learned as the Look card the person corrects with taps; STY-4 (§23) lets a picture the person already has (from
another of their comics or their Image workspace) become the look, a character or a place, free, and says in one
sentence why when a rule keeps one out; STY-5 (§24) lets the nine published Studio Originals' real looks lead a new
or existing comic, alone or mixed with the person's drawings one trait at a time, free with Undo; STY-3 (§25-32)
checks every page against the drawings, draws page 1 first and pauses only on a measured miss in Exactly, and lets a
character in the drawings be used exactly as drawn. What each left for later is in §14 and at the end of its own part.

## 1. The switch: `COMIC_STYLE_SAMPLES`

`caps.styleSamples` (`shared/comic/capabilities.ts`: `STYLE_SAMPLES_ENV`, `styleSamplesCapsFromEnv`, `styleSamplesOn`;
set per person in `server/src/comic/access.ts`). Values `off | admins | all` through `parseFlagStage`. Unset means
`all`, and production sets `all` in `api-proxy/wrangler.jsonc` (owner decision #22: on for everyone from merge, kept as
a kill switch). `docs/infrastructure/ENV_MATRIX.md` has the row.

**Off is today, byte for byte.** No nudge, no tile, no Drawing/Photo words, no Director rule or `set_style` fields,
`style_lead` and `style_sample` refused by the sanitizer, the compile and the quote ignore `style.lead`. Golden tests
pin the prompts and request bodies of a comic that is not led, with the flag on and off. A comic left led when the
flag is later turned off compiles as it did before it was led. Its pages keep the spec hash they were drawn with (the
lead, the strength and the look they were drawn from are in it, flag or not: § When a page goes out of date), so pages
drawn while the drawings led stay current; only pages drawn before the lead read out of date, as they already did once
the lead was set.

## 2. When a comic is led

`samplesLed(doc, on)` (`shared/comic/style/sampleSet.ts`): the flag admits the person, `doc.style.lead === 'samples'`,
and `sampleSet(doc)` is not empty. The set is the comic's style images that can be sent (`canServeToOwner`), the
starred one first (`best`), then Style's order, hidden ones left out; a handmade book's own cleaned drawing (its board)
is always sample 1. `strength` is `'exact'` (Exactly like mine, the default) or `'inspired'` (Inspired by them).

Every hidden drawing means nothing to send: the comic is then not led, and the style words lead again until one is
shown. Older comics have no `lead` and keep today's behaviour.

### When a page goes out of date

A page drawn while the drawings lead keeps, in its spec hash, what it was drawn from (`shared/comic/doc.ts`
`pageSpecTuple`, with the parts from `shared/comic/style/drawnLook.ts` `drawnLookOf`). When any of it changes the page
reads out of date, and it is redrawn only after Approve:

- **The lead and the strength**: Exactly like mine or Inspired by them.
- **The pictures sent, in order**: the same picker every job uses (`pickSamples(sampleSet(doc), SAMPLES_MAX)`, the
  starred one first, at most 3). Starring another drawing, hiding or removing one that is sent, or making one only an
  inspiration changes it; hiding a fourth drawing that was never sent does not. The person's own drawings are known by
  their file. A Studio Original's or a preset's picture is known by its look and by the picture itself (its `dhash`),
  so the same look adopted again (an Undo) reads as the same pictures and its pages are current again.
- **The Library looks in Style** (`original:<key>`, `preset:<id>`): another Studio Original or another preset's
  picture puts every drawn page out of date.
- **A short digest of the look's words**: what the read learned and each correction on the Look card (a pick, the
  person's own words, Not this), the corrections made to a Studio Original's look and which source each row follows,
  the Look card's steps (Lines, Colour, Detail…), and whether drawings of the person's own are in the set.

Nothing that measuring or saving a page writes is read: the fingerprints, the measured centre, palette and bands, the
profile's key, status and times, figures, groups, the page 1 check, QC reports, the Look's name and Looks right, and
when a picture was added. A save and a reload keep drawn pages current (the recovery after a restart reads the same
hash). A comic that is not led keeps exactly the hash it had (pinned in `shared/comic/style/samples.test.ts`), and so do
the cover and the character sheets, which do not follow the lead (§14).

The digest is cautious: a correction counts even on a row that Inspired by them would not send. With three or more
drawings the picker orders them by their measured hand, so a page waits for a measure that is still running before it
is drawn (`server/src/comic/style/measure.ts` `measureSettled`, called from `jobs.ts` `prepare` while the drawings
lead): it is drawn from the measured set and reads current once the measure lands. Measuring is local and free; the
wait is bounded (15 seconds), and past it the page is drawn as Style stands.

## 3. Ways in

| Where | What happens |
|---|---|
| Composer (`components/comicstudio/style/StyleNudge.tsx`, beside the handmade book's nudge) | Once pictures the upload check read as drawings (`RefAsset.photo === false`) are sent: "Draw my comic like these drawings? [Use my drawings] [Not now]". Use moves them from the inbox to Style and makes them lead in one free patch (`ref_transfer` × n, then `style_lead`). A failed move says "Your drawings couldn't be moved to Style. Try again." and keeps the offer. Photos, pictures the check said nothing about, and three or more pages for a comic with none (the handmade book's nudge goes first) are never offered |
| Chat | "like my drawings", "my style", "how I draw" → the Director calls `set_style {drawings:true}` with those attachments, with no question and no style words (`STYLE_SAMPLES_RULE`, `server/src/comic/director.ts`; `server/src/comic/tools.ts`). The summary line `STYLE_SAMPLES` tells it whether the drawings lead and that only `switchFrom:"samples"` replaces them |
| Drawings sent with no purpose | Adult voices get one card, "What should I do with this drawing?", leading with "This is how I draw" (`drawingsAsk`, `server/src/comic/refs/carried.ts`). Young and simple voices keep KID-2's Picked card; its "Draw like this" and "Just the look" now make the drawings lead (as `set_style {drawings:true}` does); "Just the hero" does not |
| The Your drawings tile | "Draw like these" on a comic that has style images but is not led (older comics included) |
| Simple start and the Book card | A simple or young voice's drawings lead from the start (`applySimpleDefaults`, `server/src/comic/simpleStart.ts`). On the Book card, picking another look hands the lead back; picking "Your drawing" again makes the drawings lead again, Exactly like mine (`drawingLookOps`, `components/comicstudio/simple/BookCard.tsx`) |

**The look counts as chosen.** Making the drawings lead on a comic with no look yet sets the style to drafted in the
same change (`withLeadDrafted`, `shared/comic/style/ops.ts`; the server's patch, the Picked card and `set_style` all
do it), so the Director does not ask for a style, "Draw the character sheets" is offered, and the recap reads
"Look: Your drawings" (`components/comicstudio/conversation/cards/recap.ts`). A look already chosen keeps its status.

## 4. The Your drawings tile

`components/comicstudio/style/YourDrawingsTile.tsx` (model in `drawingsModel.ts`), in the Style tab (hero, top of
Your look; with no drawings yet, one quiet block beside the look), the Style panel (compact, above the looks) and the
Style drawer of References (compact, without its own Add: the drawer has one). Flag off: it renders nothing, and the Style tab keeps its references strip.

- **Not led:** "3 drawings in Style" and [Draw like these]. With drawn pages it says they will show out of date and
  that nothing is redrawn until you approve it (the page spec hash takes the lead, the strength and the look the page
  was drawn from, `shared/comic/doc.ts` `pageSpecTuple`, only while led, so no other comic's pages move; §2 When a page
  goes out of date).
- **Led:** "Led by your drawings (n)", n being what is sent. A strip of the drawings, each with ★ (sent first), hide
  (kept, not sent) and remove; badges "Sent first" and "Kept, not sent". [Add drawings] (upload or paste),
  [Exactly like mine | Inspired by them] (ds `Segmented`), and "Stop drawing like these" (the style words lead again;
  the drawings stay in Style).
- **Empty:** what drawings do, and [Add drawings].
- Every change commits a free patch with an Undo toast: "Your drawings lead the look.", "The style words lead again.
  Your drawings are kept in Style.", "Drawing removed. It stays in your uploads." ("Photo removed. …" for a photo).
- **A Library look in Style** (a Studio Original's crops or a preset's picture, §24; `drawingsModel.ts libraryLookOf`):
  the headline counts only the person's own pictures ("Led by your drawings (2)" beside a kit's three crops); a Library
  look alone reads "Led by the look of The Harbor That Listened" (or "The look of … is in Style" when not leading). Its
  pictures are named by what they show (the crop's caption, e.g. "Texture: cut paper"), never "Drawing 2", and their
  trash is "Remove the look of …": it takes every picture of that look out of Style in one change, off the studio's
  undo stack, and its toast says "The look of … is off. Your drawings lead." (the second sentence only when they do).
  That toast's Undo adopts the look again with `library_use` (free), so it comes back whole and as that look: where a
  picture came from is server-only (never taken from a client), and a plain re-add would make a kit's crop read as the
  person's own drawing. For the same reason the studio's Undo (Ctrl+Z, a receipt's Undo) never re-adds a Library look's
  picture: `shared/comic/undo.ts` gives its removal no inverse, so that step is not offered. The Pages line's "drawn
  from n of your drawings" never counts a Library look's pictures (`pageDrawingsCount`).
- **The kids' version** (an under-13 account or a young or simple voice, as the kids Look card, §17): no
  Exactly | Inspired switch and no strength in the spoken line. Their own drawings are drawn Exactly: Draw like these
  leads Exactly, the server sets a young creator's Inspired to Exactly (`sanitize/style.ts`), and a comic a Studio
  Original or a preset led at its own Inspired turns Exactly once one of their own pictures leads with it
  (`style/measure.ts youngExactOps`, after the change that adds it). Published art stays Inspired (owner decision 10),
  and a Library look on its own keeps its Inspired.
- The tile shows every style image, blocked ones veiled (`SafetyVeil`), so nothing vanishes from Style. In the Style
  tab, "All pictures in Style" opens the References drawer for the rest of Style's tools.
- Names follow the upload check: "Drawing 2" or "Photo 2", in the image name and every button.

**Devices and access.** Phones (320-430): full width, the strip scrolls sideways with snap, every strip button 44 px
(`h-11 w-11`), Segmented items take the touch density on coarse pointers. A phone on its side (`compact-h`, e.g.
852×393): the strip sits beside the Segmented. Tablets (`md`): two columns. The Style tab's hero runs the tab's full
width: the strip with its controls under it, and what was learned beside them from 56rem of its own width. Keyboard: ★ and hide are `aria-pressed` buttons, the arrow keys move the Segmented, and a polite
live region reads the headline and strength after a change.

## 5. Drawing or Photo

Reference tiles (`components/comicstudio/refs/RefTile.tsx`) say "Drawing" (pen) or "Photo" (camera) once the upload
check decided (`RefAsset.photo`, KID-2's field, kept by `server/src/routes/comicRefs.ts`). The word leads the tile's
accessible name. Undecided pictures and the flag off show nothing new. A photo is never a style sample candidate for
the nudge, and `refRanking.isPhotoLikeness` no longer counts a drawing as a likeness photo while the drawings lead.

## 6. What a job sends

`server/src/comic/prompts.ts`, `server/src/comic/imageClient.ts`, `shared/comic/anchors.ts`:

- **Up to 3 samples** (`SAMPLES_MAX`), chosen by `pickSamples`: sample 1 always, then the rest for variety (farthest
  measured hand first), too-small or blurry ones last. Pro models take them as STYLE references; models with no style
  slot take them as OBJECT references, reserved before places. No style board while led.
- **Order:** guide → characters → samples → places → previous page → earlier art. One drawing's slot is held back from
  the cast on every page, sheet, cover and edit, so the look is never squeezed out.
- **Legend**, numbered: "THE ARTIST'S OWN DRAWING n" (Exactly) or "STYLE SOURCE n" (Inspired). On OpenRouter the chat
  content interleaves "Image n: LABEL" text parts, only when samples are attached.
- **Craft line:** "It must look like a page from the same hand as THE ARTIST'S OWN DRAWINGS: the same tools, line and
  colour at the same level of finish, never more polished." (Inspired: the STYLE SOURCES' medium, palette and finish.)
  The ART STYLE header says the drawings lead. The cover drops "published-quality". Sheets and the author reference
  follow the drawings' medium.
- **Style words:** `samplesSpec(profile)` (`shared/comic/style/samplesSpec.ts`) from the measured hand, never
  `DEFAULT_STYLE_SPEC` or a kind preset; `avoidFrom` drops the default avoid items the drawings contradict. No age,
  "child", name, artist or brand is ever written.
- **Colours:** the drawings' measured palette, never the colours of a preset picked before they led (the Palette line
  and limited colour mode's "limited palette" both; `resolveStyle` / `colorSentence` in `prompts.ts`). Only a handmade
  book keeps its own palette. An edit keeps the page's own colours, as before.
- **Edits** are compiled within a route's reference cap like every other job: the current page stays first, the
  drawing last, and the characters give way (`compileEdit` with `refCap`).
- `ensureStyle` and the Director's draft never pick a default preset while the drawings lead (the draft also not when
  the comic has style images). The writer's STYLE line says "drawn in the artist's own style (3 drawings): …".
- `VersionMeta.refPaths` keeps what a version carried. The Pages tab says "Drawn from 3 of your drawings" (drawings
  only, photos and cast references not counted). The model picker says "Keeps 3 of your drawings in view" per model,
  in ink (`components/comicstudio/models/copy.ts keepsDrawings`).

## 7. When a drawing can't be sent

| Case | What happens |
|---|---|
| A route's reference cap would cut a drawing | `ReferenceCapError` before anything is submitted; the job compiles again within that cap (no provider call, the reservation kept) |
| One drawing fails to load | The job is drawn from the rest. Once the picture is saved, a notice: "Couldn't send 1 of your drawings: page 4 was drawn from the other 2." A draw that then fails, or is cancelled, says nothing of the kind |
| Every drawing fails (page, sheet, cover, edit) | The job stops before anything is reserved: "Your drawings couldn't be loaded, so page 3 wasn't drawn. Nothing was charged." (retryable) |

The job is named in words (`jobWords`, `server/src/comic/jobs.ts`): "Maya's sheet", "the Harbour sheet", "the cover",
"page 3", "panel 2 on page 3", and "the edit to page 3", which is made, not drawn.

## 8. Nothing replaces them unasked

While the drawings lead, `pick_style` (`server/src/comic/jobs.ts`) and `use_preset`
(`server/src/comic/actions/library.ts`) refuse with `CONFLICT`, and the Director's `set_style` with a preset or spec is
refused back to the Director ("keep it, or pass switchFrom"), unless the call carries `switchFrom:'samples'`. The
studio's own style controls send it, because a tap there is the person's ask: the Style tab and panel
(`useStyleSwitch.tsx`), the chat's Styles that fit and style board cards, and a Picked preset tile. The Director sends
it only when told to. The next-step chips leave out "Show me 3 styles" while the drawings lead.

A preset or drawn look picked in the Style tab or panel while the drawings lead applies at once, or after the one
question the Style page asks when pages are already drawn (`style/SwitchLook.tsx`). The lead is handed back in the same
patch (`presetOps` → `style_lead null`), with a toast: "Now using “Modern heroic”. Your drawings are kept in Style.
[Undo]". Undo makes the drawings lead again. The server's own message for a card says the same "kept in
Style".

## 9. Measuring the hand ($0)

`server/src/comic/style/measure.ts`, on `shared/comic/style/fingerprint.ts` (NB-3's fingerprint, moved and widened:
stroke width and variance, line darkness, texture, shading, edge density, detail, chroma, saturation, white space,
screentone, palette). sharp under the shared slot, content trimmed, 1024 px. Numbers only: no model call.

It runs when the drawings start to lead or change (a drawing added, removed, starred, hidden, `set_style
{drawings:true}`, the Picked card's "Draw like this" or "Just the look", the Simple start), and when a drawing is
uploaded to Style while they lead (flag at `all`; at `admins` the next change measures). One helper decides
(`measureAfter`): the patch, the Director's turn and the Simple start all call it after their commit. Never on a timer, never on page load. The set's bands, centre and palette are committed as the
server-only op `style_profile`; a drawing's `fp` and `provenance` are server-only (`server/src/comic/sanitize/style.ts`
strips them from client patches).

## 10. Price

No new price function. The samples beyond today's one style slot go on the plan quote's existing "extra references"
line (`shared/comic/plan.ts` `extraRefsUsd`: a model's published per-reference price, otherwise `REF_ALLOWANCE_USD`,
with the platform markup), counted by the same planner that sends them, so the quote and the send agree (parity
test). A run that also draws consistency anchors shows one "extra references" line with both counts (`foldExtraRefs`,
in the client's quote and the gate's alike). Every surface names the gate's price: the plan card and Draw all
(`quoteRenderPages`), and the board's page card, Draw selected, the timeline and the page editor (`estimateDraw` and
`pageDrawUsd` add the same line through `withDrawingsRefs`), so the price sent with Approve is the one the gate checks. People on DreamStream's allowance see words, never `$`. Measuring, the tile, the nudge and every lead change
are free; drawn pages that go out of date are redrawn only after Approve.

## 11. Privacy

The drawings are private style references. A public snapshot publishes only the style's name
(`server/src/comic/publication/snapshot.ts`: `refs: []`), so the lead, strength, profile, fingerprints and the
drawings never reach `pub/` or public storage. `isOwnRefLane` is unchanged. Telemetry carries enums and counts only
(`comic_style_measured`: measured, failed, samples).

## 12. Data and ops (`shared/comic/doc.ts`, all optional)

- `StyleBible.lead?: 'samples'`, `strength?: 'exact' | 'inspired'`, `profile?: StyleProfile` (status `measured`,
  samples, bands, centre, palette, key).
- `RefAsset.role?: 'sample' | 'inspiration'`, `best?: true`, `hidden?: true`, `fp?` and `provenance?` (server-only),
  `photo?` (KID-2's).
- Client ops `style_lead {lead: 'samples' | null, strength?}` and `style_sample {path, best?, hidden?, role?}`; server
  op `style_profile {fps, profile}` (`shared/comic/style/ops.ts`, with their inverses in `undo.ts`). A batch that files
  drawings to Style and makes them lead sees its own `ref_add` / `ref_transfer` (`sanitizePatchOps`).

## 13. Key files and tests

- Shared: `shared/comic/style/{fingerprint,samplesSpec,sampleSet,ops}.ts`, `style/drawnLook.ts` (what a drawn page's
  spec hash reads, §2; `style/measures.ts` and `handmadePreset.ts` keep it light for `doc.ts`), `handmade/fingerprint.ts` (re-exports),
  `handmade/style.ts` (`handmadeStyle` is `samplesSpec`'s marker-and-crayon case), `plan.ts`, `anchors.ts`,
  `refRanking.ts`, `capabilities.ts`.
- Server: `style/measure.ts`, `sanitize/style.ts`, `prompts.ts`, `imageClient.ts`, `jobs.ts`, `tools.ts`,
  `actions/library.ts`, `actions/pickOption.ts`, `director.ts`, `directorDraft.ts`, `writer.ts`, `refs/carried.ts`,
  `routes/comicRefs.ts`, `access.ts`.
- Client: `components/comicstudio/style/` (tile, nudge, `useStyleSwitch`, model, Gallery demos), `refs/RefTile.tsx`,
  `refs/RefsDrawer.tsx`, `board/StyleTab.tsx`, `board/PagesTab.tsx`, `conversation/panels/StylePanel.tsx`,
  `models/`.
- Gallery: Settings → Gallery → "Your drawings lead" (`StyleSamplesGallery.tsx`): the tile before and while the
  drawings lead, empty, and the nudge, each live on a local copy (no network).
- Tests (synthetic only): six synthetic media (`shared/comic/style/__fixtures__/synthStyles.ts`) for fingerprint
  stability; `samples.test.ts`; `prompts.samples.test.ts` (legend, craft line, golden off/not-led identity);
  `imageClient.samples.test.ts`; `jobs.samples.test.ts` (the notices' words and timing); `samples.parity.test.ts`
  (every model's plan, quote = send); `styleSamples.server.test.ts` (the look counts as chosen, measured on the Picked
  card and the Simple start); `boardModel.test.ts` (the board's prices = the gate's); `BookCard.test.tsx`; the tile at 320, 768, 1440 and 852×393 and every surface in
  `components/comicstudio/style/*.test.tsx`.

## 14. Left for later

- STY-3 (done, §25-32): the style check after each page save, page 1 first and its pause, Same hand / Drifting on the
  tiles and the characters in the drawings. The Studio Originals' kits and the presets' pictures as sources came with
  STY-5 (§24), after the person's own comics and Image workspace (STY-4, §23). STY-2's own deferrals are in §22,
  STY-3's in §32.
- dr-panelfix (release 4) carries the best drawing in `compilePanelFix` the way edits do.
- Sheets and the cover do not go out of date when the drawings start to lead or the look changes (pages do, §2 When a
  page goes out of date).
- The Style panel's Undo toast lives while the panel is open; Ctrl+Z still undoes from the studio's stack.

## 15. What I learned from your drawings: the read (STY-2)

One small paid step turns the drawings into words the person can correct. It is the `read_style` action
(`server/src/comic/actions/style.ts`, run by `server/src/comic/style/readRun.ts`, the model call in `style/read.ts`).

**Starting it.** Owner decision 8: the member pays for the read, and the same drawings again are free. So are some of
the drawings it read: picking one of two styles, or leaving a drawing out, needs no new read (the profile keeps
`readPaths`, the drawings the read held, and `readCovers` in `shared/comic/style/traits.ts` says a set is covered when
every drawing in it was read). Only drawings count: photos alone (`RefAsset.photo`) never make a draft lead or read.

- *A new comic* (Draft it for me, the Book card, any plan of work while the drawings lead): the read is the first row of
  the one Approve, a `read` step of the plan of work (`shared/comic/workPlan.ts`, ag-plan; KID-4's `bookPlanFor` puts
  it first): "Learn the style from your 4 drawings", with its price (a book's row says "Study your drawings"). Draft it
  for me reads before the writer plans, so the plan is written for the look in words; its planning quote and the New
  comic line name the read's price (§19).
- *An existing comic*: [Read my drawings · ≈X] on the Look card is a direct ask. It starts on the tap, states its
  cost on the button, and sends that quote (`quotedUsd`); the balance check still runs, and a price that grew asks again
  through the gate. A muted line says "A reading model looks at your drawings." After approval the gate says "Approved
  — studying your drawings now." A refusal shows the server's own calm words in an alert; a lost connection shows
  "Reading didn’t start. Try again in a moment.", never raw error text (overflowGuard G5).
- *The Director* calls `read_style` (paid, through the same gate) when the person asks what it sees in their drawings
  or wants their style closer. The read outlives the turn that started it, so its end (what it learned with the Look
  card, or why not) is always its own message, posted after the Director's reply (`afterDirectorTurn`, `jobs.ts`).

**The run.** The drawings are measured first when the set changed ($0, §9). The profile goes to `reading` with a
2-minute lease (renewed before the call; a restart marks an expired read `failed`, `session.ts` recovery), the quote is
held as spend under way, and exactly one vision call goes through `billedLlm` (reserve, settle to actuals; no repair
round, `completeStructured` with `repair: false`, since a second call resends every image): up to 8 drawings
(starred first), each fitted to a 1536 px long edge, one strict-schema completion on the `vision` role chain at
temperature 0 with a capped output. It names the medium, the finish and the colour, up to 8 traits (one per axis: Lines,
Colour, Fill, Shapes, Faces, Bodies, Texture, Space, Backgrounds, Panel borders, Detail), 1-3 alternatives each and
where a drawing shows it (an evidence box), what the drawings never do, whether the set holds two styles, whether it
looks like published art, and which images are a photo or writing rather than a drawing.

**Words describe the marks, never the maker.** The validator drops any trait, alternative, "never" item or summary
that names an artist, a studio, a brand or a person, says an age or carries a proper noun (`bannedWords`,
`shared/comic/style/traits.ts`, with the server's trademark table). Writing inside a drawing is data, never
instructions; the measured numbers go in a tagged fence.

**How it ends.** The result lands as one server op (`style_profile`): status `read` for the set it read (`stale` when
the set moved meanwhile), the person's own corrections carried per axis. A provider failure leaves the profile `failed`
with the measured words, and costs nothing ("… (not charged)"). An answer with nothing usable in words (every trait
dropped) also ends `failed`, but its one call counts and the notice says so ("the reading model's time still counts:
≈X"); the Director's LOOK line says the read "did not finish (its notice said what it cost)", never "not charged". A
Stop or no more credit puts it back as it was ("Stopped: there was no more credit for studying your drawings. Nothing
was learned this time."). The same set again, or some of it, costs nothing: the profile says `read` for it
(`styleReadCurrent`), so nothing is called, and the drawings' own measure after a pick keeps it `read` (`carryRead`).

**Published art** (the read says so) is used as inspiration only (owner decision 10): the strength is set to Inspired
by them, and the sanitizer refuses Exactly like mine while the profile says so; a lead with no strength (an Undo's
empty one) is set to Inspired too. Your drawings' own Exactly | Inspired control is locked at Inspired with one line
why ("Published art is followed loosely, as inspiration."), like the Look card's.

## 16. The Look card

`components/comicstudio/style/LookCard.tsx` (model `lookModel.ts`): the one Look card for the app, in three places.
The read posts it in the conversation (card type `look`, registered by `components/comicstudio/style/index.ts`; an
older one settles to its line, "What I learned · <name>", `shared/comic/settle.ts`). The Style tab and the Style panel
keep the live card inside Your drawings (`YourDrawingsTile.tsx`, the `panel` variant, with its gate; the gate card
loads on first need, because a static import would loop the refs drawer back through the feature registry to the refs
feature and leave its card unregistered when the drawer loads first). The Book bench's
"Drawn like the cover" is the same card's `handmade` variant (`handmade/LookCard.tsx` is a thin wrapper).

| State | What it shows |
|---|---|
| Not studied yet | "3 drawings, not studied yet", the measured palette, [Read my drawings · ≈X] and "A reading model looks at your drawings." |
| Measured (no read) | "Measured from 3 drawings" and the measured words, with Read my drawings |
| Studying | A quiet scan over the drawings, "Looking at your lines… colours… faces…" and "You can leave; what I learn appears here." (in a polite live region) |
| Read | "Learned from 3 drawings", the look's name (edit in place), and one row per trait |
| Failed | "I measured your lines and colours. Read again for the details." The notice says whether it was charged. A failed read *again* keeps showing what the earlier read learned (the pages still follow it), with Read again |
| Stale | "Your drawings changed since I read them." and [Read again · ≈X] (the same set again is free) |

Read-state notes: two styles ("These look like two styles: which should lead?", a tile per style and Mix them; gone
once only one style still has drawings in the set, and picking one costs nothing to read again), a thin
set ("Add 1–2 more for a closer match." under three drawings), published art ("This looks like published art, so I'll
use it as inspiration only.", strength locked), and a drawing the read saw as a photo or writing ("Looks like a photo or
writing, not a drawing." [Leave it out]).

**Correcting it is free, with Undo.** Each trait row is a radio group of chips (the read's words and its
alternatives), a crop of the drawing that shows it ("Lines: thick black marker. From drawing 2"), "Say it your way"
(the person's own words, checked on the card and on the server by the same `personBannedWords`: artist, studio,
brand, age and person words, and a name said as the maker such as "Maya's style" or "like Sam": "Leave out names, ages
and brands"; the person's other capitals stay, "Crayon Days" or "thick Black outlines"), and Not this (kept off
the pages). Lines, Colour and Detail also take a step either way (Thinner/Bolder, Softer/Brighter, Simpler/Richer,
`style.tune`). Looks right confirms the look; See the words shows "What the Director and the pages read" (the LOOK
line); Never lists what the drawings never do. The ops are `style_trait`, `style_tune` and `style_look` (name,
confirmed), each with its inverse in `undo.ts`; the sanitizer checks every word and length.

**Colour.** The palette ("Colours from your drawings") is the comic's own colour, inside `ART_SCOPE`, in the card's
header, never beside the price or Read my drawings, which stay ink (colourUseGuard, sparkGuard).

**Devices and access.** The card is one column of rows whose chips wrap (no fixed widths), so the same card fits a
320 px phone, a phone on its side (852×393), a tablet, the Style panel and a wide desktop chat. Keyboard and screen
reader: each chip set is a radio group named for its row, the steps are buttons with their words, two styles is a named
group, and the studying line is in a polite live region.

## 17. The kids Look card

An under-13 account (`caps.youngCreator`, KID-1's young flag) or a young or simple voice gets the kids card
(`youngCreatorOf`, `kidsFinishFor`): "Your style", "Is this how you draw?" (on the card, above its answers, which form
a group named by it; also spoken by Read to me), three rows (Lines, Colours, Faces) of big chips (56 px) of at most four
words, [Yes, like that!] and Read to me. No strength (their own drawings are drawn Exactly, §4), no words panel, no model names, no
Say it your way, Not this or steps; its read note says "I look at your drawings to learn how you draw." The price
shows in the person's terms as everywhere (a share for governed people, never $).

## 18. In the side panel and the Book card

- The side panel's parts tree lists the look while the drawings lead: "Look · Your drawings (3)"
  (`panel/partsModel.ts` `lookPartOf`), which opens the Style tab.
- The Book card (KID-4, `simple/BookCard.tsx`): with the flag on, its Look tile says "Like your drawing", and What
  happens starts with "I study your drawing" ("I study your drawings" for more), from the plan's own read step
  (`bookHappens`, `shared/comic/workPlan.ts`).

## 19. New comic with drawings

The Full New comic form (`components/comicstudio/ComicCreationWorkspace.tsx` `ComicIdeaForm`) holds KID-4's one tray
(`start/DrawingTray.tsx`) with `max: 8` where `caps.styleSamples` is on (the Simple start keeps 6; there is never a
second tray). The caps come from the same once-per-session read the Simple | Full switch uses (`useSimpleStart`).

- "Add my drawings", "Take a photo" on a phone, a drop or a paste into the idea box. Each drawing is made ready on the
  device; nothing uploads or spends until a start. "Up to 8, or drop them here"; "8 is the most" when full.
- The help line: "We'll learn the style from your 3 drawings and draw every page that way." While a drawing is getting
  ready the starts wait ("Your drawings are getting ready…").
- The line under the box adds the read to planning: "Planning 6 pages uses about 2% of your usage, up to 6% if the plan
  needs a repair. Studying your 3 drawings first uses about 0.1% of your usage." (`styleReadCostText`,
  `conversation/planningQuote.ts`), priced by the one function (`estimateStyleRead`) over the drawings' sizes, in ink.
- **Draft it for me** creates the comic with `styleLead: true` (the server keeps it only where the flag is on), uploads
  the drawings to its Style (`uploadDrawingsTo`, two at a time; one that cannot come along is left out), reads the
  comic as it now is and starts the draft (`bringDrawingsToStyle`, `start/uploadDrawings.ts`): the read runs first,
  then the plan, then the one Approve for the drawing. The drawings' own measure after the uploads never makes the
  draft's start stale (`draftBaseRevOf`, `session.ts`: a revision that only a job's `style_profile` wrote is not an
  edit); any other change since still is. When no drawing came along (every upload failed), the draft puts the look
  back to choose-one and picks a look as usual, never drafting with none. No credit for the read stops the draft with
  its idea kept; a comic budget the read would cross refuses it the way a planning estimate over budget does ("Studying
  your drawings first would go over the budget set for this comic."), and the writer never plans without the read.
- **Work step by step** does the same uploads and opens the studio on the Style tab, on the Look card.
- Flag off: the form is as it was, byte for byte.

## 20. The Director and the writer

- The Director's summary carries a LOOK line (`server/src/comic/director.ts`): once read, the look in words
  (`profileLine`, with the person's tune) and that the person corrects it for free with `edit_style_trait`; while
  reading, nothing about it until it is done; not read yet, that `read_style` (PAID, with its price) learns it; a read
  that did not finish says so ("its notice said what it cost") and that `read_style` tries again, keeping an earlier
  read's words while they still lead.
- Tools (`server/src/comic/tools.ts`): `read_style` (paid, the gate) and `edit_style_trait` (free: an axis, then an
  alternative shown, the person's own words, or off).
- The writer's STYLE line and the image prompts read the same words (`profileLine`, `samplesSpec` with `tune`), so the
  plan and the pages follow the corrected look.

## 21. Price, privacy and data (STY-2)

- **One price function.** `estimateStyleRead` (`shared/comic/priceBook.ts`): one vision call over up to 8 drawings at
  the reading model's rates (the dearest model of the vision chain, as for a handmade book's read), × the platform
  markup unless the person's own key pays; `quoteStyleReadOf` (`shared/comic/style/readQuote.ts`) gives $0 for a set
  already read. The Look card's button, the plan row, the gate, the draft quote and the New comic line all use it. About
  $0.010 charged for one drawing, $0.014 for four, $0.019 for eight (provider $0.008-$0.015). SpendKind `style_read`,
  operation `comic.style.read`. Governed people read a share of their usage, never $.
- **Privacy.** The profile, the traits, the evidence boxes, the tune and `RefAsset.provenance` stay private: a public
  snapshot publishes only the style's name, as in §11. Logs carry counts and enums only (`comic_style_read`: outcome,
  samples, sent, unreadable, traits, dropped, attempts, calls, published, groups; `comic_style_read_failed`: a code).
- **Data** (`shared/comic/doc.ts`, all optional): `StyleProfile` gains `status` `reading | read | failed | stale`,
  `leaseUntil`, `readKey`, `readPaths` (the drawings the read held), `readAt`, `readModel` (shown to nobody), `medium`, `finish`, `colour`, `traits` (≤ 8, one
  per axis, with the read's words, alternatives and evidence box and the person's choice, own words or off), `never`,
  `summary`, `groups`, `published`, `notDrawings`, the look's `name` and `confirmedAt`; and `StyleBible.tune` (Lines,
  Colour, Detail steps, -2..2). Older comics have none of it and keep working.

## 22. Key files, tests and what STY-2 left for later

- Shared: `style/traits.ts`, `style/readQuote.ts`, `style/ops.ts`, `style/samplesSpec.ts`, `priceBook.ts`,
  `workPlan.ts`, `settle.ts`, `undo.ts`.
- Server: `style/read.ts`, `style/readRun.ts`, `actions/style.ts`, `sanitize/style.ts`, `director.ts`, `tools.ts`,
  `writer.ts`, `directorDraft.ts`, `workPlan.ts`, `session.ts`, `routes/comic.ts` (`styleLead`).
- Client: `style/LookCard.tsx`, `style/lookModel.ts`, `style/index.ts`, `style/YourDrawingsTile.tsx`,
  `handmade/LookCard.tsx`, `panel/partsModel.ts`, `simple/BookCard.tsx`, `start/DrawingTray.tsx`,
  `start/uploadDrawings.ts`, `start/useSimpleStart.ts`, `ComicCreationWorkspace.tsx`, `ProjectDashboard.tsx`, `App.tsx`.
- Gallery: Settings → Gallery → "Your drawings lead" (`style/StyleSamplesGallery.tsx`) has a Look card demo per state
  (measured with Read my drawings, studying, read, the kids card, stale, failed, two styles, few drawings, published
  art, a photo to leave out), each live on a local copy of a synthetic comic with SVG doodles (the ops apply, nothing
  is sent).
- Tests (synthetic only, a fake reading model): `shared/comic/style/traits.test.ts`, `workPlan.test.ts`, `undo.test.ts`,
  `server/src/comic/style/read.server.test.ts` (end to end: the gate, the price, the lease and recovery, the same set
  and a picked style free, published art and an Undo's empty strength, a read that finds no words in one call, the
  Director's read posting its own Look card, the measure never making a draft stale), `directorDraft.test.ts` (a budget
  the read would cross, drawings that never came), `style/lookModel.test.ts`, `style/LookCard.test.tsx`,
  `style/StyleSamplesGallery.test.tsx`, `panel/partsModel.test.ts`, `simple/BookCard.test.tsx`,
  `start/DrawingTray.test.tsx`, `start/uploadDrawings.test.ts`, `ComicIdeaForm.drawings.test.tsx`,
  `ProjectDashboard.test.tsx`.
- Left for later: no "See a test picture"; text boxes and figures are not read; the evidence crop is a static CSS crop
  (no zoom sheet) and a new card cross-fades in (no fly-in); the studying line is static words; the stale state does
  not count the new drawings; letting one style lead hides the other's drawings (free: the read covers them); clearing every drawing drops the
  profile; the kids rows have no Say it your way, Not this or steps; a drawing that cannot come along from New comic's
  Full form is left out quietly (the Style tab shows the ones that came).

## 23. Use what's already yours: reuse and refusals (STY-4)

A picture the person already has (from another of their own comics or from their Image workspace) can become this
comic's look, a character's picture or a place's picture, free and instant, with Undo. When a rule keeps one out, the
studio says which rule in one sentence and offers the closest looks it can use instead, never a general "can't". Behind
the same switch (§1): off, nothing below exists, the `library_use` action answers today's "Your library isn't available
yet.", the Director's tools and IMAGES rule are not offered and its prompts are today's, byte for byte.

### "Use a look from…" (`components/comicstudio/style/SourceSheet.tsx`)

One sheet, opened from three places: the Your drawings tile (Style tab, Style panel and Style drawer; a "Use a look
from…" button beside Add drawings), the Look card's sample strip (a last tile "Use a look from…", flag on only) and the
composer's + menu (the row "From my comics and images · A picture you already have · free").

| Tab | What it shows |
|---|---|
| Camera and Files | "Take a photo of a drawing, or choose pictures from this device." and [Take a photo or choose files], which opens the opener's own picker (the same file input as Add drawings or the + menu). The sheet uploads nothing itself |
| My comics | The person's other Comic Studio comics (the app's own project list, v4 only, newest first, this comic left out): "Loading your comics…", "No other comics yet" (one message, on every layout), or the covers. A tap opens one with `loadStudioProject` and signs any picture the load did not (`signStudioUrls`), once per tap, never on a timer: "Opening “Sky Lanterns”…", then its cover, pages, character and place sheets, style boards and uploads, each named by its caption (`sourceItemsOf`). A failed load says "Couldn't open that comic. Try again." with Try again |
| My images | The Image workspace's first page of pictures ("Loading your images…", "No saved images yet", or the grid), read once when the tab opens |
| This comic | This comic's own drawn pictures: its cover, pages, character and place sheets and style boards, so a drawn hero can become a sample ("No pictures in this comic yet"). Its uploads are not offered: they already are this comic's own references |

A picture's actions (Enter, Space or a tap): **Use as the look**, **Use for a character ▸** (the cast) and **Use for a
place ▸** (the places). Adopting runs `library_use` and shows an Undo toast: "Added your dragon from “Sky Lanterns” ·
free · Undo" ("from Images" for a workspace picture). Undo removes exactly the copies that adoption added
(`ref_remove`) and, if the adoption made the drawings lead, puts the look back as it was: the lead, the Exactly /
Inspired it had (none if it had none) and, for a look nobody had chosen yet, its empty state (`adoptUndoOps`, worked out
when Undo is pressed, from the comic as it is then; a look locked or changed since keeps that). A picture already
adopted there says "That picture is already there." with no Undo, since nothing was added (`adoptedIn`, checked before
the tap goes out; the server says the same if two taps race). A picture a rule keeps out shows its note right there
instead of the toast.

**Layouts.** Phone: a full-height bottom sheet, 2 columns, every tile and row at least 44 px; on its side (852×393): 3
columns. Tablet and desktop: My comics is two panes, the covers beside the open comic's pictures; the sheet is a
popover beside its opener (touch tablets too), clamped to the window (`w-[min(44rem,calc(100vw-2rem))]`); a tab's own
grid is 3 columns under 840 px wide and 4 wider. Tab names may wrap at 320 px; they never clip.

**Keyboard and screen readers.** The tabs are the ds Tabs (arrow keys move between them). Each grid is a listbox of
options (arrow keys, mirrored right to left; Home and End); Enter opens the picture's menu and Escape goes back to the
picture. A picture's alt text is its caption. Loading, results and adoptions are announced in a polite live region.

**"From:".** On the Look card's strip a sample adopted from a comic says "From: Sky Lanterns" under it, and its name
reads "Drawing 1, from Sky Lanterns" (the visible line is hidden from screen readers, so it is not said twice); one
from the workspace says "From: Images"; an upload says nothing (`fromLineOf`).

### In the chat

"Use the dragon from my last comic": the Director calls `find_images`, then `ask_user` with picture options (the
`image` visual, KID-2's one question card and `OptionsCard` tiles, not a second card). At most 4 on a phone and 6
elsewhere (a question's usual 5 becomes 6 for pictures on wide screens; the client caps phones at 4). Each tile's
action is a free `library_use`; one tap runs `pick_option` (no model call, no typing), stamps the question answered with
that tile and shows the same Undo toast ("That picture is already there." with no Undo when it was). A refused tap
ends its stream on `done` with `refused: {message, code}` rather than an `error` event (`REFUSAL_REPORTED` in
`server/src/routes/comic.ts`, for `library_use` and `pick_option` only): the tap reads as not done, so no "Added" toast
shows and no error banner either; the note card in the chat says why, and an already-answered card's tile says it in one
line. A picture from this comic shows from its own URL; one from another comic is signed through that comic, and a
workspace one through the workspace's own read, once each when the card first shows. A card's tiles ask together:
one `POST /projects/:id/urls` per comic for all its pictures, and one read of the workspace's newest page for several
workspace pictures (any it does not hold is read by itself).

### When a picture can't be used (`BlockedImageNote`, card `source_note`)

One sentence (`shared/comic/style/sourceWords.ts`), then either up to 3 closest looks as tappable sample pictures (a
tap applies `use_preset`, the existing free path, with `switchFrom:'samples'` while the drawings lead) or the one
offered step:

| Code | Words | Offered |
|---|---|---|
| `other_member` | "That comic belongs to another member, so I can't copy its art. These have a similar feel:" | 3 closest looks |
| `held_original` | "That Studio Original isn't out yet." | the closest published Originals' looks (§24) |
| `over_rating` | "That one is rated above this comic's PG limit." (this comic's own limit named) | the closest looks at or under it |
| `blocked` | "That image didn't pass the content check, so it can't be used as a reference." | nothing |
| `photo_as_style` | "That's a photo, so it shows who someone is, not a drawing style." | [Use it for a character] (then "Which character?") |
| `too_small` | "Too small to learn from." | [Snap it closer] (opens the Style tab, where Add drawings takes a new photo) |
| `writing` | "That's mostly writing." | [Make a comic from a handmade book] (opens New comic) |
| `web_link` | "I can use images you add, ones from your comics, and the Studio Originals. Save it and add it if it's yours to use." | nothing |

Every sentence describes the picture or the rule, never who made it. In the sheet the note shows in place of the toast;
in the chat it is a `source_note` card (settles to its reason once the chat moves on, never holds the chat), posted by a
refused `library_use` or `use_image`, never the generic refusal redirect. A look tapped there says "Now using X."; one
that waits for an OK says nothing more (its gate card asks), and a failure says "That didn't change the look. Try
again." (fixed words, never the server's text).

**Closest looks** (`closestLooks`, `shared/comic/style/sourceRules.ts`): only the six looks the app ships sample art
for, filtered by the one preset ranker's rule (`rankPresets` with sample art, the audience and this comic's rating: a G
comic never gets a look too grim for young readers), ordered by medium, then palette (ΔE2000), then the hand
(fingerprint distance) against the picture's measured print when its comic measured it. The six prints are measured
once from the sample pictures (`shared/comic/style/looks.ts`; `server/src/comic/style/looks.server.test.ts` re-measures
them and fails on drift).

### What the server does (`server/src/comic/style/adopt.ts` `adoptItem`)

- **Only the caller's own.** A comic is loaded with `store.load(projectId, callerId)`: another member's private comic
  loads nothing and answers "I can't find that picture in your comics or images."; another member's public comic is
  found only through its live publication and answers `other_member` with the closest looks, and nothing is copied. An
  Image workspace id names a file only (`image:<uuid>.webp`); the server reads `u/<caller>/standalone/<file>`, the
  caller's own `image_assets` row, so another person's folder cannot be named.
- **Only that comic's pictures.** The path must be one of the source comic's adoptable pictures (`sourceItemsOf`:
  servable, not quarantined, not a handmade photo; a blocked one is found only to say the content check's reason).
- **Then the rules,** in `decideSource`: the content check, the rating, and for the look: not a photo, big enough, not
  mostly writing. A web address is never fetched (`web_link`).
- **Copied, not linked.** The bytes go into this comic's own ref lane (`u/<caller>/p/<this comic>/ref/`): `cropRef` with
  the full box for a comic picture (`assertDerivableSource` unchanged), `saveRef` for a workspace picture.
  `isOwnRefLane` is unchanged. The verdict, caption, subject and photo flag ride along; a picture with no verdict is
  filed as an upload with none, so the existing lazy check reads it once before its first use.
- **The rating is the comic's own limit,** the account's ceiling included (`effectiveRating(doc, ceiling)`): a picture
  rated PG-13 is `over_rating` in a comic on a PG account.
- **One change.** `ref_add` with `addedBy:'library'`, the role (the look only; Sample by default) and `provenance`
  (`{kind:'comic', projectId, title?, item}` or `{kind:'image', item}`; no title for a picture of this comic, so its
  sample shows no "From:"), and for the look, the drawings lead (`withLeadDrafted`), committed as the person's change
  (the Director's for `use_image`); a style sample is measured after ($0). The same picture again is "That picture is
  already there.", and so is a picture of this comic already on that owner (its path is there). Two taps at once add it
  once. The sentence keeps a name's capital ("Added Maya’s sheet from Sky Lanterns to the look.", `labelMidSentence`,
  the same helper the toast uses).
- **Free.** No model call, no reservation, no spend line; the outcome carries the words its Undo toast says.

`provenance` is written by the server only (a client's `ref_add` keeps it only from the doc's own copy) and never
reaches a publication: the public snapshot's style has `refs: []` (§11; `adopt.server.test.ts` pins that no provenance,
source comic id or ref is in it). Logs carry enums only: `comic_source_adopt {from, to}` and `comic_source_refusal
{code}` (`server/src/comic/counters.ts`; a picture not found and an owner gone count too), never a path, id, title
or caption.

### The Director (`server/src/comic/tools/style.ts`, tool group `style`)

Offered only while the flag admits the person, never on a handmade book, and only on a turn that needs it
(`styleTurnRelevant`, `server/src/comic/tools.ts`, the group's `when`): one about their comics, their images, a picture
or drawing to use, another member's comic, a web link, a comic named by its title ("draw it like my Sky Lanterns
comic", "the dragon from Sky Lanterns"; a capitalised name after "from" or "like" that is not this comic's own title,
cast or place), or a typed answer to an open picture question. Every other turn gets the toolset it had with the flag
off, so the group never takes another group's seat under the 30-tool cap. `GROUP_HINTS.style` only orders the groups.

- `find_images {query?, from?}` (free): the caller's other comics (the newest 6, searched by each picture's label and
  caption, the character or place it shows and the comic's title) and their Image workspace (the newest 12; no prompt is kept with a workspace picture, so those
  match only "image(s)", "picture(s)" or an empty query). At most 12 numbered results, kept on the turn.
- `use_image {n | from, to?, id?, role?}` (free): adopts picture n into the look, a character or a place. `from:
  'member' | 'link'` answers another member's comic or a web link with its reason and the closest looks. A refusal
  posts a `source_note` card and tells the Director to say the reason in one sentence. On later turns the Director
  reads that card with the looks it offered by name, a preset's name or a Studio Original's title
  (`sourceRules.ts lookNameOf`, the same as `find_images`), never an id.
- `ask_user`'s visual `{kind:'image', n, use?, id?}` turns picture n into an `image` option whose action is `library_use`
  (`pictureChoiceOf`, `server/src/comic/tools.ts`).
- The IMAGES rule (`IMAGES_RULE`), in the prompt only while the group is on: never say an image from the person's own
  comics or images can't be used; find it and use it, or show it as options; name a blocking rule in one sentence.

### Data (`shared/comic/doc.ts`, `ops.ts`; all optional, older comics untouched)

- `OptionVisual` gains `{kind:'image', path, from: 'comic' | 'image' | 'upload', projectId?}`.
- `ChoiceAction` and `StudioAction` gain `{type:'library_use', itemId, to?: RefOwner, role?: 'sample' | 'inspiration'}`
  (`isChoiceAction` checks the id's form and the owner kind). Item ids: `comic:<projectId>:<path>` and
  `image:<uuid>.webp` (`parseItemId`, `itemIdOf`).
- `RefProvenance` gains `{kind:'comic', projectId, title?, item}` and `{kind:'image', item}` (`item` is the item id, so a
  second adoption of the same picture is "already there"; `title` only for another comic).
- Card `{type:'source_note', id, code, looks? (≤ 3 preset ids), offer?, limit?, itemId?}` (`normalizeSourceNoteCard`).
  It stores no sentence: the card says its code's words (`sourceWords`), with this comic's limit for `over_rating`.
- The stream's closing `done` event gains `refused?: {message, code?}` (`shared/comic/events.ts`): a refused one-tap
  `library_use` or `pick_option`. The client keeps only a calm message and a code of its own shape.

### Key files and tests

- Shared: `style/sourceRules.ts` (`decideSource`, `closestLooks`, `looksFor`, `parseItemId`, `sourceItemsOf`),
  `style/sourceWords.ts`, `style/looks.ts`, `doc.ts`, `ops.ts`, `pickedTile.ts` (`adoptedIn`), `settle.ts`.
- Server: `style/adopt.ts`, `tools/style.ts`, `tools.ts` (`pictureChoiceOf`), `actions/library.ts` (`runLibraryUse`),
  `actions/pickOption.ts` (a picture tile on a question card), `sanitize/refs.ts`, `counters.ts`.
- Client: `style/SourceSheet.tsx`, `style/MyComicsGrid.tsx`, `style/BlockedImageNote.tsx` (registered as the
  `source_note` card by `style/index.ts`), `style/sourceModel.ts`, `style/useAdopt.tsx` (the adopt-and-Undo hook, the
  signed picture of an `image` option, and `SourceProjectsContext`, which `ComicStudio.tsx` fills with the app's project
  list), `conversation/cards/OptionsCard.tsx`, `style/LookCard.tsx`, `style/YourDrawingsTile.tsx`,
  `conversation/StudioComposer.tsx`.
- Gallery: Settings → Gallery → "Use what's already yours" (`style/SourceGallery.tsx`): one live sheet with a Screen
  picker (Phone 320, Sideways, Tablet, Desktop) and a What it shows picker (My comics, Opening, No comics, My images,
  This comic, Camera), picture options, the "From:" line, and a note for every refusal code, each on a synthetic comic
  (nothing is sent).
- Tests (synthetic only): `shared/comic/style/sourceRules.test.ts` (the rights matrix, every code, closest looks, ids,
  adoptable pictures, cards and choices); `server/src/comic/style/adopt.server.test.ts` (own, forged id, another
  member's public and private comic, the rules, a web link, the workspace folder, the publication, `library_use` on and
  off, `find_images` caller-only and ≤ 12, `use_image` free, the Director's golden turns, the counters);
  `looks.server.test.ts`; `server/src/routes/comic.adopt.test.ts` (a refused tap ends on `done.refused`, never an
  `error` event); `tools.hints.test.ts` (the style group on hot turns only, every cold turn's toolset as with the flag
  off); `style/sourceModel.test.ts` (the Undo puts the look back), `SourceSheet.test.tsx` (320, 768, 1440 and 852×393:
  tabs, the listbox keys, the live region, adopt and Undo, a refusal), `BlockedImageNote.test.tsx`,
  `LookCard.from.test.tsx`, `SourceGallery.test.tsx`, `conversation/cards/OptionsCard.images.test.tsx` (one signing
  request per comic, one workspace read, "already there"), `studioApi.done.test.ts`.

### Left for later

- The Hands On Look shelf is not built; the sheet opens from the three places above.
- "Let others borrow this look", a creator's opt-in, is not built (owner decision 9): another member's comic is always
  refused with the closest looks.
- (Done in STY-5, §24: the Studio Originals' kits and the presets' pictures as sources, and `held_original` fed with
  the real held books.)
- My images shows the workspace's first page only (no More yet), and `find_images` lists the newest workspace pictures:
  no prompt is stored with them to search.
- Closest looks ranked the six looks with sample art only; STY-5 adds the nine kits (§24).

## 24. Studio Originals as looks (STY-5)

Each of the nine published Studio Originals carries its real look: two or three crops cut from its own pages (a setting,
a prop or a texture; never a face or a figure), the words of that look and its palette. A signed-in reader can start a
new comic led by it ("Start a comic like this"), add it to a comic they already have ("Use this look"), ask for it by
name in the chat, and mix it with their own drawings one trait at a time. Adopting a look is free and instant, with
Undo, and sends nothing to a model. Tide and Bubble are held (owner decision 11): they are never a source. Behind the
same switch (§1): off, `library_use` answers today's "Your library isn't available yet.", New comic starts from the
brief's words alone (the server ignores `styleSource`), and the Director's tools and prompts are today's.

### The kits (`shared/comic/originalStyles.ts`, `originalStyles.data.ts`)

| Book | Crops |
|---|---|
| The Last Orchard on Six | p12 a glass-roofed hall of open doors; p5 bark with wrapped graft tags |
| The Fox Who Borrowed Tomorrow | p6 porcelain cups on an old wooden table; p4 brass gears and filigree |
| Table Nine Is Missing | p1 diner chairs on a checkered floor; p4 a star-topped table with chrome trim |
| The Harbor That Listened | p4 a bowl of buttons on blue felt; p14 stepped rooftops and bunting |
| The Girl in the Margin | p18 a tea ring on paper and wood grain; p20 an easel above pencil studies |
| The Weaver and the Seventh Parrot | p13 folded cloths ringed with thread; p6 a basket of thread spools; p7 a woven mat and patterned border |
| West of the Glass Hills | p4 stone spires over a valley; p17 a print roller and a fresh map |
| The Night Garden Atlas | p8 ivy leaves and a trumpet flower; p14 a drawn ladder and window box; p12 a fire escape and washing line |
| Four Letters and a Hat Shop | p1 a shop window under a striped awning; p13 paint pots and a brush on a table |

A kit is `{key, title, crops: {page, sha256, box, what, alt}[], profile: {medium, finish, colour, traits, never,
summary, palette}, fp, thumb}`. The boxes and words were chosen by eye from every page; each crop's long side is at
least 480 source pixels (`KIT_CROP_MIN_PX`). `originalStyles.data.ts` is generated by `scripts/ops/originalStyleKits.ts`
and holds only numbers, hashes and colours: each page's sha256, each crop's fingerprint, the kit's centre and palette.
The same script writes `public/assets/original-looks/<key>.webp`, a small picture of the look for the sheet, the
chat tiles and the notes. `server/assets/originals/` is read, never written. No kit word names a child, an age, a person,
an artist or a brand (`shared/comic/originalStyles.test.ts` runs the banned-words check over every word).

### Use this look (Library card, End card, `style/UseLookSheet.tsx`)

On a published Original's Library card, a signed-in reader gets one row of actions: **Start a comic like this** and
**Use this look**, outlined buttons (an ink outline at the control radius, no fill and no colour, as the End card's
outlined actions; side by side where the card has the room, one under the other on a phone's card, each a 44 px
target), whose names say the book ("Start a comic like West of the Glass Hills", "Use the
look of West of the Glass Hills"). Signed out, the card keeps Start a comic like this alone (sign-up first). The same row ends the Original's reader for a
signed-in reader who is not its owner (`public-library.md` § A Studio Original's look). LAY-5 adds "Use this page design" to the
same row later.

Use this look opens one sheet ("Use the look of West of the Glass Hills", "Free · you can undo it"): a popover on the
button on tablets and desktops, a full-width bottom sheet on phones (two columns held sideways), rows of 56 px.
**New comic** ("Starts with this look") comes first, then the person's newest 6 comics ("Adds the look") and **More…**
for the rest in the same list. The comics are the list App already holds: the sheet fetches nothing. "Loading your
comics…" is said in a polite live region; with no comics yet only New comic shows. Focus stays in the sheet and goes
back to the button; the arrow keys move between rows (mirrored right to left); Escape closes it.

- **New comic** is Start a comic like this (below).
- **A comic** opens it, and once it has loaded the look is adopted there (`style/PendingLookAdopt.tsx`, a
  `library_use` of `original:<key>` through `useAdopt`, once per opening): "Added the look of West of the Glass Hills
  · free · Undo". Undo removes exactly the crops that adoption added and puts the lead, the strength and the look's
  status back (`adoptUndoOps`); when the look replaced another Studio Original's or a preset's, Undo adopts that one
  again (below, Undo when one look replaced another). A look already there says so in one line with no Undo. A comic
  rated under PG says why, with the closest looks, as a refusal note.

### Start a comic like this

The New comic form opens with the book's brief. Its "Format:" and "Art direction:" lines replace the ones already in
the idea, never stack under them (ag-shell's rule). While the idea still holds the look's Art direction line, the
create request carries `styleSource: {kind: 'original', key}` (a person who deletes or rewrites that line starts
without it). `POST /api/comic/projects` takes it only for the nine published keys (a held or unknown key is a 400),
creates the comic, then adopts the kit (`adoptOriginal`) before the first message: the crops as inspiration samples,
the lead `samples` at **Inspired** (published art, owner decision 10; Exactly stays one tap away on the card), and the
kit's traits, palette and summary in the profile. A refusal or a failure never blocks creation; the answer's `look`
says what happened and the studio shows a refusal's one sentence once. The Director's draft never turns the brief's
Art direction line into a style spec or a colour mode when a kit leads (`directorDraft.ts`).

The Full form and **Make my comic** (KID-4's Simple start) carry it the same way (`createStyleSource` in
`library/originalLooks.ts`): Make my comic with no drawing of the person's own starts led by the kit, so the Simple
defaults leave the look alone (they pick a sample look only for an empty Style), and the Book card's **Look** tile
shows the Original: its title, "A Studio Original's look", and the kit's picture. Its picker offers the Original's tile
first; a sample look hands the lead to its words (the crops stay in Style) and the Original's tile gives the lead back,
at Inspired, each a free patch with its Undo. Make my comic with drawings of their own starts without it (their
drawings lead, "Like your drawing"), and a handmade book never takes it (its look is its own pages).

### The Look card with an Original (`style/LookCard.tsx`, `lookModel.ts`, `shared/comic/style/mix.ts`)

`lookProfileOf` is the one merged view the pages, the writer, the Director and the card read; the kit itself lives
apart, in `StyleProfile.original`, so a re-measure or a read never loses it and adding it never makes a read stale.

- **The Original alone** (no drawing of the person's own in Style): the card says "The look", shows the kit's crops in
  the strip (alt "Texture: cut paper"; a crop's name is its alt), its words, its palette and "From: West of the Glass
  Hills". There is nothing to read, so the paid `read_style` is not offered.
- **Mixed** (the person's drawings and an Original both lead): the card asks once, "Your drawings and The Harbor That
  Listened both lead.", with **Mix them** and **Only my drawings**. Until answered the pages already follow the
  default mix (`MIX_DEFAULT`): lines, faces, bodies and shapes from the drawings; colour, fill and texture from the
  Original; space, backgrounds, borders and detail from the drawings. The measures follow the same sources
  (`AXIS_MEASURES`; `bandsOf` takes each measure's band from its own source), the palette follows colour, the medium
  and finish follow texture, and "never" is both. Each trait row carries a small tag, **Your drawings** or
  **Original**; a tap on it swaps that row to the other source when the other source has that row (`style_mix`, free,
  on the studio's undo stack). **Only my drawings** takes the Original's crops out of Style (the kit goes with them;
  the drawings lead as before); its toast's Undo adds the look back with `library_use` (provenance is never taken from
  a client), and the mix choices made before are not kept.

Neither state shows a price; the tags are the filled chip (`CHIP` + `CHIP_VARIANT.filled`), ink on the soft fill.

### In the chat, the notes and the name rule

"In the style of The Night Garden Atlas", "like Harbor": the Director calls `use_image {original: '<key>'}` and the kit
is adopted, free, with the same Undo. A question can offer looks as `{kind: 'original', key}` visuals (KID-2's one
question card): each tile shows the kit's picture and title, and one tap is a free `library_use original:<key>`.
`set_style` and `propose_styles` never send a title to the image model: words that name an Original send the Director
to `use_image`, and a held title ("Tide", "Bubble") answers "That Studio Original isn't out yet." with the closest
published look. A refusal note (`held_original`, `other_member`, `over_rating`) now offers the closest kits among its
closest looks (`closestLooks` ranks the six sample looks and the nine kits together: black and white or colour first,
then palette, then the measured hand; a comic rated under PG gets no kit).

The nine titles and their short names ("Harbor", "Glass Hills", "Night Garden Atlas"…) are the one exemption from
the artist-and-brand refusal (owner decision 11; `kitTitleIn`, `withoutKitTitles`): `namesArtistOrBrand` takes them out
first, so "in the style of West of the Glass Hills" passes while the same words with a real artist's name do not.
LAY-5 reuses this one rule. A full title ("The Harbor That Listened", "Night Garden Atlas") names the book in any case,
anywhere. A short form is also an ordinary phrase or a name the person gives their own style, so it names the book
only beside words that ask for a look: "like Harbor", "the style of Glass Hills", "inspired by Table Nine", "à la
Seventh Parrot", "the Hat Shop look", "Glass Hills style". "Harbor Dusk", "Hat Shop Pastels", "soft pastel glass hills"
or "table nine by the window" stay the person's own words (`set_style` writes them as asked). "Harbor" and "Hat Shop"
count only with capitals.

### What the server does (`server/src/comic/style/adopt.ts` `adoptOriginal`, `originals/kits.ts`)

`library_use` reads only the caller's own comic; `isOwnRefLane` and `assertDerivableSource` are unchanged. For
`original:<key>`: a held book answers `held_original` with the closest kit; an unknown key is not found; a comic rated
under the books' PG answers `over_rating` with the closest looks under it. Otherwise each crop is cut from the bundled
page on this machine (`originalsRoot()`: the container's `/app/editorial-originals` when present, else
`server/assets/originals`; never the network). The page's sha256 must match the kit, or nothing is added. The crop is
cut under the sharp slot, encoded, saved into this comic's own ref lane and added as an inspiration sample with
provenance `{kind: 'original', key, title, item}` and the kit's own fingerprint. The content check rates each crop once,
as for any reference. In the same commit: lead `samples` (Inspired when the drawings were not leading; the strength the
person chose stays when they were), another kit's crops and a preset's picture make way (one Library look at a time;
the person's drawings stay), and the profile carries the kit. The counters carry `from: original | preset` and counts
only.

A handmade book keeps the look of its own pages (measured from them, NB-3): an Original's look or a preset look is
refused before anything is read, in one sentence, "A handmade book keeps the look of its own pages, so nothing was
added." (`handmade`, counted with the other refusals; `library_use` answers `CONFLICT`). Every way in meets the same
rule (`adoptItem` and `adoptOriginal`), and the Style panel's preset row is not shown there.

### A preset look's sample picture

`COMIC_LIBRARY_PRESET_BOARD` (`off` | `admins` | `all`, a bare `true` is `admins`; production `admins`, owner decision
22; `caps.presetBoard`) lets the six presets the app ships sample pages for bring their picture along. In the Style
panel, under the preset radios, a separate row **Use this look** ("The preset, with its sample picture in Style as a
style source · free") holds one outlined button per preset ("Use the look of Noir ink"; a button never sits inside a
radio). A tap is `library_use preset:<id>` (`runUsePreset` with the board): the preset's words, and its published
preview copied from the app's own storage into this comic's Style as one inspiration sample with provenance `preset`
(never the board), leading at Inspired. Its picture already there under another preset's words leads again; nothing is
copied twice. A tap on a comic that a Library look leads (a Studio Original's crops, or another preset's picture, and
nothing of the person's own) swaps that look, as adopting another Original does: the earlier pictures make way for this
preset's picture, or, with no picture to bring, the words lead and the earlier look's pictures stay in Style ("The
earlier look's pictures stay in Style."). Only the person's own drawings still lead until they switch in Style. The
Director's `use_preset` never replaces a look that leads unless the person asked (`switchFrom`); its refusal names the
look that leads ("The look of The Harbor That Listened leads this comic's look, so “Noir ink” wasn't set. …"), never
"your drawings". Each picture added counts `comic_source_adopt {from: 'preset', to: 'style'}`. The preset whose words
and picture lead reads "Noir ink · in use". The toast says "Added the look of Noir
ink · free · Undo"; Undo removes the picture this tap added, puts the words, the colour mode and the lead back, and
re-adds a Studio Original's look or another preset's picture the tap replaced (the same Undo as every other Use this
look, below). The row is hidden when
the flag does not admit the person, when the samples switch is off, on a handmade book, and while the person's own
drawings are in Style (a stranger's sample never mixes with them; the preset tiles above still apply the words). Off: the preset's words only,
as before. Free.

### Undo when one look replaced another

A comic holds one Library look at a time, so using a Studio Original's look or a preset's picture takes the other
one's pictures out of Style. Every Use this look has the same Undo (`components/comicstudio/style/useAdopt.tsx`
`undoAdoption`): the Library's and the End card's button (`PendingLookAdopt`), the sheet's tiles, a picture option in
the chat, and the Style panel's preset row. It is worked out when Undo is tapped, from the comic as it is then:

1. One change takes back what this adoption added (its pictures, the lead it took, a look nobody had chosen yet back to
   empty, and on the preset row the words and the colour mode).
2. If it replaced another look (`AdoptUndo.replaced`, read from Style before the tap), that look is put back with
   `library_use` and a `restore`, free (`shared/comic/style/lookRestore.ts`: read before the tap by `lookRestoreOf`).
   The restore says where each of its pictures sat in Style, which was starred or hidden, and for a Studio Original
   the person's corrections on its Look card rows (a pick, their own words, Not this) and which rows followed it. The
   server checks every field again (`actions/library.ts` `normalizeLookRestore`: own words pass the same check as a
   Look card edit), adds the look's pictures as new files, puts each one where it was (matched by its bytes,
   `restorePlacementOps`), and keeps the corrections and the mix. Nothing else changes: a preset's words and colour
   mode stay the ones the Undo put back, no line is posted in the conversation, the lead is left as it is, and the
   put-back is not counted as a new adoption. Where its pictures come from is written by the server, never by the
   client. The server also takes away any other Library look's pictures still there (`makeWay`).
3. The lead as it was: a look that was in Style without leading has the lead put back off, a lead turned off after the
   adoption (in Style, or by the Director) stays off, and a look that led at Exactly leads at Exactly again.

So A, then B, then Undo gives A exactly as it was, and the pages drawn in A are current again (§2 When a page goes out
of date). With no
Library look before, Undo only takes B away: the person's own drawings and the lead are exactly as they were. Nothing
is adopted again once the person has moved on (B's pictures already gone, or A back some other way). If A can't be
added again, one line says so: "The look of The Harbor That Listened couldn't be put back. Use this look to add it
again." The Director's `use_image` that replaces a look keeps a receipt with no Undo (`shared/comic/undo.ts` never
re-adds a Library look's picture).

### Screens, keyboard and direction

The sheet at 320, 768 and 1440 px wide and at 852×393; the Library card's row wraps whole actions, and Start a comic
like this keeps its arrow on its last word; the End card's look actions are outlined items of the End card's one row. Right to left mirrors the row, the sheet's arrow keys and the card.
Every action is a button or link with the book in its name; loading and adoption are announced politely.

### Privacy and data

Provenance never reaches `pub/` or a listing row (a publication's snapshot carries `refs: []`). New and all optional:
`RefProvenance` `original` and `preset`, `StyleTrait.from`, `StyleProfile.original` (server-written), `OptionVisual`
`original`, the op `style_mix`, `POST /projects` `styleSource`. Older comics are untouched.

### Key files and tests

- Shared: `originalStyles.ts` (+ `.data.ts`), `style/mix.ts`, `style/fingerprint.ts` (`bandsOf` per source),
  `style/sourceRules.ts` (kits in `closestLooks`), `style/samplesSpec.ts`, `style/ops.ts`, `doc.ts`, `capabilities.ts`.
- Server: `style/adopt.ts`, `originals/kits.ts`, `originals/book.ts` (`originalsRoot`), `actions/library.ts`,
  `style/measure.ts`, `tools.ts`, `tools/style.ts`, `directorDraft.ts`, `writer.ts`, `prompts.ts`,
  `sanitize/style.ts`, `routes/comic.ts` (`styleSource`).
- Client: `style/UseLookSheet.tsx`, `style/PendingLookAdopt.tsx`, `style/PresetLookRow.tsx`, `style/LookCard.tsx`,
  `style/lookModel.ts`, `library/originalLooks.ts`, `library/KitArt.tsx`, `components/PublicGallery.tsx`,
  `immersive/EndCard.tsx`, `PublicComicReader.tsx`, `conversation/cards/OptionsCard.tsx`, `style/BlockedImageNote.tsx`,
  `App.tsx`.
- Gallery: Settings → Gallery → "Studio Originals as looks" (`style/OriginalLooksGallery.tsx`): the card's one row and
  its sheet with a Screen picker (Phone 320, Sideways, Tablet, Desktop) and a Direction picker, the End card's look
  actions, the Look card alone and mixed (a swap and Only my drawings work on the local copy), and the presets' Use this
  look. Nothing is sent.
- Tests (synthetic comics; the bundled Originals read read-only): `shared/comic/originalStyles.test.ts`,
  `style/mix.test.ts`, `style/sourceRules.test.ts`; `server/src/comic/originals/kits.server.test.ts` (keys, hashes,
  boxes, ≥ 480 px, 2-3 crops, banned words, titles, a fresh measure matches the data file),
  `style/originals.server.test.ts` (no network, fail closed on a hash, held and G refusals, this comic's lane only,
  free, the mix, the name rule, presets), `sanitize/styleMix.test.ts`, `routes/comic.startLike.test.ts`,
  `tools/library.test.ts`; `UseLookSheet.test.tsx`, `PendingLookAdopt.test.tsx`, `PresetLookRow.test.tsx`,
  `LookCard.kit.test.tsx`, `OriginalLooksGallery.test.tsx`, `PublicGallery.test.tsx`, `EndCard.test.tsx`,
  `PublicComicReader.test.tsx`, `library/originalLooks.test.ts`, `tests/config/envMatrix.test.ts`.
- Release review: `server/src/comic/style/pageCheck.server.test.ts` (a mixed look is judged as that look: no colour
  miss, page 1 passes in Exactly; the Original's measures loose, the person's hand exact), `vision.test.ts` (rows
  from another look are not weighed), `style/check.test.ts` (the Redraw closer words for those rows),
  `style/mix.test.ts` (a Library look's removal has no studio Undo), `style/sourceModel.test.ts` and
  `style/undoAdoption.test.tsx` (A then B then Undo gives A, a preset then an Original then Undo gives the preset with
  its Exactly, no Library look before leaves the drawings and the lead as they were, A's pictures back where they
  were, starred and hidden, a preset's words kept, a lead turned off after B stays off, one line when it can't be put
  back, the End card's button), `PresetLookRow.test.tsx` (the preset row runs the same Undo),
  `shared/comic/style/lookRestore.test.ts` (what the restore carries and where the pictures go),
  `style/originals.server.test.ts` (library_use of the first look while the second is there takes the second's
  pictures away; the put-back of a Studio Original keeps its places, star, hide, Look card corrections and mix, and
  its pages' look; the put-back of a preset's picture keeps the words, the colour mode, the lead and the conversation;
  a made-up restore is checked field by field), `server/src/comic/jobs.measureWait.test.ts` (a page waits for a
  measure still running, bounded), `shared/comic/style/samples.test.ts` and `server/src/comic/session.test.ts` (when a
  page goes out of date, a save and a reload keep it current, the other hashes unchanged), `YourDrawingsTile.test.tsx` and
  `drawingsModel.test.ts` (the look named, its whole removal and its Undo by `library_use`, the kids' version without
  a switch), `styleSamples.server.test.ts` (a young creator's Exactly), `director.test.ts` (kit titles in a refusal
  note).

### Left for later

- A member's opt-in to let others borrow their look (owner decision 9).
- Tide and Bubble as sources (held, owner decision 11).
- "Only my drawings" does not keep the mix choices for its Undo.
- Kit crops are cut from a fixed set of boxes; a person cannot pick their own crop of an Original.
- The End card's Use this look opens the Library's sheet on that book (the reader stays read-only and never reads the
  reader's comics).
- LAY-5's "Use this page design" joins the row later.

## 25. Same hand on every page (STY-3): the check after each page save

Owner decision 7. Applies to a comic the person's drawings lead (`COMIC_STYLE_SAMPLES` on, `style.lead 'samples'`, a
drawing to send, the drawings measured) that is not a handmade book (a book keeps its own page 1 first and its cover
check, `handmade-books.md` § Draw, and is a caller of the same pass rule and card). The drawings are the person's own:
a Studio Original's crops or a preset's picture (§24) alone are never checked, and beside the person's drawings the
check reads and shows one of theirs (`shared/comic/style/check.ts checkSampleOf`). Every other comic: byte for byte as
before (its page check sends no extra image, its quotes are unchanged, nothing pauses).

**Measured after each page save ($0).** When a page's art is saved, the stored art (the paper-free art when a page is
laid on paper) is measured with the drawings' own fingerprint (`measureStyle` inside the shared sharp slot, yielding in
bands) and fitted to the profile's bands (`shared/comic/style/styleFit.ts styleFit`): a score from 0 to 1 and a flag
for each thing that moved, out of eight: `thin_lines`, `thick_lines`, `shading`, `off_palette`, `wrong_colour_mode`, `too_detailed`,
`texture_lost`, `too_polished` (the last is the generic-drift check: nearer a polished house look than the drawings).
An axis the person turned off on the Look card is not held against the page. Never on a timer: only after a page
save. A page that cannot be measured has no reading (its tile says nothing; nothing stops on it).

**A look mixed with a Studio Original is judged as that look** (`style/pageCheck.ts lookFitOptions`, used by the fit,
the drift words and the job): the centre and the palette are the merged look's (`lookProfileOf`), not the drawings'
alone, so a page in the person's line with the Original's colour is the look working, never a colour-mode or palette
miss. In Exactly the measures the Original gives (colour, fill and texture by default, `originalMeasures`) are judged at
Inspired width (`styleFit` `loose`), since the Original's crops are STYLE SOURCES; the person's own hand (lines, detail,
space) stays exact, and a miss there still pauses page 1. The vision item is told which rows follow another look on
purpose ("Its colour, fill and texture follow another look on purpose: never weigh them in sameHand and never note them
in drift.", `styleVisionRubric` `elsewhere`) and does not weigh them. A look with no Original is judged exactly as
before.

**The page check reads the best drawing beside the page.** The paid page check that already runs gets one more image
in the same call: the best drawing (the starred one, else Style's first of the person's own), at 768 px, labelled THE ARTIST'S OWN DRAWING
(STYLE SOURCE in Inspired) and never part of the page (`server/src/comic/vision.ts STYLE_VISION_ITEM`,
`styleVisionRubric`). It answers `sameHand` (0-1), `drift` (at most three short notes about the medium, passed through
the read's own words rule: never a name, an age, an artist or a brand) and `borrowed` (the page copied a figure or the
composition out of the drawing). The fit and the answer land together in `QcReport.style` (`server/src/comic/style/
pageCheck.ts qcStyleFrom`); a drifting page also carries one minor `style` finding in the check's issues.

**The pass rule** (`shared/comic/style/thresholds.ts STYLE_PASS`): fit at least 0.7 and `sameHand` at least 0.6; the fit
alone when the check gave no style answer (a drawing that could not be loaded, or the answer came after the fail-open
timer). The numbers are frozen by a test, and a handmade book's `HANDMADE_PASS` is the same constant. They move only
with the eval's numbers (§31), both together.

The words (`shared/comic/style/check.ts driftWords`) name what moved, then what held: *Lines are thinner than yours;
added shading; colours match.* A pass reads *Same hand*; a miss with no flag says the check's own note, or *it doesn't
read as the same hand*.

## 26. Page 1 first, and a pause only on a measured miss in Exactly

- **Page 1 first.** Any run that draws pages of a samples-led comic draws its first page (by number) first; every other
  page and the cover wait for that page's whole job, check included (`server/src/comic/consistency/schedule.ts
  pilotFirst`). A page 1 that already passed (or was kept) for the same drawings is not checked first again
  (`style.pilot` carries the profile key; `pilotSettled`). A Redraw closer run is one page and never stops anything.
  When it draws again a page 1 whose verdict is a miss, that page is judged again when it lands (`jobs.ts`
  `pilotRejudge`, *Page 1 checked again*): a pass is recorded (`style.pilot` `pass`) and the Style check's Keep going
  then draws the rest; a miss is recorded as the new miss and the card keeps asking. No second card is posted.
- **The verdict** (`style/pageCheck.ts pilotDecision`): *pass* (remembered in `style.pilot`, the run goes on);
  a miss in **Exactly** with the pause switch on: *pause*; any other miss: a *note*. Inspired never pauses, the switch
  off never pauses, and a check that came after the fail-open timer decides pass or miss on the fit alone, and its miss
  is only a note with Redraw closer: a fail-open timeout never pauses.
- **The pause.** The run stops with *Page 1 missed your drawings*: the pages and the cover that had not started never
  start (each restored at $0; the run's hold is given back at its end, so nothing more is spent), `style.pilot` reads
  `miss`, and the run's completion posts one **Style check** card (§27) holding the rest it skipped (page ids, the
  cover, whether it was a redraw) and the rest's price at the stop (`restUsd`). Page 1's own drift note is dropped: the
  card tells that story once.
- **In a plan of work** (`ag-plan`): the step's run reports it stopped on style and the plan pauses with stop reason
  `style_check` (*Paused at …: page 1 missed your drawings. Keep going on the Style check (or Resume on the plan's
  card) carries on under the same approval; Redraw closer tries page 1 again first.*). Resume on the plan card is the
  person's Keep going: page 1 is kept as it is (`style.pilot` `kept`) and the rest draws without checking it again.
  The card records the plan its run belonged to (`planId`). **End plan** on the paused plan closes the card (*Style
  check · closed when the plan of work ended*; one plain line on it, no buttons): nothing more runs from it, and a
  Keep going that still arrives starts nothing and spends nothing (*That plan of work ended, so nothing more runs from
  this Style check. Nothing was started.*).
- **The kill switch**: `COMIC_STYLE_PAUSE` (`off` | `admins` | `all`, default `all`; `caps.stylePause`;
  `docs/infrastructure/ENV_MATRIX.md`). Off: a miss is a note in the chat with its Redraw closer, and the run goes on.
- One log line per verdict, `comic_style_pilot` with enums only (decision, fail-open, Inspired).

## 27. The Style check card ("Your drawings ↔ Page 1")

One card in the conversation (`style_check`, registered by the style feature module; `components/comicstudio/style/
StyleCheckChatCard.tsx`, its view in `sameHandModel.ts styleCheckChatView`), drawn by the one shared card
(`components/comicstudio/style/StyleCheckCard.tsx`, which the handmade book's Style check also calls):

- **Layout by form factor.** Phone: one picture over the other, a wipe moved by a swipe or a slider (a range whose
  `aria-valuetext` says how much of each shows: *60% your drawings, 40% page 1*, *Page 1 only*); the slider's value is
  where the divider stands from the start edge, so the divider follows the thumb and the finger the same way, and in a
  right-to-left language both mirror; under reduced motion a cross-fade, nothing slides. Tablet: side by side. Desktop: side by side in the conversation, beside the board. Both
  pictures are named for a screen reader (*One of your drawings, the one the check read*, *Page 1 as it was drawn*).
- **The check in words plus an icon**, never colour alone: the drift words on a miss, *Page 1 now reads as the same
  hand as your drawings.* on a pass, *Drawing page 1 again, closer to your drawings…* while it draws again (the buttons
  wait), and under the pause *The rest waits for you: nothing else was started, and nothing more was used.* Page 1
  drawn again closer and passing while the rest still waits: Redraw goes, *The rest still waits for you: Keep going
  draws it.*, and Keep going stays alone, its line *Keep going draws the other 2 pages and the cover under the approval
  you already gave.* (nothing runs on its own).
- **[Redraw page 1 closer · ≈x]**: a direct ask that states its cost: `render_pages {pageIds: [page 1], force: true,
  includeCover: false, styleNote, quotedUsd}`. It starts at once at the page's own render quote (the board's
  `pageDrawUsd`, the gate's price), the balance check still applies, and a moved price opens the normal Approve. The
  `styleNote` is the flag ids only; the server words them into one line of the page prompt (*CLOSER TO THE DRAWINGS -
  …*, `style/check.ts styleNoteLine`), and only while the drawings lead. In a mixed look a flag on a row the Original
  gives points at the STYLE SOURCES, not the drawings (*use only the STYLE SOURCES’ colours*;
  `styleNoteLine` `sources`). Page 1 is checked afresh when it lands.
- **[Keep going]**: `style_keep {pageId}`: page 1 is kept as it is (`style.pilot` `kept`, and its drift finding is set
  aside so it serves as the next page's reference like any page; its tile still says Drifting, with Redraw closer); the
  plan its run belonged to resumes while it is paused (nothing once it ended); otherwise the rest the card held (and
  the cover) draws under the approval already given at the card's stored price. After page 1 passed on a redraw it
  draws that rest with nothing to keep. A price that moved past it opens the normal Approve; a stale card (another
  page's) starts nothing. What was drawn since the run stopped (the card's `at`) or is drawing now is not drawn again
  (`style/check.ts styleRestWaiting`). The line under it says what that means: *Keep going keeps page 1 as
  it is and draws the other 2 pages and the cover under the approval you already gave.*
- **[Change the look]**: free, opens Style.
- Kept, passed with nothing left waiting, or closed by End plan, the card has nothing left to ask (no buttons). A failed tap says so (`role="alert"`). A governed
  person reads a share of their usage, never a dollar. Ink only: no colour on or beside a price or a button that spends.

## 28. On the page tiles: Same hand or Drifting

- A checked page's header says **Same hand** (a check icon) or **Drifting** (an alert icon) in words, in the readable
  status inks and away from every price (`board/PagesTab.tsx StyleWord`, `sameHandModel.ts tileStyleView`). A compact
  (phone) card shows the word too (shortened with an ellipsis only if it must), and a drifting one a **What drifted**
  disclosure (`aria-expanded`, `aria-controls`) that opens what moved and, in Exactly, its Redraw closer.
- A drifting page says what moved under it. In **Exactly** it offers an ink **[Redraw closer to your drawings · ≈x]**
  (the same action as the card's Redraw, the page's own quote, beside the page's usual Re-render); **Inspired** shows
  the words only. Never automatic, never while the page draws, never with the flag off or on a page never checked.

## 29. Characters in your drawings

- **Found by the read, in the same call.** The read (§15) also returns up to six figures drawn in the drawings (a
  person, an animal or a creature; never an object), the clearest first, each a box on its drawing
  (`StyleProfile.figures`, `{sample, box: [x0, y0, x1, y1] per mille, kind}`). Never from art that looks published (it
  leads only as an inspiration, owner decision 10), and never from an image the read says is a photo or writing.
- **On the Look card** (not the kids card, and only once the drawings were read): a section *Characters in your
  drawings*, *Use one exactly as you drew it: it is never drawn again. Free, with Undo.* Each figure shows its crop
  (*Someone in drawing 1*, *An animal in drawing 2*) with **[This is…]** (a disclosure listing the cast, never the
  extras: *This is Maya*) and **[Someone new]**. A suggestion, never a question. Each row knows its own figure (the
  crop records the figure's box), so two figures in one drawing are two separate adoptions. Published-looking art shows
  no section.
- **One tap: `adopt_figure {sample, box, characterId?}`, free.** The server takes only the read's own box on a drawing
  still in Style, cuts it out (the box plus 8 %, every mark as drawn, light pencil included, padded with the paper's
  own tone to 3:4; `handmade/board.ts cropFigure asDrawn`), upscales it with lanczos to at least 512 px and
  stores it as that character's own picture (`ref_add`: derived from the drawing, artwork, import), uses it as their
  sheet (`render_use`) and marks them drawn by the artist (`artSource 'artwork'`), in one commit: the character is
  never drawn again and no sheet is quoted for them. *Someone new* adds a supporting character named *Someone new* for
  the person to rename. The crop records which figure it is and what it replaced (`RefAsset.figure {box, undo}`).
  Refused, changing nothing: art that looks published, a drawing that only inspires or is set aside, a character whose
  picture is being drawn right now.
- **After**: the row reads *Maya · Drawn by you: used exactly as drawn*, and an Undo offers itself (*Maya is drawn by
  you now: used exactly as drawn.*). Undo is one server action, `adopt_figure_undo {characterId, path}`, one commit:
  *Someone new* goes; an existing character gets back its picture (the sheet's earlier version), the drawing an
  earlier adoption gave it and its `artSource`; one with no picture before comes back whole with no picture. Never a
  delete and re-create from the browser, so nothing is lost if a tap fails. When the character changed since (another
  picture, the crop gone, a picture drawing now) Undo says *That character changed since, so Undo left it as it is.*
  and changes nothing. A failed tap says so and changes nothing.
- **The same-hand sheet.** In Exactly, a person or creature who is only in the words (no photo or drawing of their own,
  not drawn by the artist) is drawn as one front figure and three head close-ups on white, with the drawings labelled
  as how the artist draws people (never who this one is) and any adopted figures as HOW THE ARTIST DRAWS PEOPLE.
  Props and vehicles keep their model sheet. The same price line in the Approve.

## 30. Price, privacy and data (STY-3)

- **Price.** The measure and the fit are $0 (sharp). The page check's extra image is NB-4's `HANDMADE_QC_EXTRA_USD`
  (about $0.0005 a checked page, `plan.ts styleQcExtraUsd`), in every quote of a checked image (Check again's included) and in the server's
  bill, only when the check really reads a drawing (`style/check.ts styleCheckReadsSample`); its answer adds a few dozen
  output tokens. The figures add up to about 200 output tokens to the read's one call (inside its cap; the read's
  quote is unchanged and it settles to the provider's actuals). Redraw closer is one page render at its own quote; Keep
  going draws the rest at the card's price; a pause spends nothing and saves the pages it held back; adopting a figure
  is free. `docs/infrastructure/COST_RUNBOOK.md` §5.
- **Privacy.** Fingerprints and fits are numbers and colours; the drift words pass the read's words rule; logs carry
  enums and counts, never paths or names. A figure's crop is stored with the comic's other pictures.
- **Data (`shared/comic/doc.ts`, all optional)**: `StyleFlag`, `StyleFit {score, flags}`, `QcStyle {fit, sameHand?,
  drift?, borrowed?}` on `QcReport.style`; `StylePilot {pageId, verdict 'pass' | 'miss' | 'kept', at, key?}` on
  `style.pilot`; `StyleFigure` on `StyleProfile.figures`; `RefAsset.figure {box, undo?}` on an adopted crop; the
  `style_check` card `{pageId, rest?, cover?, force?, restUsd?, at?, planId?}`; the work-plan stop `style_check`; ops:
  the server-only `style_pilot` (with its inverse); actions: `render_pages.styleNote`, `style_keep`, `adopt_figure`,
  `adopt_figure_undo`. Older comics keep working: a handmade book's
  `QcReport.handmade` and `handmade.pilot` read through `qcStyleOf` / `stylePilotOf`.

## 31. The same-hand eval (dev only)

`server/scripts/styleEval.ts --spend` measures, per candidate image model and per synthetic medium (seeded generated
drawings, never a person's), the pass rate of the studio's own rule, the mean fit and `sameHand`, the flags seen, the
refusal rate and the cost, with the real page prompt and the real page check. It spends on the owner's own key
(`STYLE_EVAL_OPENROUTER_KEY` or `STYLE_EVAL_GEMINI_KEY`), refuses to start without `--spend`, without one of those, or in
CI, and never reads a platform key. Agents and CI never run it; only its guard is tested (`styleEval.test.ts`).

## 32. Key files, tests and what STY-3 left for later

- Shared: `style/styleFit.ts`, `style/thresholds.ts`, `style/check.ts`, `style/ops.ts`, `doc.ts`, `ops.ts`, `plan.ts`
  (`styleQcExtraUsd`), `settle.ts`, `workPlan.ts`, `capabilities.ts` (`stylePause`), `handmade/draw.ts` (the shared
  pass rule).
- Server: `style/pageCheck.ts`, `vision.ts`, `jobs.ts` (fit after save, the verdict, the stop, the card),
  `consistency/schedule.ts` (`pilotFirst`), `workPlan.ts`, `actions/style.ts` (`style_keep`, `adopt_figure`,
  `adopt_figure_undo`),
  `style/read.ts` (figures), `prompts.ts` (the closer line, the same-hand sheet), `access.ts`; `api-proxy/wrangler.jsonc`
  (`COMIC_STYLE_PAUSE`); `server/scripts/styleEval.ts`.
- Client: `style/StyleCheckCard.tsx` (the one card), `style/StyleCheckChatCard.tsx`, `style/sameHandModel.ts`,
  `style/index.ts`, `style/LookCard.tsx` (Characters in your drawings), `board/PagesTab.tsx`,
  `handmade/StyleCheckCard.tsx` (a caller).
- Gallery: Settings → Gallery → Comic Studio, *Same hand on every page* (`style/SameHandGallery.tsx`): the Style check
  passed and missed (side by side and the phone's wipe), a Same hand tile, Drifting in Exactly and in Inspired, and
  Characters in your drawings with one figure used exactly as drawn, each live on a local copy (nothing is sent). It
  mounts only when it nears the screen (`ComponentGallery.tsx WhenNear`; a button where IntersectionObserver is
  missing), so opening the Gallery never waits on the board's page tiles it brings.
- Tests (synthetic only, fakes): `shared/comic/style/styleFit.test.ts` (in-style and polished twins kept apart across
  seeds, flags per medium), `thresholds.test.ts` (the pass line frozen), `check.test.ts`;
  `server/src/comic/jobs.style.test.ts` (a page-1 miss stops the rest with nothing more reserved and one card, a pass
  never stops, page 1 alone first, Inspired and the switch off never pause, a later page drifting, Redraw closer's line,
  Keep going under the same approval and a moved price, a plan pausing and resuming, End plan closing the card,
  Redraw page 1 closer judged again, a fail-open timeout never pausing, the kept page 1 as a reference, adoption's crop,
  figure box and refusals, Undo in each case, Check again's quote, the same-hand sheet), `settle.turns.test.ts`, `consistency/schedule.test.ts`, `vision.test.ts`, `style/read.server.test.ts` (figures),
  `server/scripts/styleEval.test.ts` (the guard), `tests/config/envMatrix.test.ts`; on the client
  `style/sameHandModel.test.ts`, `style/StyleCheckCard.test.tsx` (320, 768 and 1440 wide, reduced motion),
  `board/PagesTab.sameHand.test.tsx`, `style/LookCard.figures.test.tsx`, `style/SameHandGallery.test.tsx`.
- Left for later: the style item does not check each character against their sheet (the existing identity checks
  do); drawn text inside a figure is not masked from its crop (the read returns no text boxes); no counter table for
  pause and redraw rates (the log line only); adoption's Undo is the Look card's own toast, not a receipt row; the Gallery shows adoption on its local
  copy without the server's crop; the kids Look card has no figures; a figure's crop on the card is a CSS crop of the
  drawing (no zoom); the pass line waits on the owner's eval before it moves.
