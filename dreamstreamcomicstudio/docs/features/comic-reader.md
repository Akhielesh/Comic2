# Comic reader: page turns, reader tokens and never-blank turns

The immersive reader (`components/comicstudio/immersive/`) is the full-screen reader for a comic's pages: book,
guided view and webtoon. This page is its performance and token contract since Program 3 RD-A (S2a, 2026-11),
the page-turn contract every reader shares (fx-reader, 2026-11), Read to me, the on-device narration in every
immersive reader (fn-readaloud, 2026-12), the owner's Storyboard mode, "Read the plan" before it is drawn
(dr-storyboard, 2026-12), and the finish line: the Meet the cast page and the premiere (fn-premiere, 2026-12). The
inline reader is
`components/comicstudio/reader/ComicReaderView.tsx`; older (Classic) comics open in `components/ComicReader.tsx`. The
shared design-system view of the reader tokens is in `docs/design/design-system.md` ("Reader tokens").

## Page turns: flip, paper, slide, fade

Four styles, listed in this order everywhere (`PAGE_TURN_STYLES`, `shared/comic/doc.ts`):

- **Flip** (the default): the new page swings in from the spine. It is the Classic reader's original Page Flip:
  components/comicstudio/reader/pageFlip.css's `pageFlipNext` / `pageFlipPrev` keyframes through `.animate-page-flip-next` / `-prev`
  (perspective(1600px) rotateY(∓28deg) scale(0.96) at 0.35 opacity, flat after 0.45 s on cubic-bezier(0.22,1,0.36,1)).
  Transform and opacity only, no per-frame JS (`reader/pageFlip.ts` puts the class on and takes it off). Right-to-left
  books mirror it (the classes swap). A spread swings as a pair around its spine.
- **Paper**: the drag-to-fold paper turn. The only style that follows the finger.
- **Slide** and **Fade**: the turn engine's slide and crossfade.

Which style a reader gets (`turnStyleFor`, `immersive/readerPrefs.ts`): the reader's own choice (the full-screen
reader's settings: "Page turn style", stored on the device), else the creator's (`creatorTurnOf`), else the flip.

- The creator picks in the board's Read tab, Reader look → Page turn (or asks the director, `set_reader_options`).
  A pick stores `reader.turn` with `turnChosen: true`. Picking the style readers already get (the checked one, such as
  Flip on an old comic) stores nothing, in the board as with the director: no undo step, and a published comic never
  shows a change to update that no reader would see.
- Past comics keep working with no migration. Every comic saved before the flip came back stored `turn: 'paper'` as the
  old default (and that is still how "no choice" is stored, so stored docs and their hashes are unchanged): without
  `turnChosen` it reads as the flip. A comic with no reader settings flips. 'slide' and 'fade' (only ever stored by a
  choice) keep theirs, and so does a chosen paper turn. Undoing a pick on an old comic brings the flip back.
- In the reader's settings, picking the creator's own style follows the creator again (the stored preference goes back
  to 'auto'); choosing Page turn over Scroll never rewrites the style. The comic's own style is named under the
  picker ("Paper is this comic's own style."), on screen and read with the group, so a phone shows it too.
- A reader's own pick is stored with `turnPicked: true`. Release #316's Reading mode switch wrote `turn: 'paper'`
  whenever a reader went back to turning pages; that was never a pick, so a stored 'paper' without the mark reads as
  'auto' (the creator's style, else the flip). Stored 'slide' and 'fade' were always picks and keep.

Where it applies: the Classic reader (it has no creator style: the flip, unless the reader picked another), the inline
reader (the board's Read tab, public, shared and embed readers, Studio Originals), the immersive reader and the
landing's sample comic (no creator style either: the reader's own pick on this device, else the flip). Buttons, the arrow keys, Space, PageUp/PageDown, the page edges, a swipe (≥ 45 px, mostly
horizontal, `FLIP_SWIPE_PX`), the scrubber, and Home and End all turn with the style, and the page-turn sound plays
when it is on (Home and End included). A
pinch or a zoomed page never turns. The Classic toolbar reads "Page flip" / "Scroll", and so does its phone menu; on
phones the art and the dialogue under it swing together. Its stored reading state (`flip` or `scroll`) restores as
before.

Reduce motion (the device setting, or the reader's own in the full-screen reader's settings) changes the page at once
in every reader and every style: no swing, no fold. The landing's sample reads the reader's Reduce motion and own
page-turn pick through `immersive/readerMotionPref.ts` alone, so the landing's first load carries none of the reader's
preference model; `readerPrefs.ts` validates the stored pick with the same rule (`storedTurnPick`).

On a low-power device (measured or forced) the paper turn and the fade slide instead (`simpleTurnKind`,
`immersive/turnPlan.ts`), and the settings' Reading mode hint says a lighter transition plays. The flip and the slide
play unchanged there, so their hint stays their own.

No blank turn: a flip mounts the incoming page out of sight and swings it in once its pictures have decoded (inline,
at most 1.8 s, `FLIP_DECODE_MS`). In the immersive reader a tapped turn waits up to 300 ms for the pages themselves,
then holds on (1.8 s in all, `NEVER_BLANK_MS`, the same wait) until each page has at least its stand-in; a failed load
never holds it. A turn pressed right after a zoom waits for the camera to return to the whole page. While a flip waits
(the gate, the camera), the page you are on stays on screen and the new one stays hidden, decoding; it shows in the
same commit that its swing class goes on (`BookStage.tsx`, `swinging`), so it never sits flat or blank first. A flip
called back while it waits never shows the new page.

Inline reader details: a webtoon (and any fit-to-width page) opens the next page at its top, and the previous one at
its foot. Home, End and the End card's Read again are jumps: their page opens at its top, even when it is the view just
before (Home from the second view). A page taller than its window swings about the middle of what shows of it (`flipOriginY`), never the middle
of the whole tall page, so the visible slice swings from the spine instead of shearing. Below 560 px the toolbar's
arrows and counter are pinned outside the scrolling, faded lead, so Next never looks disabled at 320 px. Below 400 px
the row still fits with them: the counter shows just "3/12" (the whole "Page 2 · 3/12" is still read out), Share
moves into the More menu, and when four controls would still trail the row (an embed's link, the language picker,
More and Full screen) Full screen joins the menu too. The Classic stage keeps its padding for a slide or fade preview,
so those land at the page's own size. Auto-hiding chrome lays the page (and the scroll column) out below the measured toolbar. A
page is read out as "Page n of N", N being the book's page count, drawn or not (`bookPageTotal`,
`reader/readerModel.ts`); the full-screen reader's counter counts the same way, so both readers agree while pages are
still being drawn. The QA scene `page-flip`
(`/qa/comic-qa.html?surface=app&scene=page-flip`) shows a live stage in all four styles and both directions, and the
swing held part-way, at every smoke viewport.

