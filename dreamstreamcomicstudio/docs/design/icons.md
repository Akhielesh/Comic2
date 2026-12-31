# Icons

One set of icons for the whole app, drawn by us, in `components/icons/`. Every icon sits on the same 24 unit grid, has
the same line, takes the colour of the text around it, and is made to read at 16 px. There are 526 of them. Browse them
in Settings, Gallery, Icons: search by meaning, see each size, copy the name, the code or the SVG, and see where it is
used.

**Do not draw a new SVG icon inside a component.** Look for one here first; if it is missing, add it here.

## Use one

```tsx
import { Icon, iconForPlace } from '../../icons';

<Icon name="train" size={16} />                              // decoration: there are words beside it
<Icon name="train" size={20} title="By train" />             // it stands alone, so it says what it means
<Icon name={iconForPlace(place.category)} size={20} tone />  // picked from data
```

| Prop | What it does |
| --- | --- |
| `name` | The icon. A wrong name is a type error. |
| `size` | Pixels, or any CSS length. 24 when you leave it out. 16, 20, 24 and 48 look best. A class such as `size-4` wins over it. |
| `title` | What a screen reader says. Leave it out when the words are beside the icon. |
| `tone` | Fills the closed shapes softly. For 28 px and up; at 16 px it only blurs the shape. Set `--icon-tone` to give the fill its own colour token, and `--icon-tone-opacity` for its strength. |
| `off` | Crosses it out: no pets, no parking. Works on every icon. |
| `motion` | `hover` or `working`. See Motion. |

Colour comes from the text: put `text-[var(--ds-muted)]` or a `TONE_TEXT` ink on the icon or around it. The line is
1.75 and thins to 1.5 from 28 px and 1.25 from 44 px, so a large icon does not look heavy; do not set `strokeWidth`
yourself.

### Pick one by meaning

No model and no request: a word goes in, an icon name comes out. Plurals, "snake_case" and long phrases work. Ask the
narrowest one you can, because each knows the words of its own kind.

| You have | Call | With nothing to go on |
| --- | --- | --- |
| A way to travel: `transit`, `DRIVING`, `flight` | `iconForMode(mode)` | `route` |
| A kind of place: `amenity=fast_food`, `Museum`, `tourist_attraction` | `iconForPlace(category)` | `pin` |
| A product, by category or title: `Electronics > Audio > Headphones` | `iconForProduct(text)` | `package` |
| A file, by name, ending or MIME type: `plan.docx`, `text/csv` | `iconForFile(file)` | `file` |
| A weather code (WMO) or words, by day or night | `iconForWeather(code, isDay)` | `cloud-sun` |
| Anything else: `vegan`, `heart rate`, `invoice` | `iconFor(meaning)` | `null` |

Each takes your own fallback as its last argument. `iconFor` without one gives `null` when it does not know, so you can
show nothing: **a wrong icon is worse than none.** Try a phrase in the icon browser to see what a widget would get.

A server tool sends the word it has (the category, the mode, the file name) and the widget picks the icon. Tools do not
send icon names, and a model is never asked for one.

### Where a component is expected

`iconComponent('train')` is the icon as a component, the same one every time. It fits the maps and props that take an
icon component today: `const ICONS = { train: iconComponent('train') }`.

### Pins, and places React does not reach

```tsx
<PinIcon name={iconForPlace(category)} size={40} className="text-[var(--ds-hue-1)]" />
```

```ts
pinSvg(iconForPlace(category), { size: 36, color: 'var(--ds-ink)' })  // for a map library that takes HTML
iconSvg('train', { size: 20 })                                        // an icon as a string
```

A pin's tip is the middle of its bottom edge: anchor it there. The icon inside takes the page colour; pass `ink` (or set
`--icon-pin-ink` for `PinIcon`) when the pin's own colour needs another.

### Motion

56 icons can move in a way that means something: rain falls, a train runs over its rails, a kettle steams, a page loads.
The rest stay still whatever you ask for.

- `motion="hover"` moves it while the pointer or the keyboard is on the icon, or on the link or button around it. For
  another container, add `data-icon-host` to it.
- `motion="working"` moves it for as long as it is on screen. Use it only while that very thing is going on: `plane`
  while flights are searched, `search` while the web is. One per view, with words beside it.
- Nothing moves under reduced motion. An element with `data-inview="false"` (from `useInViewPause`) holds what is in it.

Do not animate an icon with a class of your own.

### Icons already in the app

