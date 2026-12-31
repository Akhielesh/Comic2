# Link previews on the comics host

What a link to `comics.dreamstreamstudio.ai` shows when it is pasted into LinkedIn, X, WhatsApp, iMessage, Slack or
Discord, where each part of that card comes from, and how to change it.

Every client gets the same HTML: people, preview bots and search engines alike (no user-agent sniffing). Link
preview bots are not AI agents, so the page half of the agent gate (`comics-edge/src/policy.ts` `shouldGatePage`
with `api-proxy/src/agent-gate.ts`) lets them through.

## The three kinds of link

| Link | Head written by | Title | Image |
|---|---|---|---|
| `https://comics.dreamstreamstudio.ai/` and every SPA path without a head of its own | `comics-edge/src/brand.ts` `HOME_HEAD` (HTMLRewriter at the edge) | Comic Studio — DreamStream | `/icons/comics-og.png?v=<hash>` |
| `https://comics.dreamstreamstudio.ai/library` (302) → `/?view=gallery` | `comics-edge/src/brand.ts` `LIBRARY_HEAD` | Library · Comic Studio | `/icons/comics-library-og.png?v=<hash>` |
| `https://comics.dreamstreamstudio.ai/c/<slug>[?lang=xx]` | `functions/c/[[path]].ts` + `functions/_shared/shareHead.ts` (Pages Function) | the comic's title in the shown edition | `/og/<key>/og-<lang>-<hash>.jpg`, made at publish time |
| `https://comics.dreamstreamstudio.ai/?view=read&id=<uuid>` (an old reader link) | a public publication: `functions/_middleware.ts` `legacyReaderHead` (its share head); anything else: the edge's `HOME_HEAD` | the comic's title / Comic Studio — DreamStream | the comic's card / the home card |

### Home

The edge replaces the suite head of the shared `index.html` with the Comic Studio head: title, description,
canonical and `og:url` of `https://comics.dreamstreamstudio.ai/`, `og:*` and `twitter:*` (summary_large_image)
with the home card. Nothing from the request is ever reflected into the head.

### The Library

The app draws the Library at `/?view=gallery` (App.tsx restores the view from the query; the share sheet's
"See it in the Library" link is the same URL). The SPA has no `/library` route, so the edge answers
`GET|HEAD /library` and `/library/` with a 302 to `/?view=gallery`, keeping any other query params (utm tags)
behind `view=gallery`. Static files under `/library/<pack>/…` (sticker packs) are not touched.

The Library view carries its own head: title "Library · Comic Studio", its own description, canonical and
`og:url` of `https://comics.dreamstreamstudio.ai/?view=gallery`, and the Library card. The canonical is the page
that answers 200, never the redirect, so a preview service that re-fetches `og:url` lands on the same head (no
redirect loop). A bundled sample opened inside the Library (`/?view=gallery&sample=…`) keeps the Library head.
If the app ever serves `/library` itself, drop the redirect (`comics-edge/src/index.ts`) and set
`LIBRARY_HEAD.canonicalPath` to `/library` in the same change.

### A published comic

`/c/<slug>` is a Pages Function: it reads the anon RPC `comic_share_card` and injects the comic's head
(`renderShareHead`). The edge leaves its head, framing and caching alone (`isSharePath`).

The edition shown is the requested `?lang=` when that language is published, otherwise the comic's default
edition (`pickLang`). With `?lang=en` on a comic whose default is another language, the head carries the English
title and description, `og:locale` `en_US`, the English card image (`og-en-…jpg`), and a canonical and `og:url`
that keep `?lang=en`, so the preview service records the English page. Without `?lang`, the card is in the
default edition. The default edition is the creator's choice (Share sheet); the head never changes it.

### An old reader link

