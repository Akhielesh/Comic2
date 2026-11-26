# Handmade Books: pages from photos

A family photographs a child's handmade book: the cover and its pages. Comic Studio turns the photos into a straight,
clean shelf of pages at no cost, and the child's real cover becomes the comic's cover as it is: cleaned, cropped and
straightened by software, never redrawn. This doc covers the photos, the cleanup, where everything is stored and the
privacy of the originals. (Reading the words, the cast, the storyboard and the drawing are later steps; the bench's
step rail shows only the steps that exist.)

Module name in code: `handmade` (never "originals", which is DreamStream Originals).

## Ways in

| Where | What it does |
|---|---|
| New comic (`ComicIdeaForm`) | A third start, **From a handmade book: Photograph the cover and pages**. Ink, no price. Under the heading on a phone, beside Story starters from 741 px. Creates the comic with `start: 'handmade'` and the studio opens on its empty book. |
| Empty conversation | A quiet starter, **Bring a handmade book**, that opens the Book bench. Nothing is written until the first photo arrives. |
| Composer | When 3 or more photos in a comic with no pages look like paper (the free upload check described them as a drawing, handwriting or paper, or this device's paper detector reads them as a sheet), a quiet line offers **Use these photos**. It runs `handmade_take_inbox`: the photos move from the composer into the book without being sent again. |
| Studio header | **Handmade book** reopens the bench once the comic is one. |

Every way in makes the comic a handmade book in one commit (`shared/comic/handmade/start.ts`): the book starts
collecting, pages are 3:4, lettering is overlay (a model never paints the child's words), the audience is kids (so the
rating caps at PG), and the comic stays private. A comic that already has pages is refused in words.

## The Book bench (Photos)

| Device | Bench |
|---|---|
| Phone (< 640 px or the phone layout) | A full-height sheet with one sticky bottom bar (Done). |
| Tablet (touch) | A two-pane sheet: the tray, and the chosen page large with its actions. |
| Desktop | A sheet that fills the stage; the conversation keeps its column. Adds a drop stage, a folder picker, paste, and **Copy link** to open the comic on the phone. The bench reloads the doc once when the tab is looked at again (photos added on the phone appear); it never polls. |

**Take photos** opens the phone's own camera (`capture="environment"`); after each shot the button offers the next
one. **Choose photos** is a multi-select. The coach line says: "Cover first, then each page. Any order works." A book
holds 24 photos ("That's 24 photos, the most one book can hold.").

Each tile walks **Preparing → Uploading (real progress) → Straightening → Ready**, always a word and an icon. One
photo is prepared at a time (phone memory) and three upload at once. When this device's preview arrives, the page
lifts out of the photo: a CSS `matrix3d` of the same homography, settling upright on `--ds-motion-enter` (a plain
cross-fade under reduced motion).

Problems are said in words with their choices:

| Problem | Words | Choices |
|---|---|---|
| A finger over the drawing | A finger covers part of the drawing. Hold the page by its edge. | Retake / Keep it |
| Too dark, too blurry | Too dark to read well. / Too blurry to read well. | Retake / Keep it |
| Two pages in one photo | Two pages in this photo. Keep both? | Yes (default: the right page is sent as its own photo) / Just this one |
| Words run off an edge | Words run off the right side. | Retake / Keep it; the reader will guess them |
| A duplicate | You already added this page. | Keep both / Remove |
| A HEIC the browser can't read | The usual HEIC help, on that tile only | Remove |
| Not sent (offline, a failure) | Not sent. | Try again (also on the `online` event, never a timer) |
| The server could not straighten it | Couldn't straighten this one. | Use as it is / Retake |
| Low corner confidence | Check the corners | Fix corners / Keep it |

The tile menu (also a long press or the context menu): Rotate, Fix corners, Retake, Make this the cover, Remove
(asked first; not undoable). Press and hold **Hold to compare** to see the photo as taken. Alt+Arrow moves a page in
the book; Delete asks to remove it.

**Fix corners** (`CornerAdjust`): a dialog, the whole screen on a phone. Four 48 px handles snap onto the corners the
cleanup found; on touch a 2.5× loupe shows above the finger. Every handle is a button: Tab moves between them, the
arrows nudge one pixel (Shift: ten), and each reads where it is ("Top-left corner, 12% from the left, 8% from the
top"). The preview redraws as a corner moves (geometry only while dragging, the full cleanup on release); the server
cleans the page again once, on Done. **Reset**, **Use the photo as it is** and **Just crop it** are always there.

**The cover** is chosen at no cost: once the photos picked together have all been looked at, the one that looks most
like a cover (coloured drawing, big letters) becomes it, never over the family's choice. The moment its flat is ready,
it becomes the comic's cover through `handmade_cover`. My comics then shows the whole cover contained on its paper
tone, and the reader's cover intro plays it (cover lettering stays in the art; `readerAlt` is "The original
hand-drawn cover"). Changing the cover photo adopts the new one; the old one stays in Versions.

## The cleanup (`shared/comic/handmade/`)

The same pure TypeScript runs in the phone's worker (the preview) and on the server (the stored flat), on plain RGBA.
No OpenCV, no model.

- `detect.ts`: the paper mask (low chroma above an Otsu lightness threshold, the rules counted as paper, a one-pixel
  close, holes filled from the border), the largest component, a two-page spread (two big components, or a spine
  valley in the rectified column shading, which also cuts off a sliver of a facing page), the quad (boundary pixels
  on the sides between the diagonal extremes, a trimmed line per side, so a thumb over a corner is an outlier; each
  edge refined at full resolution in a 1.5 % window), a 0-1 confidence and the flags `corners`, `cut_edge`,
  `two_pages`, `dark`, `blurry`. Also `paperScore` (the composer nudge) and `coverScore` (the cover choice).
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
  `[book start?, ref_add {owner: handmade}, handmade_photo]`.
- **Flatten** (`server/src/comic/handmade/flatten.ts`, action `handmade_flatten`): the stored original decoded by
  sharp inside `withSharpSlot`, one flatten per container at a time, a 2048 px work size, loops that yield every 64
  rows, the recipe validated again, a WebP q92 with 480 and 1080 variants saved in the private ref lane (origin
  `derived`, `derivedFrom` the original, the original's content verdict carried), idempotent by recipe hash. The
  cover's flat also stores the paper and the crayon palette, then is adopted. A photo no device analysed (from the
  composer, an old phone) is found on the server first.

## Data (JSON in the doc; no SQL)

`doc.handmade` (`HandmadeBook`): `{ v, status, photos, order, coverPhotoId?, paper?, hand?, share: { hideByline } }`.
Each `HandmadePhoto` holds its original `ref`, `role`, `captureRank`, `recipe` + `recipeHash`, the server's `flat`
with the `flatHash` of the recipe it was made from, and `cleanup` (confidence and flags). A flat is the photo's page
only while `flatHash === recipeHash` (`currentFlat`): after Fix corners the old one waits, unshown, until the new one
lands, and an Undo makes it current again at once with no new flatten (undo is exact, as for every client op). The photos are the `handmade` ref owner (24 per book, counted toward the
project's 150, no expiry).

| Op | Who | What |
|---|---|---|
| `handmade_order` | client | story order (a full permutation of photos and gaps) |
| `handmade_role` | client | a photo's role (making one the cover makes the old cover a page) |
| `handmade_recipe` | client | corners, a quarter turn, the half of a spread, art/text, Just crop it, Use as it is, Reset; a new recipe leaves the old flat waiting; `half: null` makes the photo one whole page again (what the Undo of a half sends) |
| `ref_remove {owner: handmade}` | client | removes a photo (not undoable) |
| `handmade_status`, `handmade_photo`, `handmade_flat` | server | the book's start, what an upload's cleanup found, a stored flat (accepted only for its recipe) |

| Action | Cost |
|---|---|
| `handmade_flatten {photoId}` | free |
| `handmade_cover {photoId}` | free |
| `handmade_take_inbox {paths}` | free |

A client can never write a flat, a public flat, a reading, the paper or the artist's hand
(`server/src/comic/sanitize/handmade.ts`). `render_cover`, and a forced redraw of the pages with the cover, are refused
on a handmade cover: "This cover is the artist's own drawing, so it's never redrawn. You can re-clean it for free."
An adopted cover has no spec hash, so nothing ever plans to redraw it.

## Storage and privacy of the originals

| What | Where | Who sees it |
|---|---|---|
| Originals (≤ 3072 px, no metadata) and flats | The private bucket, ref lane `u/<user>/p/<comic>/ref/` | The owner only, 5-minute signed URLs |
| The book (photos, recipes, findings, order) | `doc.handmade` in the private comic doc | The owner only |
| The cover | The cover's render (the adopted flat) | The owner; a public copy only after a publish |

- The comic is private from the first second (`is_public` stays false).
- The originals and the page flats are never published; a public snapshot is an allow-list and never carries
  `doc.handmade` (a test pins it).
- History never rewinds the book: `doc.handmade` is excluded from versions, like the composer's inbox.
- The originals stay until the family removes them or deletes the comic (the existing clean-up removes what nothing
  references).
- Logs carry counts and milliseconds only.
- My comics' row (private rows only) carries `coverFit: 'contain'` and `coverTone` (the paper's base colour) so the
  card shows the whole cover on its paper; a public row never does.

## Key files

- `shared/comic/handmade/` (types, book, ops, start, recipe, geometry, image, detect, cleanup, paper, palette, fixtures)
- `server/src/comic/handmade/flatten.ts`, `server/src/comic/actions/handmade.ts`, `server/src/comic/sanitize/handmade.ts`
- `server/src/routes/comicRefs.ts` (`to=handmade`), `server/src/routes/comic.ts` (`start: 'handmade'`)
- `components/comicstudio/handmade/` (HandmadeBench, PhotoTray, PhotoTile, CornerAdjust, HandmadeSlot, HandmadeNudge,
  handmadeModel, handmadeAnalysis, handmadeWorker, handmade.worker, useHandmadeBench)
- `components/comicstudio/home/MyComicCard.tsx` (the contained cover)
