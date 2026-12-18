# The first-comic coach

fn-coach (studio-reach, release 8). A first-time creator gets a quiet guide through their first comic: one plain
sentence for where the comic stands, a few one-time tips at the moments they matter, and the Studio guide inside the
comic. Everyone else sees nothing new except the guide, which now opens inside the comic too.

## Who gets it

`caps.firstComic` (shared/comic/capabilities.ts), set by `server/src/comic/access.ts` `studioCapsFor` when the person
has at most one comic: one read of their own `projects` ids (`limit(2)`, so the read never grows with a library),
cached 60 s per person because every turn reads the caps. Classic and studio comics both count (every comic has its
`projects` row). It rides the caps every studio read already returns (the comic's load, New comic's create, `/caps`
and every turn), so there is no request of its own. A failed or unavailable read never sets it. The kill switch is
`COMIC_COACH` (off | admins | all, unset = all; docs/infrastructure/ENV_MATRIX.md): off skips the read entirely.

## The trail line

Under the stage strip from 768 px; right under the header on a phone (where the strip sits at the top of the board).
One sentence from SH-A's stage facts (`shared/comic/stage.ts`; it never draws a strip of its own), then **Skip**.
Ink only, hidden while the on-screen keyboard is up (`html.kb-open`), 44 px targets on touch.

| where the comic stands | the sentence |
|---|---|
| Story | Tell the Director your idea. A sentence or two is plenty. |
| Style | Pick a look for your pictures. Nothing is drawn yet. |
| Plan, nothing planned yet | The Director plans your pages next. Nothing is drawn yet. |
| Plan, pages planned | Read your plan. Nothing is drawn yet. |
| an approval waits (an open gate, a plan of work or the Book card), or Draw with nothing drawn | Approve once and your pages draw. |
| Draw, pages drawing, none drawn yet | Your pages are drawing. Keep talking while they do. |
| Draw with a page drawn | Tap a panel to fix just that part. |
| Publish (all drawn, not live) | Read it through, then share it when you’re ready. |

Nothing once the comic is published, and nothing on a handmade book (the Book bench walks its own steps). A young
creator reads the same sentences through KID-1's `plainCopy` ("Tap a picture to fix just that part."). The Director's
own lines are KID-1's `studioLine` on the server; these are the studio's client strings, worded the way KID-1 words
every other one. **Skip** turns the line and the tips off for the account; the Studio guide turns them back on.

## One-time tips

Each comes once per account, one at a time, in this order, when its moment comes:

| tip | its moment | the words | where it sits from 768 px |
|---|---|---|---|
| Your first page | a page is drawn | Tap a panel to fix just that part. The rest of the page stays. | in the coach's row |
| Balloons | the page editor is open on a lettered page | Tap a balloon to change its words, or drag it to move it. | in the coach's row |
| Reading | a page is drawn and nothing is drawing | Read shows your comic the way readers will see it. | below the header's Read |
| Sharing | every page drawn, not live yet | Share puts it out when you’re ready. Readers can read it, never change it. | below the header's Share |

- A tip is an Atlas popover (`OVERLAY`, `FOCUS_RING`, `Z.popover`) with **Got it** and a close mark; **Esc** closes it
  too, unless a sheet, dialog or menu has the keyboard. Closed is seen, on every device.
- On a phone every tip docks in the coach's own row, in flow, so it covers nothing: never the composer and never the
  board's Draw or Redraw. From 768 px a tip with a control points at it (`placeTip`: below it, above when there is no
  room, its end edge on the control's, kept 8 px inside the window, recomputed on resize and scroll, never on a timer);
  one whose control is hidden, or that has none (the page and balloon tips: their neighbours on the board include
  Draw and Redraw), docks in the row as on a phone.
- It never takes focus and never blocks input: a polite status, so a screen reader hears it when it comes. If focus was
  in it when it closes, focus goes to Skip.
- Never while the conversation holds the person (chipPolicy's `isBlockingCard`: an open question, an open approval, an
  unapproved plan of work or the Book card; plus a live Picked card), never with the reader open, and never in a young or
  simple voice: a young or simple first comic starts from KID-4's Simple start, where the sentence is enough.
- Reduced motion removes its rise. Touches give feedback through `feel()` only (fn-feel's one path, the iPhone app's
  haptics included).

Seen tips and Skip live in the account's Comic Studio preferences (`services/comicVoicePrefs.ts`, `coach: { seen,
off }`): this browser's copy in `try/catch`, synced to the account settings row by `services/cloudSync.ts`. At sign-in
the two copies merge with the seen tips joined (a tip seen on any device stays seen); Skip follows the account's copy
like every other field.

## The Director on a first comic

KID-1's VOICE block (`server/src/comic/voice.ts` `voiceRules`, `firstComic`) carries the three first-comic lines:
"First comic: suggest 4 pages, free looks (suggest_presets); explain each step in a sentence." The 4 is KID-3's shortest
book (`BOOK_LENGTHS[0]`), never a second list. To keep VOICE at 450 characters or fewer for every voice, surface and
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

- `components/comicstudio/guide/guideModel.ts`: steps, sentences, tips, the blocking rule, `coachView`, `placeTip`.
- `components/comicstudio/guide/useCoach.ts`, `CoachLine.tsx`, `StudioGuideSheet.tsx`; mounted by `ComicStudio.tsx`;
  `GuideGallery.tsx` (Settings → Gallery → Comic Studio).
- `services/comicVoicePrefs.ts` (`coach`, `setComicCoachPrefs`, `mergeComicVoicePrefs`), `services/cloudSync.ts`.
- `shared/comic/capabilities.ts`, `server/src/comic/access.ts`, `server/src/comic/voice.ts`,
  `server/src/comic/tools/library.ts`.
- QA scene `first-comic-coach` (`qa/app/scenes/first-comic-coach.tsx`): every step's line, a docked tip on a phone,
  a tip at its control (`?tip=first_publish` picks Share), and the guide.

## Tests

`guideModel.test.ts` (stage to sentence, tips in order, the blocking rule, seen and Skip, placement at 360 and 1024),
`CoachLine.test.tsx` (Skip, docked at 360, anchored at 1024, Got it, the close mark and Esc), `StudioGuideSheet.test.tsx`,
`GuideGallery.test.tsx`, `ComicStudio.coach.test.tsx` (the line in the shell at 1280 and on a phone),
`ComicSidePanel.test.tsx` (the guide opens inside a comic), `cloudSync.comicVoice.test.ts` (seen tips join),
`access.test.ts` (the count, the cache, a failed read, the kill switch), `voice.test.ts` (VOICE ≤ 450 with the first
comic's lines; prompt growth ≤ 15 %), `library.test.ts` (sample art for a first comic), `studioApi.caps.test.ts`.

## Left out, on purpose

- No tip inside the full-screen reader: the Read tip points at the way in instead.
- No new table, column or endpoint: the count rides the caps; the seen tips ride the account snapshot.