`/?view=read&id=<uuid>` is the reader address from before `/c/<slug>`. For a comic with a PUBLIC publication the
Pages middleware (`legacyReaderHead`) gives the page that comic's share head, canonical `/c/<slug>`, and marks the
response `x-ds-share-head: 1`. The edge leaves the words of a marked page's head alone, like a share page's, and puts only Comic
Studio's marks on it: the tab's icon, the home-screen icon and manifest, the loading screen (`htmlBranding(url, headers)` in
`comics-edge/src/policy.ts`) and drops the mark before replying: it is internal and never reaches a browser through
`comics.*`. A legacy link the middleware left alone — a classic comic, an unlisted or unpublished one, an unknown or
malformed id — is branded like every other page: "Comic Studio — DreamStream", the Comic Studio description, preview
and icons, and `/comics.webmanifest`, so "Add to Home Screen" installs Comic Studio, not the main site. (Before, the
edge skipped every legacy link and these kept the main site's title and `/app.webmanifest`.) On the main site the
mark is a harmless extra header.

Once the app is running, the tab title follows the view on screen (`services/pageTitle.ts`, with the same words as
these heads: "Comic Studio — DreamStream" on the landing, "Library · Comic Studio" in the Library), so the first
paint and the app agree.

## The preview pictures

### Home and Library cards (static)

`public/icons/comics-og.png` and `public/icons/comics-library-og.png` are 1200×630 PNGs in the Atlas ink look:
ink type on white paper (IBM Plex Sans and Space Grotesk from `public/fonts`), the Comic Studio mark
(`shared/brand/marks.ts`, [brand.md](../design/brand.md)) in ink, and the product's own sample comics from
`public/assets/comic-sample` ("The Paper Boat" cover, "The Last Tram" pages, the same files the landing and the
Library's "Studio samples" row show). No user's comic is used.

They are made by `scripts/og-cards.mjs`, which renders a small HTML card per picture in the local Chromium and
palette-quantises it under 200 KB:

```
QA_CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/og-cards.mjs   # from dreamstreamcomicstudio/
```

The script prints each file's short content hash. Copy it into `OG_IMAGE_REV` in `comics-edge/src/brand.ts`:
the image URL carries it as `?v=`, so preview services that cache by image URL (LinkedIn keeps one for days)
fetch the new picture. `comics-edge/src/index.test.ts` fails until the hash matches the file.
`scripts/og-cards.test.ts` checks the size, the format, that the text column has no hue and that the art column is
real colour. (The app icons are made by `npm run gen:icons`.)

### Per-comic cards (made at publish)

`server/src/comic/publication/ogImage.ts` `renderOgCard` draws one 1200×630 JPEG (≤ 300 KB) per published
edition: the blurred cover as backdrop, the cover card, title (Noto Sans Bold; the per-script Noto for other scripts;
no comic display face), description, meta row, and at the bottom right the Comic Studio mark in ink with "Comic Studio",
the name the comics host and its own preview pictures use. The mark comes from `shared/brand/marks.ts`, a light ink
tile with a dark paper glyph, as the product shows it on dark paper; the backdrop is always dark, so
it reads on every cover. `ogImage.test.ts` checks it against that file, that the drawn mark has
no hue, and the file-name hash.

A card's file name is a content hash (`ogHash`). `OG_RENDER_REV` joins that hash, so the first publish after a
template change writes a new file instead of reusing the old card (`buildOg` reuses a card only when the name
matches). Cards are drawn only when a comic is published or updated: a comic published before the change keeps
its old card until its next Update. `functions/og/[[path]].ts` serves them same-origin with a 5-minute cache.

A comic whose owner designed its link card (PUB-1, `features/publishing-releases.md`) gets a Poster, Panel, Quote,
Issue or Peek inside card instead, painted by `publication/ogTemplates.ts` from the same layout the Publish sheet
previews (the masthead faces vendored in `server/assets/fonts`, the rating chip beside the meta words inside the centre
square, ≤ 300 KB, its own content hash and `OG_TEMPLATE_REV`). The Cover card above stays byte-identical, and a design
that cannot be drawn falls back to it.

## Checking a card

- Tests: `comics-edge/src/index.test.ts` (an old reader link with and without the middleware's mark),
  `functions/middleware.test.ts` (the mark only on a share head), `functions/share.test.ts`,
  `server/src/comic/publication/ogImage.test.ts`, `scripts/og-cards.test.ts`.
- Live: one `curl -A 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)' <url>`
  and read the `og:*` tags; LinkedIn's Post Inspector re-scrapes a URL on demand.

## How each part ships

| Part | Files | Reaches production by |
|---|---|---|
| Home and Library heads, `/library` redirect | `comics-edge/src/*` | `.github/workflows/deploy-comics-edge.yml` on a push to `Dreamstrream-v1` touching `comics-edge/**` |
| Home and Library pictures | `public/icons/*.png` | the Cloudflare Pages build of `Dreamstrream-v1` |
| Share-link heads | `functions/c/*`, `functions/_shared/shareHead.ts` | the Pages build (Pages Functions) |
| An old reader link's share head and its mark | `functions/_middleware.ts` | the Pages build; the edge that reads the mark ships with `comics-edge/**` from the same push. While only the edge is live, a public old link shows the Comic Studio head instead of the comic's; while only the middleware is, nothing changes |
| Per-comic card | `server/src/comic/publication/ogImage.ts` | the backend deploy (`deploy-api-proxy.yml`, `server/**`), then each comic's next publish or Update |

## Series (PUB-2)

A series page is a publication like any comic's: its own slug and its own card (the series' own cover look). Its
snapshot lists each listed issue with a copy of that issue's cover under the series' own key (`pub/<key>/m/…`). The
edge serves those copies (`api-proxy/src/publicComic.ts` adds `series.members[].cover.path`). A series card design of
its own (`ShareCard.set` / `issue`) and a series OG template are left for later
([`series-and-collections.md`](series-and-collections.md)).

## Scheduled links (PUB-5)

Before its release time a link previews with its **teaser card** (`card.ogTeaser`, "COMING SOON · Out Fri 18 Dec ·
6:00 pm GMT", painted at publish by `publication/teaser.ts` under the same key and the same `og-<lang>-<hash>.jpg`
shape, so `/og/*` serves it unchanged). `ogImageUrl(rpc, lang, origin, now)` and `oembedFor(…, now)` prefer it while
`card.releaseAt` is ahead of the request time, then fall back to the comic's own card; the boot card carries the time so
the reader paints the Coming soon page at once. A teaser card under another key is dropped (`validateShareCardRpc`).
The teaser payload the reader gets (`/api/comic/public/s/<slug>` before the time) carries its card from an allow-list
(`teaserCardOf`: title, blurb, cover, kind, aspect, titles per language, the teaser card) and never the designed link
card, which can crop inside pages ("Peek inside", a page as the card).
