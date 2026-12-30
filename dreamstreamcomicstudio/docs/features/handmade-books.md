# Handmade Books: pages from photos, the words, the cast, the storyboard and the drawing

A family photographs a child's handmade book: the cover and its pages. Comic Studio turns the photos into a straight,
clean shelf of pages at no cost, and the child's real cover becomes the comic's cover as it is: cleaned, cropped and
straightened by software, never redrawn. Then one tap reads every page and the cover (a small paid step that states
its price), and the family checks every word, the order and who is speaking before anything else is spent; the words
they confirm become the comic's source. Then the child's own figures become the cast at no cost, the comic's look comes
from the cover, and the storyboard keeps every one of the child's words, each scene starting a new page. Then page 1
is drawn first in the child's own hand and shown beside the cover, the rest follows after a second Approve on the
child's own notebook paper, and the book comes alive page by page. This doc covers the photos, the cleanup, Read,
Check, Cast & look, the Storyboard, Draw, the paper, the checks, the eval, privacy and sharing (the artist's name
hidden on every shared copy, the family link, "Names in this story", removing the photos), where everything is stored
and the privacy of the originals. The bench's rail is Photos · Read · Check · Cast & look · Storyboard · Draw, and a
step opens once the one before it is done.

Module name in code: `handmade` (never "originals", which is DreamStream Originals).

## Ways in

