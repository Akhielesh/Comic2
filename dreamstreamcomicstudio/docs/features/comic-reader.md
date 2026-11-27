# Comic reader: reader tokens and never-blank turns

The immersive reader (`components/comicstudio/immersive/`) is the full-screen reader for a comic's pages: book,
guided view and webtoon. This page is its performance and token contract since Program 3 RD-A (S2a, 2026-11). The
classic inline reader is `components/comicstudio/reader/ComicReaderView.tsx`. The shared design-system view of the
reader tokens is in `docs/design/design-system.md` ("Reader tokens").

## Reader tokens and never-blank turns (RD-A)

- `readerDesigns.css` on `[data-reader-root]` is the one motion and ink token set for the reader. `readerTokens.ts`
  reads it once per mount. "Fade" is 280 ms everywhere (`--ds-reader-turn-fade`).
- Per-frame writes are transform and opacity only: the spotlight is four shutters (`GuidedCamera.tsx`), the edges use
  `translateX`, and progress uses `scaleX`.
- Loading states are still paper, never the `studio-shimmer` (it animates `background-position`, a full-box repaint
  every frame): the immersive cover and pages (`ReaderSlot.tsx`, `ComicPageView stillLoading`) show the toned paper,
  and the classic reader's scroll view (`ComicReaderView.tsx`) the reader paper. `readerGpu.test.tsx` and
  `ComicReaderView.test.tsx` fail if a shimmer comes back under the reader.
- A page shows its source, then the cached original, then the fit variant, then the 480w stand-in, and cross-fades in
  over 120 ms (`--ds-reader-standin-swap`). A page with no stand-in (pages stored before variants) stands on the reader
  paper washed 14 % with the nearest cached page palette (`PAPER_TONE_ALPHA`, `ReaderSlot.tsx`), never white.
- A tapped turn onto undecoded pages waits at most 300 ms (`--ds-reader-turn-gate`), and never for a page whose load
  failed. Chained turns and drags never wait.
- The cache is device-sized (`pageImageCache.ts`): blob bytes 96 / 48 / 24 MB and entries 48 / 16 / 12 (desktop, phone
  or ≤ 4 GB, ≤ 2 GB). It trims back when the reader closes, and the reader raises the cap to its own warm set while
  open.
- Preloads: +1 page and its stand-in, −1 page, +2…+3 pages, +4…+5 stand-ins. Save-Data or 2G: stand-ins +1…+2 only. A
  fast 4g link (≥ 5 Mbps): no stand-in preloads, and only the page on screen may fetch one.
- Withheld pages never fetch anything.
- `window.__comicReaderPerf.blankTurns` counts blank turns (the QA log, `leafEngine.ts`).
- Room-side focus and progress use `--ds-reader-hud-focus` / `--ds-reader-accent` (Night `#fafafa`, Day `#3b3026`).
  The fit:width ring is two-tone.
- "Drawn" means drawn and current, plus "· N out of date", in the board and in the studio's Read tab: that line is the
  author's working status, so only the owner sees it (`ComicReaderView` `showDrawnStatus`); a shared or public reader
  never renders it. Below 560 px the inline toolbar keeps one row (the leading controls scroll sideways), so the menus
  and Full screen stay on it at 360 px.

Proof: `components/comicstudio/immersive/*.test.*` (the combined suite), `tests/config/tokenContrast.test.ts` ("the
reader rooms"), and the e2e `tests/e2e/reader.turns.spec.ts`. The e2e delays every fixture image through the public
`QaHarness.delayImages`. The QA flag `&variants=0` strips page and cover variants, for pages stored before variants.

## Page counts and every reader language (fx-readerchrome)

- **The total is the book's.** "Page N of M" counts to `bookPageTotal(doc)` (`reader/readerModel.ts`): every page in
  the book, drawn or not, or the last page's number when the numbering runs past them (a public snapshot keeps only its
  drawn pages). A 12-page book with 7 drawn reads "Page 11 of 12", never "of 7". The immersive counter, its live
  announcement, the scrubber (its preview and value text), the page itself (the group a screen reader moves onto in the
  book and in the scrolling column: `ImmersiveReader` builds each page's name, `itemLabel`, and hands it to `BookStage`
  and `WebtoonStage`, which count nothing themselves) and the inline reader's page labels all use it. The public
  cover card's "N pages" still counts what there is to read, as the share card does.
