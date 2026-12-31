# The first-comic coach

fn-coach (studio-reach, release 8). A first-time creator gets a quiet guide through their first comic: one slim line of
help while the board has the screen to itself, two one-time tips in the page editor, and the Studio guide inside the
comic. Everyone else sees nothing new except the guide, which now opens inside the comic too.

## Who gets it

`caps.firstComic` (shared/comic/capabilities.ts), set by `server/src/comic/access.ts` `studioCapsFor` when the comic
asking is the person's only one: they have no comic but it (`projectId`: the route's own `:id`, or the comic New comic is
creating; with no comic, on `/caps` before New comic, it means they have none yet). One read of their own `projects` ids
(`limit(2)`, so the read never grows with a library), cached 60 s per person because every turn reads the caps. The
ids are cached, not a yes/no, and the comic asking is left out of them, so a second comic never reads as a first however
its new row and the read race; the create route also forgets the cached ids before and after it makes a comic
(`forgetFirstComic`), so the studio's load right after counts the new one. Once someone has two comics, neither shows the
coach. Classic and studio comics both count (every comic has its `projects` row). It rides the caps every studio read
already returns (the comic's load, New comic's create, `/caps` and every turn), so there is no request of its own. A
failed or unavailable read never sets it. The kill switch is `COMIC_COACH` (off | admins | all, unset = all;
docs/infrastructure/ENV_MATRIX.md): off skips the read entirely.

## One line, and only beside the board

Under the stage strip from 768 px; right under the header on a phone's board (where the strip sits at its top). It is
one row at every size: a tip while one is due, else one sentence from the stage facts (`shared/comic/stage.ts`; it never
draws a strip of its own), then its one button at the end of the row: **Got it** on a tip, **Skip** on a sentence. Ink
only, hidden while the on-screen keyboard is up (`html.kb-open`), 44 px targets on touch. Its words wrap, so nothing is
cut at 320 px or with larger text. There is no card, no arrow, no close mark and nothing that floats over the page.

**Nothing while the chat is on the screen** (`chatShown`), on a phone or beside the board: the conversation already says
what happened and what comes next. The line shows when the board is alone: a phone's board, a tablet's, or a desktop with
the chat hidden.

| where the comic stands | the sentence |
|---|---|
| Story | Tell the Director your idea. A sentence or two is plenty. |
| Look | Pick a look for your pictures. Nothing is drawn yet. |
| Pages, nothing planned yet | The Director plans your pages next. Nothing is drawn yet. |
| Pages, planned | Read your plan. Nothing is drawn yet. |
| Pages behind again on a drawn book (a new, unplanned page) | Tap a panel to fix just that part. |
| Draw, nothing drawn yet and nothing failed | Approve once and your pages draw. |
| Pages drawing, a redraw too | Your pages are drawing. Keep talking while they do. |
| Draw with a page drawn, nothing drawing | Tap a panel to fix just that part. |
| Publish (all drawn, none changed, the cover made or not wanted, not live) | Read it through, then share it when you’re ready. |

**Nothing while something waits for the person in the chat** (`coachWaits`): an open question, a live Picked card, the Book
card, an open approval, a plan of work to approve or resume, a stopped draft, looks to pick, a top-up. The card there says
what to do, and on a phone the next step under the comic's name points at it; a third voice saying the same is one too
many. The line comes back when nothing waits.

**Nothing where the strip's next step is one the line has no sentence for**: a changed page to redraw, the cover to
make, a failed redraw, a failed or withheld page while no page is drawn, why publishing is paused, or the Director planning.
"Read it through, then share it" beside "Next: see why it is paused" would be a second answer to the same question.