Proof: `reader/pageFlip.test.ts`, `reader/PaperTurnSurface.test.tsx`, `reader/ComicReaderView.flip.test.tsx`,
`ComicReader.flip.test.tsx`, `immersive/turnPlan.test.ts`, `immersive/leafEngine.test.ts`,
`immersive/ImmersiveReader.test.tsx`, `immersive/readerGpu.test.tsx` (the gate), `immersive/readerPrefs.test.ts` (the
chain and the unmarked 'paper'), `shared/comic/comic.contract.test.ts` (old docs), `comicshost/ComicsLanding.atlas.test.tsx`
(the sample's Reduce motion), `reader/ComicReaderView.test.tsx` (the phone-narrow toolbar),
`tests/e2e/public.reader.spec.ts` (the row fits on every device), `tests/e2e/reader.turns.spec.ts` (the default flip
lands on art on a throttled phone), `tests/e2e/perf.spec.ts` (the paper turn's frame rate: the reader picks Paper there,
since the flip runs no per-frame JS to sample), `immersive/ReaderSettingsSheet.test.tsx` (the low-power hint),
`board/tabs.test.tsx` (re-picking stores nothing), and the server's `sanitize/reader.test.ts` and
`tools/reader.test.ts` (asking for the flip a comic already gets stores nothing).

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
- A tapped turn onto undecoded pages waits at most 300 ms (`--ds-reader-turn-gate`) for the pages themselves, then
  holds on (1.8 s in all) until each has at least its stand-in, and never for a page whose load failed. Chained turns
  and drags never wait.
- The cache is device-sized (`pageImageCache.ts`): blob bytes 96 / 48 / 24 MB and entries 48 / 16 / 12 (desktop, phone
  or ≤ 4 GB, ≤ 2 GB). It trims back when the reader closes, and the reader raises the cap to its own warm set while
  open.
- Preloads: +1 page and its stand-in, −1 page, +2…+3 pages, +4…+5 stand-ins. Save-Data or 2G: stand-ins +1…+2 only. A
  fast 4g link (≥ 5 Mbps): no stand-in preloads, and only the page on screen may fetch one.
- Withheld pages never fetch anything.
- `window.__comicReaderPerf.blankTurns` counts blank turns (the QA log, `leafEngine.ts`).
- Room-side focus and progress use `--ds-reader-hud-focus` / `--ds-reader-accent` (Night `#fafafa`, Day `#3b3026`).
  The fit:width ring is two-tone.
- "Drawn" means the page has a picture, then what is left to do ("· N changed · N redrawing · N redraw failed"), in the
  board and in the studio's Read tab: that line is the author's working status, so only the owner sees it (`ComicReaderView` `showDrawnStatus`); a shared or public reader
  never renders it. Below 560 px the inline toolbar keeps one row (the leading controls scroll sideways), so the menus
  and Full screen stay on it at 360 px.

Proof: `components/comicstudio/immersive/*.test.*` (the combined suite), `tests/config/tokenContrast.test.ts` ("the
reader rooms"), and the e2e `tests/e2e/reader.turns.spec.ts`. The e2e delays every fixture image through the public
`QaHarness.delayImages`. The QA flag `&variants=0` strips page and cover variants, for pages stored before variants.

## Page counts, and one language for the app (fx-readerchrome, LANG-1)

- **The total is the book's.** "Page N of M" counts to `bookPageTotal(doc)` (`reader/readerModel.ts`): every page in
  the book, drawn or not, or the last page's number when the numbering runs past them (a public snapshot keeps only its
  drawn pages). A 12-page book with 7 drawn reads "Page 11 of 12", never "of 7". The immersive counter, its live
  announcement, the scrubber (its preview and value text), the page itself (the group a screen reader moves onto in the
  book and in the scrolling column: `ImmersiveReader` builds each page's name, `itemLabel`, and hands it to `BookStage`
  and `WebtoonStage`, which count nothing themselves) and the inline reader's page labels all use it. The public
  cover card's "N pages" still counts what there is to read, as the share card does.
- **The app is English; only the comic's own words change language** (owner decision 24, LANG-1; it reverses
  fx-readerchrome's "chrome in every reader language" and fn-readaloud's "every name speaks the reading language").
  Choosing or reading an edition changes the comic's lettering (balloons, captions, sound effects, a lettered title)
  and nothing else. Every reader — the studio's Read view and full-screen reader, shared links, the public reader,
  embeds — keeps its controls, labels, counter ("Page 3 of 12"), announcements, toasts, resume chip, empty state, cover
  intro hint and button, End card, Their page, Read to me bar, settings sheet, cover card, header, Download menu and
  notices in English, whatever the edition.
- **One app-language seam.** `shared/appLanguage.ts` is the one source: `appLanguage()` (`'en'`), `appDir()`,
  `languageName(code)` ("Telugu") and `ownLanguageName(code)` ("తెలుగు", only when it differs). The readers' words live
  in `i18n/readerStrings.ts` as one table per app language (`READER_STRINGS`, English only) and every lookup resolves
  through `appLanguage()` (`readerString(key, vars)`, `appT`), so a later app-language setting adds a table and changes
  that one module. Every language the app names to a person, in the studio, the readers, exports, History and server
  messages, goes through `languageName`; `tests/config/languageNameGuard.test.ts` fails on a new `.english` read of
  the registry outside the few places where the English name is data (model prompts, matching what a person typed, API
  fields). The 19 per-edition tables and `readerT(lang)` / `fullStop(lang)` are gone (they only existed to pick
  chrome by edition; base 69e7be24 keeps them in history). `ImmersiveReader`, `ReaderHud`, `NarrationBar`, `CoverIntro`,
  `EndCard`, `ComicReaderView`, `PublicComicReader`, `ReaderCoverCard`, `ReaderShare` and `ReaderLanguagePicker` read
  their words from `appT`; none takes a `t`, `labels` or `chromeLang` from its host any more.
