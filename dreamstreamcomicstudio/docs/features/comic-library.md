# Comic library: admin spend, caps and provenance

The comic library is the platform's own set of style, cast and swatch images (Admin › Library), built by admins and
shown to every user for free. The manifest is `server/src/comic/library/manifest.ts` (98 core images); the runner is
`server/src/comic/library/runner.ts`; the shared types are `shared/comic/library.ts`. The style catalogue it draws
from is in `docs/features/comic-studio-v4.md` (the Style panel). The env vars are in
`docs/infrastructure/ENV_MATRIX.md` ("Comic Studio: library and admin image spend").

## Admin spend: key, caps, provenance (Program 3 ST-A)

- Library builds and Model Lab spend only on DREAMSTREAMSTUDIO_MODELTEST (OpenRouter, never the platform Gemini key).
  If it is unset, nothing can be built. COMIC_ADMIN_SPEND_KEY=platform (any case, trimmed) is the escape hatch
  (`server/src/comic/library/adminSpend.ts`; the key is referred to by name only, and its value is never logged,
  returned or stored).
- Each Build/Regenerate click first checks COMIC_LIBRARY_MONTHLY_CAP_USD ($20), then makes one GET /api/v1/key. It
  refuses below the run budget, warns on an unlimited key, and refuses if the check can't be read. Nothing is checked
  on page load or on a timer (`library/keyBudget.ts`).
- A build is pinned to the key setting it was checked on (COMIC_ADMIN_SPEND_KEY); flipping it mid-run stops its next step
  (cancel and start again). After rotating DREAMSTREAMSTUDIO_MODELTEST, cancel any running build and start a new one:
  the setting is unchanged, so a running build would keep stepping on the new key without a new preflight.
- Regenerate budgets just that one image (at least $0.50).
- Every attempt is a comic_image_calls row (admin user_id, kind 'library'). Lab rows are 'lab_*'. Both are excluded
  from users' model stats.
- Breaker refusals and free cancels are 'blocked' ledger rows, not failed provider calls.
- Published images carry provenance and an LQIP. The public index never carries cost, run id, admin id or a key.

Refusals are `409 BUDGET_EXCEEDED` (the monthly cap or the key's limit) and `503 NOT_AVAILABLE` (the key check could
not be made or read, or storage is not configured); a start result may carry a `warning` (an unlimited key), which
the console shows. The LQIP is a blurred WebP data URL of at most 20 px and 1,200 characters (`LIBRARY_LQIP_MAX`),
painted while the image loads (`components/comicstudio/library/LibraryImage.tsx`).

## Handmade books in the public Library: the cover mask (NB-5)

A comic made from a child's handmade book reaches the public Library (Discover) only when the family explicitly picks
"Library + link" ("Anyone can find it in the Library."), and only while it is live, public and rated PG-13 or lower
(`comic_discovery.sql`, unchanged; `server/sql/tests/comic_discovery.test.sql` pins a handmade book listed when public,
never as a family link, never over the rating, and the listing never carrying the private book). Its Library cover is
the publication's own `pub/<key>/` cover copy, which is the **masked cover**: the child's cover with the artist's name
at the bottom filled with the notebook's own paper (`shared/comic/handmade/publicCover.ts publicCoverOf`; the full
rules in `docs/features/handmade-books.md` § Privacy and sharing). The family can show the name with an explicit switch;
until then no listing, card or preview ever carries it. A box over the name counts only for the cover image it was made
on, so a cover turned or re-cropped after it was read goes out with no cover at all until the box is drawn again, never
masked in the wrong place. Listing a live family link in the Library ("List it in the Library") waits for the same
check as publishing: a box over the name, and an explicit "Share with the name in it" when the name is in the words or
in the title drawn on the cover.

## The Studio Originals' page designs (LAY-5)

The nine "As in <title>" page designs ([page-compositions.md](page-compositions.md) § 17) are not library images and
spend nothing: `scripts/ops/measureOriginalLayouts.ts` measures the published Originals' own pages locally with `sharp`
($0, no model and no key), reading `server/assets/originals/` and never writing there. It writes numbers only (paper
tone, margins, word rows, furniture and page number positions; no pixels and no words) to
`shared/comic/composition/__fixtures__/originalDesigns.json`, which only tests read. The catalog rows in
`shared/comic/composition/originalDesigns.ts` are hand-written from those medians and carry each book's public title,
for the published books only (never Tide or Bubble). They have no provenance record, cost or run id, because nothing
was generated.

## Release looks and the Library (PUB-1)

The published cover carries its kicker line and badge (`snapshot.cover.kicker`, `snapshot.cover.badge`), drawn over the
art by the reader's cover title layer. The Library listing keeps today's cover picture: the flattened "cover face" with
its software title is left for sets (PUB-3). Where a cover cut from the book came from (`cover.source`) and the link
card's design never reach the snapshot (`features/publishing-releases.md`).

## S2a lead decisions

- Model Lab calls are recorded as `lab_<kind>` (`lab_page`, `lab_sheet`) instead of `page` / `sheet`. The model-stats
  RPC groups by kind, so this is the only way to keep lab rows out of the platform aggregate without SQL. Side effect:
  the lab's own observed prices no longer learn from lab calls; they fall back to live or registry prices.
- The public index publishes the exact platform-authored final prompt and its hash inside `provenance` (PROGRAM3 §5),
  with the model facts, the route, which key paid (the key's name, `modeltest` or `platform`, never a value), the
  seed facts, the check score and model, the attempts, the strategy and the time. Never a cost: admins compute it
  client-side with `libraryAssetCostUsd`.
- The three Model Lab test assertions ST-A changed (`server/src/comic/models/lab.test.ts`, `lab.proPages.test.ts`:
  the `lab_page` kind and the key-missing copy) are confirmed.
- `spend` and `calls` stay optional on `LibraryDeps` as built; the testkit wires both, so tests exercise the guard.

## Deferred

- The provenance details sheet (seed "Not supported by this model"; cost for admins and ungoverned users, "Made by
  DreamStream: free for you" for governed users): ST-5 (S3).
- Q-EVAL reuses `adminSpendKeys` and the key budget check; its $15/month cap is EVAL_BUDGET_USD, not library_runs.
- Q-PRO4K: Model Lab D1 now runs on the model-test key, so it must be set before the owner clicks.
- Making `spend` / `calls` required in `runner.ts` once every caller passes them.
- Assets published before provenance existed carry none until rebuilt (production had 0 library rows at S2a).

## Print & keep and Extras in exports (PUB-4)

- The PDF and ZIP exports follow the one export sequence, so a comic with Extras exports its Extras plates after The
  End and before the back cover (`export/sequence.ts`: one `plate-…` file per plate, a numbered suffix for each part of
  "Behind the pages"). The motion comic leaves them out.
- The print files (home booklet, print-shop PDF, keepsake QR cards) are made on the device by `export/printEdition.ts`,
  `export/booklet.ts` and `export/keepsakeCard.ts` from the same sequence; a reader's or a collection's copy reads only
  the public snapshot and is refused while downloads are off (`features/publishing-releases.md` § Print & keep).
- The Library listing is unchanged: Extras pictures are `pub/` copies of the comic's own published snapshot and never
  appear as Library assets.