Most screens still import Lucide icons. Leave them until you are changing that screen, then swap the whole screen, so
two styles never sit side by side in one row. `components/icons/lucideNames.ts` says which of ours does the same job,
and the icon browser shows the files that still use the older one. The `Icon*` components of the widget kit
(`kit/DomainIcons.tsx`) already draw from this set; use `<Icon>` in new code.

## Add one

1. **Search first**, by meaning, in the browser. If an icon means the same, add your word to it in `words.ts` instead.
2. **Draw it** in the file of its category in `components/icons/set/`. The parts:

   ```ts
   kettle: {
     line: 'M6 9h10l1.4 9a2 2 0 0 1-2 2.4H6.6a2 2 0 0 1-2-2.4z',  // the line
     solid: dot(11, 6, 1),                                         // small solid marks
     fill: 'M6 9h10l1.4 9a2 2 0 0 1-2 2.4H6.6a2 2 0 0 1-2-2.4z',   // the soft two-tone part, optional
     move: { as: 'rise', line: 'M9 4c-1-1 1-1.6 0-2.6' }           // the part that moves, optional
   }
   ```

   `draw.ts` has the shapes everyone needs: `box`, `ring`, `oval`, `dot`, `place` (move, turn, scale without changing
   the line) and `struck` with `SLASH`.
3. **Give it words** in `words.ts`, in small letters, with commas between: what people, maps, shops and tools call it. A
   word belongs to one icon only.
4. **Bake it**: `node components/icons/tools/bake.mjs` writes `drawings.ts`, which is what the app loads.
5. **Look at it**: `node components/icons/tools/sheet.mjs food out.png` draws the category at 48, 24, 20 and 16 px in
   light and dark. Look at 16 px first. Beside its neighbours it should not be darker, lighter, larger or smaller.
6. **Test it**: `npx vitest run components/icons components/chat/IconsBrowser.test.tsx`.

### How they are drawn

- **Grid.** 24 by 24. The middle of a line runs from 3 to 21, so nothing touches the edge. Fill the space: a round shape
  is 18 across, a square one 16 to 17, a wide one 18 by 13. The drawing sits in the middle of the box.
- **Line.** One weight, 1.75, with round ends and round joins. No second weight and no outlines around outlines.
- **Corners.** 2 outside, 1 inside. Sharp only where the thing is sharp: a roof, a star.
- **Room.** At least 2.5 between the middles of two lines, or they run together at 16 px. Leave details out: two windows
  read, six do not.
- **Solids** only for small marks: an eye, a hub, a stop. A dot is 0.9 to 1.5 in radius.
- **The thing itself**, seen from its plainest side. A train is the front of a train. No letters, except on a sign that
  has one in life (hotel, parking).
- **Ours.** Draw from the thing, not from another icon set. Never paste a path from one; a test compares every shape with
  the package we have installed.
- **Names** say what it is, in small letters with hyphens: `plane-landing`. British spelling: `jewellery`.

### If it moves

Move one part, a little, in the way the thing moves. `as` names one of the motions in `types.ts` and `icons.css`; add a
new kind only when none fits. `at` is the point it turns around, `dash` goes with `run`, and `whole: true` moves the
whole drawing, its soft fill too (anything that flies needs it).

## What it costs

Sizes are minified, then compressed with Brotli.

| You import | Size |
| --- | --- |
| Nothing that draws an icon | 0 |
| `Icon` | 30 KB, once for the whole app |
| `Icon` and `iconFor` (adds the words) | 49 KB, once for the whole app |

All 526 drawings come together, because a widget can ask for any of them by name. That is one shared file the browser
keeps; there is no request for each icon. `drawings.ts` is plain text, so loading it runs no code. On a page where every
kilobyte counts and the icon never changes, `iconSvg` at build time or an icon already on the page is cheaper.

The numbers behind "where it is used" are counted by `node components/icons/tools/usage.mjs`, whenever someone wants
fresh ones.

## Where things are

| File | What it holds |
| --- | --- |
| `components/icons/index.ts` | Everything you import |
| `Icon.tsx`, `icons.css` | The components and the motion |
| `meaning.ts`, `words.ts` | From a word to an icon |
| `set/*.ts`, `draw.ts` | The drawings and the shapes they are made of |
| `drawings.ts` | Written by `bake.mjs`. Do not edit it |
| `svg.ts` | Icons and pins as strings |
| `lucideNames.ts` | The older icons and which of ours to use instead |
| `tools/` | `bake`, `sheet` and `usage` |
