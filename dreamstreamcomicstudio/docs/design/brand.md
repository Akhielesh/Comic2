# The marks

DreamStream has one mark, and each studio has its own from the same family. Each is a rounded tile in the ink of the page
with the glyph cut out of it, so the page shows through.

| Mark | Worn by | The glyph |
|---|---|---|
| Main | dreamstreamstudio.ai: home, Library, Models, Settings, sign-in | A D made of the three studios' gestures: a balloon's tail, a comic gutter, a live dot |
| Chat | Chat Studio | The D as a speech balloon, with a typing dot and two rising bars |
| Comic | Comic Studio on both addresses, Images, the comics address | The D as a comic page: slanted gutters cut it into panels, with a face |
| Stream | Stream Studio | The dot of the main mark between two broadcast arcs, which are the D's bowl twice |

**How they connect.** The main mark is made of parts of the other three: Chat's tail (bottom left), Comic's slanted gutter
(top) and Stream's dot (middle). The tile and the round point inside the glyph are the same in all four.

## Light and dark

- **On a page** the mark takes the ink of the page (`currentColor`): near-black tile and light glyph on light and Paper,
  near-white tile and dark glyph on dark. It follows the app's own choice, at once, because the glyph is a hole and not a
  colour. No mark has a hue.
- **The ink goes on the element around the mark**, never on the mark itself. With forced colours (high contrast) an SVG that
  has a colour of its own keeps it and vanishes; one without follows its parent.
- **A browser tab** cannot see the page's theme. The SVG icon follows the device (`prefers-color-scheme`).
- **An icon with one picture for every background** (PNG tab icon, installed app, e-mail) is a dark tile with a light glyph
  and a thin grey edge, so it does not vanish on black.
- **An icon the device cuts to shape** (home screen, maskable) fills its square with a plate one step lighter than black. An
  edge would be cut off with the corners.

## Size and space

- 28 px in a header, 20 px in a list, 38 to 56 px on a card, 44 px on the loading screen. Never under 16 px, which is
  the size before a small heading.
- In the main app also pass the size in rem (`size-5` for 20), so the mark grows with the text beside it. Stream Studio is in
  px throughout.
- At 30 px and below Comic is drawn with fewer, larger parts (`COMIC_GLYPH_SMALL`). `BrandMark` picks it from `size`, so
  always pass the size it is shown at.
- Keep a quarter of the mark's width clear on every side. The studio's name may stand closer: 8 px at header size.

## Where it lives

| What | File |
|---|---|
| The shapes: **the one source** | `shared/brand/marks.ts` |
| The addresses of the icon files, with their revision | `shared/brand/icons.ts` |
| The mark in React, in every studio | `components/brand/BrandMark.tsx` |
| Which screen wears which mark | `placeMark` in `components/nav/places.ts` |
| The tab's icon, following the open studio | `nameTab` in `services/pageTitle.ts` |
| The icon files, and the splash of `index.html` and `live.html` | drawn by `scripts/gen-icons.mjs` |
| Plain SVGs in one ink, for a design tool or a native app | `docs/design/brand/*.svg` (same script) |
| Social cards | `scripts/og-cards.mjs`, `server/src/comic/publication/ogImage.ts` |
| E-mails | `shared/email/layout.ts` (the PNG icon of the studio that writes) |

The comics address serves the same page as the main site, so `comics-edge/src/brand.ts` swaps the icons, the manifest and the
splash (its mark and its name) there: on every page, a shared comic's too, which keeps the words of its own head.

**The mark in a header is a button, and opens the home of what it names:** Chat Studio's an empty chat, Comic Studio's My
comics, Stream Studio's its dashboard, DreamStream's the front page. On the comics address, Comic Studio's mark opens the
front page instead from the public pages: the front page itself, the Library, sign-in and the legal pages.

## Changing one

1. Edit `shared/brand/marks.ts`.
2. `npm run gen:icons`. It redraws every icon and both splashes, and writes a new revision (`?v=…`) wherever an icon is
   named, so no installed app or cached page can mix the old set with the new.
3. `node scripts/og-cards.mjs`, then copy the hashes it prints into `OG_IMAGE_REV` in `comics-edge/src/brand.ts`. Raise
   `OG_RENDER_REV` in `ogImage.ts`.
4. `npx vitest run tests/config/brandMarks.test.ts`. It fails when a file no longer matches the source. When a shape itself
   changes, change its design in that test too.
5. Nothing to do for the order: the web app has to be live before the comics address and the e-mails name the new revision,
   so their deploys wait for it, ten minutes at most, then warn and go on (`scripts/ci/waitForMarks.mjs`). A run started by
   hand does not wait.

## Do not

- Draw a mark by hand anywhere, or import an icon file into a page. Use `BrandMark`.
- Give a mark a colour, a gradient, a shadow or an outline, or turn or stretch it.
- Put a tile inside another tile, or two marks side by side as a logo. The studios' marks stand together only in lists of
  the studios: the studio menu, "Your studios" in Settings, and the cards and links on the front page.
- Use a line icon for a studio in such a list. The baby monitor is no studio, and has one.
- Use a studio's mark for a feature inside it. Features have line icons.
- Remove an old icon address from `public/`: sent e-mails and installed apps still ask for it.