- **Language and direction for screen readers.** The immersive root says `lang="en" dir="ltr"`; the End card, a page of
  the book holding the app's words, says so itself. The comic's own words say theirs: the transcript (`pageTranscriptRuns`)
  sits in an element with the edition's `lang` and `dir` inside the English-named "Page transcript" region, and a run in
  another language gets its own `<span lang dir>` (the transcript's framing words "Panel 2.", "says:" are English; a
  line the edition has not translated keeps its source language; page summaries, panel actions and chapter titles are
  never localized). The title and logline say the language they are written in (`fieldLanguage`) on the cover intro,
  the HUD's title chip, the End card and the public cover card and header; a chapter's name says the comic's own
  language in the HUD line, the turn announcement ("Page 1 of 6. Chapter: <name>.") and the End card's list. The other
  words the creator wrote, never translated, say the comic's own language too: each cast name inside the End card's
  English "Starring …" sentence, the credits line the creator wrote (`reader.credits`; "Created by {name}" is the app's
  sentence), and the inside cover's dedication (`dedicationLang`, through `BookStage`, `ReaderSlot`, `PageLeaf` and
  `PaperBack`). Software plates (title page, Meet the cast, The End, back cover) tag every text: `PlateText.lang` is the
  comic's language for its title, subtitle, names, credits and blurb and English for "Meet the cast", the role words,
  "The End" and "Made with…", emitted by `PlateView` and the print markup (`plateSvgMarkup`). Lettering
  carries `lang`/`dir` per balloon (`svgMarkup` `letteringNodes`), so it reads right on an English page. The stage keeps
  `dir="ltr"` (the book's geometry is physical); a right-to-left book still turns right to left, Read to me's row and
  Their page's handwriting still run the book's way, and the words on their controls are English.
- **Read to me** still speaks the edition (its voice is chosen for `localized.format.language`); its controls are English.
- **The cover's own description is English, and says so.** `cover.readerAlt` is written by DreamStream only (an
  Original's metadata, English editions only; a handmade cover's description, `handmadeCoverAlt`), no edit op reaches it
  and no edition translates it. Every reader names the cover image with it when there is one and marks it `lang="en"`
  (`readerModel.coverAltOf`, `COVER_ALT_LANG`): the full-screen reader's cover (`ReaderSlot`), the inline reader's page,
  spread and scroll covers, the public cover card (`ReaderCoverCard coverAltLang`) and the transcript's cover run, so a
  Hindi screen reader reads it in an English voice. Without one, the cover is named "Cover of {title}" in English
  (`coverOf`; the inline reader's still-loading cover says `loadingCover`), like the rest of the reader's words.
- **The public reader** (`PublicComicReader.tsx`): the cover card (Start reading, Read on this page, Opening…, by, page
  count, Reads right to left, Made with Comic Studio), the header's More, Report and Copy link to page, the Download menu
  (Download PDF, page images, all N languages, each naming its edition in English: "Download PDF (Hindi)"; Preparing…
  while busy), the notices and their Dismiss are English. `<html lang>` is never rewritten: the page stays the shell's
  `lang="en"`. The cover card's language choice lists each edition in English first, its own name beside it
  ("Hindi (हिन्दी)"; an `<option>` holds text only, so it is not tagged).
- **The reading language is still the reader's choice.** `useReaderLanguage` picks the edition as before (`?lang=`, the
  stored choice, the browser's languages, the source) and the picker switches it; only the picker's own words changed:
  every option is named through the seam (`readerLanguage.ts languageOption`: `label` = `languageName`, `native` =
  `ownLanguageName`, absent for English; the history's version reader uses the same helper), so its trigger names the
  language in English (`Read in: Telugu`, title "Choose a language"), and each option gives the
  English name first with its own name as secondary text tagged with its `lang` and `dir`, "Original" on the source and
  "92% translated" on a draft. The End card's other-language button reads "Read in Hindi".
- **The studio names languages the same way**: the edition switch (`LanguageSwitch`: "English · Telugu · Hindi"), the
  Languages tab, the translation card and review (`i18n/LanguageName.tsx`: the English name, then the own name muted and
  tagged with its `lang`), the story tab's language chip, the publish panel, the share sheet and the link card.
- **Print and previews.** The print window (`export/printView.ts`) is an English page (`<html lang="en">`); there is
  no edition container around the sheets: each of the comic's words says its own language where it is drawn (the
  lettering per balloon, the cover title per block, every plate text per `<text lang>`), and the bar's title says its
  own (`titleLang`). Link previews name a comic's
  editions in English: the OG image's meta row (`snapshot.languagesLabel`, "English / Hindi"; only images made after
  this change differ, since the row is in the image's hash) and the share head's `twitter:data2`; the preview's title and
  description stay the edition's own words, with `og:locale` and `hreflang` naming their language.
- **The Director** never takes its reply language from an edition: it replies in the person's own language, as before,
  and translating a comic changes neither the Director nor any message the app sends. The studio's own translation
  messages name every language through the seam on the server (`languageName`): the live line ("Translating page 3 into
  Telugu…", "Reviewing the Telugu translation…"), the run summary ("Telugu: 12 of 12 lines done…", "Ready to publish in
  Telugu and Hindi"), the make-it-the-source message and the translation tools' results never carry an own name, since
  plain text cannot mark it with its `lang`. The recap card's format row names the comic's language the same way.

Proof: `i18n/englishChrome.test.tsx` (the guard: the full-screen reader, the inline reader, the End card, the cover card
and the picker in a Hindi and an Arabic edition — English chrome on an English root, no control inside the comic's own
words, every other script marked with its language; a Hindi-source comic's Starring names, credits line and dedication
say Hindi), `timeline/plates.test.tsx` (plate text languages in the view and in print), `server/src/comic/i18n/translate.test.ts`,
`server/src/comic/actions/i18n.test.ts` and `server/src/comic/tools/i18n.test.ts` (studio messages name languages in
English), `shared/appLanguage.test.ts`, `i18n/readerStrings.test.ts` (one
English table through `appLanguage()`), `immersive/ImmersiveReader.test.tsx` (totals with gaps; English HUD, counter,
announcement and dialog in Hindi, Arabic and Japanese editions; transcript langs; chapter names), `immersive/pageTranscript.test.ts`,
`reader/readerModel.test.ts` (`bookPageTotal`, `fieldLanguage`), `immersive/ReaderHud.test.tsx`, `immersive/EndCard.test.tsx`,
`reader/ReaderCoverCard.test.tsx`, `i18n/ReaderLanguagePicker.test.tsx`, `PublicComicReader.test.tsx` (English cover card,
header, report sheet, Download menu and notices; `<html lang>` untouched), `export/printView.test.ts`, `functions/share.test.ts`
and `server/src/comic/publication/publication.test.ts` (English edition names).

## Reading from a page

"Read from here", under a finished drawing in the chat, opens the full-screen reader at that page. The step is
`open_reader` with a `pageId`: the page's id, not its number, because a page can move after the button was shown.

- `board/readerStart.ts` (`readerStartOf`) finds where that page stands in the book the reader shows now, and the reader
  opens there. It goes straight to the page: no cover intro first. Turning back reaches the pages before it as usual.
- A page that is gone, or not drawn, has no place in the book. The reader then opens where the person left off on this
  device, or at the start, and shows no error.
- Asked again while the reader is open, it goes to the new page.
- In the app, its own reader opens at the page when it can show that page; else it opens the way a plain read does.
- Opening it is free, and nothing is sent.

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

- **The owner's reading** (`GET /api/comic/projects/:id/reading`, `server/src/routes/comicReading.ts`) is for the native
  reader of the iOS app: the owner's own comic in the public snapshot's shape, every edition, with links that last
  minutes. The web's readers do not use it, and it changes nothing here. It is held to this reader:
  `reader/ownReading.test.ts` compares the pages, their order and Meet the cast, and says when that answer cannot carry
  what this reader shows (`webOnly`: **Their page**, a page composed without a drawing). The contract is
  [docs/ios/README.md § 2.1](../ios/README.md#21-the-owners-reading-ios-3).

Proof: `reader/publicComicRoute.test.ts`, `PublicComicReader.test.tsx` ("legacy links, owner preview renewal"),
`ComicReader.back.test.tsx` ("a legacy link moving to /c/<slug>"), `usePrivateUrlRenewal.test.tsx`.

## The cover intro and "Their page" (Handmade Books)

- **The cover intro.** `open_reader {immersive: true, intro: true}` (a `ReaderRequest` with `intro`) opens the owner's
  immersive reader on its cover intro (`ImmersiveReader intro`): the Read tab honours it. A handmade book's **Read your
  book**, once every page is drawn, uses it, so the child's real cover (adopted as it is, lettering `in_art`, no title
  laid over it) lifts first, then page 1 turns.
- **Their page** (owner only). `ComicReaderView` and `ImmersiveReader` take `theirPages` (page id → the cleaned
  handwritten pages its words came from, `handmade/theirPages.theirPagesMap`, a module the Read tab loads only for a
  handmade book). The pages on screen decide it: the page being read, or both pages of a spread, whose handwriting
  shows in reading order with each handwritten page once (`handmade/theirHere.theirPagesHere`, one helper for both
  readers), so a spread whose right-hand page alone came from handwriting still offers it. Any shows an ink
  **Their page**: in the inline toolbar it opens a sheet over the page with
  the handwriting and moves the focus to its close button; in the immersive HUD it toggles a labelled layer under the
  HUD that takes the focus (tap anywhere to go back). Escape closes it first, before full screen or the reader itself,
  and the focus returns to the toggle; it also closes on a turn. Only the studio's Read tab passes the map; the shared
  and public readers never do, so the button never exists there, and a book whose photos were removed has no flats to
  show. No colour, no spark (the reader takes none). Its words (the button, Back to the comic page, the layer's or
  sheet's name and each handwritten page's name) are English like the rest of the reader's words, in every edition
  (`theirPage`, `backToComicPage`, `theirPageSheet`, `theirPageLayer`, `handwrittenPage`, `handwrittenPageOf`). The row (or
  two-column grid) of handwriting runs in the **book's** direction (`dir="ltr"` or `"rtl"` from `readingDirection`), never
  any edition's: an Arabic edition of a left-to-right book keeps page 2's handwriting on the left, under page 2, and a
  right-to-left book puts it on the right, as its spread does. The images stay in reading order in the DOM, so a screen
  reader meets "The handwritten page 1 of 2" first.
- **The book opens by itself** only when the family watched it being drawn for the first time (the Draw step's last
  page fading in); redrawing one page of a finished book never opens the reader over the bench.

## A handmade book's cover in the public reader (NB-5)

A family link or a Library copy of a handmade book plays the child's real cover in the cover intro, with the artist's
name hidden: the snapshot's cover is the `pub/` copy of the masked cover (`publicCoverOf`, the by-line box filled with
the notebook's paper; `docs/features/handmade-books.md` § Privacy and sharing), and the link's preview image is drawn
from the same masked copy. The reader itself changes nothing: it shows the snapshot's cover as it is (lettering
`in_art`, no title over the child's own). The owner's reader in the studio shows the cover as it is, name and all.
Shared readers stay read-only with downloads on, and never show "Their page".

## Read to me (fn-readaloud)

Every immersive reader can read the comic aloud: the owner's full-screen reader in the studio, a shared link and the
public reader at `/c/<slug>` (all three are `ImmersiveReader`). It uses the browser's own speech synthesis with the
voices on this device only (`services/speech.ts`): nothing calls `/api`, nothing is sent anywhere and it costs nothing.
The classic inline reader (`reader/ComicReaderView.tsx`) and older Classic comics (`components/ComicReader.tsx`) do not
read aloud; the owner's inline Read view opens the full-screen reader for it (below).

- **When it shows.** The HUD's **Read to me** button (`data-testid="reader-hud-read-to-me"`) shows only when the device
  has a local voice for the reading language (`voiceFor`, the same language or nothing, never a cloud voice) and the
  edition has words. Without one there is no button, no bar and no setting. Shared and public readers only read: they
  never get Table read (below), and downloads stay as they were. When the author turned on **Readers hear the cast**
  (Reader look) and published with it, Read to me in shared and public readers plays the cast's published recording of
  the edition being read (fetched just ahead of each line; [table-read.md](table-read.md) § Readers hear the cast), and is
  offered even on a device with no voice for it; a line with no recording is read by the device.
- **What it says** (`immersive/narration.ts`, pure). The cover's title and tagline, then each page's panels in the
  order Guided View uses (`pageTranscript.panelOrder` over `guidedModel.readingOrder`: right to left for a
  right-to-left book), each panel's lines in their written order. Both pages of a spread are read, in reading order. Only the words are spoken, never the transcript's framing ("Panel 2.", "says:"). Captions and titles
  get the narrator (the device's default voice for the language); each speaker gets a steady voice, pitch and rate,
  seeded by the character's id (`hashString`), so Maya always sounds like Maya. Whispers are softer and slower,
  thoughts a little quieter, shouts quicker. An untranslated line keeps its own language and voice. Withheld and
  wordless pages add nothing. Voices come from the same pool Listen uses (`services/readAloud.localVoicesFor`: the
  exact locale, then the same language), with the device's novelty voices (Bubbles, Zarvox, Bad News, Whisper …) left
  out unless they are all it has; each pool is sorted by name, so a character's voice never depends on the order the
  device lists its voices in.
- **Following the voice** (`immersive/useNarration.ts`). After the last line on the pages in view the page turns by
  itself after a short breath; a wordless page holds for 2 s, then turns; after the last line the book turns to the
  End card and stops. A turn the person makes (swipe, key, scrubber) takes over: reading carries on from the first line
  of the page they turned to (while paused, that line only marks where Play picks up). In the scrolling column the
  column scrolls to each panel instead of turning, and its own scroll never cuts off the line being read (a hand
  scroll to the page being read neither). The only timer is that hold, a local UI timeout cleared on every change,
  pause, stop and unmount.
- **Guided follow.** While a line is read at the whole-page fit, the camera eases to its panel and the spotlight dims
  around it (`BookStage focus`, `guidedModel.cameraFor`, capped zoom). A turn eases the camera home first. With reduced
  motion (the OS setting or the reader's own) the camera never moves; only the spotlight marks the panel. A page laid
  out to the width is not followed. Paused on a line the voice or a step reached, the camera stays on it; paused after
  the person turned the page by hand, it stays home (`Narration.focused`) until Play.
- **The spoken balloon** gets an ink ring (`BalloonLayer`, `SpokenLineContext`): a 2 px ink line just outside its outline
  with a paper halo so it reads on dark art, turning with the balloon. No colour. Lettering painted into the art
  (`in_art`) has no balloon to ring.
- **The controls** (`immersive/NarrationBar.tsx`): one glass bar in the bottom thumb zone, in place of the scrubber
  while it reads or waits paused, with one large Play/Pause in the middle, the previous and next line on either side,
  the speed (0.75×, 1×, 1.25×) and Stop. The row runs the way the book reads (`dir`: a right-to-left manga has its
  previous line on the right, in an English edition too). Every control is a fixed 44 px circle (Play 56 px), so the
  Table read row is 290 px and fits a 320 px phone. It stays while the HUD fades. **Space** plays and pauses while
  the bar is open (instead of turning). Pause cancels the voice and keeps the line; Play says that line again (pause
  and resume are unreliable across browsers). Previous on the first line reads it again; Next on the last line goes on
  to the End card. A line stepped to while paused is said to a screen reader (a polite live region: who says it, then
  the words); while the voice reads, it says the line itself. Before the first Play, and after the last line, Read to
  me is **ready**: a small **Read to me** pill beside the page scrubber (`NarrationReady`, fading with the HUD), so a
  reader who never plays keeps the scrubber. Keyboard focus follows the swap: the pill hands it to the bar's Play, and
  Stop hands it to the pill or the HUD's Read to me, so focus is never dropped on the page. **Media Session** (best effort): while it reads, the page offers play,
  pause, previous and next line and the comic's title and author to the media keys, cleared when it stops. Most
  browsers hand media keys and the lock screen only to a page playing audio, which the device's speech is not, so
  these are a convenience, never the only way; nothing keeps the voice going on a locked screen (it pauses with the
  tab).
- **Settings** (`ReaderSettingsSheet`, shown only with a voice): Read to me speed and **Skip sound effects**, in English
  like the rest of the sheet (`lang="en"`). Both stay on this device (`readerPrefs`: `readRate` 0.75 or 1.25, `skipSfx`; absent is 1× and read them, so prefs stored
  before read back unchanged).
- **Stops by itself.** It pauses on its line when the tab goes to the background (`visibilitychange`) and when anything
  else starts speaking (Listen, the composer's mic, a speaker on choices: one owner per window); it stops when the
  reader closes.
- **Every name is English** in every edition (owner decision 24; `readerStrings` through `appT`: `readToMe`,
  `playReading`, `pauseReading`, `previousLine`, `nextLine`, `readingSpeed`, `stopReading`, `flagLine`, `lineFlagged`),
  like the settings sheet; the voice reads the edition.
- **The creator's choice** (`ReaderSettings.readAloud`, `readAloudOf`): storybooks open with the bar ready, everything
  else does not, unless the creator says otherwise: the **Read to me** switch in the Read view's Reader look sheet, or the
  Director (`set_reader_options readAloud`, free; null clears it, as the undo of a first choice does). Ready means the
  Read to me pill shows beside the scrubber; Play still waits for a tap, since nothing speaks by itself. Older comics
  with no choice follow their kind.
- **Opening it reading.** `open_reader {immersive: true, readAloud: true}` (a `ReaderRequest` with `readAloud`) opens the
  owner's full-screen reader past the cover intro and starts reading as soon as the device's voices are known; the tap
  that asked for it unlocks speech (`unlockSpeech`, one silent utterance, as iOS needs a gesture). Young and simple
  creators get it as the **Read to me** chip on a finished comic (`simple-creation.md` § 6), offered where the device
  has a voice for the comic's own language. When the owner has an edition on screen in the Read tab that this device
  cannot voice, the request opens the book in its own language instead (`ReaderTab`), so the tap reads aloud as the chip
  promised; an edition the device can voice stays the one read.

### Table read (the owner's studio Read view)

The owner's Read tab shows **Table read** (`data-action="table-read"`). With the cast Table read on (`caps.tableRead`,
TR-1) it opens the Table read sheet: a cast of AI voices performs the script, recorded only after Approve with its cost
shown, and Listen plays the recording in this reader with the Read to me machinery (the plan reader while a planned
page is still to draw). Where no voice key can record for this person, the sheet says why in one line and offers the
same free reading on this device instead. Young and simple creators see the button as "Hear your story". The whole
feature is in [table-read.md](table-read.md). With the cast switched off, the button opens the reader reading aloud in
this device's voice (free), shown only when the device has a voice for the edition. Plain "Read the plan" never has
Flag this line.

Either way the bar has **Flag this line** (and, where the browser hands the media keys to the page, headphone "next"
flags the line instead of skipping it). A flag keeps the
edition it was heard in when that is not the comic's own language. Flags live on this device, one key per comic
(`services/tableReadFlags.ts`, `comicstudio.tableRead.v1.<comicId>`, the newest 200 kept; with storage blocked they last the visit), and a
flag whose line left the comic drops out. Under the reader a strip says "N lines flagged in your Table read" with
**Do these N lines again · cost** (the cast's recorded lines flagged in the edition on screen, TR-1; a refusal keeps the
flags and says why on the strip), **Send to the Director** and **Clear**. Send puts one message in the composer (`composerBus.composeInStudio`, focused)
and never sends it: the owner reads it and taps Send. The message (`shared/comic/reviewNotes.tableReadMessage`) lists
each flagged line in reading order with its page, panel and who says it, quoted in the words the owner heard: a
translated edition's, named ("… read aloud in the Spanish edition", or per line when the flags mix editions). One
message carries at most 20 lines; only those flags are let go, and the rest stay flagged for the next one. Only the
studio's Read tab passes `tableRead` to `ImmersiveReader`; the shared and public readers never do.

Proof: `immersive/narration.test.ts` (order, right to left, Skip sound effects, voice seeding, no novelty voices,
whispers and shouts, Arabic lines), `immersive/useNarration.test.ts` (turns, takeover, pause, the hidden tab, the
scrolling column never cutting a line off, Previous on the first line and Next on the last, Guided View home after a
hand turn while paused, a device that refuses the words, Media Session and its title cleared, the Table read flag on
next), `immersive/ImmersiveReader.readAloud.test.tsx` (no voice no button, Space, the hidden tab, the creator's choice
as a pill beside the scrubber, the step said to a screen reader, a right-to-left bar, the speed kept, the read-only
gate: only the studio's Read view passes Table read), `services/speech.test.ts` (one voice list per page),
`services/readAloud.test.ts`, `services/tableReadFlags.test.ts`, `immersive/useNarration.clips.test.ts` (the cast's recordings), `shared/comic/reviewNotes.tableRead.test.ts` (20 at a
time, the edition's words), `board/ReaderTab.tableRead.test.tsx` (the rest stay flagged, a translated edition),
`immersive/readerPrefs.test.ts`, `i18n/readerStrings.test.ts`, `server/src/comic/sanitize/reader.test.ts`,
`server/src/comic/tools/reader.test.ts`.

## Storyboard: read the plan before it is drawn (dr-storyboard)

The owner reads the whole book in the real reader while pages are still only planned: free, owner-only, and no model
call. `components/comicstudio/confidence/` holds it; the reader takes it as one small prop (`ImmersiveReader`'s
`storyboard?: StoryboardMode`: `Page`, `end(ctx)`, `onPanel`, `overlay`), so a later release can add its own owner parts
to the same reader without a second mode.

**Where it is offered.** Whenever a page is planned and not drawn (`storyboardModel.storyboardOffered`: at least one
page with panels and no readable art yet, whether or not pages are drawing right now, so a half-drawn book reads
through while the rest draws), a ghost **Read the plan** button (`data-action="read-plan"`) sits on the plan card in the
conversation (`PlanCard`'s page list and the breakdown card), in the Pages tab's plan header, and in the Read tab's
actions; the Read tab's empty reader ("nothing drawn yet") offers it too, there with its words at every width (it is the
one action on that screen; the toolbar's copy folds to its icon on a phone). Each sends
`open_reader {storyboard: true}`; only the owner's Read tab answers it, by opening `StoryboardReader` (lazy, so the
storyboard's code loads only when it is asked for).

**What the reader shows.** Every page in page order (`storyboardItems`): a drawn page as its art, a planned page as its
plan (`StoryboardPage`): the page's pencil wireframe built from its blueprint (`shared/comic/pageGeometry.blueprintPage`
→ `PageWireframe` in the pencil tone, the reader's ink-on-paper tokens), each panel's beat as a small pencil caption,
and the scripted lines lettered by the real lettering engine in the comic's balloons, captions and sound effects. The
caption sits in the panel's bottom strip beside the panel's number and shot glyph ("2 · M"), both in screen pixels, so
a long beat wraps before it reaches the number. The header's counter line reads "Page 3 of 12 · **Storyboard: not drawn
yet**" on a view with a planned page and "… · **Storyboard**" on a drawn one (the page number first, so a phone's
truncated line keeps it); a screen reader hears "Page 3 of 12 (storyboard: not drawn yet)". Reading the plan never moves
the book's bookmark ("Continue from page N" stays where the finished book was left). A page drawn while the book is open turns into its art
in place. The reader keeps its layouts: swipe on a phone, a spread on a tablet in landscape and on a desktop, and
reduced motion is respected as everywhere else. No colour in the reader: the plan is pencil and ink on the paper. The
storyboard's own words are English, like the reader's settings sheet; the lettered lines follow the edition shown.

**Tap a panel.** A panel's caption is a button; it opens the panel sheet (a non-modal sheet in the reader, beside the
page on a wide screen and from the bottom on a phone): the beat, each line with who says it, and **Change this panel**,
which puts "Page 3, panel 2: " in the message box after any draft (`composerBus.composeInStudio`, focused, never sent)
and closes the reader so the box is in view. Changing the plan is free. Escape closes the sheet before the reader;
focus goes back to the caption. A page drawn or removed meanwhile closes its sheet (changing a drawn page is a paid
redraw, not a free plan edit), and the focus stays in the reader. The sheet's own words are English; the beat and the
lines carry the comic's language (`lang`, `dir="auto"`), so a screen reader reads them in the comic's voice.

**The last page.** `StoryboardEnd` takes the reader's End card place with what drawing the rest costs: **one**
estimate (`PlanCard.estimatePlanRender`, the server gate's own quote for a Render all, at the person's price book) and
the normal Approve, ink on the paper with no colour beside it: **Approve & render all** on a draft plan (or "Approve &
render N pages" when the plan check holds some back), **Draw N pages** on an approved one. The tap binds the quote it
showed (`quotedUsd`) and runs the plan card's own sequence (`useAction` with `useStudioSequenceGuard`); nothing is spent
before it. Governed people see a share of their usage ("about 4% of your usage"), never dollars (`useCostFormat`); an own
key reads dollars. When an approval to draw pages is already open in the studio (a `render_pages` approval: the Pages
tab's rule, `boardModel.openPageRenderGate`), the page says "Waiting for your OK in the studio" and shows no second
price; an open approval for something else (a translation, the cover, an edit) draws none of these pages and leaves the
estimate and the Approve in place. A live plan of work holds the Approve back the same way, since a plan step never
opens an approval (`shared/comic/workPlan.ts` `isPlanLive`): offered (the Plan of work card, or the Book card's
**Make it!**) or paused (its Resume), the page says "Waiting for your OK in the studio" with no price, because that card
is the one Approve and the one price; running, it says "Your plan is under way in the studio" (or "Drawing N pages"),
with no price and nothing to tap, and each page appears in the book as it finishes. A tap that starts nothing says why on this page, since the studio's card and error
banner sit behind the reader: the credit card's own words (`CreditCard.creditWords`: a share of the usage for governed
people, "Ask a grown-up for more" for a young creator), a refusal notice, or the studio's error
(`StoryboardReader.storyboardRefusal`), in ink, with the focus moved to it and **Back to the studio** below. Pages
drawing now, pages held back for too many words (fixed in the studio, free), and a fully drawn book (**Read it**, the
normal reader) each have their own words.

**Left out on purpose.** No download (there is nothing finished to save), no Table read, no cover intro; the reader
opens on the drawn cover or page 1. **Read to me** stays: in Storyboard mode it reads the planned pages' scripted lines
too, in reading order, through the same narration engine (`immersive/narration.ts` over `storyboardItems`).

**Owner only.** The planned-page renderer is injected through `StoryboardContext` (`confidence/storyboardContext.ts`),
which only the reader's Storyboard mode provides, and `readerItems` (every other reader's list) never holds a planned
page, so the shared, public, history and inline readers can neither show nor load it. `storyboardOwnerOnly.test.ts`
pins this statically (who may import the host and the page renderer, pass the `storyboard` prop, provide the context,
ask for `storyboard: true` and offer "Read the plan"; the shared and public readers hold none of it), and
`storyboardOwnerOnly.runtime.test.tsx` renders the reader without the prop and a storyboard slot without the context.

**Gallery and QA.** Settings → Gallery → Comic Studio shows "Read the plan" (`StoryboardGallery`): a planned page in
pencil, a panel's sheet (open from the start without taking the focus, so opening the Gallery leaves the focus on its
tabs; a tapped caption opens its own sheet with the focus), and the last page on an own key and on the allowance, at the
built-in prices with nothing sent. The QA scene `?surface=app&scene=storyboard` (`qa/app/scenes/storyboard.tsx`) opens the reader on a
twelve-page comic with two pages drawn (`&who=key` for an own key, `&open=0` for the page behind it); Approve is recorded
in `window.__qaOps` and never sent. The layout smoke runs it at 360, 768 and 1440 in light and dark.

Proof: `confidence/storyboardModel.test.ts` (offered, items, counts, the header note, panel refs and the prompt, beats,
a right-to-left book), `shared/comic/pageGeometry.blueprint.test.ts` (the blueprint page), `confidence/StoryboardReader.test.tsx` (the
header note after the counter, art and the pencil plan in one book, a caption beside its panel number, the sheet
and Change this panel, Escape order, the sheet closing when its page is drawn, the story's language on the sheet, the
end states and Approve with its bound quote, governed with no dollars, an open page approval (and an unrelated one that
does not wait), a refused Approve saying why on the page (young and governed words), a page drawn while reading, the
bookmark left alone, Read to me reading the planned lines in order, free to read), `immersive/ReaderHud.test.tsx` (the
counter before the note),
`confidence/storyboardEntryPoints.test.tsx` (the plan card, the Pages tab, the Read tab's actions, empty reader and a
plan card's request; none on a fully drawn book), `confidence/storyboardOwnerOnly.test.ts` and `.runtime.test.tsx`,
`confidence/StoryboardGallery.test.tsx`, `qa/app/scenes/storyboard.test.tsx`.

## The finish line: Meet the cast and the premiere (fn-premiere)

The moment a book is finished, and the pages that make it feel like one. The pure rules live in one home,
`shared/comic/finish.ts` (title ideas, who is on the cast page and which part of their sheet, when the premiere plays),
so the studio, the exports, the server and the public snapshot agree. The "While it draws" card, which offers these
finishing touches when the person asks for title ideas, is in `docs/features/settled-cards.md` § While it draws.

### The whole book in the readers

A comic made with all its parts (`readerShowsParts`, comic-studio-v4.md § A book with all its parts) reads as one book:
cover, title page, Previously…, Meet the cast, the pages, the Extras, back cover, then the End card.

- `readerItems` adds the title page (`TITLE_PLATE_ITEM`) and the back cover (`BACK_COVER_PLATE_ITEM`) once a page can be
  read. They are plates like Meet the cast: free, drawn by software, never numbered and never counted in "Page 3 of 12".
  The End plate is not an item: the End card is that page, in both readers and in a shared copy.
- An older comic with those switches on had them in its files alone, and keeps it so. A published one never grows pages.
- `pageNAt` gives a view without a numbered page the page before it (the back cover: the last page), so links, the
  reading place, "finished" and reports hold. On a narrow phone the inline reader's counter says the plate's name.
- The End card says what the printed last page says (`closingWords`, `creditLinesOf`): the person's own lines alone, or
  who made it, the cast and the month. With no name given it keeps "Created by {name}" from the published copy. The Read
  tab's **End card line** is where an older comic writes it; once a comic has credits of its own, that field gives way
  to a note saying where they are, and the Director's `set_reader_options` writes the book's credits.
- The plan view (Storyboard) shows the title page and the back cover before anything is drawn.

### Meet the cast

A free page made by software (`BookSettings.castPage?: true`; absent is off, so older comics are unchanged), switched on
from the "While it draws" card or the Pages tab ("Meet the cast page", with a Preview), and only while at least one cast
member has a sheet to show.

- **Who.** `castPlateMembers(doc)`: up to six, leads first, then support, then extras (cast order within a tier), each
  with a drawn sheet of known size that the owner may be shown (`canServeToOwner`: never a veiled image).
- **Which part.** `castCropBox(asset)`: a landscape model sheet shows its front view (the left third), a squarish sheet
  (a handmade drawing) its top 60%, a portrait sheet all of it, trimmed to the 3:4 frame and kept to the top so heads
  stay in. A sheet already 3:4 (a published crop) is used whole.
- **The words.** The heading, each name, and a role word under it from the cast tier and kind only (`castPlateRole`:
  Lead, Support, Companion, Extra, Prop). Nothing the creator typed as private planning notes reaches the page.
- **Where.** `shared/comic/book.ts` puts the `cast` slot after the title page and before page 1 (`plate: true`, free,
  never billed). `timeline/plates.ts` lays it out (a grid of portrait frames: 1, 2, 3, 2×2, 3×2) and every surface
  draws that one layout: `PlateView` (SVG: the timeline, the plate editor, both readers), `plateDraw` (canvas: PDF, ZIP)
  and the print view. The motion comic goes from the title card straight to page 1.
- **In the readers.** `readerModel` adds a `plate` item (`CAST_PLATE_ITEM`, labelled "Meet the cast", never numbered)
  after the cover; `ReaderSlot` letterboxes it on the paper and draws it with `PlateView`, its figures through the
  host's own url resolver (a public reader's resolves only published crops). The scroll and webtoon layouts
  (`ComicReaderView`'s `ScrollPage`) draw it as itself too, at the page's shape, never as a cover tile. It is never
  withheld (software drew it).
  The transcript reads its heading and each name with its role word; Read to me reads one caption, "Meet the cast: Pip,
  Juno, Moth." Storyboard mode keeps it (it is real, drawn by software).
- **Published.** A public snapshot shows the page only from crops cut at publish time
  (`publication/snapshot.ts planCastCrops`): only when the page is on, only for a sheet the studio DREW (a generated
  image in the comic's own lane, never an uploaded or adopted photo, never a handmade book's own drawing) that passes the
  rating the PG-13 gate verified. `publication.ts cutCastCrops` cuts each into `pub/<key>/cast-<sha12>.webp` beside the
  copied pages; a crop that fails drops that member, never the publish. A republish reuses a crop the live snapshot
  already holds (same sheet, same name) at its published size, so only a new or redrawn sheet is downloaded and cut.
  Everyone else keeps no sheet in the snapshot, so a sheet that is not published this way never becomes public. While
  the page is in the book, the content fingerprint covers who is on it, the sheet each crop comes from and the role
  word, so a redrawn or newly drawn sheet reads as a change since publishing; a comic without the page keeps the
  fingerprint it was published with. A shared (unlisted) link reads the owner's comic
  read-only as before, so it shows the page from the owner's sheets.

### The premiere: "Your comic is ready"

The first time every planned page of a studio comic is drawn, the board shows "Your comic is ready" once.

- **When** (`premiereDue`): every planned page is drawn (`bookComplete`, progressState's own "drawn": a withheld or
  failed page is not), the comic has not premiered on any device (`BookSettings.premieredAt` unset), it is not a
  handmade book (its bench has its own finale), nothing of the finish is still on the way (`finishInProgress`: a plan
  of work offered, running or paused, or the cover or a page queued or drawing; a plan's cover step after the last
  page holds it, so the still is the drawn cover and The End never offers a cover the plan is drawing; a failed cover
  does not hold it), and the book became complete after the premiere shipped (`completedAt` ≥ `PREMIERE_SINCE`,
  2026-12-05). `completedAt` is the latest of each page's FIRST drawing (its earliest version: the current one, its
  history, or one moved to the archive), so a comic finished last year does not premiere when someone redraws a page
  today; a page drawn for the first time after the cutoff does finish the book now.
- **Once per comic, on any device.** `premiere/PremiereHost.tsx` (mounted once by `BoardPane`) shows the layer and
  writes ONE `book` patch `{premieredAt}` off the undo stack the moment it shows, not when Read it is tapped. The
  server keeps the first value and never clears it (`sanitize/timeline.ts`), and the publication fingerprint ignores
  it. The host waits while a spend approval is open or a page editor is open, so it never covers a decision, and it
  makes no request of its own beyond that one patch (no timer).
- **The layer** (`premiere/PremiereLayer.tsx`, lazy: its code loads when a comic premieres or is replayed, never with
  the board): full-bleed on the canvas (`Z.reader`, portalled to `document.body` so a phone shows it even when the board
  pane is hidden; safe centring, `my-auto` in a scrolling layer, so a short screen scrolls to every part of it, and
  under 480 px tall, a phone on its side, the still sits beside the words: `compact-h`), the still (the drawn cover, else the first drawn page; only art the owner may be shown), "Your comic
  is ready", the title, one ink **Read it** (the ds default Button: no spark, no colour, no price) and a quiet
  **Not now**. A dialog: focus starts on Read it and stays inside; Escape and the system Back close it; focus goes back
  where it was.
- **Motion.** The ds recipes only: the layer fades in (`FADE_IN`) and its content rises (`RISE_IN`). Under reduced
  motion nothing moves or fades: the layer is a still frame that is simply there (the layout smoke allows no
  animation or transition under reduced motion, an opacity fade included).
- **Read it** sends `open_reader {immersive, intro, premiere}`. Only the owner's Read tab answers it: the immersive
  reader plays the cover intro once more (even in a session that already saw it) in the comic's own page turn, and
  ends on the owner's next steps. A reader already open (the comic finished while the owner was reading) starts over
  on the cover: the request remounts it (`readerRun`), as Replay does.

### The owner's next steps at The End

`EndCard`'s `ownerSteps` (passed only by the owner's Read tab through `ImmersiveReader`'s `premiere` prop; a shared,
public or embedded reader never shows them) replace the filled and outlined row, Up next and the ghost row's Read again
and Share. Another language and Download stay. `immersive/PremiereNextSteps.tsx` draws them in the End card's own
recipes (ink on the paper; nothing coloured beside the price); `premiere/OwnerPremiereSteps.tsx` wires them:

- **Grown-ups:** "What next?" · **Share a private link** (leaves the reader for the normal Share sheet: a read-only
  link, readers may download) · **Publish to the Library** (the same sheet opened on its Library choice: `ShareSheet`'s
  `start="library"` takes the step a tap on "Library + link" takes once the sheet knows where the comic stands, so a
  comic never published lands on the Library publish with its PG-13 check, a live link gets the usual "List it in the
  Library?" ask, one already listed shows as it is, and a young creator still meets the grown-up check first) ·
  **Read again** · **Make a cover · {price}** only while
  the cover has no art and is not drawing: the price in this person's terms (`useCostFormat`: a share of the usage on
  DreamStream's allowance, never dollars), sent as the board's own cover draw (`render_cover` with `quotedUsd`), so the
  server's approval rules and balance check apply exactly as on the Pages tab. The reader closes first, so the draw's
  progress or its approval is in view. "Start issue 2" is not offered.
- **Young creators and the simple voice** (`kidsFinishFor`: an under-13 account, a young age said in this comic, or a
  young or simple voice): **Read it again** · **Read to me** (only when this device has a voice; it starts the book over,
  read aloud) · **Make another**, in the done chips' one order (`shared/comic/chipPolicy.ts` `doneSteps`): a young
  person hears it first, so **Read to me** leads, filled; the simple voice reads first, so **Read it again** leads. With
  no voice on the device, Read it again leads. No Library and no price: their steps never read the price sheet.

**Replay** lives in the Read tab: once a comic has premiered, **Replay premiere** (`data-action="replay-premiere"`, its
label folds to the icon below `lg`) shows the layer again; Read it opens the same premiere read. A replay writes
nothing.

Tests: `shared/comic/finish.test.ts` (members, crop box, role words, `bookComplete`, `premiereDue` with old, handmade
and premiered comics, an old comic redrawn today, a live plan or a cover still drawing), `timeline/plates.test.tsx`,
`shared/comic/book.test.ts`, `reader/readerModel.test.ts`, `reader/ComicReaderView.test.tsx` (the scroll layout draws
the cast page), `sanitize/timeline.test.ts` (Undo of switching the page on),
`publication/publication.test.ts` (crops only for public-safe studio-drawn sheets, a failed crop drops the member, a
republish reuses its crops, a redrawn sheet is a change since publishing),
`premiere/premiere.test.tsx` (one write with `{undo:false}`, never again on a rerender or the doc's echo, never for a
premiered, unfinished or handmade comic, waits for an approval, the page editor or a plan's cover, a short screen
reaches all of it, Read it, Escape, the focus trap, no
money and no spark on the layer, reduced motion, the still's fallback and a blocked image, both kinds of steps),
`immersive/EndCard.test.tsx` and `immersive/ImmersiveReader.test.tsx` (the owner's steps; the intro plays once more),
`board/ReaderTab.premiere.test.tsx` (the cover price and its draw, Share leaves the reader, the kids' steps, none on an
ordinary read, Replay writes nothing, an open reader starts over on the cover), `premiere/PremiereGallery.test.tsx` (Settings → Gallery → Comic Studio, "The
finish line") and `qa/app/scenes/premiere.test.tsx` (`?surface=app&scene=premiere`, with `&who=key`, `&who=young`,
`&cover=drawn`, `&played=1`).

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

Report this comic (`components/comicstudio/safety/ReportDialog.tsx`, for readers who are not the owner) asks for one
reason as chips: the chosen reason is the ink chip with a check (`REASON_CHIP_ON`, the kit's `FILTER_CHIP_ON`), the
others stay outlined, and every chip is 44 px tall and may wrap. An unchosen chip's sides hold the room the check
takes, so choosing a reason never changes its width and the row never re-wraps under the finger. "About page N" is the
ds Checkbox, ticked by default.
The note, the quick check and the private thank-you are unchanged.

Deferred (carried to later packages):

- Webtoon stand-ins for the next 2 items, then scroll stand-in preloads: RD-B (S3).
- A second reader.turns e2e on pages with no variants (the QA flag is ready): RD-B (S3).
- Keeping the drawn count, the `scaleX` bar and `readerTokens` when the inline reader is reworked, and a per-owner
  `pageImageCache.retain(owner, paths)`: PE-READER-MOTION / DS-6 (S4).

## Page designs: paper, margins and words under the art (LAY-4)

A comic can wear a page design (Studio, Picture book, Editorial strips, Story text under, Manga margin, Poster
panorama; Classic is the page as drawn). Every reading view draws it the same way: the studio reader, the immersive
reader and Book stage, the board's pages and the public reader (`ComicPageView` with `board/PagePlate.tsx`).

- **On screen.** The page box takes the plate's shape: paper, margins, a running head and a page number around the
  page (a page not drawn yet has no number over its plan sketch, where it would cover the words), and for the word designs a band under the art where captions (and, with name-tagged lines, dialogue with each
  speaker named) are set as text instead of balloons. The page itself sits in the plate's live rect exactly as it
  would without a design. Paper and furniture are hidden from assistive tech; the band's words are the page's own words
  and are read unless the host gives its own transcript. Every reader (the immersive reader, Book stage and the inline
  studio reader) gives the page a box of the plate's shape (`itemAspect`), so the plate is never squeezed into a box
  of the drawing's shape. Guided View and Read to me frame the panel together with the band rows that set its words
  (`plateFocusBox`), so the line being read is on screen and out of the spotlight's shade. The owner's Storyboard mode
  shows a planned page on its plate too, with the real lines in the band. Page turns, the paper texture and reader
  tokens are unchanged.
- **Public copies** carry the design allow-listed to ids and known words; a comic without one publishes and
  fingerprints exactly as before.
- **Downloads.** Print and PDF (`export/printView.ts`) and PNG and ZIP (`export/rasterize.ts`) draw the same plate
  nodes around each page, so a download looks like the reader. A printed sheet is painted with the design's paper,
  and a page whose picture turns out another shape than recorded is plated again around it before printing (never
  stretched). A comic without a design prints and exports byte for byte as before. Motion comic and GIF exports draw
  the page without the plate.
- **Where the page is drawn plain.** The page editor and Comic History's compare view draw the page as drawn (`plain`),
  so editing and change outlines stay in page coordinates.

The whole feature: [`page-compositions.md` § 16](page-compositions.md#16-page-designs-lay-4).

## Series (PUB-2)

- **The series page.** A link to a series (`/c/<slug>` whose snapshot carries `series`) opens
  `reader/sets/SeriesPage.tsx` in place of a comic. It shows issue 1's cover, "Series · N issues · Rated X", "Start with
  Issue 1" or "Continue Issue N · page P", a Follow button kept on this device (`ds.series.follow.v1`, at most 24), and
  the issues as rows on a phone or a grid wider. The public pages' header frames it (DreamStream home, or Close in the
  app; the Library; Report, through `ReportDialog` by the series' slug) with a "Made with Comic Studio" footer; an embed
  shows neither.
- **Where this device left off.** "Continue" reads this device's series places (`ds.series.places.v1` in localStorage,
  slugs and page numbers only, the newest 48), with this tab's Library history. An issue's reader writes its place on
  every page turn whenever its snapshot links to a series, whatever the link's visibility (family links too), for a
  reader who is not signed in; a signed-in reader's places follow their Library history and its consent.
- **An issue.** The immersive top bar reads "Moon Pirates · Issue 2 of 4" ("2/4" under 360 px) from the snapshot's
  `issueOf`. The title page prints "Issue 2 of Moon Pirates". A **Previously…** page (`book.previously`, on with words)
  is a plate item after the cover, never numbered.
- **Next issue.** When the reader turns onto an issue's last two pages, `useNextIssue` loads the series page once (an
  event, never a timer) and fills the End card's "Next: Issue 3" slot. Embeds never show it. A read cut short (the
  reader turned back while it loaded, a failed request) is not counted: the next approach to the end reads it again.

See [`series-and-collections.md`](series-and-collections.md).

## Reading a collection (PUB-3)
`/c/<collection>` opens the collection page (cover, contents, editor's note, Start reading). A story opened from it
(`/c/<story>?in=<collection>`) drops `in` from the address bar, reads the collection once on opening, and — only when the
collection lists the story — shows "Story 2 of 4 · Contents" with a segmented strip in the HUD (`StoryStrip`,
ReaderHud.tsx) and "Next story: <title>" as the End card's one filled button (`EndCardActions.nextStory`, ahead of a
next issue). English chrome. See series-and-collections.md.

## The Extras section and the creator's notes (PUB-4)

- **Extras plates.** When the author published Extras, the readers add them after The End and before the back cover as
  plate items (`readerModel`: `extras_covers` "Alternate covers", `extras_sketches` "Sketches", `extras_note` "Behind the
  pages", four notes a plate), never numbered and never counted in "Page 3 of 12". They are drawn by the shared plate
  layouts (`timeline/plates.ts`) from the snapshot's `doc.extras` (`pub/` copies only), in English chrome, so the reader,
  the PDF/ZIP export and the print files match. The transcript reads each plate's own description (its alt text:
  "Alternate covers: 3 earlier covers", "Sketches: Pip, Look board", "Behind the pages: page 3, …"); Read to me reads
  Meet the cast only and passes over the "Previously…" and Extras plates (before, it read the cast's names over any
  plate). The motion comic skips them.
- **The creator's note under the page.** When the published comic carries notes and the reader switches on "Show the
  creator’s notes" in reader settings (off by default, remembered per device in `readerPrefs.creatorNotes`; the switch
  appears only when a note exists), the note of each page on screen (both pages of a spread) shows as a quiet card in a
  strip of its own at the bottom of the reading room (`immersive/CreatorNote.tsx`, 96 px). The stage is given that much
  less height, so the note never covers the art. The strip is kept for the whole read while the notes are on and the
  book has any (`noteStripHeight`), empty under a page without a note, so turning between pages never resizes the
  stage, never re-decides spread or single, and never re-requests the images. "Page 3" is English chrome; the note is the creator's words
  (`dir="auto"`). Notes never reach the reader while the author keeps them private: the snapshot carries `readerNote`
  only while the Extras' notes are on.
- **Print downloads.** While the author leaves downloads on, the public reader's download menu adds "Print at home" and
  "Print-ready PDF" (owner decision 18), made on the reader's device from the published snapshot
  (`features/publishing-releases.md` § Print & keep). A collection page adds "Print the magazine".
