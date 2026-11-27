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

## Persistence & sharing

One `projects` row holds the full `ComicState` (panels carry their own
continuity + image history). Publish = `isPublic` flag → readable at
`/read?id={projectId}` (`ComicReader`), or share-token links via
`SharedViewer` (`share_tokens`). RLS: owners write, public reads published.

Share-link states (DS-3): before the comic opens, a legacy link shows one calm Atlas state:
- Opening… (checking the link);
- Sign in (401 / loginRequired), which comes back to the link;
- not active, in four forms: turned off or never existed (404), expired (410), not shared with this signed-in account (403), or moved to a Comic Studio link (409);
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

