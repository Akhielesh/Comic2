# The studio menu: one way around DreamStream

Every studio has the same two things in the same place, the top left: its own mark, which goes to that studio's first
page, and a button that says where you are ("DreamStream" over "Chat Studio") and opens one list of every place. Before
this each studio had its own answer: a drop-down on the main site, a header that slid in over Chat, links to some studios
in the comics panel, and no way out of Stream Studio at all.

## What the person sees

| Place | What it is for |
|---|---|
| Comic Studio | Write, draw and publish comics |
| Images | Make and edit single pictures |
| Chat Studio | Ask, plan and work with AI models |
| Stream Studio | Go live, call, or watch the baby |
| *(a hairline)* Library | Read comics people have published |
| Models | Compare the AI models you can use |

- The place you are in has a tick. On the home page, Settings and the legal pages the button says "Studios".
- Every row is a real link: a new tab, a middle click and a copied address all work.
- A place at another DreamStream address has an arrow, and the list says which address it opens and that you may need to
  sign in there. Sign-in is kept per address.
- Signed out, the list ends with Sign in. A signed-in account sees only the studios it may use; Library and Models are
  open to everyone. While access is loading, or could not be read, every row shows and the studio itself decides.
- On a phone the list is a sheet from the bottom (Stream Studio: a panel under the button). On a slim rail the button is
  an icon. In Chat on a phone, where the row has the chat's own title, it is the mark with the arrow; so is every header
  on a phone at twice the text size. Under 360 px that arrow gives its room to the title.
- Only one panel is open at a time, by mouse or keyboard. Escape closes the panel and leaves the drawer it is in.
- In the list the three studios show their own marks ([brand.md](../design/brand.md)); Images, Library and Models have line
  icons in the same ink.
- Every header runs from edge to edge, so the mark and the button are in the same corner in every studio, at every width.
- If the list's file cannot be fetched (no connection, or a new version replaced it), the page stays as it is and says the
  menu didn't open. The next press tries again.
- Leaving Stream Studio during a call asks first. A picture being drawn in Images, and its references, wait there while
  you visit places at the same address. A place that opens another page (Stream Studio, a published comic, another
  address) ends that, so the browser asks first while a picture is being drawn.
- An account without a studio still sees the header and this menu above the card that says so.
- Inside the iPhone and iPad app there is no menu. The app has its own places, and the comics panel keeps its Chat there.

## Where it is

| Screen | Drawn by |
|---|---|
| Main site: home, My comics, Library, Models, Settings, sign-in | `components/layout/StaticSiteHeader.tsx` |
| Chat Studio: the sidebar's top row, and its slim rail | `components/chat/ChatSidebar.tsx` |
| Chat Studio on a phone: the row above the chat, and above Chat's other pages | `StudioMarkSwitcher` in `ChatConversation.tsx` and `AIChatPlatform.tsx` |
| Comic Studio: public pages, and signed-in pages | `components/comicshost/ComicsHeader.tsx`, `components/comicstudio/ComicWorkspaceFrame.tsx` |
| Inside a comic: the side panel's top row, and its slim rail | `components/comicstudio/panel/ComicSidePanel.tsx` |
| Images, on every address | `ComicWorkspaceFrame` |
| Stream Studio: the rail, the phone header, the sign-in page | `live/components/StudioSwitch.tsx` |

Screens with a task of their own keep the page to themselves and have no menu: the reader, a shared comic, the main
site's Settings card on the comics address (it has Back), a live broadcast, a call, and a join link.

## How it is built

- `components/nav/places.ts` is the one list: ids, names, the line under each, and where each opens from here
  (`placeLink`). It has no React and no network. **A place added, renamed or moved there changes everywhere.**
- `StudioNav.tsx` gives every header the current place, whether the person is signed in, and App's own way to a view.
  App fills it once. Without a provider the rows are plain links.
- `StudioSwitcher.tsx` draws the button (and `StudioBrand`, the mark with the button). The list is `StudioPanel.tsx`, its
  own chunk, fetched on the first hover, focus or press (`useMenuCode.ts`, never `React.lazy`: a file that is gone would
  take the page down with it), so a first load carries only the button.
- `HeaderPanel.tsx` is the floating panel or sheet under a header button. The account menu uses the same one.
- A screen that must finish something first (a drawer to close, a form to leave) passes `own`: what it does itself for a
  place.
- What an account may open is `services/allowedProducts.ts`, apart from the admin calls, so Stream Studio can read it
  without the whole API client.
- Stream Studio is a separate page with its own small icon set and stylesheet, so it draws the same list itself
  (`live/components/StudioList.tsx`, loaded on demand).

## Rules for new code

- A new public place goes into `PLACES`, with an icon in `placeIcons.ts` and in `StudioList.tsx`. A new studio needs a mark
  of its own in `shared/brand/marks.ts` and in `STUDIO_MARK` instead of an icon. Nothing else names the studios.
- Do not build a second list of studios in a header, a panel or a footer.
- Use the names here. "My comics" is a page of Comic Studio; the public shelf is "Library".
- The menu is navigation: ink only, no hue, no spark, no price.

Tests: `components/nav/places.test.ts`, `components/nav/StudioSwitcher.test.tsx`,
`live/components/StudioSwitch.unit.test.tsx`, and each header's own tests.
