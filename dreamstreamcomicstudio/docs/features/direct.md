# Direct any panel with pictures (VIS-1, VIS-2, VIS-3, VIS-4, VIS-5)

**What the person gets.** Any panel can be directed by tapping pictures instead of writing prompts: how close the
camera is, where it looks from, the light, and each person's face, pose, gaze, spot and what they hold. Every pick is
one free edit of the plan with its own Undo. On a page not drawn yet that is all there is to it. On a drawn page the
pick is saved to the plan and the panel says it changed; "Redraw panel N" draws only that panel again, in the same hand,
at the price it shows.

## 1. The Panel sheet: one way in, three doors

The Panel sheet (`components/comicstudio/layout/direct/`) is the one surface. It lives in the lazy `layout/` folder, so
`tests/config/layoutLazyGuard.test.ts` already holds that nothing outside that folder loads it except through
`React.lazy`, and `layout/direct/directOwnerOnly.test.ts` pins who may import it.

| Where | How it opens |
|---|---|
| Pages board | A drawn page card's **Change a panel** (it replaced dr-panelfix's "Fix a panel"). A target over **every** panel (the checked rectangle where `panelEditBounds` has one, shown on its frame on a page shown in its frames via `panelShownBox`; otherwise the best rectangle the page knows, `panelBoxesFor`); a tap opens the sheet beside it. Escape on a target leaves pick mode with focus back on the button. |
| Page editor | Each panel's Camera `<details>` became one **Camera, mood and people** button (with the shot, angle and mood in words beside it). It opens the sheet beside the button; focus goes back to it on close. |
| Storyboard reader | The panel caption's sheet keeps the beat and lines and gains **Direct this panel** where the studio's own controller is at hand (the owner's Read tab). The sheet's body is drawn inside the reader, so its keys never turn the page. Every pick on a planned panel is free. |

Never in a public, shared or embedded reader (`directOwnerOnly.test.ts` scans PublicComicReader, ComicReader,
ComicReaderView and ImmersiveReader).

**Presentation** (`PanelSheet.tsx`, `AdaptiveSheet` with `panel`): a popover beside the panel or button on desktops and
fine-pointer tablets, a side sheet on touch tablets, a bottom sheet on phones (half, then full). Previous and next move
the sheet to the page's other panels without closing it.

**LAY-3 Layout mode.** While Layout mode is on, the page editor's stage belongs to Layout mode: a tap on a panel
selects its frame and never opens the Panel sheet. The inspector's "Camera, mood and people" button still works. (The
sheet adds no tap handler to the editor's stage at all.)

## 2. What is on it

`DirectPanel.tsx`: "Page N · Panel M" with previous/next and Close, the tabs (icon and one word; reopens on the tab used
last in this visit), the tab's picture tiles, and the bottom bar. The tiles are `components/ds/PresetGrid` radiogroups
(arrow keys move and choose, one Tab stop), drawn with ink pictograms (`library/procedural/DirectGlyphs.tsx`,
`currentColor`, no colour). The panel's current value carries the word **Now**; the checked tile is the person's pick
(**Auto** while the Director chooses). Five small tiles to a row leave no room for "Over the shoulder" on one line, so
the tile words wrap (hyphenated) rather than cut, and a row's tiles stay one height (`PresetGrid wrapLabels`).

| Tab | Pictures |
|---|---|
| Camera | Auto + 9 shots (Far away, Wide, Whole body, Waist up, Close-up, Eyes only, Over the shoulder, Detail, Through their eyes); a Farther ◀ ▶ Closer stepper; Auto + 6 angles (Eye level, From below, From above, Bird's-eye, Worm's-eye, Tilted); the lens behind **More** (only lenses that suit the shot, `SHOT_LENSES`) |
| Mood | Auto + 12 lights (Daylight, Golden hour, Sunrise, Blue hour, Night, Moonlight, Lamplight, Neon, Storm, Fog, Spooky, Backlit); **This panel · All of page N**; **Add weather · Free** opens fn-effects' Effects drawer on this panel (drawn pages whose art may be shown) |
| People | The panel's cast as chips (someone in the panel but not drawn, like a point-of-view viewer, reads "not drawn"); **Add someone** (the first eight, then "N more"); per person Face (12), Pose (16), Looking (Anywhere, At us, Left, Right, Up, Down, At ‹another person in the panel›), Where (a 3 × 3 stage, back to front and left to right; arrow keys move them), Holding (the book's objects, or Nothing) and "‹Name› isn't in this panel" |
| Fix | dr-panelfix's `PanelFixes`, unchanged; on a page not drawn yet, or a panel without checked edges, its own quiet line and **Open the page** |

One `lintDirections` issue for the panel shows as a quiet line with its free fix where one exists: a lens that fights
the shot ("Use a wide lens · free"), two people in one spot ("Let Leo stand anywhere · free"), directed but not drawn
("Add Maya · free").

The word chips that are one choice (the lens, where someone looks) are radiogroups with the same keyboard model as the
tiles (`tiles.tsx ChipRadios`: one Tab stop, the arrow keys move and choose, mirrored right-to-left).

**Keys** (fine pointers, never while typing): 1-9 the shots, Shift+1-6 the angles (by `event.code`, so every keyboard
layout works), M the Mood tab, [ and ] the previous and next panel. Arrow keys belong to the sheet: they never reach
the page behind it (the page editor turns the page on ← and →; it also ignores arrows pressed in another dialog,
`editor/keys.ts fromOtherDialog`).

## 3. One pick, one free edit

