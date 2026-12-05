# Comic Studio — the finalized creation flow

> **Legacy (classic editor) documentation.** Since 2026-10-21 new comics start in the
> conversational **Comic Studio v4** — see [`comic-studio-v4.md`](comic-studio-v4.md),
> which is now the default creation flow. The dashboard's "New Comic" creates a v4
> project (a secondary "Use the classic editor instead" link remains), projects whose
> `state.studioVersion === 4` always open the v4 studio (`?view=studio&id=…`), and the
> classic editor shows a banner that imports the story into a new v4 project. Existing
> classic projects keep opening in the editor described below, unchanged.

_June 2026: Comic Studio was recommitted as a shareable product. This doc is the
single source of truth for its design flow and structure. The experimental
ComicForge pipeline and the admin Test Lab were removed the same week (see ADR
0004); the classic engine is THE engine._

## The flow: three stages, seven live steps

The Story-Planning review and the manual panel-Preview stages were **removed**
(June 2026, owner feedback: "remove the story scenes section entirely… auto
generate the panels, don't ask the user"). Scene analysis runs silently inside
Script; panel planning runs automatically inside the Build. Their `AppStep`
enum values stay reserved and both the load-time migration
(`hooks/useProjectManager.ts`) and a runtime remap in `ComicEditor` route any
project saved on a removed step onto its live neighbour.

| Stage | Steps inside | What the user does | Required? |
|---|---|---|---|
| **1 · Story** | Script → Style | Paste/write the script, click Analyze; pick a style card | Script + style choice |
| **2 · World** | Cast → Cover | Review auto-extracted characters/items/locations; optional cover (full trade dress: title masthead rendered in-image) | All optional |
| **3 · Pages** | Layout → Build → Done | Pick a layout + answer "how many pages?"; click **Generate my comic**; review/retry/publish | Layout + generate |

**Reference photos on a Cast card** (`components/steps/ReferenceBuilder.tsx`). Each photo is a thumbnail that
enlarges it ("Enlarge reference 2 for MAYA", the shared `ImagePreviewModal`: a named dialog, focus on Close, Tab and
Shift+Tab stay on its Download and Close, Esc closes, focus back to the thumbnail). A photo it cannot show enlarges
nothing and its name and tooltip say why: "Loading reference 2 for MAYA" while its link is fetched, and "Reference 2 for
MAYA could not be loaded" (a crossed-out picture) when no link came back or the picture itself failed to load; a link
signed afresh later gets its own chance. Each has its own labelled X beside it
("Remove reference 2 for MAYA", the ds `IconButton`, 44 px on touch, left out of the card's PNG/PDF). Each tooltip says
exactly the control's name; it shows for the keyboard, a resting mouse or a long press, never after a tap (the focus the
board moves in code opens it only when `:focus-visible` says the keyboard is in use). Removing shows a toast,
"Reference 2 removed from MAYA · Undo", and the card keeps its own "Reference 2 removed. Undo" under its photos, right
after the upload control in the tab order (the toast is the app's one slot and the last stop in the tab order, so it is
never the only way back). The card's line stays until that photo is back, the card's next removal or upload replaces it,
or the step closes. Either Undo puts the photo back at the same place (the image itself was never deleted) and ends the
other, unless the card filled up meanwhile, which its status line then says ("Couldn't bring the photo back: MAYA
already has 10 references."; the next removal clears it). Focus moves to the photo that took its place (or the upload
control), and after Undo to the restored photo. Before, the whole thumbnail was a remove button with no visible cue and
no undo.

Minimum path to a finished comic: **analyze script → pick style → generate**
(3 clicks). Everything else has a default. Page count drives the automatic
panel plan: `pages × layout panels-per-page`, spread evenly across scenes
(clamped 1–8 per scene, `services/generationManager.ts`).

Navigation rules (`components/ComicEditor.tsx`): forward motion follows
`STEP_SEQUENCE` and is gated by `advanceBlockReason` (scenes exist, style
chosen); backward motion is free up to `maxStepReached`, and editing an
upstream step snapshots the current state into Version History before
resetting downstream work (`services/pipelineReset.ts`). Confirming Layout is
the single spend gesture — it launches the build directly.

## Generation: what actually happens on Build

`services/generationManager.ts` orchestrates; images render server-side via
`/api/image/*` (`services/imageService.ts` picks the model).

**Phase 0a — auto style anchor (new).** If no style image is locked, one
"style exploration board" is generated from the chosen style prompt and locked
as the run's style reference. Strict mode used to hard-fail here
(`STRICT_STYLE_LOCK_UNRESOLVED`); now it self-heals.

**Phase 0b — auto reference sheets (new).** `collectAutoReferenceTasks`
(`services/autoReferences.ts`) lists every character without a visual anchor
plus every binding-flagged location/item (capped at 10/run). Each gets a
turnaround/concept sheet (`character_sheet`/`world` prompt stages,
`CHARACTER_SHEET_MODEL`, style anchor + user uploads as references, 3 in
parallel). Results are written onto the entities, the continuity bible is
rebuilt, and every panel prompt from then on carries real reference images.
**This is the character-consistency linchpin: reference packs were empty for
most users because building references was a manual, skippable step.**

**Phase 1 — per-scene panel breakdown.** Scenes lacking a plan get one from
`/api/text/panel-breakdown` — `pageCount × layout panels-per-page` spread
across scenes (3 per scene when no page count was set), grounded in the
continuity bible + the running summary. This is the ONLY panel-planning path
now (the manual Preview stage is gone).

**Phase 2 — batched panel rendering.** 4 panels in flight; each panel builds a
reference pack (entity sheets first, then location, prior panel, style — max
8), a structured prompt (mood guardrail, shot/camera/composition, continuity
lock), and renders on a reference-capable model (`resolveLockedPanelModelId`
forces one if the configured model can't take references). Failures are
isolated: the panel is saved with `failureReason` and retried from Done.

**Phase 3 — continuity summary update** per scene (rendered panels only), then
metrics + a generation insight record.

### Soft gates instead of dead ends (the reliability fix)

The two pre-run hard stops ("Failed: style lock" / "Failed: missing reference
images") are gone. After Phase 0 auto-fixes, any *remaining* continuity issue
logs honestly and the run continues — per-panel strict checks still flag
affected panels for individual retry. A run now always produces a reviewable
comic; the worst case is some flagged panels, never a blocked build.

## Models

- Panels/covers/sheets: `gemini-2.5-flash-image` (Nano Banana) by default —
  reference-capable. `gemini-3-pro-image-preview` (Nano Banana Pro) is the
  pro-tier upgrade. The user's own selection (Settings → API & Models, or the
  Models page) always wins. The legacy "Flux Schnell (Pixazo Free)" entry was
  removed from every picker/pricing surface; `fluxService` keeps the id only
  as an internal transport constant. (`services/imageModels.ts`)
- Covers are the one stage allowed to render in-image text (title masthead,
  tagline, issue badge) — the global no-text blocker exempts `stage: 'cover'`,
  and each cover template carries a typography direction
  (`services/coverTemplates.ts`).
- Text stages (analysis, planning, breakdown, continuity): stage-resolved via
  `server/src/ai/stageModels.ts`.

## Back and the address bar (App.tsx, `services/appHistory.ts`)

A comic has its own address, `/?view=studio&id=<id>`, and its own history entry, so the phone's Back behaves as in
an app: Android Back, an iOS edge swipe or the browser's Back from a comic return to My comics (or wherever it was
opened from), never just change the address under an open studio.

- **Opening a comic adds one entry for it** (state `{ dsNav: { below: <the view it was opened from>, comic: true } }`).
  The entry it came from keeps its own address. A deep link or a reload whose address already is the comic adds
  nothing, and a reload keeps the comic. An older comic works the same way: its classic editor
  (`/?view=editor&id=<id>`) or Page Studio (`/?view=pagestudio&id=<id>`) gets one entry, so Back returns to My comics,
  Forward reopens it, and its own Back to My comics goes back over that entry. While the older comic's full state
  loads (the loader is on screen), App writes nothing, so the entry is written once, for the view that shows.
- **That entry is the comic's place.** Switching to another comic (the side panel, an alert) rewrites it, so Back from
  any comic goes to where you were before the studio. A view nothing asked a new entry for (Privacy or Terms opened by
  a link) rewrites it too, and coming back to the comic from there reuses it.
- **A profile has its own entry** with its username in the state (`dsNav.profile`): opened from a comic, a reader or
  another profile, Back returns there, and Back or Forward onto a profile's entry shows that profile again.
- **Settings opened from a view has its own entry** (the account menu, the header's profile, Your API keys in a
  comic): system Back from Settings returns to that view, exactly as Settings' own Back does. Opened by its address
  (a reload, a link) or from inside Settings it adds nothing.
- **Leaving any entry App pushed for the view under it goes back over it** (`dsNav.below`, with `belowId` when that
  view is a comic): the studio's Back, the panel's My comics, New comic, Settings' Back, Images' and the chat's way
  back to My comics. A later Back then lands on the entry before (a second Back is predictable, never a duplicate
  My comics or Images again), and Forward reopens what was left. Settings' Back to a view with an address of its own
  (the model catalog, a reader) goes back over Settings' entry first and shows that view once the browser has landed
  on the view's own entry (`returnOver`), so a reader's back layer, pushed as it opens, sits on the reader's entry and
  the reader stays open. A comic opened from a deep link has nothing of ours under it: its Back rewrites the entry as
  My comics.
- **App's views live at `/`.** A view reached from the catalog's `/models` or a `/share/<token>` link is written at
  `/` (`/?view=gallery`, never `/models?view=gallery`), so a reload shows that view; App's first write leaves the
  page's own path alone while it settles.
- **Sheets close first.** A sheet, the page editor or the drawer is a back-stack layer (`mobile/backStack.ts`): its
  entry keeps the comic's address, so Back over it closes it and App changes nothing. When App changes view, the
  entries of the sheets of the view it leaves (a drawer closed by the same tap, a studio unmounting with a sheet open,
  a view kept on screen while the next one's code loads) go in App's ONE traversal (`layerRunAbove` /
  `releaseLayerRun`), and App writes its address once that lands; the back stack never pops them a second time. App
  reaches the back stack through `mobile/layerHandoff.ts`, so the first load does not carry it (the back stack installs
  itself there when it opens its first sheet, dialog or reader). The plan, the writes and the popstate routing
  (`services/appHistory.ts` `syncAppHistory` / `followPopState`) load right after the first paint too; a step asked for
  before that runs once they have, with the state of that moment. The first load stays under its ceiling
  (`tests/config/platformChunks.test.ts`).
- **Header and panel navigation push once** (My comics, the Library, Images, Chat, Sign in): Back from Images opened
  in a comic returns to the comic. (They used to push twice: `clearReaderUrlParams` and then `pushState`.)
- **popstate**: one listener in App follows the entry the browser landed on (`entryRoute`): a comic's entry opens it
  through the deep-link path (sign-in, a missing comic, a classic project), a reader's entry (`?view=read&id=`)
  reopens that comic in the reader (`navigateToReader`, closing to where the reader was opened from), the catalog's
  `/models` and a chat share's `/share/<token>` show their view again, an entry that no longer says the open comic
  leaves the studio for its view, a profile's entry shows that profile, and on the other app views Back and Forward
  show the entry's view (home or a restorable view, Settings with its `?tab=`). Neither a comic (the studio, the
  classic editor, Page Studio) nor a profile stays on screen under another address. The views that own their entries
  (the readers, the sign-in link step, a public comic, the font lab) are left as they were. ImmersiveReader's and the
  account panel's own listeners are unchanged.
- **The tab names the view** (`services/pageTitle.ts`): "My comics · Comic Studio", "New comic · Comic Studio" (My
  comics showing its New comic form, as the frame's header says), "Library · Comic Studio",
  "Sign in · Comic Studio", "Privacy · DreamStream"… (the host's name for product views, DreamStream for account,
  legal and suite views). An open comic ("Salt Road · Comic Studio") and the comic readers name the tab themselves and
  put back the title they found; App names it again once the next view has committed. The names load after the first
  paint (their own small chunk), which keeps the page's own head as the first title.
- Settings' own params (`?tab=`, `?section=`) never follow you out of Settings, and the Library's `?sample=` never
  follows you out of the Library. A Library sample's entry (`?view=gallery&sample=…`, PublicGallery) starts with an
  empty state: it never carries App's record of the entry under it, so leaving the sample for My comics adds one entry
  and Back returns to the sample.

Not changed here: Privacy and Terms still rewrite the entry they open on, and the classic
reader's close rewrites its own entry (`services/readerUrl.ts`), so a Back right after those can stay on the same
view. Tests: `App.history.test.tsx`, `services/appHistory.test.ts`, `services/pageTitle.test.ts`,
`components/comicstudio/mobile/backStack.closed.test.ts`, `components/comicstudio/mobile/layerHandoff.test.ts`,
`tests/e2e/studio.back.spec.ts` (the real app).

## Persistence & sharing

One `projects` row holds the full `ComicState` (panels carry their own
continuity + image history). Publish = `isPublic` flag → readable at
`/read?id={projectId}` (`ComicReader`), or share-token links via
`SharedViewer` (`share_tokens`). RLS: owners write, public reads published.

Share-link states (DS-3): before the comic opens, a legacy link shows one calm Atlas state:
- Opening… (checking the link);
- Sign in (401 / loginRequired), which comes back to the link;
- not active, in four forms: turned off or never existed (404), expired (410), not shared with this signed-in account (403), or moved to a Comic Studio link (409);
  a link only ever opens a comic owned by the person who made it: when the comic's owner is not the link's
  owner (or the comic is gone), `GET /api/shares/token/:token` gives the same 404 as a link that never existed,
  before the expiry and sign-in checks, and every token takes the same two lookups (the share, then the
  comic) whether or not the link exists (`resolveShareToken` in `server/src/routes/sharing.ts`). The
  `comic_shares` table is read and written by the server only: `server/sql/comic_shares.sql` keeps RLS on
  with no policies and revokes every privilege from `anon` and `authenticated` (harness test
  `server/sql/tests/comic_shares_access.test.sql`);
- Couldn’t open this comic (anything else), an alert with a reader-pressed Try again and never a timer. The raw server text stays in the console.

Project info shows governed users their usage as shares, never dollars (the totals, the per-artifact list, the generation log and its View JSON). Its ZIP gives them token counts in report/*, artifacts without `cost`, and a project.json without dollar fields (`estimatedCostRange` and any `…Usd`). Admins and no-limit accounts keep the dollar report.

## Gotchas

- Phase 0 spends images (≤ 1 style anchor + ≤ 10 sheets) before any panel
  renders — visible in the build log lines (`Creating reference sheets…`).
- Legacy projects with `pipelineMode: 'comicforge'` open in the classic editor
  (coerced in `App.tsx handleOpenProject`); their state predates this flow but
  the step machine is the same.
- `FEATURE_FLAGS.ENABLE_CHAR_SHEETS` (`services/modelPolicy.ts`) turns Phase 0b
  off if reference-sheet spend ever needs a kill switch.

## Handmade Books in the v4 studio

A family can start a comic from photos of a child's handmade book (New comic's **From a handmade book**, the empty
conversation's **Bring a handmade book**, or the composer's **Use these photos**). The **Book bench** (a feature
module, `components/comicstudio/handmade/`, header slot "Handmade book") takes the photos: one prepared at a time in a
worker, always re-encoded on the phone, sent three at a time, each cleaned by software into a straight page (here for
the preview, on the server for good). The child's cover becomes the comic's cover as it is and is never redrawn.

- Ops: `handmade_order`, `handmade_role`, `handmade_recipe`, `handmade_line`, `handmade_choices`, `handmade_gap`,
  `handmade_figure`, `handmade_pick`, `handmade_pilot` (its verdict only), `handmade_share` (client, free, all undoable);
  `handmade_status`, `handmade_photo`, `handmade_flat`, `handmade_page_read`, `handmade_cover_read`, `handmade_story`,
  `handmade_built`, `handmade_public_flat`, `handmade_forget` (server). Photos are the `handmade` ref owner (24 per
  book). A retake is one
  upload with `replaces=<photoId>` (the server swaps it in, in its story place and role).
- Actions: `handmade_flatten`, `handmade_cover`, `handmade_take_inbox`, `handmade_confirm` (free; a refusal is a stream
  error in words; `secondLook` asks another model about stopped words, `noTitle` leaves a stopped cover title out) and
  `handmade_read` (SpendKind `read`: a small text step asked for directly, `ActionHandler.directAsk`;
  it shows the approval card past the big-spend line, a budget or confirm 'always'); `handmade_draw` (free: the drawing's
  approval card, `jobs.ts offerHandmadeBook`, always waiting for Approve) and `handmade_redraw` (one page again closer to
  the cover, a direct ask on the core `render_pages`); `handmade_mask` (the cover with the artist's name hidden) and
  `handmade_forget_photos` ("Remove the photos of the book", Comic settings) are free.
- Sharing a handmade book: every shared copy (the snapshot, the link's preview image, the publish gate's cover check)
  takes `publicCoverOf(doc)`, the child's cover with the by-line box filled with its own paper, unless the family shows
  the name; the share sheet opens on the **Family link** with "Names in this story", and the chat's publish card runs
  the same check and holds (docs/features/handmade-books.md § Privacy and sharing). A box over the name counts only for
  the cover image it was made on: a turned or re-cropped cover is withheld until the box is drawn again.
- The rail is Photos · Read · Check · Cast & look · Storyboard · Draw: Read states its price and reads every page and the
  cover (words type in as each page lands, the order comes from the writing, a missing page is flagged); Check puts
  every line beside its handwriting and confirms the words (free) as the comic's source after the platform text check;
  Cast & look (free, `handmade_build`) adopts the child's figures as their sheets (`Character.artSource: 'artwork'`, no
  sheet is ever drawn or quoted for them), sets the drawing-only style board and the measured, locked `handmade` look
  (`StyleBible.paperGround: 'ruled'`); Storyboard (`handmade_plan`, SpendKind `plan`, a direct ask like Read) makes the
  verbatim plan; Draw draws page 1 first on one approval card, shows it beside the cover (the Style check), draws the
  rest after a second Approve on the child's measured notebook paper (`handmade/paper.ts`, the paper-free art kept as
  `VersionMeta.paperless`), checks every page against the cover's hand (style meter + page check, `QcReport.handmade`;
  a drift offers a priced redraw, never an automatic one) and plays the Comes Alive reveal from the run's own stream.
- **Verbatim mode.** `planPages(ctx, {mode: 'verbatim'})` (and any whole plan of a book whose words are confirmed) is
  the storyboard of `server/src/comic/handmade/planRun.ts`: the writer's VERBATIM section replaces FAITHFULNESS, the
  planner returns spans and code fills the exact words (`shared/comic/handmade/verbatim.ts`), every scene starts a page
  (`pagePlanCheck.ts sceneBreakIssues`), and a deterministic adapter keeps every word when the planner cannot. Each
  lettered line carries `Line.src {segmentId, from, to}` (never hashed): the storyboard's badge counts every word
  against it (in reading order), and a word fixed in Check reaches the lettering for free once the words are confirmed
  again (they pass the text check first; a line re-lettered by hand keeps its text). Rewriting some pages of such a
  book is refused in words; "Draft it for me" arranges the book's own words and never rewrites its source, premise or
  title. On every path the storyboard plans only confirmed words and runs the balance check first (room for one repair
  round a part); Plan the pages on a confirmed book opens the storyboard on the bench, where its price is stated. An
  artist's own drawing (`artSource: 'artwork'`) is never redrawn as a sheet, even on a forced redraw.
- **Notebook lettering.** A free `notebook` lettering look (base faces only, so no Pro lock): wobbly `shantell-sans`
  balloons whose outline matches the artist's measured marker (1.2-3.2), cloud thoughts, dashed whispers, jagged
  `permanent-marker` shouts, and `kalam` captions in pencil on the new `note` shape (a lined strip with a margin rule,
  drawn by the vector renderer like every shape). Handmade books get it from the build (`HANDMADE_LETTERING_PRESET_IDS`);
  the picker does not list it, and shows it first and chosen on a comic that carries it.
- The slot keeps the bench mounted after Done, and mounts it hidden while a page waits for its flat: photos on their
  way are sent and pages straightened (the cover first, one at a time, on events only), and the comic's cover follows
  the Cover tile. Narrow compact headers (under 524 px) move "Handmade book" into the ⋯ menu.
- `render_cover` and a forced cover redraw are refused on a handmade cover, and while a cover photo's flat is on its
  way, in words.

The whole feature: [`handmade-books.md`](handmade-books.md).

