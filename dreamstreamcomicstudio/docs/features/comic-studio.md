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

- Panels/covers/sheets: `gemini-nano-banana-3` (Nano Banana 3) by default,
  reference-capable, with 2.1 still offered. `gemini-3-pro-image` (Nano Banana Pro)
  is the pro-tier upgrade. A project that saved a model its maker has shut down moves
  to the replacement and says so once. The user's own selection (Settings → API & Models, or the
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
- **Inside the iOS app** (bridge v2) the app's edge swipe runs the same steps through `window.dsStudio.back()`: the
  topmost dialog, sheet, menu or card first (every one the studio shows on a phone is on the back stack or the overlay
  layer; the versions dialog, the pose sheet, the sketch pad and the pin card joined the back stack for it, so Android
  Back closes them first too; the reader's settings, shortcuts, language list, ⋯ menu and "Their page" report with
  `useDismissable`, without a history entry), then an inner screen, then an entry App pushed; at the studio's root the
  studio's Back closes the app's workspace (`nav.leave`). [features/ios-app-bridge.md § 6](ios-app-bridge.md#6-bridge-v2-and-studio-back).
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

## The studio's room: the split, the phone header and the title (ag-shell)

Fixes after the stages and panel releases, so the conversation, the board and the comic's name keep the room they need.

### Expanded navigation never crushes the split

- **Docked open only where the split keeps 900 px** (`panel/panelPreference.ts` `studioPanelDocksOpen`): from 1024 px the
  studio docks the slim rail (3.5rem), and the open panel (14rem, `STUDIO_PANEL_OPEN_PX` 224) docks only when the width
  less 224 px leaves the conversation and the board 900 px (`STUDIO_SPLIT_BESIDE_PANEL_MIN`), so from 1124 px. On a
  coarse pointer it docks open only from 1280 px: an iPad held sideways (1180 or 1024 px) keeps the rail.
- **Where it cannot dock open** (from 1024 px up to those widths), the header's panel button reads "Open project
  navigation" and opens the same `SideSheet` the phones use, over the studio, with the rail still docked. The
  remembered "open" choice is neither restored nor written there: someone who opened it at 1440 px and picks up the same
  account on a 1180 px iPad gets the rail, and their choice for the wide screen stays. The sheet closes when the layout
  changes (a rotation). The rail's id is `<panel>-rail` while the sheet is the panel the button controls, so
  `aria-controls` names one element.
- **The default split keeps each side's minimum** (`mobile/shell/StudioLayout.tsx` `SplitView`): the split measures its
  own width (a ResizeObserver) and clamps the stored or default share at render, so each pane keeps `minPanePx` (320 px
  below 1024, 360 above) wherever two fit; where they do not, it stays half and half. The share is of what the panes
  share, the width less the gutter (`splitGutterPx`: the 24 px touch strip, the 8 px fine line), so a 768 px touch tablet
  in portrait gives the conversation its 320 px, not 42 % of 744 px (312 px). A drag and the arrow keys stop at the same
  minimum, and a drag follows the pointer px for px. The stored split changes only when the person drags or uses the keys.

### Phone header

On a phone (the `single` and `single-rail` layouts) the header is the panel toggle, the comic's name, then Share, the
wallet, the usage meter, History and the Handmade book where they show, and ⋯: Back · Title · Share · ⋯ at heart. The
Director is not in it: on the Board it lives in the thumb zone, in the Director Dock above the tab bar (a pill at the
foot of the rail held sideways), which opens the ask sheet at its half detent, or at full while an approval waits ([`director-dock.md`](director-dock.md);
dr-dock removed the header's Ask). At 320 to 430 px the controls cannot all sit beside a readable name, so
`mobile/shell/headerFit.ts` `phoneHeaderFit` (pure, from the controls' real widths on touch, so nothing moves after the
first paint) keeps the name at least 96 px (`HEADER_TITLE_MIN_PX`) and lets the rest give way in one order:

1. For a person on the allowance the wallet is in ⋯ on every phone (its Spending row says the share of usage). With an own
   key it is there below 360 px.
2. The wallet moves into ⋯.
3. Share moves into ⋯: a "Share" row, first among the rows that moved, with the comic's sharing state as its detail
   ("Private", "Library + link", "Link only" or "Paused") and, when there is something to do, a note on its own line under
   the label, where a narrow menu never cuts it ("Changes not published" when the published copy is behind, "The link
   isn’t active" while review has paused it; `share/ShareButton.tsx` `shareStatus`, the button's own words). While there
   is a note, ⋯ carries the attention dot the Share button had, and its description says it ("Share: changes not
   published"). The row opens the same Share sheet: the header's Share slot keeps its sheet mounted and drops only its
   button (`HeaderFitContext`). With Ask gone, Share stays in the header on every phone width unless the header is
   crowded (a governed person's usage meter, History and the Handmade book on a narrow phone).

The rows that move in go above KID-1's "How I talk" group (Talk simpler, More detail, Automatic), which stays together
and last. A governed person's wallet keeps its words in ⋯ (a share of usage, never $).

**The next step under the name.** On a phone the line under the name is the comic's next step: "Next: pick a look"
(`stageView(facts).next`, the words the strip and the panel use), "Waiting for your yes" while an approval or a plan of
work waits in the chat, never a price. It is a button of its own (`breadcrumb/StudioBreadcrumb.tsx` `TitleNext`) and a tap
goes there, from the chat as from the board; its description says where ("Opens the Look tab"). The name's field takes the
line above it, so a tap on the step never starts a rename. The two share the one 44 px header, so neither is a 44 px
target by itself (24 px for the name; the step's reaches 10 px below its line), which `data-hit-exempt` says to the layout
harness. Cut on a narrow phone, the line ends in an ellipsis with every word in its name and its tooltip. It hides while
the name is being edited, and the field takes both lines.

**A finished book's word.** Published with nothing to do, there is no next step: "Published" stands there instead, in small
muted words at every width, inside the name's own 44 px target and named to screen readers as its description
(`aria-describedby`). The layout harness sees the field's box over that word as a collision; that is the design (the name's
words are on the top line, the word in the field's bottom padding), so `tests/e2e/allowlist.json` records it as a false
positive (`shell-fp-title-stage-in-field`, matched to that line and the title field only). Wider layouts show the
breadcrumb's crumbs beside the name (`comic-navigation.md` §6b).

### The comic's title

Escape in the title field puts the name back and leaves it: the field marks the cancel before it blurs, so the blur no
longer saves what was typed (`breadcrumb/StudioBreadcrumb.tsx` `TitleField`, the board's `InlineField` rule). Enter and
leaving the field still save.

### A new comic opens at its heading

The conversation's resize watcher keeps the log pinned to the bottom only once there are messages: an empty comic's
welcome loading in no longer scrolls a short screen past its heading (`conversation/ConversationPane.tsx`).

### Navigation reaches Chat

The studio's side panel gets App's Chat link (`App.tsx` `comicPanelLinks.onChat`), as My comics, New comic and Images do:
Chat is in the panel's Go to and in the rail from inside a comic.

### My comics

The list's own fixes (the search bar laid out by its own width, 16 rem cards, one name, sentence case, the page's
language for edit times, no Duplicate on a studio comic, the safe areas, and "Start a comic like this" replacing its
lines) are in [`my-comics.md`](my-comics.md) §3 and §4.

Tests: `ComicStudio.test.tsx` (the open panel docks at 1180 px fine and 1280 px coarse, and opens over the studio at
1024 and 1100 px and at 1180 px coarse, the remembered choice not restored there; the phone header at 320 and 430 px:
no Ask, Share in the header and the wallet in ⋯ above "How I talk", a crowded header moving Share into ⋯, the Share
row's state and note and the dot on ⋯, the next step's line; the Director Dock right above the tab bar and the rail pill held
sideways), `mobile/shell/headerFit.test.ts` (the name keeps 96 px at every width from 320 to 599 px, governed or in
dollars, on the board or in the chat; the order of give), `mobile/shell/shell.test.tsx` (the default split's minimum, the gutter
counted: 320 px at 720 and 768 px touch, 360 px on a desktop), `breadcrumb/StudioBreadcrumb.test.tsx` (Escape with real
focus; the stage line), `conversation/ConversationPane.test.tsx` (an empty comic stays at its heading).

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


## The Look tab (the Style page)

The board's tab is called **Look** everywhere a person reads it: the tab, the parts tree, the breadcrumb, the next step's
hint and every "kept in Look". The code, the ops and the URLs keep `style`.

`board/StyleTab.tsx`, three places: **Your look**, **Choose a look**, **Lettering**.

- **Your look** (`style/LookView.tsx`) is this comic's own cover and pages, whole and never cropped (`style/mosaic.ts`
  lays them out for the room there is), beside its name, colours, art direction, linework and never list, each edited in
  place. Colours really found in the drawn pages are offered under the palette (`style/colours.ts`, read on the device).
  Before a page is drawn it shows the look's sample and says it is from another story; a look with no sample shows its
  colours. A comic with no look yet is offered the drawn looks.
- **Choose a look** (`style/LookGallery.tsx`): looks with a real drawing first, all of the same page, then the rest as
  swatches; best fit first, with why it fits when that is true. With pages drawn (or a board locked) it asks once and
  says what stays (`style/SwitchLook.tsx`); otherwise the look applies at once with Undo. Nothing is redrawn either way.
  "Draw 3 looks" is the one priced tap.
- **Lettering** (`style/LetteringView.tsx`) letters one of the comic's own pages in every style.
- A look's sample drawing is a bundled file, never an index lookup and never a drawing made up in code. The list to extend is
  `library/lookFiles.ts` (its header says how); every surface picks a new one up at once.

## Your drawings lead (STY-1)

Behind `COMIC_STYLE_SAMPLES` (production `all`, a kill switch; off = today byte for byte). A comic's own drawings can
lead its look: `doc.style.lead: 'samples'` with a drawing in Style that can be sent. Then every page, sheet, cover and
edit carries up to 3 of them (the starred one first, hidden ones kept but not sent) on every image model, labelled
"THE ARTIST'S OWN DRAWING n" (Exactly like mine) or "STYLE SOURCE n" (Inspired by them), and the style words come from
the drawings' measured hand ($0, `server/src/comic/style/measure.ts`), never a preset or the default spec.

- Ways in: the composer's "Draw my comic like these drawings? [Use my drawings]", "like my drawings" in chat
  (`set_style {drawings:true}`, no question), the drawings card ("What should I do with this drawing?", leading with
  "This is how I draw"; young and simple voices keep the Picked card, which now makes them lead), and the tile's
  [Draw like these].
- The **Your drawings** tile (`components/comicstudio/style/YourDrawingsTile.tsx`) leads the Look tab's Your look,
  sits above the Style panel's presets and opens the References drawer's Style section: "Led by your drawings (3)",
  the strip (★ first, hide, remove with Undo), [Add drawings], [Exactly like mine | Inspired by them] and Stop. With
  the flag on it replaces the Look tab's references strip; "All pictures in Look" opens the drawer.
- Reference tiles say Drawing or Photo; the model picker says "Keeps 3 of your drawings in view"; a drawn page says
  "Drawn from 3 of your drawings". Making the drawings lead (or changing the strength) puts drawn pages out of date;
  nothing is redrawn without Approve.
- Nothing replaces them unasked: `pick_style`, `use_preset` and `set_style` need `switchFrom:'samples'`, which the
  studio's style controls send on a tap. A look picked there applies with "Now using “X”. Your drawings are kept in
  Look. [Undo]".
- Leading with the drawings counts as choosing a look (the recap says "Look: Your drawings"), and they are measured
  however they came to lead, the Picked card and the Simple start included.
- The extra references go on the plan quote's one "extra references" line, and the board's page card, Draw selected,
  the timeline and the page editor name the same price as the gate. A lost drawing is said in a notice once the
  picture is saved ("Couldn't send 1 of your drawings: Maya's sheet was drawn from the other 2."), and when none can
  be loaded the job stops before anything is reserved ("Nothing was charged.").

## What I learned from your drawings (STY-2)

Under the same flag, one small paid read turns the drawings into words the person corrects with taps.

- **The read** (`read_style`, `server/src/comic/style/readRun.ts`): one vision call over up to 8 drawings (starred
  first, 1536 px), priced by the one function `estimateStyleRead` (about $0.010 charged for one drawing, $0.019 for
  eight; governed people see a share of their usage, never $). It is the first
  row of the one Approve for a new comic ("Learn the style from your 4 drawings"; a book's What happens starts "I study
  your drawing"), or a direct ask on the Look card ([Read my drawings · ≈X], which states its cost and starts on the
  tap). The same drawings again cost nothing; a failed read is not charged; published art is followed as inspiration
  only. Spend kind `style_read`; the log `comic_style_read` carries counts and enums only.
- **The Look card** (`components/comicstudio/style/LookCard.tsx`, one card in three variants: the chat card the read
  posts, inside Your drawings on the Look tab and the Style panel, and the Book bench's "Drawn like the cover"): "What I learned
  from your drawings", a row per trait with chips (the read's words and alternatives), the crop of the drawing it was
  seen in, "Say it your way", Not this, and Thinner/Bolder, Softer/Brighter, Simpler/Richer steps; Looks right and See
  the words. Every correction is a free op with Undo (`style_trait`, `style_tune`, `style_look`). Two styles, a thin
  set, published art and a photo or writing each get one plain note.
- **The kids card** (an under-13 account or a young or simple voice): "Your style", "Is this how you draw?", Lines,
  Colours and Faces as big chips, and [Yes, like that!].
- **The side panel** lists "Your drawings (3)" under Look; the Book card's Look tile says "Like your drawing".
- **New comic**: up to six drawings come along with the first message and lead the look, unless a look is picked there (then
  they are the hero only).
- **The Director** sees a LOOK line (the look in words once read, with its corrections) and has `read_style` (paid) and
  `edit_style_trait` (free); the writer and the image prompts read the same corrected words.

The whole feature: [`style-from-drawings.md`](style-from-drawings.md).

## Use what's already yours (STY-4)

Under the same flag, a picture the person already has (from another of their own comics, their Image workspace or this
comic) becomes the look, a character's picture or a place's picture, free and instant, with Undo.

- **The action** `library_use {itemId, to?, role?}` (`server/src/comic/actions/library.ts` → `style/adopt.ts`): free,
  software only. `itemId` is `comic:<projectId>:<path>` or `image:<uuid>.webp`; `to` is the look (default), a
  character or a place; `role` is Sample or Inspiration for the look. It reads only the caller's own comics
  (`store.load(projectId, caller)`) and workspace folder, copies the bytes into this comic's own ref lane and commits one
  `ref_add` (with `addedBy:'library'` and a server-only `provenance`; the look's drawings lead). The outcome carries the
  words of its Undo toast ("Added your dragon from “Sky Lanterns” · free · Undo"); Undo is the `ref_remove` of exactly
  what was added. A picture a rule keeps out answers `blocked` with one sentence and posts a `source_note` card with the
  closest looks or one offered step. Flag off: today's "Your library isn't available yet.", before anything runs.
- **"Use a look from…"** (`components/comicstudio/style/SourceSheet.tsx`), from the Your drawings tile, the Look
  card's sample strip and the composer's + menu ("From my comics and images"): tabs Camera and Files · My comics · My
  images · This comic, a listbox of pictures, and per picture Use as the look / Use for a character ▸ / Use for a place ▸.
  A bottom sheet with 2 columns on a phone (3 on its side), a clamped popover with two panes on tablets and desktops. No
  request until a tab or a comic is tapped, never on a timer.
- **The Director** (tool group `style`, `server/src/comic/tools/style.ts`, offered only while the flag admits the
  person and never on a handmade book): `find_images {query?, from?}` (free) lists at most 12 of the caller's own
  pictures, numbered (their newest comics' pictures by label, caption, character, place and title; their newest
  workspace pictures for "my images"); `use_image {n | from, to?, id?, role?}` (free) adopts picture n, or with `from:
  'member' | 'link'` answers another member's comic or a web link with its reason and the closest looks (a
  `source_note` card, never the generic refusal redirect). The IMAGES rule is in the prompt only while the group is on.
- **Picture options.** `ask_user`'s visual `{kind:'image', n, use?, id?}` shows picture n as a tile on the one question
  card (`OptionsCard`; 4 at most on a phone, 6 elsewhere). Its action is a free `library_use`, so one tap runs
  `pick_option` (no model call), answers the question with that tile and shows the Undo toast.
- **When a picture can't be used** (`components/comicstudio/style/BlockedImageNote.tsx`, card `source_note`): another
  member's comic, a Studio Original not out yet, a rating above this comic's limit, the content check, a photo as a
  style, too small, mostly writing, or a web link (never fetched), each in one sentence, with up to 3 closest looks (a
  tap applies `use_preset`, free) or one step ([Use it for a character], [Snap it closer], [Make a comic from a handmade
  book]).
- **Privacy.** Where a picture came from stays private: the public snapshot carries no refs, so no provenance or source
  comic id reaches `pub/`. Logs carry enums only (`comic_source_adopt`, `comic_source_refusal`).

The whole feature: [`style-from-drawings.md` § 23](style-from-drawings.md#23-use-whats-already-yours-reuse-and-refusals-sty-4).

## Page design and the lettering (LAY-4)

The **Page design** sheet (Look tab and Pages tab row "Page design: … · Change", and Page design beside Layout in the
page editor) dresses every page at once in one of seven designs, each shown as a mini-page of the person's own page 1;
it is free, and Undo puts it back. A design's **Type** pairs with one balloon lettering look from the one preset list
(Comic with Classic, Book with Storybook, Editorial with Minimal, Handwritten with Handwritten). When a pick or the
Type row changes the Type of a book lettered over the art, the lettering look comes in the same change
(`letter_style` with `keepOverrides: true`), so the person's own lettering tweaks stay and one Undo puts both back.
A book whose words are drawn into the picture keeps its lettering and its words where they are. Young voices see four
big cards and no Fine-tune rows. Handmade books and webtoons have no page design.

The whole feature: [`page-compositions.md` § 16](page-compositions.md#16-page-designs-lay-4).

## Direct any panel with pictures (VIS-1)

Any panel can be directed with pictures instead of prompts: the camera (nine shots, six angles, a lens behind More), the
light (twelve moods, this panel or the whole page) and each person's face, pose, gaze, spot and what they hold. One
**Panel sheet** is the way in: the Pages board's **Change a panel** (a target on every panel of a drawn page), the page
editor's **Camera, mood and people** on each panel, and the storyboard's **Direct this panel**. Every pick is one free
edit with its own Undo. On a drawn page the bar says the panel changed and offers **Redraw panel N** at its price (one
`fix_panel` redraw of only that panel); dr-panelfix's quick fixes are the sheet's Fix tab. The Director and the writer
keep the person's picks (USER-SET) unless a turn names that panel. Kids get three tabs of big pictures and a Magic row.

The whole feature: [`direct.md`](direct.md).