Nothing once the comic is published, and nothing on a handmade book (the Book bench walks its own steps). A young
creator (an under-13 account, or a young age said in the comic: `youngPersonIn`, the stage strip's own `young`) reads the
same sentences through KID-1's `plainCopy` ("Tap a picture to fix just that part."), whatever voice they picked, as the
strip above it does. The Director's
own lines are KID-1's `studioLine` on the server; these are the studio's client strings, worded the way KID-1 words
every other one. **Skip** turns the line and the tips off for the account; the Studio guide turns them back on.

## One-time tips

Each comes once per account, one at a time, when its moment comes. Two have their place in the line, two in the page
editor:

| tip | its moment | the words | where |
|---|---|---|---|
| Reading | a page is drawn and nothing is drawing | Read shows your comic the way readers will see it. | the line |
| Sharing | the line would say "Read it through, then share it" | Share puts it out when you’re ready. Readers can read it, never change it. | the line, after Reading |
| Balloons | the page editor is open on a lettered page | Tap a balloon to change its words, or drag it to move it. | the page editor |
| One panel at a time | the page editor is open on a drawn page | Fixing a panel draws only that panel again, not the page. | the page editor, after Balloons |

- **Got it** or **Esc** closes a tip in the line, unless a sheet, dialog or menu has the keyboard or the Esc only cancels an
  input method's composition (`isComposing`, keyCode 229: Japanese, Chinese, Korean). Closed is seen, on every device.
- **Doing the thing is the tip done.** Opening the reader with a page drawn, or pressing Share (`SHARE_CONTROL` in
  `guide/useCoach.ts`), marks that tip seen, whether or not it was on the screen. So nobody is told about a control they
  have already used.
- The tip ids did not change with their places: a tip someone closed before is still seen, and never comes back.
- The page editor is a full-screen dialog over the studio, so its tips show in its own one-time hint slot
  (`guide/editorTip.ts`, the shell's `EditorCoachTipContext`): inside the canvas, or at the top of the side sheet on a
  landscape phone, at the editor's layer, said as it comes (a status). They come with the chat on the screen too, because
  the editor covers it. On touch the editor's own hint ("Tap a balloon to select, drag to move, pinch to zoom, long-press
  for more.") already says how balloons move, so that one shows and its **Got it** settles both. The line never shows or
  says an editor's tip.
- A tip never takes focus and never blocks input: a polite status, so a screen reader hears it when it comes. If focus was
  on its button when it closes, focus stays in the line. Skip takes the line (and itself) away: focus goes on to the
  studio's main region (made focusable for that moment only), never the top of the page.
- Never while something waits for the person in the chat (the line's own rule above: chipPolicy's `isBlockingCard`, plus a
  live Picked card and the waiting next steps), never while a page is changed, never with the reader open, and never in a
  young or simple voice or for a young creator in any voice: a young or simple first comic starts from KID-4's Simple
  start, where the sentence is enough.

Seen tips and Skip live in the account's Comic Studio preferences (`services/comicVoicePrefs.ts`, `coach: { seen,
off, resetAt }`): this browser's copy in `try/catch`, synced to the account settings row by `services/cloudSync.ts`. At
sign-in the two copies merge with the seen tips joined (a tip seen on any device stays seen); Skip follows the account's
copy like every other field. The guide's **Show the coach again** and **Show the tips again** stamp the reset
(`resetAt`, epoch ms): a copy with an older stamp (or none) brings neither its seen tips nor its Skip into the merge, so
another device signing in never undoes a reset.

## The Director on a first comic

KID-1's VOICE block (`server/src/comic/voice.ts` `voiceRules`, `firstComic`) carries the three first-comic lines:
"First comic: suggest 4 pages, free looks (suggest_presets); explain each step in a sentence." The 4 is KID-3's shortest
book (`BOOK_LENGTHS[0]`), never a second list. Each offer is named only when it fits (`firstComicVoice`): the 4 pages
only while no page is planned (a plan has its length), the free looks only while `suggest_presets` is offered that turn
(the library group's own rule: the look is still open and the person's drawings do not lead it, so no preset is named
over their own drawings, STY-1). Explaining each step always stays. A handmade book gets no first-comic lines (its
length is the child's own pages, and its bench walks its own steps). To keep VOICE at 450 characters or fewer for every voice, surface and
intent, a first comic's VOICE keeps one sample reply instead of three; the director prompt still grows by 15 % or less
(voice.test.ts). `suggest_presets` ranks with KID-3's one ranker and its `withSampleArt` filter for a first comic, as
it does for the young and simple voices, so the free looks it offers come with their sample art.

## The Studio guide inside the comic

The side panel's **Studio guide**, inside a comic, opens a sheet over the comic (half height on a phone, a side sheet
from 768 px) instead of leaving for the landing page's tour (which every other place still links to):

- How your comic gets made: the five stages, one sentence each, the one the comic is on marked "You are here", each a
  way there that only navigates (the strip's own `goToStage`).
- Tips: the four tips in this person's words.
- On a first comic: **Show the coach again** after Skip, or **Show the tips again** once some were seen.

## Files

- `components/comicstudio/guide/guideModel.ts`: steps, sentences, tips, the blocking rule, `coachView`.
- `components/comicstudio/guide/useCoach.ts`, `CoachLine.tsx`, `StudioGuideSheet.tsx`, `editorTip.ts` (the page
  editor's tip, read by `board/PageEditor.tsx`); mounted by `ComicStudio.tsx`; `GuideGallery.tsx` (Settings → Gallery →
  Comic Studio).
- `services/comicVoicePrefs.ts` (`coach`, `setComicCoachPrefs`, `mergeComicVoicePrefs`), `services/cloudSync.ts`.
- `shared/comic/capabilities.ts`, `server/src/comic/access.ts`, `server/src/comic/voice.ts`,
  `server/src/comic/tools/library.ts`.
- QA scene `first-comic-coach` (`qa/app/scenes/first-comic-coach.tsx`): every step's line, the tips in the
  line on a phone and at 320 px (`?tip=first_publish` picks Share; the balloon and panel tips are the editor's), and the
  guide.

## Tests

`guideModel.test.ts` (stage to sentence, a new page on a drawn book, tips in order, quiet beside the chat, while something
waits, while a page is changed and while the cover is left, seen and Skip, a young creator in any voice, the editor's
tips), `CoachLine.test.tsx` (one row, the sentence with Skip, a tip with Got it, Esc, an IME's Esc, where focus goes,
reduced motion), `StudioGuideSheet.test.tsx`, `GuideGallery.test.tsx`, `ComicStudio.coach.test.tsx` (silent with the
chat, the line with the board alone, reading and sharing settle their tips, a tip seen before never returns, Skip's focus,
the balloon and panel tips sent to the editor and marked seen), `PageEditor.presentation.test.tsx` (the balloon tip in the
editor's hint slot, inside its dialog, on desktop and touch), `ComicSidePanel.test.tsx` (the guide opens inside a comic),
`cloudSync.comicVoice.test.ts` (seen tips join; a reset on one device wins on another), `access.test.ts` (no comic but this one, the cache and its
forgetting, a failed read, the kill switch), `comic.firstComic.test.ts` (the route: a first comic's create and load
carry it, a second comic made right after carries it on neither), `voice.test.ts` (VOICE ≤ 450 with the first comic's
lines; prompt growth ≤ 15 %; each offer only when it fits), `library.test.ts` (sample art for a first comic),
`studioApi.caps.test.ts`.

## Left out, on purpose

- No tip inside the full-screen reader: the Read tip points at the way in instead.
- No new table, column or endpoint: the count rides the caps; the seen tips ride the account snapshot.