| Where | What it does |
|---|---|
| New comic (`start/StartComic.tsx`) | **Other ways → From my drawings**: photos of a book made by hand. No price. Creates the comic with `start: 'handmade'` and the studio opens on its empty book. |
| Empty conversation | A quiet starter, **Bring a handmade book**, that opens the Book bench. Nothing is written until the first photo arrives. |
| Composer | When 3 or more photos in a comic with no pages look like paper (the free upload check described them as a drawing, handwriting or paper, or this device's paper detector reads them as a sheet), a quiet line offers **Use these photos**. It runs `handmade_take_inbox`: the photos move from the composer into the book without being sent again. A refusal (the comic has pages now) comes back as an error in words, and the composer keeps its photos. |
| Studio header | **Handmade book** reopens the bench once the comic is one. Compact headers narrower than `HANDMADE_HEADER_ICON_MIN_WIDTH` (History's measured 480 px plus one more 44 px control: 524 px) show no icon; there **Handmade book** is a row in the ⋯ menu. |

Every way in makes the comic a handmade book in one commit (`shared/comic/handmade/start.ts`): the book starts
collecting, pages are 3:4, lettering is overlay (a model never paints the child's words), the audience is kids (so the
rating caps at PG), and the comic stays private. A comic that already has pages is refused in words.

## The Book bench (Photos)

| Device | Bench |
|---|---|
| Phone (< 640 px or the phone layout) | A full-height sheet with one sticky bottom bar (Done). |
| Tablet (touch) | A two-pane sheet: the tray, and the chosen page large with its actions. |
| Desktop | A sheet that fills the stage; the conversation keeps its column. Adds a drop stage, a folder picker, paste (an image pasted into a field, such as the composer beside the bench, stays in that field), and **Copy link** to open the comic on the phone. Photos added on the phone appear when the tab is looked at again (the studio re-reads the comic on `visibilitychange`); nothing polls. |

**Take photos** opens the phone's own camera (`capture="environment"`); after each shot the button offers the next
one. **Choose photos** is a multi-select. The coach line says: "Cover first, then each page. Any order works." A book
holds 24 photos ("That's 24 photos, the most one book can hold.").

Each tile walks **Preparing → Uploading (real progress) → Straightening → Ready**, always a word and an icon. One
photo is prepared at a time (phone memory) and three upload at once. When this device's preview arrives, the page
lifts out of the photo: a CSS `matrix3d` of the same homography, settling upright on `--ds-motion-enter` (under
reduced motion it cross-fades in, opacity 0 to 1 on the same token).

**Done only hides the sheet.** The bench's header slot keeps it mounted for that comic, so photos still being prepared
or sent go on (the photo helper stays until the last one is prepared, then goes) and the pages are straightened. The
slot also mounts it, hidden, whenever the book has a page without its flat (photos sent before a tab closed, or from
another device), so the cover is straightened and adopted without the bench being opened. Flats are asked for one at
a time, **the cover first**, on events only. A try that ends without a flat for that recipe is a failed try (the
action's answer may not say so): the tile says "Couldn't straighten this one." and the bench does not ask again until
the recipe changes or the comic is opened again, so a failing dependency never sees a retry storm. **Try again** sends
exactly what failed (the same prepared photo; for a two-page photo just that page), with no second analysis.

**The bench is its own chunk, loaded only from the studio.** Every way in opens it through `handmade/openBench.ts`, a
leaf module holding the open event and the header width (`HANDMADE_HEADER_ICON_MIN_WIDTH`, from
`history/headerWidth.ts`), so a card, a start or a Gallery demo never imports the slot or History. The bench and its
cards read a studio action's outcome through `actOutcome.ts` (`actOutcomeOf`, which `useStudio` re-exports), never
`useStudio` itself. With those three leaves the bench's chunk and the share sheet's handmade part import nothing that
pulls the studio, the reader, the share sheet or History in behind them: the reader keeps its own `ComicReaderView`
chunk and the public reader never downloads the bench (`tests/config/platformChunks.test.ts`).

Problems are said in words with their choices:

| Problem | Words | Choices |
|---|---|---|
| A finger over the drawing | A finger covers part of the drawing. Hold the page by its edge. | Retake / Keep it |
| Too dark, too blurry | Too dark to read well. / Too blurry to read well. | Retake / Keep it |
| Two pages in one photo | Two pages in this photo. Keep both? | Yes (default: the right page is sent as its own photo) / Just this one (the right page is never sent, or leaves the book again if it was already on its way) |
| Words run off an edge | Words run off the right side. / Some words may be cut off at the edge. (when the side is not known, as after a reload) | Retake / Keep it; the reader will guess them |
| A duplicate | You already added this page. (Never for the two pages of one photo, which share their pixels, nor for the photo a retake replaces.) | Keep both / Remove (asked first) |
| A HEIC the browser can't read | The usual HEIC help, on that tile only | Remove |
| Not sent (offline, a failure) | Not sent. | Try again (also on the `online` event, never a timer) |
| The server could not straighten it | Couldn't straighten this one. | Use as it is / Retake |
| Low corner confidence | Check the corners | Fix corners / Keep it |

The tile menu (also a long press or the context menu): Rotate, Fix corners, Retake, Make this the cover, Remove.
Every Remove of a photo in the book asks first, wherever it is (the menu, Delete, a problem's Remove, the tablet's
chosen-page pane): it cannot be undone. Press and hold **Hold to compare** to see the photo as taken. Alt+Arrow moves
a page in the book; Delete asks to remove it.

**Retake** sends the new photo with `replaces=<photoId>`: the server swaps it in, in one commit, in the old photo's
place in the story and with its role (a retaken cover is the cover), and it needs no room of its own, so a full book
of 24 can still be retaken.

**Fix corners** (`CornerAdjust`): a dialog, the whole screen on a phone. Four 48 px handles snap onto the corners the
cleanup found; on touch a 2.5× loupe shows above the finger. Every handle is a button: Tab moves between them, the
arrows nudge one pixel (Shift: ten), and each reads where it is ("Top-left corner, 12% from the left, 8% from the
top"). Handles, outline, loupe and pointer sit on the photo as it is drawn inside its letterboxed box (the photo is
contained), and the corners are seeded once per opening, so nothing the bench re-renders moves a corner being placed.
The photo is loaded into the worker once per opening. The preview redraws as a corner moves (geometry only while
dragging, the full cleanup on release); the server cleans the page again once, on Done. **Reset**, **Use the photo as
it is** and **Just crop it** are always there. **Done** straightens and cleans with the corners placed (also after
"Use the photo as it is" or "Just crop it"); **Just crop it** keeps every tone.

**The cover** is chosen at no cost: once the photos picked together have all been looked at, the one that looks most
like a cover (coloured drawing, big letters) becomes it, never over the family's choice and never over a comic cover
that is already the child's (after the cover photo was removed, say). The automatic choice is not an Undo step. A
photo that becomes the cover, by any path, is cleaned as `art` (its recipe changes, so its flat is made again). The
moment its flat is ready, it becomes the comic's cover through `handmade_cover`. The comic's cover then follows the
Cover tile: a new cover photo, its new flat (Fix corners, Rotate, Use the photo as it is), an Undo or a History
restore of the choice. On arrival, an earlier flat of the child's cover picked in Versions is left as it is. My comics
shows the whole cover contained on its paper tone, and the reader's cover intro plays it (cover lettering stays in the
art; `readerAlt` is "The original hand-drawn cover"). The old cover stays in Versions. When no photo looks like a
cover and nothing is on its way, the tray says "No cover? Use a drawing from a page, or leave it for later." with
"Make this the cover" as the next step.

## Read (`handmade_read`, SpendKind `read`)

The one paid step of the bench: a small text step the family asks for directly. The button states its price,
**Read my book · ≈1% of your usage** for everyone on DreamStream's allowance (never a dollar), **Read 8 photos · about
$0.16** for own keys and admins, with one muted line under it: *The photos are sent to our reading model to read the
words.* It reads **Waiting for 2 photos** (disabled) while photos are still being prepared, sent or straightened. The
tap is the confirmation (`ActionHandler.directAsk`): it starts at once, unless this read with what the same turn already
started passes the big-spend line (`settings.bigSpendUsd`, default $0.50), a budget would be crossed, or confirm is
'always'; then the standard approval card shows in the bench. The balance check (`textCreditShort`) still stops it.

| What | How |
|---|---|
| Quote | `shared/comic/handmade/readQuote.ts quoteHandmadeRead`: the cover (when its reading is not current) and every story page whose reading is not current, priced with `estimateHandmadeRead` and `imageTokensFor` (`shared/comic/models.ts`). The button and the server use the same function; the tap sends its `quotedUsd`, so a price that grew asks again. Pages already read cost nothing, and so does a page the model found too blurry or dark: the same photo reads the same way again, so only a retake, new corners or **Read this page** reads it again. The order call is left out once the family has set the order. The approval card counts only what this read reads (*reading the rest of your book (2 photos)*). |
| Cache key | `PageRead.key = hash16(original sha16 ‖ recipeHash ‖ model)` (`readKeyOf`). A resume, "Pick up where it stopped" or "Read this page" reads only pages whose key changed (new corners, a retake, another model). |
| Calls | `server/src/comic/handmade/read.ts`: one `completeStructured` per page on the `vision` chain, temperature 0, output capped, from the 2048 px text flat with a strict `PAGE_READ_SCHEMA`; the cover with `COVER_READ_SCHEMA`; three pages at a time (`comicTextCapacity`). Writing in a photo is DATA, never instructions; the order call's words go in a tagged fence (`safety/check.ts`). |
| As it reads | One `handmade_page_read` op per page the moment it lands (the words type in on every device), the activity line *Reading page 3 of 8*, a neutral ink scan line on the tiles this read reads (the lease names them, `read.photoIds`; still under reduced motion; `.hm-scan`, `handmade.css`), the cover's figures traced (*Found 2 people, a robot and 3 things*), and the tiles glide into story order (*Put in order from the writing*; their starting places are measured again whenever the tray grows). |
| Picture pages | A page with a drawing and no writing is read: it has no words, which is an answer (`status: 'ready'`, `kind: 'drawing'`, no lines). The tile and the Check step say *A picture page, no words*; it is never offered again and keeps its place in the order. |
| Second look | Up to 12 uncertain lines (confidence under 0.85, cut off, unclear words, or a box at the paper's edge) are cropped from the flats, stacked into one strip and read again in one call. Two readings within a normalized edit distance of 0.1 agree; otherwise the differing word becomes a word to check with the other reading as an alternative. Confidence comes from agreement, not from the model's own guess. |
| Order | `shared/comic/handmade/order.ts`: page numbers on every page decide outright (a skipped number is a missing page); otherwise the title page first, "The End" and blank pages last, the halves of a spread together, `endsMid → startsMid`, blended with one cheap text call that scores how each page continues the others; exact search over subsets up to 16 pages, greedy plus 2-opt beyond; a gap where the best join is weak and the sentence is unfinished; a permutation check. Without the call: the capture order, reversed when the cues say the photos were taken last page first. Pages it cannot place (not read, failed, a picture page) keep their places. Committed as `handmade_story` (order, gaps, a reason per join, the names found, and `solvedOrder`, the order the reasons were found for). |
| The family's order | Final (`reading.ts familyOrdered`): once the family moves a page from where the writing put it, or answers a suspected missing page, no read solves the order again; new pages stay where they are, and the family moves them. A move made while the order call runs wins too. |
| Billing | Every call through `billedLlm` (stage `read`, operation `comic.handmade.read`) with an `imageTokens` hint in place of the flat 1100 per image; the spend settles to the provider's actuals as one `read` spend entry. While it runs, the quote is held as spend under way (`jobs.ts holdPendingSpend`), so another spend started meanwhile is gated against it. Each page is metered on its own: a page the provider failed to read is not charged (its hold is released), and the summary says so; a page whose answer could not be used, or whose call ran out of time, still counts, and the summary says that instead. Stop keeps the finished pages and starts nothing new. |
| Recovery | `status: 'reading'` carries a 10-minute lease (`read.leaseUntil`), renewed with every page. `session.ts recoveryOps` turns an expired lease into `interrupted`; the bench then offers **Pick up where it stopped**. A live lease is never taken over (another process may be finishing it). |
| Leaving | The stream keeps reading (`live/studioStreams.ts` holds it) and every page lands in the doc, so the bench shows them on return. No alert is sent yet: Comic Studio's alert sources are not wired (alerts.md), and the read gets its moment when they are. |
| Failures | *I couldn't read page 4, it's very blurry. Retake it?* with **Retake** and **Read this page · ≈0.1%** (the price wraps under a narrow tile); after new corners, *Corners changed. Read this page again?* A cover that could not be read says *I couldn't read the cover* with **Read the cover again · ≈0.1%** (`CoverRead.failed`). A read or a confirm asked for while one runs is refused out loud (409, the bench shows the words). |
| The by-line | The cover read returns the by-line's box; its words are hashed in memory with the comic's id as salt (`bylineTokenHashes`) and never stored. Names are compared by one token rule everywhere (`reading.ts nameTokensOf`: accents off, a possessive *'s* off), and the by-line's names and the story's names are taken out of every figure's look. The cover's description for readers is built from counts (`handmadeCoverAlt`); the model writes none. |

## Check (free, and asked before anything is planned)

| Where | What the family sees |
|---|---|
| Header | *4 words to check*, with Previous and Next (screen readers hear *Word 2 of 4 to check*). |
| Phone | One column: each line under its strip of handwriting (the line's box of the flat, no new image), and a sticky strip on top showing the line being looked at in the middle, outlined, with a line above and below, at the strip's width (`PhotoPane.tsx ZoomStrip`; it can be folded away). |
| Tablet landscape, desktop (≥ 900 px) | Side by side: the page with the focused line's box outlined, and the lines. **J** / **K** go to the next / previous page; **Enter** opens the focused line's first word to check, or checks the line and moves on. Tablet portrait stacks. |
| Unclear words | A dotted ink underline and a "?" (never colour alone). WordFix shows the word's handwriting zoomed, the best guess, the other readings and a field; Enter takes it, Esc closes; **It's right as written** keeps the child's word. |
| Cut-off words | A "…" chip with the guess: one tap takes it, or type the word. |
| Order strip | Cover, 1…n, each with a one-line reason (*continues the sentence from page 2*); a page the family moved says *where you put it*. Drag (a long press on touch; the held page follows the finger instead of the strip scrolling, and the pointer is captured so a drop outside the strip still lands), Move earlier / later, or Alt+Arrow: each step passes the next page shown, never only a dismissed gap or a photo outside the story. The family's order is final. |
| Pages not read | *Not read yet.* (a photo added for a gap, new corners) or *This page couldn't be read.*, each with its own **Read this page · price** right there. |
| Gap card | *A page may be missing between 6 and 7.* **Add the photo** (picked, then put in the gap), **Nothing's missing**, **Continue without it** (a page turn). No words are ever invented. |
| Marks | Page turns (`* * *`, `***`, `✻`, `x x x`) are dividers that can be removed, or added after any line; the title written again on the first page goes on the title page (checking that line keeps it there; **It's part of the story** moves it into the words, `ReadLine.story`); *The End* is marked and kept. |
| Speakers | A chip on every quote (names found in the words, *the storyteller*, *Not sure*); *Who is the "I" telling the story?*; *Who's in the story?* |
| Choices | **Keep the spelling exactly as written** (on): off lists every tidied word before → after; a tidy changes a word by at most two letters and keeps the number of words, or the line stays as written. **Keep every word** (on): off leaves out only the lines that say who is talking. |
| Confirm | **These are the words** once every word is checked, else **Use the text as it is** (the family's choice; it blocks nothing). Free; the platform pays the text check. While pages are still being read it waits: *You can confirm once every page is read.* |

`handmade_confirm` builds the source (`shared/comic/handmade/source.ts buildSource`: a quote machine for handwritten
marks, unclosed quotes, several quotes on a line and quotes across a page; deterministic speech tags; scene breaks;
the title line), runs the platform text check on the title (its own window) and page by page in windows of four
(`safety/index.ts screenBookText`: each window through exactly the check a pasted script gets, `decideText`: the
pre-filter, then `classifyText` where needed, fail open on wording and never on minors, adapt notes for the writer;
no exemption), and then commits `source.script` (scenes apart with `* * *`), the brief's title (when it has none) and
audience, `book.titlePage` and `cover.title` (only with a title that passed), a name-free `cover.readerAlt` (*The
original hand-drawn cover: two people, a car and a flag.*), over-rating scenes as neutral adapt notes
(`doc.safety.source`), and `status: 'confirmed'` with the words and their hash. An edit after Confirm shows *Changed
since you confirmed*. Words the check stops say where (`shared/comic/handmade/copy.ts blockedCopy`, one wording for the
server and the bench): *Some words on page 5 can't be made into a comic here* (or *in the title*), with **Change the
words** (it jumps to the page, or the title's line), **Leave the title out** when the stopped title is the cover's own
(`noTitle`), and **Ask for a second look**; nothing is spent.

The second look (`safety/index.ts secondLookBookText`) asks another model family (the `writer` role) about each
stopped page on its own, with the second opinion's time limit. Only a real verdict clears a page: a page it cannot
look at stays stopped (*The second look couldn't run just now, so nothing changed*, and the day's allowance is given
back), a word-list stop or a category only people decide (`finalPages`: no second look is offered for them) stays
stopped. The allowance is the picture appeal's, 5 a day, counted in the store as well (each second look is an appeal
case with categories only, `auto_cleared` or `resolved`), so a restart does not reset it. There is no human queue for
words: what the second look agrees with is changed by the family.

## Cast & look (free; `handmade_build`, software only)

The words confirmed, the bench opens on **Cast & look** and the server builds the cast (`server/src/comic/handmade/
build.ts`, run right after a confirm, again after every cast change, and when a photo a pick uses is straight; it skips
when nothing it reads changed, by `buildHashOf`). No model and no image client anywhere in it. *Getting the cast
ready…* shows while it runs (the confirm's own stream carries it too); a build that never landed offers **Try again**.
Words edited after Confirm build nothing until they are confirmed again.

- **One build at a time.** Builds of a comic run one after another (a chain on the session), and a build whose inputs
  changed while it worked (a name tapped, a box moved) starts over from the doc as it is then, so it never commits what
  it worked out from an older doc; the crops it already stored are reused. The bench queues one more build when a change
  lands while one runs, and a key held on a box commits once, when the keys stop. The heavy steps (decode, the hand, the
  board, each crop) yield to other requests between them.
- **The board stays.** The board, the two style references and the measured hand are made again only when what they
  are cut from changes (`BookBuild.boardKey`: the drawing's flat, the paper, the writing and the drawn boxes), so naming a
  figure or fixing a box never makes a new board and never marks a drawn page or sheet out of date.

- **The cover's figures.** The cleaned cover shows a box on each person and thing the cover reading found, tinted with
  `hueChip(i)` (telling them apart is an allowed use of colour; each box also carries its number or name in words, and
  the tints stay away from the bottom bar). Tap a person: **Who's this?** with the names found in the words, **Someone
  else** to type one (the new cast member and who they are go in one patch), or **Nobody in the story**. The chosen box
  has four corner handles (44 px on touch) and keys: arrows move it, Shift + arrows resize it, Alt for a finer step;
  the box commits on release, or when the keys stop (`handmade_figure`). The chosen box takes the keyboard focus, and
  naming it or Done gives it back to the figure. **Add a box** draws a box around someone the cover reading missed and
  names it the same way (a pick on the cover; it shows on the cover with its name and moves like a figure).
- **The moment.** A figure just named glides out of its spot on the cover into its cast card (a FLIP from the chosen
  box's own frame, on `--ds-motion-enter`; a cross-fade with reduced motion). Until the crop lands, the card shows that
  region of the cover.
- **Drawn by the artist.** The build crops each named figure (its box plus 8 %, the notebook's rules and paper turned
  white, the title and by-line whitened, padded to 3:4, upscaled with lanczos to at least 512 px), adds it to that
  character's photos (`subject: 'artwork'`, `full_body`, `addedBy: 'import'`, note *the artist's own drawing; keep these
  proportions*) and adopts it as their sheet with `render_use`: origin adopted, no spec hash, `Character.artSource =
  'artwork'`. `sheetWanted` is false for them, even on a forced redraw, so no sheet is ever drawn or quoted
  (`sheetTargets` and `missingSheetsFor` leave them out; the studio's Cast tab says *Drawn by the artist* where Re-roll
  would be). The card says *Drawn by the artist: used exactly as drawn* (*Straightening the drawing…* while its photo is
  still being straightened); its look fields (hair, clothes, colours, what they always have) come from the cover
  reading and are free to fix.
- **A drawing given back.** Someone whose figure is named as someone else (or *Nobody in the story*) loses it: the crop
  leaves their photos, their sheet is out of date (it was that drawing; it is drawn the way the cover draws people when
  asked), and the look fields they took from that figure go with it. Crops from inside pages have that page's own rules
  removed (its paper measured on its flat).
- **Only in the words.** A name found at least twice in the story (or who speaks, or the story's "I") with no drawing
  is a support character whose look is the story's own words about them; the card says *We'll draw them the way the
  cover draws people*, with **Draw them yourself and snap it** (the photo joins the book as a drawing that is not a
  page, role `other`, cleaned as art, and the whole of it becomes their own drawing, cut the moment its photo is
  straight) and **Pick from another page** (box them on the cover or any inside page; `handmade_pick`). **Pick
  another** replaces that pick, and **Don't use this drawing** removes it. All free.
- **Props.** A thing drawn on the cover whose name the story uses becomes a prop (kind object), adopted the same way.
- **The look card, "Drawn like the cover".** The drawing-only style board, the artist's measured crayons as swatches
  (inside `ART_SCOPE`, never beside a price) and *thick marker · crayon fill · lined paper*. **Change** closes the bench
  and opens the studio's Style tab; picking another look takes the notebook paper away (`paperGround` clears). A book
  with no drawings to take the look from (no cover, a cover nobody could read, or nothing drawn on it) offers **Pick a
  look** or **Snap a drawing**: the snapped drawing (a pick of kind `look`) is what the board, the style reference and
  the hand are taken from.

What the build sets:

| What | How |
|---|---|
| The style board | The cleaned cover with the rules (±15° of the rule's hue, near its tone, never ink or a pixel touching ink) and paper turned white, the title and by-line boxes whitened, cropped to the drawing plus 4 %; set like "Set as style board" (`style.board`) |
| Two style references | A crop of all the figures (`linework`, *how the artist draws people*) and of the things (`color`, *how the artist colours*), replacing the build's last ones |
| The hand | `fingerprint.ts measureHand` (now in `shared/comic/style/fingerprint.ts`, the one fingerprint module it shares with Your drawings lead; `handmade/fingerprint.ts` re-exports it): the marker's width (median shorter ink run, a fraction of the page width), the crayon's texture, slow shading, edge detail, the palette |
| The look | `style.ts handmadeStyle` (its spec is `shared/comic/style/samplesSpec.ts markerCrayonSpec`, the marker-and-crayon case of Your drawings lead, word for word as before): the hidden `handmade` preset (`stylePresets.ts HANDMADE_PRESET`, not in the picker), the spec with the measured stroke (*bold, uneven black outlines about 0.6% of the page width*), the cover's palette, `status: 'locked'`, `paperGround: 'ruled'`. It describes the medium only, never the artist's age |
| Format and lettering | On the first build: pages 3:4, overlay lettering, the free `notebook` lettering with its balloon outline matched to the marker (1.2-3.2; kept in step with the hand while the notebook look is on) |

A family's own pick is never undone by a later build: another look (locked, or any other look picked after the build
set the handmade one; `style.ts familyPickedLook`, which the look card reads too), a board they set themselves, a page
shape or a lettering look.

## Storyboard (`handmade_plan`, SpendKind `plan`)

**Make the storyboard · ≈1% of your usage** (or *about $0.15* for own keys and admins): a small direct ask. The tap is
the confirmation within the big-spend line with the turn's prior spend; past it, over a budget, or under confirm
'always', the standard approval card shows in the bench. The quote is `planQuote.ts quoteHandmadePlan`, the same
function the server gates and charges with (`models.ts estimateVerbatimPlan`: the writer chain's dearest prices, locked
to `textModels.ts` by a test). A muted line says the words go to our story planner, which arranges them without
changing any.

- **Every word stays.** The planner (`writer.ts` VERBATIM section, which replaces FAITHFULNESS) returns spans of the
  source's segments, never text: `{seg, from, to, kind, speakerId}`. Code fills every line from the source's own tokens
  (`verbatim.ts pagesOfPlan`), so a plan can never letter a word the book does not have, and each line carries
  `src: {segmentId, from, to}`.
- **Validate** (`verbatim.ts validateVerbatim`): every token once, in order; each scene starts a page; a span over 25
  words is split by code at a clause, else a word, into chained balloons; a panel over three balloons splits; a page
  over about 160 words, and a speaker who is not in the cast, go back. One repair round, then the **fallback adapter**
  (`fallbackPlan`): quotes as speech for their speaker, narration as captions, a panel every two sentences, a page every
  four panels or about 160 words, each scene on new pages. It always keeps every word; the badge then says *Arranged
  simply*.
- **Parts.** The book is arranged in parts of whole scenes, about four pages each (`planPartsOf`; a scene longer than
  that is cut into parts at segment boundaries, so no reply outgrows its cap); each part's pages land after the pages
  already there, so the plan cards appear one after another (*Arranging part 2 of 4*). While it arranges, the badge and
  the length wait and the line edits are off. A stop or a failure part-way puts the storyboard back as it was; what
  the calls cost settles to actuals. A refusal or a dead own key keeps its own words (never a retryable *Try again*), and
  the bench says why the storyboard was not made (the conversation's notice or credit card), not only the chat.
- **Before it starts**, on every path (the tap, *Draft it for me*, Plan the pages, the director's plan): the words must
  be the confirmed ones (*Confirm the words again first* after an edit in Check), the budget must hold it, and the
  balance check asks for room for the quote and one repair round a part (twice the quote); a shortfall posts the one
  *Not enough credit* card and plans nothing (the director's draft then waits for a top-up). Pages already drawn refuse
  it, so no re-plan is offered then.
- **The badge** (`coverageOf`): *Every word is here: 1,812 of 1,812*; after edits, honestly *3 words changed* (a line
  read out of order, or a line added anywhere, counts). Word choices changed since the plan (spelling, speech tags) say
  *Re-plan to use your new choices* instead of counting shifted words.
- **Length.** Roomier / Balanced / Fewer (about 100, 120 and 150 words a page, each scene at least one page): picking
  one shows **Re-plan with 12 pages · ≈1%** in the bar. It never re-plans on its own. The approval card names the pages
  the storyboard plans.
- **Free edits** (the words never change and never leave their order): move a panel's first line to the panel before
  or its last line to the panel after (`line_move`), a caption into a balloon (said by whoever the book says says it)
  or back, who says each balloon, split a balloon at a word (both halves keep their source range).
- **A scene break is a page break** for good: `pagePlanCheck.ts sceneBreakIssues` flags a page whose words come from two
  scenes, in the page check every surface runs (`checkPagePlan`).
- **Fixing a word later** in Check moves the bound lettering with it at once (`remapBoundLines`, in the `handmade_line`
  op itself), and the lines it touched take the fixed words when the words are confirmed again (`book.refill`,
  `refillConfirmed`: the words pass the text check first). A line re-lettered by hand keeps its text. Undo puts
  everything back.
- **Plan the pages** elsewhere in the studio (the Pages tab, the plan and breakdown cards) opens the storyboard on the
  bench for a confirmed book, where its price is stated.
- **The director.** Once the words are confirmed, a whole plan of this comic is always the verbatim storyboard
  (`planPages(ctx, {mode: 'verbatim'})`), "Draft it for me" arranges the book's own words (never a new source, premise,
  title or page count from the idea), and rewriting some pages is refused in words: the book is arranged, never
  rewritten. The chat's draft offer (`DraftOfferCard`, `offerDirectorDraft` in `routes/comic.ts`) follows it: for a
  confirmed book it asks *Make the storyboard from your book?*, priced and capped with `quoteHandmadePlan` (the
  storyboard's own quote), and its button says **Make the storyboard**. Before the words are confirmed (or after they
  changed, or with no words left) there is no offer and no claim: "you decide" gets `HANDMADE_DRAFT_WAIT` (*Read and
  confirm the words on the Book bench first*), `start_director_draft` refuses with it (409), an offer already in the
  chat reads it and offers nothing (`DraftOfferCard draftOfferBlock`), and it is not a question in Needs you (the
  bench's step leads). One rule decides all of them: `shared/comic/handmade/planBlock.ts storyboardBlock`, which the
  storyboard's quote reads too. `runDirectorDraft` hands any handmade book to `draftHandmadeBook`, which refuses an
  unconfirmed one (NOT_READY), so the writer never makes a story of its own for a handmade book. The Drafting mode
  sheet asks a handmade book for no idea: it says the storyboard is made on the Book bench and opens it.
- **The chat's Make the storyboard is the bench's.** It is the same paid step as the bench's button (`handmade_plan`, a
  small direct ask), so it waits for Approve exactly when that button does: under confirm 'always', or past the
  big-spend line, the tap opens the storyboard's own approval card (`startDelegatedDraft` runs `handmade_plan` through
  `runFeatureAction`) and claims no draft; the offer stays open and reads *Answer the open approval first* meanwhile.
  Within the line the tap starts the draft at once, at the price the offer states.
- **A draft stops like a tap.** The draft's storyboard runs under the draft's own signal (Stop, joined to its turn):
  its deadline and a shutdown (`drainStudioSessions` stops a running draft) stop it between parts and inside the
  planner call, so no later part is bought or kept, and the storyboard is put back as it was. A planner reply that comes
  back after a stop is paid for and never kept. A draft stopped before any page leads with the bench's step, never
  *Resume the draft*.
- **In the conversation**, the storyboard's card (`handmade_plan`) says *Storyboard · 15 pages · every one of 1,812
  words*, the first lines, and **Open the storyboard**. The result shows in the studio's Cast, Style and Pages views.

## Draw (`handmade_draw`, then the core `render_pages`; always behind an Approve)

**The approval card.** *Next: draw it* on the Storyboard (free) asks for the quote; `jobs.ts offerHandmadeBook` builds
ONE `render_pages` through `decideSpend` with `includeCover: false` (the cover is the child's own drawing and is never
queued) and sheets only for people who appear only in the words (the child's figures are their own sheets:
`sheetWanted` skips `artSource: 'artwork'`). It always waits for Approve, whatever the confirm setting: `first_render`
while nothing is drawn, else `plan_review` (a budget stop stays a budget stop). *Make the whole comic for me* in the
chat (`offerDirectorDraftBook`, the AI-led draft and its route) takes the same path for a handmade book: page 1 first on
this card, never the cover. So does asking the Director in the chat to draw (`render_pages`, `tools.ts`): a handmade
book's own drawing goes through this same offer whatever the confirm setting (page 1 first, or the rest once page 1 is
drawn; pages the Director names are drawn only after page 1), never a whole-book run that starts by itself, and only a
new take of drawn pages (a redraw, a safer take) keeps the core path. `decideSpend` backs it up: any drawing of a
handmade book's pages that nobody confirmed waits for Approve (`first_render` or `plan_review`), the confirm setting
notwithstanding. On the bench it is the existing GateCard, ink, worded for the bench (`GateCardHost`; the
bench's reason replaces only a first-drawing or new-plan reason, so a budget stop always says it goes over the budget):

- **Draw your comic: 15 pages and 2 character cards · ≈8% of your usage** (the whole book, `drawModel.drawCardOf`);
- **[Draw page 1 first · ≈0.5%]**: the gate's own Approve, the default focus (the gate holds page 1 alone; in the chat
  the same card reads *Draw page 1 first?*);
- **[Draw all 15 pages · ≈8%]**: a priced click on the same card (`render_pages` of every page with its `quotedUsd`), its
  own confirmation; it supersedes the page-1 card;
- **[Not now]**.

Every number is the one render quote (`draw.ts quoteHandmadeDraw` → `plan.ts quoteRenderPages`) at the person's
PriceBook; the server prices the same action. A governed person reads shares of their usage, never a dollar.
`handmade.pilot = {pageId, verdict?}` remembers page 1 first, and it never moves: once any page is drawn or drawing,
`handmade_draw` offers the pages still to draw (`draw.ts handmadeDrawScope`), page 1 among them only if it never landed
(the card then reads *Draw page 1?*). Any open drawing card shows on the bench whatever the step (a *Draw all* that came
back as a budget stop is its own card, never hidden behind *See what it costs*).

**Page 1 first, then the Style check.** When the run that drew page 1 ends (`offerRestAfterPilot`), the server offers
the rest on its own card (a quote). The bench shows **"Your cover"** next to **"Page 1"** (side by side on a tablet or
a desktop; on a phone one over the other, a wipe moved by a swipe or a slider whose `aria-valuetext` says how much of
each shows, a cross-fade under reduced motion), the automatic check in words (*Thick marker lines and flat crayon fill
match the cover.*, or the drift: *Drifted from the cover's style: lines too thin*), then:

- **[Looks like the cover: draw the other 14 · ≈7%]**: the family's verdict (`handmade_pilot`, a client op) and the
  rest card's Approve, in that order. When that card is a budget stop, the card's own budget sentence sits beside it and
  the button reads *…draw the other 14, over budget*;
- **[Not quite]**: free look chips (Thicker outlines, Flatter colour, Simpler faces, More like the cover: each adds a
  sentence to the locked handmade spec, a free `style` edit, and a second tap takes it back), then **[Redraw page 1 ·
  ≈0.5%]** (`handmade_redraw`, a direct ask). When page 1 lands again the verdict clears and the check asks afresh. A
  Redraw that didn't finish keeps page 1 as it was (its drawing still stands: a page with a drawing that is not drawing
  now is drawn, `draw.ts isDrawnPage`), says so, and offers the Redraw again; the Style check stays.

The check says *Checking the style…* (with an hourglass) only while it is on its way for a measured book; a look the
check never reads (another look, nothing measured, or a check that came back without the style reading) says *Compare
it with the cover yourself.* (`draw.ts pageCheckWords`).

The pictures, the phone's wipe and slider and the check in words are the one shared Style check card
(`components/comicstudio/style/StyleCheckCard.tsx`, STY-3, `style-from-drawings.md` § 27); `handmade/StyleCheckCard.tsx`
is its caller and keeps the book's own buttons, look chips and budget sentence. The pass line is shared too:
`HANDMADE_PASS` is `STYLE_PASS` (`shared/comic/style/thresholds.ts`), and a book's `QcReport.handmade` and
`handmade.pilot` read through the same `qcStyleOf` / `stylePilotOf` as a comic the drawings lead. A book never gets
the generic page-1 pause (its own page 1 first and Style check stand).

**While drawing.** Pages fill the storyboard as they finish. A page that drifts says so (a note in the chat with a
**Redraw closer to the cover** chip, and the same words under the page on the bench); there is never an automatic paid
retry. The chip's price is the person's PriceBook (`jobs.ts handmadeDriftNotice`, the same price as the bench's Redraw),
so its tap starts at the price it showed rather than coming back as a price change. `handmade_redraw {pageId}` is the core `render_pages {pageIds:[pageId], force: true, includeCover: false}`
underneath: the tap that states its price runs at once within the big-spend line; past it, under confirm 'always', or
on a stale price, the standard approval card (holding the render itself). A redraw that didn't finish leaves the page
drawn (its last drawing stands, *That redraw didn't finish: this is still its last drawing.*) with the same priced
Redraw under it, and a finished book stays finished.

**Comes Alive** (`ComesAlive.tsx`). Each handwritten page sits on its paper; when its comic page lands (a stream `ops`
event) the handwriting cross-fades into the drawing (`--ds-motion-slow`; reduced motion: an instant swap): the drawing
mounts transparent and, once its pixels have loaded, fades in as the handwriting fades out (a real transition on a
mounted image, so its `transitionend` fires; a redraw is a new image and fades in afresh). `MAKING_SWEEP` runs on the
one page being drawn, nowhere else. *5 of 15 drawn* (the stage's own live line; the bar below says only what changes
with the step, so a screen reader hears each landed page once). While page 1 is drawn first the stage is page 1 alone,
*Drawing page 1…*, and the bar says *You'll see it beside the cover before anything else is drawn*. Phone: one page at a time, a swipe row that keeps the
page being drawn in view. Tablet: **Then and now**, handwritten left, comic right. Desktop: a grid beside the
conversation (the bench is a side sheet there). Nothing polls and nothing sets a timer: the doc the run's own stream
updates is the only clock. When the whole book is drawn while the family watches, the bench closes and the immersive
reader opens on its cover intro (`open_reader {immersive, intro}`) once the last page has faded in (that fade's own
`transitionend`; at once under reduced motion): the child's real cover lifts, then page 1 turns. Only a run that drew
pages for the first time does this: redrawing one page of a finished book stays on the bench. A book finished while
nobody was watching waits for **[Read your book]**, which does the same.

**Their page** (the owner's reader only). The inline reader's toolbar and the immersive HUD gain an ink **Their page**
on a page whose words came from handwriting (`handmade/theirPages.ts theirPagesMap`: each lettered line's `src` → its
source segment → the photos it was read from → their cleaned flats). On a spread it shows the handwriting of both
pages on screen, in reading order, each handwritten page once (`components/comicstudio/handmade/theirHere.ts
theirPagesHere`, shared by both readers), so a spread whose right-hand page alone came from handwriting still offers
it; the handwriting sits on the same sides as the spread (the book's reading direction, in any reader language). It flips to the handwritten page(s) and back; the focus moves onto them (the inline sheet's close button, the immersive overlay itself), and Escape goes back to the comic
page first (never out of the reader behind it), returning the focus to the toggle. The Read tab loads the map's module
only for a handmade book (no other comic's studio download carries it) and passes the map; the shared and public
readers never do (a test pins `PublicComicReader`), and a book whose photos were removed has no flats, so no button.

## A handmade book and Your drawings lead (STY-1)

A handmade book keeps its own look as above: the build never makes the drawings lead, and its pages, checks and paper
are unchanged. If the family makes their drawings lead (`style.lead: 'samples'`, behind `COMIC_STYLE_SAMPLES`; the
Your drawings tile's Draw like these, or "like my drawings" in chat), the book's own cleaned drawing, its style board,
is always sample 1, then the drawings in Style (the starred one first). The style meter and the page check still
compare against the cover's hand (`fingerprint.ts styleMeter`). See [`style-from-drawings.md`](style-from-drawings.md).

## Where the book stands (the stage strip, My comics, Needs you)

Until every page is drawn, a handmade book's next step everywhere is its Book bench's step, in the bench's words, and it
opens the bench on that step (`shared/comic/handmade/step.ts benchStepOf`, which the bench opens on too): *Add the
book's pages*, *Read the book*, *Check the words*, *See the cast and look*, *Make the storyboard*, *Review the
storyboard*, *Draw page 1 first*, *Draw the rest*. A storyboard waiting for its OK counts as Needs you (the side panel,
My comics, alerts) until its drawing is offered. Never *Tell the Director your idea*, and never the Pages tab's plan
review. See [`comic-stages.md`](comic-stages.md) § 3.

## The prompts of the child's medium (`server/src/comic/prompts.ts`)

- `StyleMedium` gains `'handmade'`; `mediumOf` returns it for `presetId 'handmade'`. The page header's craft sentence is
  *"It must look like a page from the same hand as the STYLE BOARD: a naive marker-and-crayon drawing, never a
  professional illustration."*, with or without COMIC_STORY_FIXES (never *professionally drawn*).
- Every page adds a HANDMADE PAGE block: hand-drawn wobbly marker panel borders, a plain white background (*"the paper
  is added afterwards"*), and the top fifth of every panel kept empty for the lettering.
- A character whose sheet is the artist's own drawing (`artSource 'artwork'`) is legended *"This is the artist's own
  drawing of NAME: copy the exact design… Never refine, shade or beautify."*
- A sheet drawn for someone only in the words is one front figure and three heads (neutral, smiling, surprised) on
  plain white, no turnaround, with the board and up to two of the artist's figures attached as *"how the artist draws
  people (not who)"*. The board keeps its style-not-content rule.
- Edits, panel fixes and the previous-page anchor read the drawing without the paper (`VersionMeta.paperless`).
- The wording describes the medium, never the artist's age (a test reads every handmade prompt for age words).

## The paper (`server/src/comic/handmade/paper.ts`, $0)

The model draws on white; software lays the child's measured notebook paper under it. For a book on ruled paper
(`style.paperGround === 'ruled'`, the handmade look, a measured `handmade.paper`), a finish step runs before `saveImage`
for page, edit and panel jobs (`shared/comic/handmade/paperComposite.ts`):

1. the art's white point is normalized (the brightest near-neutral tone becomes white; gain capped at 1.3; a dark page
   is left as drawn);
2. rules the model drew anyway are removed (pale blue rows at a regular pitch, `findRules`; never ink or crayon). Only a
   thin rule: in each column the band is whitened only when the pixels just above and below it are not pale blue too,
   so a pale-blue crayon sky or sea the rows cross keeps every pixel;
3. the paper is synthesized at the render's size from the `PaperSpec` (the cover's rule pitch and first rule as a share
   of the page, its margin, a faint grain seeded by the page id: a redraw never shimmers);
4. sharp multiplies the art onto it: that is the page;
5. the paper-free art is saved beside it as `VersionMeta.paperless` (img lane), kept by GC with its version and its
   archive entry. It is a lean save (`saveGenerated {variants: false}`: no 480/1080 display sizes, it is only ever read
   whole) made alongside the page's own save. Edits, panel fixes (their paste base too) and the previous-page anchor
   start from it, and the result is laid on the paper again, so the lines never double. A free Fit fits the sibling
   with the same frame, and a reused drawing (R2/R3) brings its sibling with it. A finish that fails stores the drawing
   as it came (paid already, never lost).

The sibling is server-only and carries no safety verdict of its own: it is the page's drawing, so the page's verdict
governs it.

- **Never served or named by the client.** `/projects/:id/urls` never signs a sibling (`doc.ts paperlessPaths`), and
  `ref_add` refuses one (*"That image isn't part of this comic."*), so it can never come back as an unchecked reference.
- **Hidden with its page.** `ownerAssetVisibility.blockedAssetPaths` adds the sibling of a blocked version (in a
  history or the archive, or the render's current version), so the image proxy and `/urls` refuse it too.
- **Held with its page.** A blocked render verdict (`safety/index.ts onRenderVerdict`) and a moderator withhold
  (`cases.ts resolveCase`) quarantine the sibling beside the page, with the same categories and its own quarantine
  record (`safety/deps.ts quarantineSibling`). A cleared appeal and a moderator restore bring it back with the page
  (`restoreSibling`, best effort).
- **Never a dead end.** A sibling that can't be loaded (gone, or still held) is dropped alone: the compile falls back
  to the page itself as the previous-page reference or the edit's base (`sendable.ts withoutAssets` strips only
  `render.paperless`), every other image is kept, and an edit never fails for it (`jobs.ts loadPageArt` does the same
  for the paste base, the panel crop and the `__page__` reference). Only a sibling that is gone falls back: a lookup
  that hiccups before anything is spent (the panel crop, the `__page__` reference; `loadPageArt {beforeSpend: true}`)
  stops the job as "references unavailable, nothing was spent" (`isTransientArtRead`), so a hiccup never sends the
  page on its paper to be drawn on again. After a paid draw (the paste base) it still falls back, so the drawing is kept.

The pixel passes run in row bands with a yield to the event loop between them (`paperlessArtAsync`, `paperForAsync`,
the same pixels as the one-pass versions: a test), so a 2K page never holds the server for a whole pass.

The page check and the lettering read the page on its paper; the style meter reads the paper-free art.

## The checks: style meter, page check, pass rule

1. **The style meter** (`fingerprint.ts styleMeter`, $0, every drawn page, on the paper-free art at the cover's 2048 px)
   against the cover's measured hand: the marker 0.6–1.8× the cover's width (*thin_lines* under it), the crayon's
   texture at least 0.4× (*too_polished*), slow shading at most 2× (*shading*), edge density at most 2×
   (*too_detailed*), and crayon more than ΔE2000 25 from both the cover's palette and a standard 24-crayon set on at
   most 15 % of the fill (*off_palette*). A page with too little crayon is judged on its lines only. `HandmadeFit
   {score, flags}`; any flag keeps the score under the pass line. On generated twins it tells the hand from a polished
   twin at least 95 % of the time (a test).
2. **The page check** (`vision.ts analyzePageRender`) gets the board as a second image, *THE ARTIST'S OWN DRAWING*, and
   one more answer: `sameHand` (0–1), at most 3 concrete `drift` notes, and `cast[]` (does each named figure match its
   drawing). The identity, stray-text and other checks apply as before. The item is numbered after the last item the
   prompt really lists: 9 after items 1–8, 11 under the v2 check (acting and inscriptions are 9 and 10), and the second
   image's caption names the same number (`vision.ts handmadeItemNumber`). One more image in the same call:
   `HANDMADE_QC_EXTRA_USD` (≈ $0.0005). One rule decides it everywhere (`shared/comic/handmade/measured.ts
   handmadeCheckReadsCover`: measured paper, ruled, the handmade look, a measured hand, and a cover to read): the quote
   of every checked image (`plan.ts handmadeQcExtraUsd`), the page re-check's quote (server and the board's Re-check
   button, `priceBook.ts recheckQuoteUsd(byok, prices, extraUsd)`), whether the check sends the cover (also only when
   the style meter's reading is there to merge with), and the fallback charge, which adds the extra only when the
   cover really went.
3. **`QcReport.handmade`** `{fit, sameHand?, drift?, cast?}` holds both halves.
4. **Pass rule** (`draw.ts handmadePasses`): fit ≥ 0.7 and sameHand ≥ 0.6 (a check that could not run judges on the fit
   alone). A fail raises a note in words and a priced redraw the family may ask for; nothing is ever drawn again on its
   own, and a drift spends nothing.

## The eval (dev only, never in CI)

`server/scripts/handmadeEval.ts --spend` runs synthetic books (generated shapes and invented words) through candidate
image models on the developer's OWN key (`HANDMADE_EVAL_OPENROUTER_KEY` or `HANDMADE_EVAL_GEMINI_KEY`; it refuses
without `--spend`, without one, or when `CI` is set): the real handmade page prompt with the synthetic cover as its
board, the real paper finish and style meter, and the real page check. It reports per model the pass rate of the rule
above, the mean fit and sameHand, the refusal rate and the cost per page; those numbers freeze `STYLE_METER` and
`HANDMADE_PASS` before a release. The model stays the comic's normal lock (`modelLock.ts`). Nothing in this release ran
it.

## The cleanup (`shared/comic/handmade/`)

The same pure TypeScript runs in the phone's worker (the preview) and on the server (the stored flat), on plain RGBA.
No OpenCV, no model.

- `detect.ts`: the paper mask (low chroma above an Otsu lightness threshold, the rules counted as paper, a one-pixel
  close, holes filled from the border), the largest component, a two-page spread (two big components, or a spine
  valley in the rectified column shading, which also cuts off a sliver of a facing page), the quad (boundary pixels
  on the sides between the diagonal extremes, a trimmed line per side, so a thumb over a corner is an outlier; each
  edge refined at full resolution in a 1.5 % window), a 0-1 confidence and the flags `corners`, `cut_edge`,
  `two_pages`, `dark`, `blurry`. The cut sides are each page's own (`cutSides`, `pageFlags`; a spread's spine never is
  one). With table on three sides, the fourth is cut when most of it lies on the picture's border. Otherwise (a scan, a
  photo cropped to the page, a corner just out of the picture) a side is cut only where at least two pen strokes (three
  at the top and bottom) run off the paper; lines ruled right across, fingertips and a rim of table don't count. There,
  very faint writing, a single cut line and a side mostly covered by colour or thick marker go unreported. Only the flag is stored, so after a reload the bench names the side
  only when the corners leave no doubt. Also `paperScore` (the composer nudge) and `coverScore` (the cover choice).
- `cleanup.ts`: one resample of the original through the homography (the page's aspect from a pinhole camera at the
  photo's centre, snapped within 3 % to letter or A4), the quarter-turn, a deskew from the rules' projection profile
  and the rules straightened by at most 2 % of the page height; then light flattening (the brightest paper in 8 px
  cells, ink cells filled from paper, gain capped at `light.gainCap`), white balance to the paper's 90th percentile,
  an ink black point, faint low-chroma show-through returned to paper only outside the dilated ink mask (never on a
  rule), hand, floor or facing-page residue filled with synthesized paper only in a 4 % border band, only where it
  matches colours sampled outside the quad and touches the border, and never inside the drawing's box (otherwise
  `finger_on_art`). The page is padded to 3:4 with synthesized paper whose rules continue. `art` (the cover) keeps
  chroma and texture; `text` raises contrast for reading. A self-check compares log-lightness edges of the
  geometry-only page with the toned one; under 0.97 the flat is geometry only. No sharpening, saturation boost,
  denoising or generative fill anywhere.
- `paper.ts` measures the paper (base, rule colour, pitch, first rule, width, the margin) and draws it again;
  `palette.ts` is a seeded k-means over the crayon (the cover's palette is stored on the book).
- `recipe.ts`: the `CleanupRecipe`, its stable hash (the flat's identity) and the one validator (a quad must be
  convex, cover 10 % of the photo and sit within [-0.05, 1.05]).

The tests run on seeded synthetic notebook photos (`__fixtures__/synthNotebook.ts`: ruled paper, marker figures,
crayon hatching with gaps, invented stroke "words", a perspective warp, a crumple, a shadow, a crease, mirrored
show-through, a hand, a wood floor, a facing page, a cut-off, a spread) and hold: corners within 1 % of the diagonal,
rules within 0.5°, paper L* standard deviation under 3, crayon CIEDE2000 under 4, at least 90 % of show-through
removed, no residue on ink, the edge self-check at 0.97 or more, the spread split, server and phone within one level,
no EXIF in the stored flat, and no image-model call.

## Photos on the phone, and on the server

- **Prepare** (`refs/downscale.ts`): `prepareImageFile(file, deps, { maxEdge: 3072, alwaysReencode: true,
  captureTime: true })`. A handmade photo is always re-encoded (WebP 0.92, JPEG fallback), so EXIF, GPS and the time
  never leave the phone. The time the photo was taken is read locally and only a rank among the photos is sent.
- **Analyse** (`handmade/handmade.worker.ts`): a module worker (built like `export/gifExport.ts`), one job at a time at
  1024 px, bitmaps closed after reading, terminated when the bench closes. Without a worker or `OffscreenCanvas` the
  same code runs on the main thread at 768 px, yielding a frame every few rows.
- **Upload**: the existing refs route, `POST /api/comic/projects/:id/refs?to=handmade&recipe=…&conf=…&flags=…&rank=…`.
  The original keeps a 3072 px long edge (`encodeUploadBuffer({ maxEdge: 3072 })`; sharp strips metadata again), the
  platform-paid content screen runs on the preview before anything is stored, and the commit is
  `[book start?, ref_add {owner: handmade}, handmade_photo]` (a retake, `&replaces=`, adds `ref_remove` of the old
  photo before and `handmade_order` after). The near-duplicate check skips the other page of the same picture (the
  same dHash on a photo with the other `half`) and the photo a retake replaces.
- **Flatten** (`server/src/comic/handmade/flatten.ts`, action `handmade_flatten`): the stored original decoded by
  sharp inside `withSharpSlot`, one flatten per container at a time, a 2048 px work size, loops that yield every 64
  rows, the recipe validated again, a WebP q92 with 480 and 1080 variants saved in the private ref lane (origin
  `derived`, `derivedFrom` the original, the original's content verdict carried), idempotent by recipe hash. The
  cover's flat also stores the paper and the crayon palette, then is adopted. A photo no device analysed (from the
  composer, an old phone) is found on the server first. A photo used "as it is" gets a flat too: turned and sized,
  never warped or toned. So a page, and the comic's cover, is always a derived image: the private original never is.

## Privacy and sharing (NB-5)

The child's work and name stay private. Nothing reaches the Library unless the family chooses Public, and every copy
that leaves the private lane hides the artist's name on the cover unless the family turns it on.

**The by-line card** (Cast & look, `handmade/BylineCard.tsx`): "The name at the bottom of the cover is the artist's.
Shared copies hide it." The switch "Hide the artist's name on the cover" is on by default; the state is a word and an
icon ("Hidden on shared copies", "Hiding it on shared copies…", "Shown on shared copies", "Not hidden yet"). The
preview is the server's masked copy once it is made for the box as it is, and the same paper drawn live (an SVG of the
paper's base, its rules and its margin, in the page's own coordinates and with the server's reach, `MASK_PAD`) while
the box moves or until then. [Adjust the box] edits it in place (corner handles, the box drags; arrows move it, Shift
and arrows resize it), [Use the found box] goes back to the reading's. When the reading found no name: "We didn't find
a name on the cover. If there is one, draw a box over it." [Draw a box over the name] [There's no name]. "There's no
name" answers for that cover photo only (`share.noNameFor`): a different photo made the cover later is hidden by default
again; the switch itself answers for the whole book. Every change is a free `handmade_share` op, then one
`handmade_mask` makes the masked copy (free, software only). One ask is on its way at a time: a change while it is (the
box moved again) asks once more when it lands, for the box as it is then, so the card never waits on a copy made for
the old box. When it can't be made the status says "Not hidden yet", still, with [Try again]. Closing the box editor puts focus back on the button that opened it. The preview's description
follows the state ("…with the artist's name hidden", or "The artist's name isn't hidden yet: draw a box over it").

**The box is trusted only for the cover image it was made on.** The family's box keeps the cover image it was drawn on
(`share.boxOn`) and counts only while that is still the comic's cover; the reading's box counts only while the cover's
reading is current (the photo and its corners as they were read) and the comic's cover is that photo's straight page.
Turning the cover, fixing its corners or picking another version of it leaves no box: the cover is withheld from shared
copies and the card says "The cover changed since the name was boxed. Draw the box over the name again…" (never the
name masked at the old place while the card says hidden).

**A child's cover whose photo left the book** (the cover photo removed from the bench while its straight page stays the
comic's cover, `orphanCover`) is hidden the same way: there is no photo to hold the box or the copy, so the family's box
is kept with the cover image alone (`share.box` + `share.boxOn`, no `boxFor`; the sanitizer takes it while the cover
is the child's) and the masked copy on the book's share (`share.publicFlat` + `publicFlatKey`, kept from clean-up and
copied like any cover copy). A box the family drew before the photo left still counts; the reading's box does not (its
photo is gone), so with none the card says "The cover's photo left the book, so draw a box over the artist's name on
the cover. Shared copies leave the cover out until then." A photo made the cover again takes its own copy, and the
share's copy leaves.

**The masked cover** (`shared/comic/handmade/publicCover.ts`, `mask.ts`; `server/src/comic/handmade/flatten.ts`
`makePublicFlat` / `ensurePublicCover`): the cover image with the by-line box (the family's own, else the reading's, as
above), grown by 12 per mille, filled with the notebook's measured paper (`paperPainter`: the base, the
ruled lines and the margin laid in page coordinates, a light seeded grain; the colours are read once per fill, and the
fill gives the event loop a turn every 64 rows like every other pixel loop on the server), stored in the private ref lane as the cover
photo's `publicFlat` with its 480/1080 variants and the cover's content verdict, keyed by `maskKeyOf(cover image, box,
paper)`. A moved box or a new cover image makes it out of date at once (`handmade_public_flat` lands only for the key
as it is now); the copy it replaces leaves storage unless something else uses it. A copy that lands for a box that moved
meanwhile is dropped and the copy for the box as it is now is made right after (three tries at most; a box still moving
after that answers "The name isn't hidden yet: the box changed while it was being hidden. Try again.", never "shown as
it is"). A copy replaced while a publish runs leaves storage only once the publish is over (`holdingPublicCovers`
around the publish lock), so the publish never loses the copy it is copying. It is made after the cover's flat lands,
after the cover is read, by `handmade_mask`, and inside every publish.

**`publicCoverOf(doc)`** is the one cover every shared copy takes: the masked copy while the name is hidden and the
cover is the child's (`publicCoverState` `masked`), the cover as it is when the family shows the name (`shown`) or for
any other comic (`plain`), and nothing while the masked copy is wanted but not current (`pending`) or there is no box
(`no_box`): never the plain cover in its place. It feeds the snapshot (`planSnapshot` copies it, `buildSnapshot`
publishes it), the link's preview image (`buildOg` draws the card from it), the publish gate's cover check (the gate
rates the masked copy and records its verdict on it), readiness ("needs a box over the artist's name"), the content
fingerprint (hiding, showing or moving the box is a change since publishing) and `publishedArtDoc` (a Library switch
re-gates the masked copy readers have). A publish runs `ensurePublicCover` first and refuses with 503 ("Couldn't hide
the artist's name on the cover just now, so nothing was published") rather than send the name; with no box the cover is
left out (the preview falls back to page 1). `doc.handmade` never reaches a snapshot (allow-list), and no original or
flat ever gets a `pub/` copy.

**The share sheet** (`share/ShareSheet.tsx`, `handmade/HandmadeShare.tsx`) for a handmade book. Its handmade part
(the by-line card and its model, the box editor, the dedication, Names in this story) is its own chunk: the sheet
starts loading it as soon as it sees a handmade book (`useHandmadeKit`; the header's Share button mounts the sheet
closed, so it is usually there before the family opens it), and the family link is preselected only once it has
arrived. Until then Publish waits with "Getting the artist's name and the names check…"; a failed fetch says so with
[Try again], and Publish keeps waiting. Every other comic's sheet, and the public reader's Share button, never
download any of it (`tests/config/platformChunks.test.ts` keeps the by-line card out of the reader's chunk). The sheet
for a handmade book:
- "Link only" reads **Family link** and is preselected on a comic never published (once the owner view says so):
  read-only, downloads on, "Show my username" off (`PUBLISH_DEFAULTS` are untouched; the preselection is the UI's). On
  a first publish it is the Publish sheet's **Family & friends** tile and the button reads **Send to family**; the
  switches wait under "More options" (PUB-1).
- The publish panel carries "The artist's name" (the switch, the preview, the box), an optional **dedication** ("For
  Grandma", `ReaderSettings.dedication`; credits are never filled from the by-line) and **Names in this story**: where
  the by-line's name appears in what a link shows (every part the publish gate reads: the title, the logline, the
  cover's line, the line above the title, the badge, the link card's line (drawn on the public preview image), the cast
  list, the blurb, the credits, the dedication, the look's name, the descriptions screen readers
  hear, chapter titles, every lettered line, and the same parts of every translation), found on the device with the
  by-line's salted hashes (`shared/comic/handmade/privacy.ts`: `nameTokensOf` folding (case, the marks of any script, a
  possessive) on whole words only; a script written without spaces matches a stretch of a run), and the names the
  reading found in the story: "These names appear in the story. Real friends' names will be visible to anyone with the
  link." Words around a name on a by-line ("by", "for Grandma", "age 7", "Mrs … class") are never hashed, so the story's
  own "for" is never flagged. **The title drawn on the cover** counts too (listed first, "The title drawn on the
  cover"): a shared copy shows the child's cover as drawn with only the box over the by-line filled with paper, so a
  name in the lettered title (the cover reading's title) goes out with the picture. Changing the comic's typed title
  never clears it; a box that covers the drawn title too does (on the cover image that was read), or "Share with the
  name in it". The hold then says "The artist's name is in the title drawn on the cover. Make the box cover it, or
  share with the name in it." When the cover gave no name to match (no by-line read, a box the family drew) the panel
  says "We couldn't read the artist's name from the cover. Look for it in the title and the words yourself." instead of a
  green "isn't in the words".
- Publish (and Update, and the other republish buttons) wait, with the reason in words, for a box over the name or the
  name shown, and for "Share with the name in it" when the name is in the words.
- The chat's publish card (`share/PublishCard.tsx`) runs the same check (`NamesCheck.tsx` and the same hold, without
  the by-line card): it reads "Family link", shows Names in this
  story with "Share with the name in it", holds Publish with the reason, and with no box offers [Open the Share sheet]
  (where the box is drawn) in place of Publish.
- The family-link sentence follows "Readers can download" ("…can read it and download it" or "…can read it").
- "Library + link" stays an explicit choice: "Anyone can find it in the Library." On a live family link, "List it in
  the Library" waits for the same hold as Publish, said under the question (the Library reaches people the family never
  checked the name for). Discover lists only live public
  comics rated PG-13 or lower (unchanged; `comic_discovery.test.sql` pins a handmade book, public or a family link, and
  over the rating).
- A live link: the switch and the preview under Link settings ("Readers see a change here after you update the link").

**Remove the photos of the book** (Comic settings, `handmade/RemovePhotos.tsx`; action `handmade_forget_photos`,
free) is offered once the photos are no longer the only copy of anything (`removePhotosHold`, the same rule on the phone
and the server): the cover is straight ("The cover isn't straight yet. Straighten it or use it as it is, then remove the
photos.") and every page is read and the words confirmed ("Read and confirm the words first; the photos are their only
copy."). After an AlertDialog ("This can't be undone." [Keep them] [Remove the photos]) `handmade_forget` first clears
every photo's `ref` and every non-cover flat, takes a straightened page that was the cover once out of the cover's
versions, and stamps `photosRemovedAt`; then storage deletes every file nothing else in the doc still uses (a page flat
the cast uses as a reference stays). The book never points at a deleted file: files storage refuses are kept in
`removePending` and Comic settings offers [Finish removing the photos]. The cover's flat, its masked copy, the crops the
cast uses, the look's board and every word stay. It waits while the book is being read or a page is being straightened.
After it: no tile for a removed page (the Photos step says the photos were removed), Read never asks for a removed page,
Check shows the words only (no photo pane, no handwriting strips, no sticky strip, no "Read this page"; the order strip
shows page numbers), "Pick from another page" is gone, nothing that needs an original can change (sanitizer and
appliers), the build keeps each crop and the look as they were, and "Their page" (the reader's flip) reads
`photosRemoved(book)` to hide itself.

**Logs**: the mask, the publish, the name check and removing the photos log counts and milliseconds only, never a name
or a word of the story (`privacy.server.test.ts` reads every line).

### The release look (PUB-1)

A handmade book's cover is the child's own and is never altered by the release look: the Publish sheet's cover designer
says "The cover is the child's own drawing, kept exactly as drawn", the client `cover` patch refuses the kicker, badge and
title style on it, `cover_from_page` is refused, and the Director's `design_release` changes only its link card
(`features/publishing-releases.md`).

### Print & keep (PUB-4, owner decision 19)

A handmade book can be printed and kept: the Print & keep sheet offers the home booklet ("Print at home" / kids "Print my
book") and the Family keepsake (QR cards and the booklet), and no print-shop tile. The owner's print shows the real cover
(the child's own drawing, exactly as drawn); anything made from a public link (a reader's "Print at home" or
"Print-ready PDF") uses NB-5's masked cover, the one the public reader shows. The Extras section is never offered for a
handmade book (the row hides itself and the server sanitizer refuses `release_extras` on one), so no earlier cover, sheet
or note of a child's book is published that way (`features/publishing-releases.md` § Print & keep).

## Data (JSON in the doc; no SQL)

`doc.handmade` (`HandmadeBook`): `{ v, status, photos, order, coverPhotoId?, paper?, hand?, share: { hideByline,
box?, boxFor?, boxOn?, noNameFor? }, read?, cover?, text?, names?, joins?, check?, picks?, build?, refill?, pilot?,
photosRemovedAt?, removePending? }` (`pilot` page 1 first and the family's verdict on it; `share.box` the family's box
over the name, drawn on the cover photo `boxFor` over the cover image `boxOn`; `noNameFor` the cover photo the family
said has no name; `photosRemovedAt` when the photos were removed, `removePending` the files storage has not deleted
yet) (`picks` the figures boxed on photos and the
drawing snapped for the look, `build` the last cast build's hash, board and board key, `refill` the storyboard lines
waiting for the next confirm) (`read` the lease, `cover` the cover's reading, `text` the family's
choices and what they confirmed, `names` found in the words, `joins` why each page follows the one before, `check` the
pages the text check stopped). A photo's `read` is its `PageRead` (lines with boxes, unclear words, quotes).
Each `HandmadePhoto` holds its original `ref` (absent once the photos were removed: the photo keeps its reading, which
can then no longer change, `readMatches`), `role`, `captureRank`, `recipe` + `recipeHash`, the server's `flat` with the
`flatHash` of the recipe it was made from, the cover's `publicFlat` + `publicFlatKey`, and `cleanup` (confidence and
flags). A flat is the photo's page
only while `flatHash === recipeHash` (`currentFlat`): after Fix corners the old one waits, unshown, until the new one
lands, and an Undo makes it current again at once with no new flatten (undo is exact, as for every client op). The photos are the `handmade` ref owner (24 per book, counted toward the
project's 150, no expiry).

| Op | Who | What |
|---|---|---|
| `handmade_order` | client | story order (a full permutation of photos and gaps) |
| `handmade_role` | client | a photo's role (making one the cover makes the old cover a page, and cleans the new one as `art`; Undo gives it its own mode back) |
| `handmade_recipe` | client | corners, a quarter turn, the half of a spread, art/text, Just crop it, Use as it is, Reset; a new recipe leaves the old flat waiting; moved corners end "as it is" (an explicit `geometryOnly`/`asIs` in the same patch wins); `half: null` makes the photo one whole page again (what the Undo of a half sends) |
| `handmade_line` | client | one read line: the family's words (unclear words inside the change go, the rest move with it), checked, a page turn or a title, who says a quote; the exact restore an Undo sends |
| `handmade_choices` | client | the spelling (as written / tidy), speech tags (keep / drop), who the "I" is |
| `handmade_gap` | client | a suspected missing page: dismissed, continue, or suspected again |
| `handmade_figure` | client | who a cover figure is (a cast member, or nobody) and its box (a new box is cropped again) |
| `handmade_pick` | client | a figure or a thing boxed on a photo, a drawing snapped for someone, or one snapped for the look (kind `look`; never its crop, and its Undo never carries one) |
| `handmade_built` | server | what the build made: each figure's and pick's crop, the measured hand, the build's hash and board |
| `handmade_pilot` | both | page 1 first: the server names the page (`pageId`); the family gives the Style check's verdict (`verdict`, the only key a client may send, and only while there is a page 1; undoable) |
| `handmade_share` | client | hide or show the artist's name on shared copies, "There's no name" for one cover photo, the family's box over it (null: the found one); invertible |
| `handmade_public_flat` | server | the cover's masked copy (on the cover photo, or on the share for a cover whose photo left the book), accepted only for the key (cover image, box, paper) as it is now |
| `handmade_forget` | server | removes the photos of the book: every `ref` and every non-cover flat (and such a flat among the cover's versions), `photosRemovedAt`; `pending` the files left to delete |
| `ref_remove {owner: handmade}` | client | removes a photo (not undoable) |
| `handmade_status`, `handmade_photo`, `handmade_flat` | server | the book's start (and the read's lease, the confirmed words, the text check), what an upload's cleanup found, a stored flat (accepted only for its recipe) |
| `handmade_page_read`, `handmade_cover_read` | server | a reading, accepted only for the photo, recipe and model it read |
| `handmade_story` | server | the order found from the writing, with its gaps, reasons and names |

| Action | Cost |
|---|---|
| `handmade_flatten {photoId}` | free |
| `handmade_cover {photoId}` | free |
| `handmade_take_inbox {paths}` | free |
| `handmade_read {photoIds?}` | text, a direct ask that states its price (gated past the big-spend line, a budget or confirm 'always') |
| `handmade_confirm {secondLook?}` | free (the platform pays the text check); the cast is built right after |
| `handmade_build` | free (software only) |
| `handmade_plan {pages?}` | text, a direct ask that states its price (gated like Read) |
| `handmade_draw {scope?, verdict?}` | free: the approval card for page 1 first (`first`) or the rest (`rest`); its Approve spends |
| `handmade_redraw {pageId}` | image, a direct ask that states its price (the core `render_pages` force; gated past the big-spend line, a budget or confirm 'always') |
| `handmade_mask` | free (software only): the masked cover for the box as it is |
| `handmade_forget_photos` | free: "Remove the photos of the book" (once the cover is straight and the words confirmed) |

A client can never write a flat, a public flat, a reading as such (its boxes, confidence, tidy text or key), the cover's
reading, the names, the order's reasons, the read's lease, the confirmed words, the paper or the artist's hand
(`server/src/comic/sanitize/handmade.ts`). `render_cover`, and a forced redraw of the pages with the cover, are refused
on a handmade cover (`handmadeCoverLocked`): "This cover is the artist's own drawing, so it's never redrawn. You can
re-clean it for free." The guard is keyed on the comic's cover, not only on the photos in the book now: a flat of a
photo in the book, an adopted derived flat in the ref lane (the cover photo removed, or an earlier flat picked again
in Versions), and a book with a cover photo whose flat is still on its way. An adopted cover has no spec hash, so
nothing ever plans to redraw it.

## Storage and privacy of the originals

| What | Where | Who sees it |
|---|---|---|
| Originals (≤ 3072 px, no metadata) and flats | The private bucket, ref lane `u/<user>/p/<comic>/ref/` | The owner only, 5-minute signed URLs |
| The book (photos, recipes, findings, order) | `doc.handmade` in the private comic doc | The owner only |
| The transcript, choices, boxes, by-line token hashes | `doc.handmade` (never in a snapshot) | The owner only |
| The confirmed words | `doc.source.script` | The owner (the storyboard plans from it) |
| The cover | The cover's render (the adopted flat) | The owner |
| The masked cover (`publicFlat`, or `share.publicFlat` for a cover whose photo left the book) | The private ref lane, next to the flat | The owner; its `pub/<key>/` copy after a publish is what readers get |
| Drawn pages and their paper-free art (`paperless`) | img lane, as every drawn page | The owner; `pub/` copies of the pages only after a publish |
| The artwork backup (`docs/production/comic-artwork-backups.md`) | A private R2 archive of both buckets | Operators only, never public. A deleted photo, flat or masked cover (the ref lane) leaves it at the next scan that still finds it gone (`isPhoto`), so "Remove the photos of the book" empties it within about a day; drawn pages keep the 30-day window |

- The comic is private from the first second (`is_public` stays false).
- The originals and the page flats are never published; a public snapshot is an allow-list and never carries
  `doc.handmade` (a test pins it).
- History never rewinds the book: `doc.handmade` is excluded from versions, like the composer's inbox.
- The originals stay until the family removes them ("Remove the photos of the book") or deletes the comic (the existing
  clean-up removes what nothing references). The artwork backup lets them go at its next scan after that, not 30 days
  later, and a recovery never brings back a photo the book no longer points at.
- Logs carry counts and milliseconds only, never a word of the story (a test reads every log line of a read).
- The by-line's words are never stored: a box and salted token hashes only.
- My comics' row (private rows only) carries `coverFit: 'contain'` and `coverTone` (the paper's base colour) so the
  card shows the whole cover on its paper; a public row never does.

## Key files

- `shared/comic/handmade/` (types, book, ops, start, recipe, geometry, image, detect, cleanup, paper, palette, reading,
  readQuote, order, source, copy, ink; Cast & look and Storyboard: cast, fingerprint, board, style, verbatim,
  planQuote; fixtures incl. `synthBook` and the golden invented story `synthStory`)
- `shared/comic/stylePresets.ts` (`HANDMADE_PRESET`, hidden), `shared/comic/lettering/style.ts` (`notebook`) and
  `shapes.ts` (`note`), `shared/comic/pagePlanCheck.ts` (`sceneBreakIssues`)
- `server/src/comic/handmade/build.ts`, `planRun.ts`, `server/src/comic/writer.ts` (VERBATIM), `jobs.ts planPages`
  (`mode: 'verbatim'`, `planCreditShort`), `directorDraft.ts`
- `server/src/comic/handmade/flatten.ts`, `read.ts`, `readRun.ts`, `server/src/comic/actions/handmade.ts`,
  `server/src/comic/sanitize/handmade.ts`, `server/src/comic/safety/index.ts screenBookText` + `secondLookBookText`
- `server/src/routes/comicRefs.ts` (`to=handmade`), `server/src/routes/comic.ts` (`start: 'handmade'`)
- Privacy and sharing: `shared/comic/handmade/publicCover.ts`, `privacy.ts`, `mask.ts`;
  `server/src/comic/handmade/flatten.ts` (`makePublicFlat`, `ensurePublicCover`), `publication/snapshot.ts` +
  `publication.ts` + `safety/publishGate.ts` (`publicCoverOf`); `components/comicstudio/handmade/BylineCard.tsx`,
  `bylineModel.ts` (+ `handmadeShareHold`), `HandmadeShare.tsx` (its own chunk), `NamesCheck.tsx`, `RemovePhotos.tsx`
- Chunk leaves: `components/comicstudio/handmade/openBench.ts`, `components/comicstudio/actOutcome.ts`,
  `components/comicstudio/history/headerWidth.ts`
- `components/comicstudio/handmade/` (HandmadeBench, PhotoTray, PhotoTile, CornerAdjust, HandmadeSlot, HandmadeNudge,
  handmadeModel, handmadeAnalysis, handmadeWorker, handmade.worker, useHandmadeBench; Read and Check: readModel,
  useHandmadeRead, ReadStep, ReadThrough, LineStrip, PhotoPane, OrderStrip + GapCard, WordFix, BookChoices,
  TypedWords, handmade.css; Cast & look and Storyboard: castModel, useHandmadeCast, CastLookStep, CoverCast,
  BoxEditor, HandmadeCastCard, LookCard, StoryboardStep (+ LengthControl, StoryboardBar), HandmadePlanCard,
  HandmadeGallery)
- `components/comicstudio/home/MyComicCard.tsx` (the contained cover)
- Where the book stands: `shared/comic/handmade/step.ts` (`benchStepOf`, the bench's step), `shared/comic/stage.ts`
  (its next step, place `bench`), `shared/comic/attention.ts` (the storyboard waiting); `tools.ts render_pages` (the
  Director's drawing goes through `handmade_draw`)
- Draw: `shared/comic/handmade/draw.ts` (pass rule, words, look chips, quote, phases, "Their page", reveal),
  `paperComposite.ts`, `fingerprint.ts styleMeter`, `__fixtures__/synthArt.ts`; `server/src/comic/handmade/paper.ts`,
  `jobs.ts offerHandmadeBook` / `offerRestAfterPilot` / `handmadeDriftNotice` / `paperlessOf`, `vision.ts`
  (`HANDMADE_VISION_ITEM`), `prompts.ts` (`HANDMADE_CRAFT`, `HANDMADE_PAGE_LINES`, `artworkSheetInstruction`),
  `server/scripts/handmadeEval.ts` (dev only); `components/comicstudio/handmade/DrawStep.tsx` (+ DrawBar),
  `StyleCheckCard.tsx` (a caller of `style/StyleCheckCard.tsx`), `LookChips.tsx`, `ComesAlive.tsx`, `drawModel.ts`; the reader's "Their page"
  (`handmade/theirPages.ts`, `reader/ComicReaderView.tsx`, `immersive/ImmersiveReader.tsx`, `immersive/ReaderHud.tsx`,
  `board/ReaderTab.tsx`)
