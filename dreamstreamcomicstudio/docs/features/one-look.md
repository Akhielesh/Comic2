# One look for every studio

A person picks Light, Dark, Paper or System once. Every DreamStream studio, in every open tab and on every DreamStream
address, shows that look. This replaces three separate behaviours: a look per address, Stream Studio's own light/dark
setting, and Chat turning the rest of the app light when the person left it.

## What the person sees

- The choice made in Chat, Comic Studio, the main site or Stream Studio is the look everywhere, from the first frame.
- Another open tab changes at once when it is at the same address, and when the person comes back to it otherwise.
- **Paper** is Comic Studio's paper look. Everywhere else it is Light, and a control without Paper shows Light.
- **System** follows the device, also while a page is open.
- Somebody who never chose sees Light in a browser and the device's look inside the iOS app, as before. Nothing is stored
  for them.
- Somebody who had different looks at different addresses before this sees one: the look of the address they open first.
  Their next choice, anywhere, replaces it everywhere.
- The look belongs to the browser, not the account. A phone can be dark while a laptop is light.

## How it works

| Piece | What it holds |
|---|---|
| `ds.theme.v1` (localStorage) | `light`, `dark` or `system`: this address's copy (`services/theme.ts`) |
| `ds.comic-theme.v1` (localStorage) | `atlas` or `paper` (`services/comicMaterial.ts`) |
| `ds.look.at.v1` (localStorage) | the look this address last saved or took, and when it was chosen: `<look>.<epoch milliseconds in base 36>` (`0` for a choice made before looks were shared). If it names another look than the two keys above, an older copy of the app wrote them since, and that choice counts as made now |
| `ds_look` (cookie) | `1.<light, dark, paper or system>.<when>`: the look shared by `dreamstreamstudio.ai` and its subdomains (`services/look.ts`) |

localStorage belongs to one address, so the cookie carries the choice between them:
`Domain=dreamstreamstudio.ai; Path=/; Max-Age=31536000; Secure; SameSite=Lax`. It holds no identifier. No server reads it.
It is never written on localhost, a preview address or any other domain, or before somebody has chosen a look.

**Which one wins.** The shared look, unless the one saved at this address was chosen later; that one is then shared. A new
choice is always stamped later than any look the browser knows, so a clock set back cannot make it lose. Choices from
before looks were shared have no time, so the first address opened shares its own and the others take it.

**When it is read.**

1. `public/theme-boot.js`, before the first frame, in `index.html` and `live.html`. It writes nothing.
2. `initTheme()` (`index.tsx`, `live/main.tsx`), when the app loads. It brings this address and the cookie together, which
   also renews the cookie: Safari keeps a cookie a page wrote for 7 days.
3. On `pageshow`, and when the page becomes visible again or its window is clicked into, for a choice made at another address. The `storage` event covers
   other tabs at the same address: the page follows at once, and passes the choice on a moment later, when the other tab
   has written all of it. There is no polling and no request.

`services/look.test.ts` runs 1 and 2 together for every arrival and expects one answer, so a page cannot flash.

**Stream Studio** reads the same look through `live/theme.ts` and keeps only its own accent, density, corners and layout in
`ds-live-appearance`. An old Stream Studio dark is carried over once, where nobody had chosen a look. An old light is not:
Stream Studio saved `light` on every visit, so it was never a choice.

## Rules for new code

- Change the look only through `setAppearance` (`services/appearance.ts`) or `setThemePreference`. Never touch `.dark`,
  `data-theme` or the keys directly.
- A studio never removes `.dark` when it unmounts. The look belongs to the page, not to the studio.
- A new look needs its name added to `Look` (`services/look.ts`), to the pattern there and in `theme-boot.js`, and to
  `APPEARANCES`.

Decision: [ADR 0010](../decisions/0010-one-look-across-addresses.md).
