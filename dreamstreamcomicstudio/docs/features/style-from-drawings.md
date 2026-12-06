# Your drawings lead: pages drawn in the hand of your drawings (STY-1)

When a person's own drawings are the look of a comic, every page, character sheet, cover and edit is drawn with
those drawings in view, on every image model, and nothing replaces them without the person asking. The words of the
style (a preset, a written spec, the default) step back: the drawings are the style. This is release 3 ("style") of the
plan; STY-2 to STY-5 build on it (§13).

## 1. The switch: `COMIC_STYLE_SAMPLES`

`caps.styleSamples` (`shared/comic/capabilities.ts`: `STYLE_SAMPLES_ENV`, `styleSamplesCapsFromEnv`, `styleSamplesOn`;
set per person in `server/src/comic/access.ts`). Values `off | admins | all` through `parseFlagStage`. Unset means
`all`, and production sets `all` in `api-proxy/wrangler.jsonc` (owner decision #22: on for everyone from merge, kept as
a kill switch). `docs/infrastructure/ENV_MATRIX.md` has the row.

**Off is today, byte for byte.** No nudge, no tile, no Drawing/Photo words, no Director rule or `set_style` fields,
`style_lead` and `style_sample` refused by the sanitizer, the compile and the quote ignore `style.lead`. Golden tests
pin the prompts and request bodies of a comic that is not led, with the flag on and off. A comic left led when the
flag is later turned off compiles as it did before it was led. Its pages keep the spec hash they were drawn with (the
lead and strength are in it, flag or not), so pages drawn while the drawings led stay current; only pages drawn before
the lead read out of date, as they already did once the lead was set.

## 2. When a comic is led

`samplesLed(doc, on)` (`shared/comic/style/sampleSet.ts`): the flag admits the person, `doc.style.lead === 'samples'`,
and `sampleSet(doc)` is not empty. The set is the comic's style images that can be sent (`canServeToOwner`), the
starred one first (`best`), then Style's order, hidden ones left out; a handmade book's own cleaned drawing (its board)
is always sample 1. `strength` is `'exact'` (Exactly like mine, the default) or `'inspired'` (Inspired by them).

Every hidden drawing means nothing to send: the comic is then not led, and the style words lead again until one is
shown. Older comics have no `lead` and keep today's behaviour.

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
Current style), the Style panel (compact, above the presets) and the Style drawer of References (compact, without its
own Add: the drawer has one). Flag off: it renders nothing, and the Style tab keeps its references strip.

- **Not led:** "3 drawings in Style" and [Draw like these]. With drawn pages it says they will show out of date and
  that nothing is redrawn until you approve it (the page spec hash takes the lead and strength, `shared/comic/doc.ts`
  `pageSpecTuple`, only while led, so no other comic's pages move).
- **Led:** "Led by your drawings (n)", n being what is sent. A strip of the drawings, each with ★ (sent first), hide
  (kept, not sent) and remove; badges "Sent first" and "Kept, not sent". [Add drawings] (upload or paste),
  [Exactly like mine | Inspired by them] (ds `Segmented`), and "Stop drawing like these" (the style words lead again;
  the drawings stay in Style).
- **Empty:** what drawings do, and [Add drawings].
- Every change commits a free patch with an Undo toast: "Your drawings lead the look.", "The style words lead again.
  Your drawings are kept in Style.", "Drawing removed. It stays in your uploads."
- The tile shows every style image, blocked ones veiled (`SafetyVeil`), so nothing vanishes from Style. In the Style
  tab, "All pictures in Style" opens the References drawer for the rest of Style's tools.
- Names follow the upload check: "Drawing 2" or "Photo 2", in the image name and every button.

**Devices and access.** Phones (320-430): full width, the strip scrolls sideways with snap, every strip button 44 px
(`h-11 w-11`), Segmented items take the touch density on coarse pointers. A phone on its side (`compact-h`, e.g.
852×393): the strip sits beside the Segmented. Tablets (`md`): two columns. Desktop: the Style tab's hero, clamped
(`max-w-[56rem]`). Keyboard: ★ and hide are `aria-pressed` buttons, the arrow keys move the Segmented, and a polite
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

A preset or drawn look picked in the Style tab or panel while the drawings lead applies at once (the lead handed
back in the same patch, `presetOps` → `style_lead null`) with a toast: "Now using “Modern heroic”. Your drawings are
kept in Style. [Undo]". Undo makes the drawings lead again. The server's own message for a card says the same "kept in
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

- Shared: `shared/comic/style/{fingerprint,samplesSpec,sampleSet,ops}.ts`, `handmade/fingerprint.ts` (re-exports),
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

- STY-2: reading the drawings (traits and `tune`, the Look card). STY-3: the style meter, the page-1 pause and
  measuring after each page save. STY-4/5: provenance kinds other than upload.
- dr-panelfix (release 4) carries the best drawing in `compilePanelFix` the way edits do.
- Sheets and the cover do not go out of date when the drawings start to lead (pages do).
- The Style panel's Undo toast lives while the panel is open; Ctrl+Z still undoes from the studio's stack.