`shared/comic/direct/ops.ts directEdit(doc, {pageId, panelId}, change)` turns one tile into one `panel` op (the shot,
angle, mood, direction, cast list) plus `userSet`, with the exact inverse for Undo (`editOf`). The sheet sends it with
`studio.patch(ops, {undo: true, label})`: the bar's **Undo** names it on the button ("Undo · Close-up on panel 2",
"Maya laughing in panel 2", "Night on page 1"), screen readers hear it, and the studio's own Undo carries the same name.
Every pick is its own Undo (two quick taps are two, each named). The bar's Undo is for this panel's last pick: moving
to another panel with [ or ] leaves it behind (the studio's Undo still has it). A pick that would change nothing is
refused in words ("It's already that shot.") and nothing is sent. A drawn page is never redrawn by a pick.

**Auto.** The camera is one mark (shot, angle and lens together). The Shot row's Auto hands the whole camera back to
the Director ("Camera on auto"); the shot keeps its value. The angle's and the lens's Auto clear their value and never
mark the camera as the person's (a camera pick made before stays theirs). The light's Auto on **All of page N** lets go
only of the panels the person lit; a mood the writer gave a panel stays.

The vocabulary (`shared/comic/direct/vocab.ts`) is one list for the tiles, the prompt and the picks: each shot and light
has a label, a kid word, the words stored in the plan and the checkable sentence the prompt uses.

## 4. The bottom bar and Redraw panel N

`directModel.ts directBarOf` (pure) says the panel's state in words:

| State | Line | Spend control |
|---|---|---|
| not drawn | "Saved to the plan · free" | none |
| drawn, matches | "Drawn · matches the plan" | none |
| drawn, changed | "Changed since drawn · 2 changes · needs a redraw" | **Redraw panel 2 · ≈ $0.04** |
| drawn, changed, and the page stays out of date after it (a change beyond its panels, or a drawing made before the page-wide record: `pageStaysStale`) | "… · needs a redraw · page 3 stays out of date until it's redrawn whole" (said before the spend) | **Redraw panel 2 · ≈ $0.04** (it draws this panel's change) |
| drawn, this panel matches, the page out of date for a change no panel redraw can draw (its style, in-art lettering, continuity or a cast sheet changed) | "Page 3 changed since it was drawn · redraw the page to show it" | none (a panel redraw can't bring it up to date) |
| drawn before the page-wide record, no panel change left to name (its changed panels were redrawn, or something beyond them moved) | "Page 3 stays out of date until it's redrawn whole · drawn before changes were recorded panel by panel" | none |
| changed, edges not checked | the same line and `panelEditBounds`'s reason | **Open the page** (mark an area there) |
| drawing | "Page 3 is being drawn. Changes wait until it finishes." | none; tiles read-only |
| held back by the safety check | "Saved to the plan · free. … redraw the page safer from the board." | none |

**Redraw panel N** is a `GhostButton` in ink with the price in muted ink beside it (no colour on or beside a price). The
price is shared `estimateDocJobs(doc, panelFixJobs(), {byok, prices})`, the same list the server quotes; people on
DreamStream's allowance read a share of their usage, never `$` (`useCostFormat`). A tap is the person's direct ask: it
sends `fix_panel {mode: 'redraw', instruction, picks, quotedUsd}` at once, and the server's balance check, a fresher
price or the budget still stop it at Approve.

- `instruction` is `compileChangeInstruction` (`shared/comic/direct/instruction.ts`): only what changed in this panel,
  in checkable words ("Change only this panel: CLOSE-UP: head and shoulders fill the panel. Light: NIGHT: dark sky …
  Same moment and the same people; keep the line style, the colours and everything outside the panel."), at most 1200
  characters.
- `picks` are the vocabulary ids those changes name (`shot:close_up`, `mood:night`, `face:laughing`, …). The server keeps
  only known ids (`sanitizePicks`, at most 16) and logs them with the run (`comic_direct_redraw`: project, picks, count,
  mode; no words).

The run is dr-panelfix's run model (`layout/panelFixModel.ts`, one remembered run per panel, now with listeners so the
Fix tab and the bar show the same run): "Redrawing panel 2 · price", "Waiting for your Approve in the chat.", the
failure's words, or "Panel 2 redrawn · price" with **Earlier take · free** (`restore_render`) and **History**. A new pick
on the redrawn panel takes the bar back to "Changed since drawn" with **Redraw panel 2** (the Earlier take stays beside
it). No timers and no requests of its own: the doc the studio already streams says how it went.

## 5. Up to date after a redraw

`shared/comic/direct/redrawMeta.ts panelRedrawMeta`, used by the server's `fixPanelMeta`: a one-panel redraw that drew
the panel's plan (mode `redraw` with picks: `actions/panelFix.ts coversPlan`) replaces only that panel's entry in the
version's parts with its current fingerprint, so every other panel keeps its own reasons. The version takes today's
spec hash only when every difference from the parent's drawing is one the redraw drew: nothing is left out of date in
the parts, and nothing the spec hash reads beyond the panels moved since the parent was drawn. Every new page version
records that too (`VersionParts.page`: the panel order, layout, in-art lines, style, format and drawn look, through
`doc.ts pageFrameOf`; `VersionParts.sheets`: each cast member's sheet). A style change, a balloon edit in an in-art
lettered comic or a cast sheet drawn again keeps the page out of date through a panel redraw. Someone new to the page is
their panels' own change ("who's in it"): each redraw that draws them records the sheet it drew them from, so once
every panel holding them is redrawn the page is current. An edit keeps its base's page-wide record (it drew on the base
drawing). Otherwise the
version keeps the parent's hash, with exactly the remaining reasons. A version drawn before the page-wide record
existed (every page drawn before this release) keeps its hash too (what moved can't be known), and a parent drawn before
parts existed stays without: one panel never certifies the others. The sheet reads the same rule before anyone spends
(`pageStaysStale`): a changed panel on such a page still offers its redraw, and its line says the page stays out of date
until it is redrawn whole. On a drawing made before the page-wide record, another panel's own change is that panel's
(`pageWideStale` is false while a panel has one), so the Panel sheet, the Redraw tray and the Director all offer the
one-panel redraw; only once no panel has a change left does the page read as needing a whole redraw. A fix that repairs the drawing
as it is ("Fix the hands", the Director's own redraws, "Redraw panel N to fit") keeps the parent's entry, so a plan
change it did not draw still reads as a change.

## 6. The person's picks stay theirs (USER-SET)

`Panel.userSet?: { camera?: true; mood?: true; people?: true }` marks what the person chose in the sheet
(`shared/comic/doc.ts panelUserSetOf`; normalized on load and in `mergePanelPatch`; the server's `panel` op sanitizer
accepts it, clearable). It is never hashed (pageSpecHash and planInputHash read fields explicitly), never in the parts,
never published (the snapshot copies panel fields one by one).

- **The Director** sees one summary line ("USER-SET (the person chose these in the Panel sheet; keep them unless they
  name that panel): p1 panel 2 camera, mood; …"). Its commits go through `respectUserSet`
  (`server/src/comic/direct/userSet.ts`): on a marked panel the turn did not name, a Director op loses the protected
  fields (camera: the shot, the angle and the direction's lens; mood: the mood and the direction's light; people: who is
  in the panel, each person's direction and the off-panel voices), logged as `comic_userset_kept`. A turn
  that names the panel ("page 1 panel 2 …", "panel 2" with the page in focus, a focus on that panel) may change it.
- **The writer** carries the marks across a re-plan (`carryUserSet` in `normalizePlan`), unless the Director's turn
  targeted that panel.
- **The prompt** (`prompts.ts panelBlock`): a panel whose camera the person set says its camera in the vocabulary's
  checkable words (the shot's sentence and the angle's), and a set mood says "Light: <sentence>." instead of a loose
  mood word. Panels the person never touched keep today's words byte for byte.

## 7. The big-picture variant

`shared/comic/direct/profile.ts controlsProfile`: `kidsControlsOf` is LAY's `layoutAudienceOf` (an account ceiling of
PG or below, a kids book, a young creator, or the simple voice where it is on), and a test pins that they agree. That
variant has three tabs (**Camera · Faces · Light**), at most four tiles a row (three on phones), 56 px tiles, kid words
of at most two, no lens, scope, stage or holding, no Fix tab, and a **Magic** row of four one-tap changes
(`suggest.ts nextTweaksFor`: Zoom in or out, Night time or Sunny day, Funny face or Big smile, and one more light it
does not have yet). Zero questions and no age words.

## 8. Gallery, QA, tests

- Gallery: "Direct a panel" (`layout/direct/DirectGallery.tsx`, lazy in `ComponentGallery.tsx`): a planned panel, a
  drawn one that changed, and the big-picture variant on a synthetic comic, with a real local undo stack. A Redraw or
  quick fix there answers at once: "This is a preview: nothing is drawn or charged here."
- QA scene `direct` (`qa/app/scenes/direct.tsx`): `&state=planned|drawn|changed`, `&who=key|allowance|kids`,
  `&tab=camera|mood|people|fix`. The `panel-fixes` scene now opens the same sheet on its Fix tab.
- Tests: `shared/comic/direct/direct.test.ts` (vocabulary, one tile one change, Undo round trip, labels and refusals,
  userSet never hashed, instruction and picks, redraw meta, the audience matrix, the Magic row);
  `server/src/comic/direct/direct.server.test.ts` (prompt lines, targeting, respectUserSet on Director commits, the
  writer carry, the summary line, `coversPlan` and `fixPanelMeta`, the sanitizer); `layout/direct/DirectPanel.test.tsx`
  (tabs and radiogroups, a pick and its Undo, keys, every bar state, what Redraw sends, no `$` for governed people, no
  colour, the big pictures, the gallery); `layout/direct/directOwnerOnly.test.ts`; `layout/PanelFixes.test.tsx` (the
  board's Change a panel); `board/PageEditor.test.tsx`; `confidence/StoryboardReader.test.tsx`;
  `qa/app/scenes/direct.test.tsx`.
- First load (release 5, "Direct it with pictures"): the Panel sheet, the Redraw tray, the Effects drawer and the Review
  screen are all lazy, so they add no code to the entry. Their shared helpers (the undo stack, panel edits, effects,
  the tray's gate) now load from more than one lazy place, so the build splits them into small chunks of their own,
  and every such chunk's file name joins the entry's preload map (about 440 B gzip for this release). The release took
  more than that back out of the entry: the publish text check (`shared/comic/safety.ts`, on every page) reads a
  comic's editions through `shared/comic/i18nState.ts`, so the translation helpers and the language registry load with
  the studio and the readers instead. This is the same change, line for line, the fast-lane release makes, so the two
  merge cleanly; `tests/config/platformChunks.test.ts` keeps both out of the entry, under the unchanged ceiling.
- The QA harness checks every discovered scene's landmarks one test per scene (`qa/ComicQaApp.test.tsx`), so each
  scene mounts on its own time budget and a failure names its scene.
- The overflow check (`tests/e2e/overflow.spec.ts`) holds this release's new scenes (`direct`, `redraw-tray`, `effects`,
  `review`) to zero at 320, 360 and 1280 px: no label cut by an ellipsis and no long word run off the screen. The Panel
  sheet's tile words and the Redraw tray's item buttons wrap; the review's page line and notes line break a long word.

## 9. Left out on purpose

- Shift-click several panels, hover previews and a docked "Panel" tab in fx-editor's aside: the sheet is the one
  surface for now; the docked aside needs its own layout work.
- A 40% ink ghost of the new framing over a drawn panel: the words "Changed since drawn" and the pictograms say it; a
  ghost needs per-panel framing geometry the page check doesn't return.
- PlanCard mini pages: PlanCard has no per-panel pictures; its "Read the plan" opens the storyboard, where every panel
  opens the sheet.
- A "This scene" mood scope and an accent swatch: most comics have no scene record. Mood tiles are ink pictograms and
  words, never hue swatches (colour never replaces a word, and the tiles stay right in both themes).
- `edit_page` picks: the sheet never sends `edit_page`; one-panel redraws are `fix_panel`.
- The editor's page-wide "Edit with AI" box stays where it is (it edits regions and whole pages); a panel's "Say what's
  wrong" is in the Fix tab.
- Stage left and right are as drawn (not mirrored for right-to-left books).

## 10. One Redraw for all your changes (VIS-2)

**The Redraw tray** (`layout/direct/RedrawTray.tsx`, lazy; `shared/comic/direct/tray.ts`, pure). A slim ink bar above the
Pages board's page list, and at the top of the page editor's tools for that page, whenever a drawing is out of date.
Its line counts pages, not reasons: "Page 3 changed", "Pages 3 and 5 changed", "12 pages changed" when it is all of
them. It loads only when some page is out of date or a directed take landed while the
studio was open (`trayGate.ts trayMayShow`, a light module: the doc, the per-panel record and the safety verdict only). A tap opens it inline on tablets and desktops, and as a bottom sheet from a 44 px bar on phones.

| What | How |
|---|---|
| Items | `redrawTray(doc, {byok, prices})`: from `staleReasons`, every change to one panel is ONE job (`fix_panel` mode 'redraw', VIS-1's instruction and picks). A page is one page job (`render_pages`, that page, force) when 3+ panels changed and that is cheaper ("One page redraw is cheaper than 3 panel redraws"), when it is out of date beyond its panels, when a changed panel has no checked edges, or when it was drawn before per-panel records. |
| Each item | the panel's picture (the page cropped to its box; a drawing over the comic's rating or still being checked shows the veil's words, "Rated PG-13" or "Checking…", never the art), its reasons in words ("Panel 2: the shot, the mood"), **Redraw panel 2 · price** (or Redraw page 3, or **Redraw in this light for real** when a light filter stands in), and **Keep the old drawing · free** where possible. |
| Prices | only the shared price book (`estimateDocJobs(panelFixJobs)`, `quoteRenderPages`), the lists the server re-quotes; muted ink beside ink buttons; a share of usage for people on DreamStream's allowance. |
| One tap | the person's direct ask: it starts at once with its quote; the server's balance check, budget and a fresher price still stop it ("Waiting for your Approve in the chat.", "Not enough left for this redraw. The chat says how to go on."). |
| Redraw all | asks for ONE Approve in the tray (`trayApproveReason`: two or more jobs, past the big-spend line or confirm 'always'), then runs the jobs one after another, each re-read fresh and sent when the one before finished (no timers). The comic's budget is never the tray's to approve: only the server's budget gate can pass it, so `trayRunPlan` takes just the jobs that still fit under it ("One more waits: it goes over the budget set for this comic"), and when not even the first fits that one is sent alone and the server's gate is its one Approve, in the chat. A price that moved past the approved one by more than the plan's tolerance, a refusal, a gate, a failure, or a stream the person stopped stops the run and says how many ran; it never starts the next job beside one that may still be drawing. A dropped connection (the phone locked, the network went: RES-1's `lost`, owner decision 25) is no stop and never an error: the run keeps its approved jobs and their approved prices (`lostJobState` reads the doc): once the catch-up shows the job in flight landed, the rest carry on by themselves with no second Approve; if the doc shows it ended without a drawing, the run says so and starts nothing more; if nothing says whether it started, **Carry on** (no second Approve) or **Stop here**. A single item whose stream dropped shows no "Try again" (the doc shows what became of it). Out of credit, only a young creator (`caps.youngCreator`, owner decision 3) reads "Ask a grown-up for more"; everyone else, storybook authors included, reads "The chat says how to go on". Focus moves to Approve when it appears and back to Redraw all (or the status line) when it goes. |
| Keep the old drawing | `keepOldDrawingOps`: the exact inverses of this visit's edits that touch only that item's panels (from the studio's undo stack, `StudioController.undoEntries`), taken until those panels match the drawing again; one free, undoable patch. Changes made before this visit can't be reverted exactly (parts are fingerprints), so it isn't offered and the item says to change it back in the Panel sheet. |
| States | hidden, one, many, approve, running ("Redrawing 1 of 2…" in a polite live region), a page drawing ("Page 3 is being drawn · its changes wait"), failed, not enough, waiting for Approve, offline (disabled, "You're offline"). Kid words follow the Panel sheet's rule (`kidsControlsOf`). |

### The changed pages are one job

When every page has a picture and only whole pages are left to draw again, the board's bar sells them as one thing:
"12 pages changed" and one button, **Redraw the changed pages · price** (`tray.ts changedPagesOffer`, in
`layout/direct/RedrawTray.tsx`). The tap sends one action, `render_pages`, with the price it showed. It is the chat's
own action and the chat's own price (`quoteRenderPages`), so the button, the chip in the chat, the Approve and what is
drawn are one number (`server/src/comic/direct/changedPages.parity.test.ts`). The tap is the person's yes to that price,
as it is on "Draw all pages": it starts at once, unless it goes over the comic's budget or the price moved, and then the
server asks. A young creator approves it in the bar first ("Draw these 12 pages again?", **Approve · price**, **Not now**),
as they do for "Redraw all".

- A character picture the pages share is drawn once and counted once. Added up page by page it would cost more, so the
  bar never shows the sum of whole pages.
- A page whose words do not fit its panels is left out. A page whose last drawing failed, or whose picture the
  safety check holds back, comes along, and the line names it: "page 2 to try again". Whenever the button draws other
  pages than the ones that changed, it says how many it draws: "Redraw 11 pages".
- The cover is never in it.
- **One at a time** opens the pages, each with its own price and **Keep the old drawing**.
- When a panel can be drawn again on its own, the bar stays as it was: just those panels, which cost less.
- While a page has no picture yet, the button at the top of the Pages tab draws what is missing and what changed, and
  the bar has no price.

A new look, another layout or a character picture drawn again changes a page without a panel to name. `redrawTray` has
no item for such a page; the board reads `boardTray`, which adds one whole-page job for it. The page editor, the pins
and the server keep reading `redrawTray`.

### One thing for sale at a time

While the Book card waits, and while the book it started is being drawn (or is paused with pages or the cover left),
nothing on the board has a price (`board/bookHold.ts`). One line stands where the button was:

| What is going on | The line |
|---|---|
| The Book card still needs a look | Pick a look in the chat first. |
| The Book card waits for an answer, a character's picture or a drawing | The card's own line (`workPlan.ts OFFER_WAIT_WORDS`) |
| The Book card has its price | Your Book card has the price. Approve it in the chat. |
| Its pages are being written | Your pages are being written first, then drawn. |
| Its pages are being drawn | Your pages are being drawn, one step after another. |
| Its cover is being drawn | Your cover is being drawn. |
| It is paused | The drawing is paused. Resume or end it in the chat. |

A held card can still be opened and edited: only its draw button and its price are gone. That is the difference to an
open approval for that page, which also locks the card and says it waits for your OK. While a page's approval is open,
the redraw bar has no price either. Decline it, and the prices are back. The cover's own tab holds its paid buttons the
same way; its free choices stay. The chat's "Your book" card and its page details have no price then either. The way
back to the earlier picture after a redraw ("Back to the earlier take · Free") also stays.

After that, one button sells the whole step, in this order: pages without a picture, then the changed pages, then the
cover. A changed page's card has no price of its own, because the bar lists it; its ⋯ menu still draws that one page and
says its price. On the board the cover's card asks for nothing while pages changed: drawing them may bring a character's
new picture first, and a cover drawn before it would be out of date at once and paid for twice. The chat keeps the same
order. The Cover tab is where somebody goes for the cover alone, so its button stays while pages changed, with a line
that says when the changed pages are better drawn first (`coverTooEarly`); it waits only while the pages are being drawn
again, or for the cover's own open approval (`coverHold`). While a page has no picture yet, the cover can already be made
on its own card.

**The board's cards.** Until somebody picks a size, cards are small while a page has no picture yet, and large once
every page has one; on a phone they are always small. A size somebody picked always wins. The cover's button says "Make
the cover", then "Make another cover" once there is one, everywhere it stands. A page's picture as the cover is "Use a
page's picture · Free".

**Panel layout words.** In a young creator's studio the sheet that moves panels is "Panels on page 3", and the button
that opens it "Move the panels". "Look" is only used for the drawing style.

**Free light filters** (`shared/comic/direct/light.ts`). On a drawn page a Mood tap (`directEdit` 'mood') also lays a
shape overlay clipped to the panel, named "Light: Night", with the mood's fill, blend and opacity (`LIGHT_FILTERS`, one
recipe per vocabulary light), in the same edit: one Undo. Auto removes it; another light re-tints it. It prints like
any overlay. A page-wide pick lays filters only on the panels it changed: a panel already in that light (perhaps already
redrawn in it) keeps its drawing as it is. When a drawing that drew the light lands, the server removes the filter in
the same commit (`lightLandedOps`): a panel redraw that carried the mood pick, or any fresh drawing of the page.

**The Change card** (`layout/direct/ChangeCard.tsx`, at the top of the tray) for the newest directed take that landed
while the studio was open: a panel redraw that drew the person's picks, stamped `VersionMeta.change = {kind: 'direct',
panelIds, picks}` by the server (`actions/panelFix.ts fixPanelMeta`, never hashed). The studio remembers the takes that
land in this visit (`studioReducer` `takesLanded`, from the landing's ops event; `StudioController.takeLanded`): a take
from an earlier visit is finished work, so it brings back neither the card nor the tray (it stays in Versions and
History). It follows the studio's safety rule: a take over the comic's rating, or withheld, gets no card (the board's
SafetyVeil speaks for it, with Redraw safer), and the comparison sits in the SafetyVeil of whichever take needs it most
(an earlier take over the rating is blurred with "Rated PG-13 — your comic is PG" and Show; one being checked says
"Checking…"). "Panel 2 on page 3 redrawn · what it cost", **Before/After**
(`BeforeAfter.tsx`: side by side on tablets and desktops, a reveal slider with spoken values on phones, a manual Blink,
and hold "Hold for before" or `\` to see the earlier take), **Keep** (the card goes for this visit), **Back to the
earlier take · Free** (the take's own Undo while it is the newest edit, else `restore_render`) and **Try another · price**
(the panel again from its whole plan, a direct ask).

**Undo of what the server does for you.** The ops event can carry `undo: {label, forward?, inverse?, note?}`
(`events.ts OpsUndo`), sent by `session.commit(ops, {undo})` only when exact (`shared/comic/undo.ts undoOfCommit`); the
reducer queues it like a Director batch and the studio's one undo stack records it:
- a directed take: forward `render_use(new)` plus the light filters it replaced, inverse those filters back plus
  `render_use(previous)`; the notice reads "Undid: redraw of panel 2 on page 3. The new take stays in Versions; what was
  spent stays spent." whichever way it was undone (the pill, Ctrl/Cmd+Z, a two-finger tap, Back, or typing "undo").
  `spend.totalUsd` never changes. A pair the server named replays only while its own drawing is on screen
  (`renderPairCurrent`): after a later drawing landed (a page redraw), the Undo goes and says "The drawing changed
  since then, so that step can't switch it back. Every take is still in Versions." instead of throwing the later
  drawing off the page;
- `use_preset` the person picked ("Style: Noir"), `relayout_balloons` ("place page 3's balloons"; a page check that ran
  with it lands on its own, so the balloons keep their exact Undo) and `fit_render` (an exact `render_use` pair) undo
  from the toast and Ctrl/Cmd+Z.

**Finger taps** (Preferences › Touch, "Tap with two fingers to undo", on by default; `services/comicVoicePrefs.ts`
`fingerUndo`, synced with the account like the other preferences). On the page editor's canvas a quick two-finger tap
undoes and a three-finger tap redoes (`TouchCanvas onFingerTap`: every finger down within 350 ms, none moving past the
touch slop, nothing preempted; the zoom stays where it was). The switch has its own row; Haptics (fn-feel,
docs/features/comic-studio-motion.md § Studio feel) sits beside it, and an undo plays the studio's `undo` moment.

**Gallery and QA:** "Redraw your changes" (`layout/direct/RedrawGallery.tsx`: one, many, drawing, a landed take, big
pictures); QA scene `redraw-tray` (`&state=one|many|drawing|take`, `&who=key|allowance|kids`). Tests:
`shared/comic/direct/tray.test.ts`, `server/src/comic/direct/changedPages.parity.test.ts` (one price for the changed
pages), `components/comicstudio/board/PagesTab.test.tsx` (one thing for sale at a time, card sizes),
`server/src/comic/direct/vis2.server.test.ts`,
`server/src/comic/direct/vis2.undo.server.test.ts` (the paid take's pair end to end, fit, use_preset, relayout,
session.commit), `layout/direct/RedrawTray.test.tsx`, `useStudio.undo.test.tsx` (the note, the drawing-changed guard),
`mobile/touch/touch.test.tsx` (finger taps), `qa/app/scenes/redraw-tray.test.tsx`.

**What was followed (owner decision 15).** A directed redraw (fix_panel mode 'redraw' with the person's picks: the
Panel sheet's Redraw panel N, the tray's panel jobs, the Change card's Try another and the Director's `direct_panel`)
always runs the v2 page check, whatever COMIC_QC_V2 says, with one more item: each panel's framing as drawn
(`vision.ts` `framingVisionRubric`/`readFraming`, a ShotType, numbered after any handmade or style item). Its quote
carries that longer check, `DIRECTED_CHECK_EXTRA_USD` (about $0.0013) inside the redraw's price: the client prices it
with `panelJobUsd(doc, o, directed)` / `estimateDocJobs(…, { directedCheck })` and the server re-quotes the same action
with `priceImageJobs(…, coversPlan(action))`, both through `plan.ts directedQcExtraUsd`, so the button's price is the
gate's. A plain quick fix keeps today's check and price. When the take's check lands, `shared/comic/direct/followed.ts`
`followedOf` compares the reading of that panel with the picks — a shot (one rung away on the camera ladder is "close"),
a face (through the expression's words; the same family is "close"), where someone stands (the centre against a side
is "close") and a gaze at us or to a side — and the server stores it on the take (`VersionChange.followed`). A pick the
check can't see (an angle, a light, a lens, a pose, what someone holds) or a reading it left out is never claimed. The
Change card then says it under Before/After, in symbols and in words for a screen reader: "Followed: close-up ✓ · Maya
on the left ✓ · Maya happy ~ close". Until the check lands, or when it read nothing, the card shows Before/After alone.

**Left out on purpose (VIS-2):**
- The 'change' card in the chat: the Director has no way to start a directed take in this release (its `fix_panel`
  tool sends no picks), so a chat card would have nothing to show on the day it shipped. VIS-5 adds the Director's
  directed takes (`direct_panel`, `redraw_changes`) and with them the Card type, its settle rules and its CardRenderer
  entry; this card is the board's and the editor's.
- Hold to compare on the page canvas itself: the Change card's hold and `\` cover the take.
- Undo entries for whole-page redraws, and the tray's line on the stage strip and the parts tree: both already
  name every changed page ("· 1 changed", "Page 3, Out of date"), and the tray is the one place that counts
  changes. A link from publish readiness's out-of-date row to the tray waits for the Publish sheet release 7 is
  rebuilding (PUB-1).

## 11. The Director in pictures; bubbles try themselves on (VIS-5)

**Saying it does what a tile does.** A Director tool group `direct` (`server/src/comic/tools/direct.ts`, one line in
`tools/index.ts`, priority 43) is offered on a turn about a panel's camera, light, pose or face, or "redraw what I
changed" (`shared/comic/direct/hint.ts DIRECT_HINT_RE`), or with a panel in focus, and never on a handmade book (its pages
are the child's own; both tools also refuse there in words). Every other turn's toolset, rules and summary are byte for
byte what they were (a test pins it). Its one rule is a short tool hint, not a VOICE rule.

| Tool | What it does |
|---|---|
| `direct_panel {page, panel, shot?, angle?, lens?, mood?, scope?, people?, redraw?}` | The Panel sheet's own `directEdit` changes (vocabulary ids only; an unknown id is refused with the list), committed as one Director edit through the conflict guard (the receipt row has its Undo). A page not drawn yet: free and done. A drawn page: staged for the Redraw tray ("Staged, free: it waits in the Redraw tray (Redraw panel 2 · price)") unless `redraw: 'now'` **and** the person's own words asked for it now (`asksRedrawNow`: a change verb, "can you …?" included, and no "try / what if / later / don't redraw"; never a price question, a question about the change ("should I redraw…?") or a "don't spend / never redraw", read with the server's own spend words, `shared/comic/spendWords.ts`) on a panel their turn names (`targetedPanelIds`, the session guard's own reading: "page 3 panel 2", "panel 2 on page 3", or "On page 3, make panel 2…" with one page named). Then ONE panel redraw starts at once as their direct ask: the Redraw tray's own job for that panel (`redrawTray`: instruction, picks, quote), through tools.ts `spend` with `asked`, so the reply's cost clause is the run's "Started drawing … (≈ $0.05 …)" (a share of usage for governed people). Only the turn's first paid step can be a direct ask (`DirectorTurn.directAsks`): a second panel in the same turn, or one after the turn already started a spend, waits for Approve. Past the big-spend line or under "always ask" it waits for one Approve too (`directAskWaits` → gate 'policy'; a governed person's stored "never" is read as "big"); the balance check, the budget gate, a fresher price and the plan of work still stop it. A page that needs a whole-page redraw is saved and says so with its price; a page drawing now keeps its art, so the change waits in the tray and the reply says so. USER-SET: a part the person set in the Panel sheet on a panel the turn does not name is refused in words and not sent (the session's own guard stays as the second line). The reply names only what the commit really changed (a held-back or guarded change is never claimed). |
| `redraw_changes {pages?}` | The Redraw tray's quote. Nothing waiting says so. One job: started at once when the words asked for it now; only quoted (no approval card, a next step **See what changed**) when they asked about it ("how much would it cost to redraw my changes?", "should I redraw them?") or ruled a spend out; else its one Approve. Two or more: nothing starts; the reply lists them with prices and a next step **See what changed** (its Redraw all asks for one Approve and runs them one after another). |

**Picture questions.** `OptionVisual` gains `{kind:'shot', shot, angle?}`, `{kind:'mood', mood}`, `{kind:'pose', pose}`
and `{kind:'face', face}`, vocabulary ids only (`shared/comic/direct/pictures.ts pictureVisualOf`, used by
`optionVisualOf`; an invalid one is dropped and its option still works). ask_user's picture schema names the four kinds
(`{id}`; a shot may add `angle`), with no new property and no description so the core prompt stays inside its cap
(`golden/scenarios.test.ts`). OptionsCard draws them with the Panel sheet's glyphs (`library/procedural/DirectPictureArt.tsx`,
lazy, ink only), sized by the tile (72% of its box, so the 88 px phone tile and the 160 px desktop tile both show the
whole picture) with a shot's angle as a small badge in the corner; KID-2's option caps and consequence line
("Recommended · …") are unchanged.

**The Change card in the chat** (card `change`: `{pageId, panelIds, path, parentPath}`, `doc.ts normalizeChangeCard`,
settle rule "moved past", its line "Panel 2 on page 3 redrawn"). When a panel redraw the Director started lands as a
directed take (`VersionMeta.change`), the run's message leads with it (`jobs.ts directedTakeCard`, `changeCardOf`). The
client (`layout/direct/ChatChangeCard.tsx`, lazy through the layout feature module) shows VIS-2's ChangeCard
(Before/After, Keep, Back to the earlier take · Free, Try another · price) while the page still shows that take; once
the page moved on, the take was kept, or it is over the comic's rating, it is one quiet line.

**Words** (`layout/direct/WordsTab.tsx`; the Panel sheet's fifth tab, and the big-picture variant's fourth):

| Part | What it does |
|---|---|
| This page | The page as it is, lettered in the style being tried, over its art (`PresetGallery SampleArt`; art only where the owner may see it unveiled). |
| Lettering style | `PresetGallery` with `sample` (this page's own lines and balloons, the style applied exactly as a tap applies it; a tile plans only once it has been in view, through the studio's plans cache, so an edit elsewhere in the comic letters nothing again) and `onPreview`: hold 350 ms on touch, rest 300 ms with a mouse, or hold Space to try a style; letting go reverts; nothing is sent. A tap is one undoable `letter_style` (Enter and the arrow keys still choose). On a phone (narrow, or short in landscape) the styles are one sideways row (`variant="chips"`), so Text size and Move bubbles off faces stay in reach; tablets and desktops keep the grid. In a translated edition (the page editor's language switch, passed through the Panel sheet) the styles are shown but none can be chosen, with one line saying why. |
| How ‹Name› talks | For each speaker on the page (up to three): Style's own, Round, Soft, Boxy, Wobbly bubbles through `letter_style speakers` (base fields, so everyone has it); one Undo each. |
| Text size | S · M · L (the comic's base size). |
| Move bubbles off faces · Free | `relayout_balloons` on this page (its Undo is VIS-2's). |
| Painted-in lettering | One line, nothing to tap. |

The big-picture variant shows the page and four big style cards (Classic, Storybook, Manga, Handwritten), on phones too.
The page editor's Lettering gallery letters the page being edited (`pageSampleOf`), and its try-on shows on the page
itself: resting on a style (or holding it, or Space) re-letters the editor's page in it with no op sent, and letting go
reverts (`PageEditor` `letterTry`; never in an edition). QA: `?scene=direct&tab=words`. Gallery: "Redraw your changes"
adds "The Director asks in pictures" and the chat's Change card.

Tests: `server/src/comic/direct/vis5.server.test.ts` (offered or not, never on a handmade book, byte-identical when
inactive, a direct ask draws one panel with its cost and lands with the chat card, governed words, "try" and "don't spend"
stage, a price question or "should I…?" only quotes, a second panel in the same turn waits for Approve, Approve past the
line, USER-SET with "On page 1, make panel 2…", a guarded change never claimed, a redrawing page, `redraw_changes` with
two jobs, picture visuals and their load), `direct/direct.server.test.ts` (targetedPanelIds), `layout/direct/vis5.test.tsx`
(pictures at 320 and 768 px sized by the tile, the chat card's states, a hold previews with no op, a tap is one Undo, this
page's own lines, the phone row, the edition, in-art, kids), `board/PageEditor.letteringStyle.test.tsx` (the editor's
try-on on the page), `settle.turns.test.ts`, `tools.schema.test.ts`.

**Left out on purpose (VIS-5):**
- A plan-of-work step for two or more redraws: the plan's step kinds are fixed (plan, sheets, pages, cover); the tray's
  one Approve already runs them one at a time.
- Previewing on the canvas behind the Panel sheet: the sheet's try-on shows on the Words tab's own copy of the page (on
  phones the canvas is under the sheet), so no preview state crosses components. The page editor's own Lettering
  gallery does preview on its page.
- Per-speaker colour chips: colour on chrome is guarded; the Pro inspector keeps the full colour fields. NamedStyles
  stays Pro-only, so the per-speaker shapes live in Words.
- A separate `direct-chat` QA scene: the Gallery shows both chat pieces with the real components, and the `direct` scene
  opens on Words.
- `composeTurnReply`'s "Done —" clause: a Director take always lands after the reply, on its run's own message (which
  carries the card); a started redraw's reply already says "Redrawing … · cost", never "Done —".


## 12. Point and say: pins, voice and doodles on the art (VIS-3)

**What the person gets.** On a drawn page they point at a spot and say what should change there. A numbered pin drops
where they point; its words (typed, or spoken and read back) go to the drawing with the spot numbered on the page, and
Send says, before anything is spent, where the words go: a free change, one small redraw at its price, or the Director.
Pins wait in the Redraw tray until they are drawn; where guide pictures are on, a rough doodle goes with the pin.

**Dropping a pin** (`layout/direct/PinLayer.tsx`, lazy; owner-only, never in a reader):
- "Point & say" replaces "Mark up" in the editor's mode row and on the phone toolbar (P toggles it on desktop; Esc leaves
  it). A tap on the art drops a numbered pin; dragging outward from the tap widens its circle. One finger draws it; a
  second finger cancels it and pinches (the gesture arbiter's `pin` claim, preempted like Mark up's). A tap on a
  balloon (the lettering's own drawn outline, the one on top) drops no pin: the editor goes back to the lettering with
  that balloon picked and its editor open, since its words, size and place change there for free.
- Anywhere else on the art, a 500 ms hold that neither moves nor loses the gesture to a pan or a pinch drops one with
  fn-feel's lift (`feel('lift')`: the tick where vibration is allowed, the app's own tick inside the iOS app). A hold
  that starts on a balloon is the balloon's own (its menu). So is a press on anything that keeps its own gesture: a
  selected effect's body or handles (fn-effects), the Pro rail's Hand and Shapes tools (no pins while either is the
  tool), and whatever carries `data-no-canvas-gesture`. A hold stops, dropping nothing, when the page is hidden (the
  phone locks, another app: `services/resume.ts` `onPageHidden`) or the window loses focus, so it never lands later.
  Right-click on the art offers "Pin a change here".
- "Pin a spot" in the tools drops one in the middle of the page and focuses it, for the keyboard: the arrow keys move a
  pin (Shift: further), + and − resize it, Delete removes it, Enter opens its words. Each pin is a button a screen
  reader hears as "Pin 1, panel 2: make the hat red".
- At most three pins a page (`PIN_LIMITS.perPage`); the fourth says so ("A page holds 3 pins: send or remove one
  first.") in Point & say's hint, under the greyed "Pin a spot", and when a tap, hold or right-click tries one. Every
  change to the pins is one `page` op with the whole list (`shared/comic/direct/pins.ts`), so each has its ordinary
  Undo; an Undo or Redo touches only the pins that edit changed, as the page holds them by then (`rebasePinOps` in the
  studio's undo): a fix that landed since keeps its drawn pins gone.
- A pin remembers the drawing it was placed on (`PagePin.on`). A panel fix or a page edit of that drawing keeps it
  pointing there (the version names the drawing it was made from); a fresh drawing of the page, another take or an
  earlier version leaves it "on an earlier drawing": dashed on the art, read so to a screen reader, counted in the
  tools ("1 on an earlier drawing"), out of the tray and refused by the server until the person keeps it where it is
  ("Keep it here · free" on its card) or moves it (moving or resizing a pin places it on the drawing on the page now,
  and names the panel it is over).
- Edit with AI's "Mark an area" and "Circle an object" keep the box and ellipse marks (the same mode, the area marker);
  the Pro rail's Mark up tool is the area marker too.

**A pin's words** (`layout/direct/PinComposer.tsx`): a card beside its pin (phones: at the foot of the screen, above the
keyboard, `useKeyboardInset`, and never taller than what is visible above it: the card scrolls inside, title and words
first; a view under 480 px, a landscape phone with the keyboard up, lays the suggestions in one sideways row). It holds the mic (the one dictation control, private on-device Whisper by default; a take
fills the line and reads back "Heard: …"; voice never sends), one line (≤ 140), and three or four suggestions at $0
from what is under the pin (`pinSuggestions`: a drawn head inside the circle means a person — New face, New clothes,
Take away; else Add something, Change colour, Take away). Kids (`kidsControlsOf`) get the mic first and four big chips:
Bigger, New colour, Take away, Add a… While the person types, Send shows the route (`shared/comic/direct/route.ts`
`routeChange`, pure and free, from `grammar.ts` `parseChange`):
- **Free** — an effect (fn-effects' tiles: "add rain", "sparkles"), a lettering sentence the dialogue grammar
  understands, or camera, light, face and pose words on a panel not drawn yet (VIS-1's `directEdit`). "Apply · free"
  makes it one undoable step and the pin goes.
- **A redraw** — on drawn art the person's words travel as they said them. The button names and prices exactly the job
  the Redraw tray would send for this pin: "Fix 2 spots" (every pinned spot in that panel, `fix_panel` mode 'fix' with
  a region around them inside the panel's verified box), the panel's own "Redraw panel 2" when its plan changed too
  (the pins ride that one job), or "Fix 3 spots on page 1" (one `edit_page` across panels). Tapping it is the person's
  direct ask: it starts at once and states its cost; the server's balance check and a fresher price still stop it at
  Approve. Out of credit, the card says so in the Redraw tray's words: only a young creator (caps.youngCreator) is told
  to ask a grown-up, never an adult working on a kids book. "Add to Redraw · panel 2" keeps the pin waiting in the tray,
  for free.
- **Camera and light words on drawn art** ("zoom in", "from below", "make it night") are the whole panel's, which a fix
  of one spot can't change: the route stages them (`staged`). Either button first saves them to the panel's plan
  exactly as the Panel sheet would (`directEdit`; free, one Undo; a light shows at once as its filter), and the price
  is the panel's own redraw that draws them ("Redraw panel 2", or "Redraw in this light for real": `fix_panel` mode
  'redraw' with its picks). The pin goes with them; when other words still need its spot ("zoom in and add a kite"),
  it stays and rides that same redraw. A gutter pin has no panel to stage them on, so the Director takes those. Face
  and pose words stay spot fixes: the pin says who.
- **Ask the Director** — a question, words about the story or the book, or words the grammar can't place: an ordinary
  chat turn with the page and panel as its focus; the pin goes. Nothing is ever spent from here without a priced tap.
A pin dropped on a balloon never opens the card: the balloon's own editor opens instead (above). Closing the card (Esc,
×), moving to another pin, another page or closing the editor keeps the words on the pin as they now read, cleared
words included (never for a pin that went meanwhile); Enter never spends (a redraw route saves the words for the tray).
A panel's own redraw that also takes pins asks for each spot's change in the new take; a pins-only fix changes only the
spots. When the page is redrawn whole first (below), the card says the pin waits for the new drawing.

**Draw it** (`layout/direct/SketchPad.tsx`; only with caps.drawGuides, `COMIC_DRAW_GUIDES`, admins first; the client
keeps the server's literal `true` in `studioApi.ts` `asCaps`): a sketch pad over the pin's part of the page (shown at
30%), full screen on phones. It is a modal dialog: the focus moves into it, Tab stays inside it, and closing gives the
focus back to Draw it. A finger, a pen or the mouse draws; once a
pen has drawn, fingers stop drawing (palm rejection), and two fingers never draw. Undo takes back a stroke; Clear starts
again. Done rasterizes the strokes on the device — black on white, 1024 px, one PNG — and uploads only that picture
through the refs route (`POST …/refs?to=page:<id>&pin=<pinId>`). The content screen applies; a refused doodle says why
in calm words and nothing is kept; a drawing kept plays fn-feel's commit tick. Strokes
(`shared/comic/direct/sketch/strokes.ts`: simplify, quantize; VIS-4 reads the same) never leave the device or enter the
doc. Where guide pictures are off for the account (a doodle drawn while they were on), the pin's card says the drawing
waits ("Your drawing waits: drawings aren’t on for your account yet. Your words go with this pin.",
`shared/comic/direct/pins.ts` `DRAWINGS_OFF`), and the take's Change card says that spot was drawn from the words.

**Data** (`shared/comic/doc.ts`; all optional, never hashed, never published, exported or shown in a reader):
- `Page.pins?: PagePin[]` (`{id, x, y, r?, text ≤ 140, panelId?, guide?, heard?, on?, at}`, ≤ 3; `on` is the drawing
  it was placed on). Normalized when present
  (`normalizePagePins`); a page without pins is exactly as before. A duplicated page starts without them.
- `Page.guides?: GuideRef[]` (`RefAsset & {panelId?, guide: 'pose' | 'object'}`; ≤ 4 a page, ≤ 2 a panel). The page
  is a reference owner (`{kind: 'page', id}`, `page:<id>` in `refs.ts`): guides count toward the comic's photo cap, are
  added only by the refs route (one commit: the guide, the pin pointing at it, the pin's earlier doodle and any doodle
  no pin points at removed) and leave with their pin's redraw. Client ref ops on a page owner are refused.
- `VersionChange.kind: 'pins'` with `spots`, `guidesSent`, `guidesDropped` and `guidesHeld` (doodles that waited:
  guide pictures off) on the version a pinned fix makes.
- `fix_panel.pins?` and `edit_page.pins?`: the pin ids a fix draws.

**On the server:**
- The `page` op sanitizer accepts `pins` (`server/src/comic/sanitize/pins.ts`): ≤ 3, safe ids, the centre clamped onto
  the page, the radius bounded, the words on one line ≤ 140 (the safety patch screen then reads them with every other
  op's text), a panel only when it is on the page, a doodle only when it is one of the page's guides. `[]` clears them.
- A fix with `pins` (`jobs.ts` `pinWorkOf`): the page reference gets the pinned spots as numbered red circles
  (`assets.ts` `outlineSpots`, like `__region__`; `__spots__`, labelled "SAME PAGE — SPOTS TO CHANGE, NUMBERED"), the
  instruction carries one line per pin (`spotLines`), the doodles ride as "SKETCH GUIDE for spot N" references after
  the characters and before the style sample (`compileEdit`; at most two, `GUIDES_PER_JOB`, and the first to go when
  the model runs out of slots), the version records the spots and the doodles sent, dropped and held, and the landing
  commit removes the pins it drew (`pinsLandedOps`). Their doodles stay on the page (only an older doodle no pin points
  at goes; the next doodle upload sweeps those too), so the take's free Undo (`takeUndoFor`: the new drawing and the
  pins' `page` op, both ways) puts the earlier drawing back with the pins, their words and their doodles, waiting in the
  tray again; Redo takes them away again. The Change card's "Back to the earlier take" is that Undo while the take is
  the newest edit (`takeUndoLabels`: "spot fix in panel N on page M", "spot fix on page M", or the panel's redraw).
- A pinned page edit (`edit_page` with pins) pastes back only its spots (`regionOnly`): the version keeps each panel's
  record of what was drawn (`panelRedrawMeta`), so a panel whose plan changed and was not redrawn still reads as a
  pending change afterwards and its tray item stays.
- A pinned fix is a directed one (owner decision 15): its quote carries the longer page check (`estimateSpendAction`
  `pinsAsked`; the tray and the card quote the same), the check runs v2, and its issues item also looks for stray guide
  lines, scribbles or red circles left in the art (`vision.ts` `GUIDE_MARKS_RUBRIC`, only for these jobs).
- The doodle upload (`routes/comicRefs.ts`): `to=page:<id>&pin=<pinId>` needs caps.drawGuides (403 says to type
  instead), a pin on that page (409), room on the page (4) and in the panel (2, 409); then the normal upload pipeline
  (magic bytes, content screen, private storage). Once the picture is stored, the pin, its page and their room are read
  again, so the commit is built from the comic as it is then: a fix that landed meanwhile keeps its pins gone (a pin
  that went is a 409, and the stored picture is removed).
- Only pins that can be sent go to a fix (`pinIdsOn`, `sayingPins`): with words, and on the drawing on the page now.
- `COMIC_DRAW_GUIDES` (off | admins | all; `capabilities.ts` `drawGuidesCapsFromEnv`, `access.ts`), production
  `admins` (api-proxy/wrangler.jsonc; `docs/infrastructure/ENV_MATRIX.md`). Off, pins, their words and the numbered
  spots keep working for everyone; only Draw it and the guide pictures wait, and a doodle already on a pin says so (its
  card, the take's `guidesHeld`) rather than go unmentioned.

**The Redraw tray** (§10) lists pinned spots with words: all in one checkable panel, that panel's fix; in two or more
panels (or a gutter, or an unchecked panel), one page edit; in a panel whose plan changed, inside that panel's redraw.
Each pin item has "Remove the pins · free". A pin with no words, or on an earlier drawing, waits on the page, not in the
tray. A page that is redrawn whole (a legacy drawing, a change beyond its panels, an unchecked panel, or three panels
where the page is cheaper) lists no fix of its pins, which the new drawing would draw over: its item says its pins wait
for the new drawing (`pinsWait`), and after it each pin is on an earlier drawing until it is kept or moved.

**Gallery, QA, tests.** Gallery: "Point and say" (`layout/direct/PinGallery.tsx`: pins on the art, each route, kids, the
tray, the sketch pad). QA: `?surface=app&scene=pins` (`&state=empty|one|two|guide`, `&who=allowance|kids`,
`&guides=on`). Tests: `shared/comic/direct/pins.test.ts` (data caps and Undo, spots and lines, regions, landing, the
grammar, the router's golden of 300+ synthetic phrases × targets — free words never take a paid route, unclear words go
to the Director — and the tray's pinned items), `server/src/comic/direct/vis3.server.test.ts` (the sanitizer, a pinned
fix end to end with its spots, guide, record and landing, with guides off, without pins unchanged, the directed quote,
the spots SVG golden and RTL numbering, the guide rule, never in a publication snapshot),
`server/src/routes/comicRefs.pins.test.ts` (the doodle upload's flag, pin, caps, replacement, content screen, and a fix
landing while the picture is stored), `layout/direct/PinComposer.test.tsx` (tap, drag, hold, right-click, keys, a
second finger, a balloon's tap, a full page, every route with camera and light staged on the plan, a pin on an earlier
drawing, unsent words kept, voice read-back, no dollars for governed people, kids, an adult on a kids book out of
credit, a doodle that waits, Draw it, the sketch pad's focus, palm rejection and refusals, the tray, the Gallery, the
QA scene, and the Change card's waiting doodle and Back as the fix's own Undo), `layout/direct/PinLayer.test.tsx` (a
hold drops a pin; a hidden page or a lost window stops it; a press inside a gesture of its own never pins),
`layout/direct/PinComposer.phone.test.tsx` (the phone card capped above the keyboard, one row of suggestions when
short), `board/PageEditor.pins.test.tsx` (the editor: a tap on a balloon opens it, the fourth pin's words, Draw it
through the client's caps, a still press on a selected effect is the effect's), `studioApi.v5.test.ts` (`asCaps` keeps
`drawGuides`), `layout/direct/directOwnerOnly.test.ts` (no reader imports pins), `tests/config/envMatrix.test.ts`.

**Left out on purpose (VIS-3):**
- Pins and doodles on a whole-page redraw (`render_pages`, `planPageReferences`): a fresh page doesn't start from the
  drawing the pins point at. Pins wait for their fix; VIS-4 adds the pose guide to page renders.
- Telling who is under a pin from the drawing: the page check returns head marks, not people's outlines, so "on a
  person" means a drawn head inside the circle.
- Bringing pins back once a pinned fix's take is no longer the newest edit: "Back to the earlier take" is then a free
  switch of versions, which keeps the page's pins as they are; the earlier take is in History.

## 13. Show it with a drawing: the pose figure and pose drawings (VIS-4)

**What the person gets.** Anyone in a panel can be posed by hand instead of described: a stick figure over the panel's
own picture, dragged into shape, saved for free with plain words the drawing always follows. Where guide pictures are on
(`COMIC_DRAW_GUIDES`, admins first) the figure also goes to the drawing as a picture, and a quick sketch of the pose or a
photo of a figurine can stand in for it. A photo of a real person never can.

**The ways in** (the Panel sheet's People tab, `layout/direct/PeopleTab.tsx`; owner-only, never in a reader):
- Under the Pose tiles (and, in the big-picture variant, under the faces): **Pose the figure** for everyone; with
  guides on, **Sketch a pose** and **Pose from a picture** too. A saved figure shows small with its words ("The figure:
  right arm raised high, facing right") with Change the figure and Clear the pose; a pose drawing shows "From Maya's
  pose drawing", or, while drawings aren't on for the account, "Maya's pose drawing waits: drawings aren’t on for your
  account yet. Pose the figure and its words go with the redraw." A pose tile picked later replaces the figure (one pose source per person per panel).
- **Pose the figure** (`layout/direct/PoseSheet.tsx`, lazy): a dialog, full screen on phones, with the panel's drawn
  crop at 45% under the figure (plain paper on a page not drawn yet). It starts from the saved figure, else the pose tile
  picked, else Stand. Drag a hand or foot (two-bone IK keeps the limb's length), an elbow or knee (turns the limb), the
  neck (leans), the head, or the hips (moves the figure); two fingers twist it; a pen drags joints and, once seen,
  fingers don't (palm rejection). A press takes the joint nearest the finger: on a small stage joints sit closer than a
  44 px finger, so their hit circles overlap, and the circle painted last never wins over a nearer joint (the smoke's
  hit-target probe allowlists that overlap as `pose-fp-joint-nearest-press`). The 16 presets (the vocabulary's poses), Flip, Facing (Front, Left, Right, Back) and,
  per arm and leg, Raise / Lower / Bend buttons that say what they did ("Right arm, raised high"; said once, by the
  words line's own polite live region). Every joint is a keyboard stop (Tab cycles them, hands and feet first); the
  arrow keys nudge it 1% (Shift 5%); hover shows the joint. fn-feel: a joint or a twist picked up is a lift (a tick
  where vibration is allowed), and the figure put down settles (commit; never a drag the system cancelled). A preset's name wraps to a second line rather than cut off
  ("Ready to fight" in a narrow column), and Facing keeps its four words whole on a row of its own when Flip leaves no room. "Use this pose · free" is one undoable `panel` edit. Cancel
  and Esc change nothing.
- **Big pictures** (`kidsControlsOf`): the six presets Run, Jump, Wave, Hug, Sit and Fly as big tiles, 56 px handles,
  Flip; no twist, no facing, no limb buttons, no sketch or picture.
- **Sketch a pose** reuses the sketch pad (`SketchPad.tsx`, pose mode): the panel's figure square at 30% under the
  strokes, rasterized on the device and uploaded with `to=page:<id>&pose=<panelId>&cast=<castId>`. **Pose from a
  picture** sends a chosen image the same way. The content screen applies, and so does its photo verdict: a photo of a
  person is refused in one line ("That's a photo of a person, so use a drawing or the figure.", 422
  `PHOTO_OF_PERSON`), a photo of anything but a figurine or another made thing likewise (422 `PHOTO_NOT_FIGURINE`, its
  own code, so a picture too small to use, the upload's own 422 `BAD_REQUEST`, says just that), and a picture the check
  could not read is not kept (503; fail closed: likeness). The words are one source,
  `shared/comic/direct/pose/refusals.ts`; the studio picks them by status and code in `layout/direct/sketchRefusals.ts`
  (a small module of its own, so the People tab never loads the sketch pad to say them). A refusal is said once, by the
  note's own alert role.

**The figure** (`shared/comic/direct/pose/skeleton.ts`, pure): 13 joints in the figure's own square (centred in the
panel at its shorter side, so a wide or tall panel never stretches it), "right" the character's own; bone lengths from
one table, presets built by forward kinematics, `moveJoint` (two-bone IK for hands and feet, rigid turns otherwise),
`flipFigure` (an involution), `faceFigure`, `twistFigure`, `liftLimb` / `bendLimb`, `poseWords` (deterministic, at most
12 words: "running, facing right" for a preset, else the body, each limb not at rest, a lean and the facing) and
`poseShapes` / `poseSvg` (black strokes on white, no text; eyes when facing us, a nose when turned): one source for the
figure on screen and the server's POSE GUIDE image. Stored as `PoseGuide {v: 1, j: 26 ints 0..1000, facing}`;
`unpackFigure` restores canonical bone lengths so rounding never lets a limb drift.

**Data** (`shared/comic/doc.ts`; optional): `PanelCastDirection.poseGuide?: PoseGuide` — the figure (`j`, `facing`) or
the person's own drawing (`guide`, a pose `GuideRef` of the same page; the drawing wins). Inside `direction`, so it is
in parts 'd'; `parts.ts` keeps a posed person's stance apart (`PanelParts.o`), so on a drawn panel the change reads
"Panel 2: how Maya stands" (`StalePart` 'pose'; a figure replacing a Pose tile's words reads only as the stance). A
version records each stance as the drawing had it (`stancesAsDrawn`, stamped by the job): with its POSE GUIDE (the full
fingerprint, joints included) or from its words alone (`poseSaidHashOf`: the pose words, which carry the facing, and
the drawing's path). So moving the figure without changing its words is no change for a drawing that never saw the
figure (guide pictures off, or its guide left out) and offers no paid redraw that could not show it, while a drawing
made from the POSE GUIDE reads it as "how Maya stands" (`changedStances`; the page check's "up to date" row reads the
same). A panel without a figure fingerprints byte for byte as before. `GuideRef.castId` names a pose drawing's person. `pose:figure`
and `pose:drawing` are pick ids; `orphanGuides` and `pinsLandedOps` never take a pose drawing a person's pose points at.

**On the server:**
- `sanitizeDirection` (`sanitize/consistency.ts` `posedGuideOf`) keeps a well-formed figure (26 ints in range, a known
  facing) and a pose guide only when it is one of this page's pose guides for that person and its upload check did not
  read it as a photo of a person; anything else is dropped, the rest of the direction kept.
- The refs route's pose form (`routes/comicRefs.ts`): COMIC_DRAW_GUIDES; someone in that panel; at most two drawings a
  panel (shared with pins' doodles, so a pin's doodle refused for a panel full of pose drawings says to remove a pose
  drawing, not a pin); one commit: the person's earlier pose drawing and any guide nothing points at go,
  the new `GuideRef {guide: 'pose', panelId, castId}` comes, and the panel's direction points at it.
- Prompts (`prompts.ts`): the pose words always ride the panel's Who line (`directionPhrases`). With
  `CompileOptions.poseGuides` (the runner sets it from caps.drawGuides) a posed person's POSE GUIDE goes too: the figure
  as `__pose__:<panelId>:<castId>`, rendered at prepare time (`server/src/comic/direct/poseGuide.ts`: poseSvg →
  sharp inside withSharpSlot, never stored) at the panel's place on the page canvas (the cells on a cells page) or on the
  crop for a panel redraw; a drawing as itself (an author reference). Labels: "POSE GUIDE for panel N. A stick figure
  showing only how NAME stands and faces. Copy the pose and the camera's viewpoint; never draw its lines." / "… The
  author's drawing of how NAME stands. Copy only where bodies are and how they are posed; never its lines, style, faces
  or clothes." At most two a job (doodles first on a fix), attached right after the characters but given only the slots
  left once everything else has its own, so they are the first to go. The Who line says "pose as in POSE GUIDE (Image
  n)"; a panel fix says "NAME stands as in the POSE GUIDE (Image n): copy the pose and which way they face, never its
  lines." A figure that can't be drawn recompiles every pose guide out (the words still go). A doc without a pose figure
  compiles byte for byte the same with the flag on or off.
- What went: logged as counts (`comic_pose_guides`); a directed redraw's take records `VersionChange.posesSent` and
  `posesDropped` (the people whose pose picture was left out, past the two-guide cap or for want of a slot), apart from
  the pins' doodles; the Change card names them ("Maya's pose figure couldn't go with it (no room beside the page's
  other pictures), so Maya's pose was drawn from its words."), never in the spot wording. With guide pictures off, a
  person shown only by their own pose drawing (no figure, so no pose words either) is recorded as `posesHeld`, and the
  Change card says that drawing waited and that posing the figure sends its words. A job that sent one gets the page check's guide-marks rule
  (vision.ts, now naming "a stick figure") without switching to the longer check; a directed redraw already runs it.
- Followed (`direct/followed.ts`): `pose:figure` reads the check's facing for that person ("Maya facing right ✓"; a
  quarter turn off is close, a half turn missed); a pose drawing's facing is not known, so it is never claimed.
- **directEval** (`server/scripts/directEval.ts`, dev only): `--spend`, the owner's own key (`DIRECT_EVAL_OPENROUTER_KEY`
  or `DIRECT_EVAL_GEMINI_KEY`), never in CI, never by an agent. It draws synthetic one-panel pages of an invented fox
  directed with a shot, an angle, a light, the figure and a doodle, reads them with the real page check and reports
  the followed rate per pick, the pose-match rate, stray guide lines, refusals and cost; `--write` records the rates
  beside the bars (pose match ≥ 70%, stray ≤ 2%) in `server/scripts/__fixtures__/directEval.thresholds.json`. The guard
  and the thresholds are tested (`directEval.test.ts`, no call).

**Gallery and QA.** The Gallery's "Show it with a drawing" showcase (`layout/direct/PoseGallery.tsx`): the figure, its
big-picture variant, the People tab's three ways with a saved figure, and Draw it behind "Try Draw it"
(page-compositions.md § Draw it; it goes on Done or Esc, so its keys never reach the other demos).
QA scene `?scene=pose` (`&state=tab|sketch`, `&who=kids`, `&guides=on`).

**Tests.** `shared/comic/direct/pose/skeleton.test.ts` (IK keeps bones within 1% over 400 drags, flip is an involution,
presets round-trip, poseWords golden per preset and ≤ 12 words, the SVG's colours and bounds, the figure's edit, stale
reasons and followed), `server/src/comic/direct/vis4.server.test.ts` (words always, the guide only with the flag and
after the characters, byte identity, the cap and trim, the crop, the PNG at three aspects and mirrored, a directed
redraw end to end, the third posed person named on the take, each stance stamped as drawn so a hips drag with the same
words is a change only where the POSE GUIDE went), `server/src/routes/comicRefs.pose.test.ts` (the route, the
person-photo and not-a-figurine refusals by code, the sanitizer), `comicRefs.pins.test.ts` (a panel full of pose
drawings), `layout/direct/PoseFigure.test.tsx` (one finger drags, a press on overlapping circles takes the nearest joint, two twist and
never drag, pen-first palm rejection, fn-feel's lift and commit, the keyboard, the sheet said once, the big-picture variant, the People tab's ways and a
drawing that waits, each refusal's words, the Change card's dropped and waiting poses, Draw it and its moments, the gallery and the scene) and the touch run `tests/e2e/editor.pose.spec.ts` (real CDP
touch and pen on Chromium over `?scene=pose`: the figure keeps its stage on a 360 px phone (the stage never shrinks in the
sheet's scrolling column), a one-finger hand drag keeps the arm's length and never scrolls the sheet,
two fingers twist with the second on the paper or on a joint, a finger after a pen never drags).

**Left out, and why.** The sheet does not force the Panel sheet's full detent: the pose sheet is its own full-screen dialog on phones.
A 3D mannequin, and photos of real people as pose guides (likeness).