- **The full-screen reader speaks the edition.** `ImmersiveReader` reads the language of the doc on screen
  (`localized.format.language`) and makes `t()` from `i18n/readerStrings.ts` (`readerT`): the counter and the
  announcement (`pageOf`, `pagesOf`, `cover`, `insideCover`, `theEnd`, `chapterTitle`, with the language's own full stop,
  `fullStop`), the HUD (`ReaderHud` takes `t`: close, layout, share, download, preparing, settings, full screen), the
  scrubber's name (`page`: Chinese 页码, never the layout word 单页), the page names and the cover's description and
  loading name (`pageOf`, `cover`, `coverOf`, `loadingCover`), the toasts (link copied, share failed, preparing the PDF,
  page link, fallback font, an undrawn deep link), the resume chip, the empty state, the dialog's name, the cover intro
  (`CoverIntro` `labels`) and the End card (`EndCard` speaks its doc's language; its "Read next" arrow points left in
  Arabic and Urdu). Every reader language has every key; anything missing falls back to English.
  English keeps the words these surfaces always used ("The End." is now title case everywhere). The settings sheet
  and the shortcuts list stay English and say so (a `lang="en" dir="ltr"` wrapper). The built-in PDF's result line and
  a host's download notice stay English (they carry the export's own notice).
- **Language and direction for screen readers.** The reader root carries the reading language's `lang` and `dir` (its
  chrome mirrors for Arabic and Urdu); the stage inside keeps `dir="ltr"`, since the book's geometry is physical and the
  engine turns right-to-left books itself. The transcript (`pageTranscriptRuns`) is a list of runs, each with its
  language: the section says the reading language, and a run in another one gets its own `<span lang dir>` — the
  transcript's framing words ("Panel 2.", "says:") are English, a line the edition has not translated keeps its source
  language, and the page summary, panel action and chapter title (never localized) are in the source language. A
  sentence keeps its own stop in any script (। ۔ 。), never "।.". The title and the logline say the language they are
  written in (`fieldLanguage`: the edition's when it translated the field, else the source's) wherever they show: the
  cover intro's title and logline, the HUD's title chip and the End card's title, so an untranslated English title or
  logline in a Hindi edition is read in an English voice. The chrome's own spacing is logical (`ps-*`, `pe-*`), so the
  resume chip and the HUD title chip mirror with the root.
- **The public reader** (`PublicComicReader.tsx`): the cover card (Read on this page, Opening…, by, page count, the
  cover's description, Made with Comic Studio), the header's More, Report and Copy link to page, the Download menu
  (Download PDF, page images, all N languages, each naming its edition: by its English name in English, by its own
  name otherwise; Preparing… while busy), the preparing notices, the notices' dismiss button and the share notices
  speak the reading language. The cover card declares the reading language and its direction (`chromeLang`), so an
  Arabic or Urdu card reads right to left and a line that mixes scripts ("صُنعت باستخدام Comic Studio") keeps its
  order; the header's menu labels (`dir="auto"`) and its notices (the reading language's direction) keep theirs the
  same way. The titles and logline say what language they are in, and `<html lang>` names the reading language while the
  reader is mounted (restored on unmount). What stays English says so: a download's result line (the export writes it,
  with its own notice) carries `lang="en" dir="ltr"`, and the report sheet, titled in the reader's words, marks its
  English form the same way.

Proof: `immersive/ImmersiveReader.test.tsx` ("speaks the edition": totals with gaps, Hindi labels and transcript langs,
Arabic direction, Japanese end and undrawn note), `immersive/pageTranscript.test.ts` (runs), `reader/readerModel.test.ts`
(`bookPageTotal`, `fieldLanguage`), `i18n/readerStrings.test.ts` (every language, full stops),
`immersive/ReaderHud.test.tsx`, `immersive/EndCard.test.tsx` (title language, the RTL arrow),
`PublicComicReader.test.tsx` (Hindi cover card, header, report sheet, Download menu and notices; the Arabic cover
card's direction; `<html lang>`). The page names are checked as the groups a screen reader meets ("Page 5 of 6",
"पेज 1 / 6"), the resume chip in Arabic, and an untranslated title and logline saying en.

## Legacy links and the owner preview

- `/?view=read&id=` (ProjectReader) asks `/api/comic/public/:id`. The server sends anyone but the owner the live public
  publication, and the reader moves them to its `/c/<slug>` page (`legacyShareHref`, `reader/publicComicRoute.ts`),
  keeping the link's `?p=` and `?lang=`: the full share reader with Download (when the author allows it), Share, Report,
  the rating badge and the view count. While it moves the reader shows "Opening the comic…", never the weaker reader.
  The move is a full navigation that replaces the link's own history entry: `ComicReader` passes `navigate`, which pops
  the reader's Back layer first, so Back returns to where the link was opened from and never lands on the old link.
- The owner stays on their preview (the server answers `preview`, no publication). A legacy reader that stays with a
  publication (the viewer took the comic for their own) gates Download on `publication.allowDownload` and shows its
  rating.
- The preview's five-minute private links renew while the owner is here (`usePrivateUrlRenewal`, never on a clock). A
  quiet reload that fails for any reason but lost access (404, 403, 401 end the preview) keeps the pages on screen and
  is asked again the way the hook backs off: by the owner's input after 15 s, then 30 s, then only on their next return
  (focus, visible, online), which starts the count over. So a cold start that answers a moment later recovers at the
  owner's next press, in the same tab, and a failing backend is never asked per press. A failing image asks nothing
  until a reload lands (each would reload the whole comic).

Proof: `reader/publicComicRoute.test.ts`, `PublicComicReader.test.tsx` ("legacy links, owner preview renewal"),
`ComicReader.back.test.tsx` ("a legacy link moving to /c/<slug>"), `usePrivateUrlRenewal.test.tsx`.

## Reserved names

The `--ds-reader-*` names are DreamStream reader-scope names on `[data-reader-root]`, not skin tokens: they are not in
`:root` or the brand skins, and the Atlas session is told they are reserved (`docs/design/atlas-skin.md`). The reader
takes no colour-layer token (no spark, hue or art: `sparkGuard.test.ts` and `tokenContrast.test.ts`). The motion comic
export reads `--ds-reader-room` and `--ds-reader-paper-back` from `:root`, so both stay there (AV-0).

## S2a decisions and what is deferred

Recorded choices (the lead keeps them): the device-aware cache and its trim on close; the palette-washed paper for
pages with no stand-in; the turn gate for tapped and key turns only, never waiting on a failed load; no stand-in
preloads on a fast 4g link; the two-tone fit:width ring. The e2e file `tests/e2e/reader.turns.spec.ts` lives outside
the immersive folder by a lead grant.

Share links reuse the edge's cover variant when the comic snapshot arrives. Once the cover loads, or
the reader focuses or points at a reading control, the card warms one small variant for the first
reading page in the shared image cache. It skips the warmup on Save-Data and 2G connections. Links
that open directly on an interior page skip the edge's cover preload.

Reader settings offer Night and Day room light. The choice stays on the device and only changes
the room around the artwork. Reduced-motion and low-power settings still apply in either room.

Deferred (carried to later packages):

- Webtoon stand-ins for the next 2 items, then scroll stand-in preloads: RD-B (S3).
- A second reader.turns e2e on pages with no variants (the QA flag is ready): RD-B (S3).
- Keeping the drawn count, the `scaleX` bar and `readerTokens` when the inline reader is reworked, and a per-owner
  `pageImageCache.retain(owner, paths)`: PE-READER-MOTION / DS-6 (S4).
