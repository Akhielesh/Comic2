# Widgets: the shared base and its rules

A widget is a part of the answer, not a window on top of it. This page says how a card sits in a chat, what a glance is
made of, and which type, motion and interaction it may use. The code is in `components/chat/artifacts/kit`; two cards
show it in use: `DocumentCard.tsx` (a card that opens) and `PackingListCard.tsx` (a glance with no edge at all).

General tokens and recipes are in [`design-system.md`](./design-system.md) and [`atlas-skin.md`](./atlas-skin.md). What
follows is only what is particular to widgets.

## 1. A card belongs to the answer

- **One left edge.** Whatever has an edge (a card, a code block, a table) puts its edge on the text's edge. Whatever has
  none puts its words there. Nothing hangs out and nothing is indented.
- **One rhythm.** 16 px under the words (`WIDGET_FLOW`, the wrapper in `ChatMessageView`), and one 24 px line under
  every card that holds its status and controls. A card brings **no margin of its own** and **no entrance of its own**.
- **A light edge.** `Surface` is a soft hairline, the panel radius and no shadow. Never add a border, a shadow or a
  second background to it.
- **No box in a box.** A `Surface` inside a `Surface` loses its edge by itself. Do not draw tiles with borders and fills
  inside a card: use space, alignment and at most one hairline between two parts.
- **Two tones.** `<Surface tone="plain">` has no edge and no padding: its words are part of the answer. Use it for a
  glance that is mostly a sentence and a few figures. Use the default `card` when there are parts to hold together, a
  picture, a table, a form, or when the card opens. A plain surface gets its edge back by itself wherever it needs one:
  beside other cards, in the expanded view, on a board and in the gallery.
- **One padding.** Use `SurfaceBody`, or `px-[var(--widget-pad)]`. It is 12 px in a card and 0 in a plain one. A
  literal `px-3` in a plain card breaks the left edge.
- **The frame draws nothing over a card.** Its controls live in the line under it, show while the card is pointed at or
  focused, and never move anything. Do not add a second expand, refresh or "show less" control inside a card. A glance
  that wants to offer its full version reads `useCardFrame().showAll`.

### Several cards

`WidgetGallery` lays a set out by what the cards are. A card does not need to do anything.

| Cards | Layout |
| --- | --- |
| glances | side by side when each has 256 px, shared out evenly |
| full cards | side by side when each has 320 px |
| wide cards (`WIDE_IN_GALLERY`) | one under the other |
| more than two full rows, or four short ones | a row to swipe, with the next card showing at its edge |

A row to swipe is as tall as its tallest card, so there a full card ends on a whole line at about 420 px, with "Show all"
under it. Put what matters in the first 400 px of a full card.

Cards of a row that end within 48 px of each other end on one line; a much shorter one keeps its own height, because a
box with a hole in it is wasted space. So a card must look right from 256 px to 720 px wide: use the glance primitives,
which answer to the width of the card and not of the screen. Never use `sm:` or `md:` inside a card.

When two cards show the same quantity, draw both on one scale: `useSharedScale('temperature', [low, high])`, or
`shared="temperature"` on `GlanceStrip`.

## 2. The glance

A glance answers the question before anyone opens it.

1. **The most useful sentence comes first**, in words a person would say: "7 of 13 still to pack. Next: walking shoes."
   Not a title, a badge and a number to interpret. It never repeats what the figure beside it already says.
2. **Use the width.** No figure on the left, icon on the right and nothing between. If there is room, there is another
   useful fact in the data.
3. **Nothing under 12 px, no capitals, nothing cut through a line.** Text that may be long wraps, or ends on a whole line
   with `line-clamp`.
4. **One picture at most**, and it shows data. No decorative icon tile beside the title.
5. **When and who.** Numbers that change carry their time and their source in the caption line (`GlanceMeta`).

### The parts

All of them come from `./kit` and size themselves by the card (CSS container queries in `kit/glance.css`).

| Part | Use it for |
| --- | --- |
| `GlanceRow` | one figure or picture, its meaning in words, a small chart, the time and source, one control |
| `GlanceGrid` | 2 to 8 facts. It picks 2 to 6 columns so the last row is as full as it can be. `most` caps them, for long labels |
| `GlanceStrip` | hours, days or stops on one real scale: a line, ranges (`low`), or bars from zero (`bars`) |
| `FactList` | names and values, the value right beside its name; two columns from four facts up |
| `GlanceColumns` | groups of rows in a detailed card: one column, or two where there is room |
| `GlanceMeta` | small facts in one quiet line, dots included |
| `LongBody` | a document or transcript in a full card: it ends on a whole line, never in a scroller |
| `Glance` | the container for a layout of your own: write `@container glance (min-width: 30rem)` rules for it |

### The peek

Give a fact a `detail` and pointing at it, tabbing to it or tapping it puts those words in the place of the sentence
above. Nothing opens and nothing moves.

- It needs a sentence to stand in for: `say` on `GlanceGrid`, `GlanceStrip` or `FactList`, or a `PeekLine` in a
  `LinkGroup` with `usePeek` for a layout of your own.
- The words come from data the card already has. A peek never loads anything.
- One short line, under about 90 characters. The room is the sentence's own; a longer detail ends in an ellipsis.
- It adds; it never holds the only copy of something a person needs. Warnings, prices and times that matter are on the
  card.

### Cards without a glance of their own

A type that is not in `DENSITY_AWARE_TYPES` shows its first whole lines and a row that says what else is inside ("4
questions, 1 tip"), read from the names of the lists in its data (`kit/preview.ts`). It is a floor, not a goal: give the
card a glance and add its type to `DENSITY_AWARE_TYPES`.

## 3. Type

One scale, in `studioDesign.ts`. Pick by what the words are. Never write `text-[10px]`, `text-[11px]`, `text-sm` or a
weight of your own in a card.

| Recipe | Size | For |
| --- | --- | --- |
| `WIDGET_TITLE` | 15/20 semibold | what the card is. `SurfaceTitle` already is one |
| `WIDGET_LEAD` | 15/22 | the sentence. The size of the answer's own words |
| `WIDGET_FIGURE` | 24/28 semibold | the one figure a card leads with. `WIDGET_FIGURE_LG` is 30/36, for a detailed card |
| `WIDGET_BODY` | 14/20 | running words, rows |
| `WIDGET_VALUE` | 14/20 semibold | a fact's value |
| `WIDGET_LABEL` | 13/18 muted | what a value or a group is called |
| `WIDGET_CAPTION` | 12/16 muted | time, source, units, axis marks. The smallest there is |

- A recipe brings its colour. Words that choose one use the size alone: `cn(WIDGET_CAPTION_SIZE, late ? STATUS_INK.error
  : MUTED)`, or `WIDGET_LABEL_SIZE`. A colour stacked on a recipe fails the status ink guard.
- One figure per card. Two big numbers side by side are two cards or a grid of facts.
- Weights: 400 and 600. 500 only for the label of something that can be pressed.
- Figures that can change or that stand in a column are tabular; the recipes already are.
- `WIDGET_MEASURE` keeps running words from getting longer than the answer's own lines in the expanded view.
- Sentence case, no exclamation marks, no dashes for joining sentences.

## 4. Life

All optional and all quiet. Every one stands still under reduced motion.

| What | How | Where |
| --- | --- | --- |
| A card that opens | `<Surface onOpen={…}>`: the title becomes the button, the whole card is the target, the edge firms up on hover | documents, places, articles |
| Any other tile that opens | `WIDGET_OPENS` on it | picture grids, book covers |
| Light under the pointer | `PictureLight` | pictures only |
| Chart and rows that point at each other | `LinkGroup` around both, `useLinked(id)` on each end | a slice and its row, a marker and its place |
| The line up to where the reader is | `ScrubTrail` in the chart's own `<svg>` | scrubbed line charts |
| A number that moves to its new value | `NumberRoll` | live figures |

- Never on a price, on a control that spends, or on a control that cannot be undone.
- The frame plays the one entrance, once per card. Do not add `animate-fade-in` or a stagger to a card.
- Hover is a bonus. Everything it shows must also come from a tap and from the keyboard. Test with `coarse`.
- Nothing moves or resizes under the pointer. Reserve the room first.

## 5. Converting a card

1. Look at it at 340, 440 and 720 px, compact and detailed, light and dark. Write down the one sentence it should say.
2. Replace the outer `my-2 animate-fade-in …` box by `Surface`. Drop the icon tile, the accent and the inner boxes.
3. Compact: a sentence, then `GlanceGrid`, `GlanceStrip`, `GlanceRow` or `FactList`. Give facts a `detail` where the
   data has one. Decide `plain` or `card`.
4. Detailed: `SurfaceBody` and `GlanceColumns`. Same type recipes, one figure. A long body goes in `LongBody`, which
   ends on a whole line with the rest one press away. No scroll area of its own, except for a log still being written.
5. Replace every 10 and 11 px text, capitals label, spelled colour and hand-made button. Checkboxes, buttons, menus and
   progress bars come from `components/ds`.
6. Lower the counts your file had in `tests/config/baselines` (the guards fail when a count goes down and the baseline
   does not).
7. Test what it says: the sentence for the empty, partial and complete states, and one peek.

```tsx
const compact = useCompact();
if (compact) {
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <GlanceGrid
          say="Dry until about seven, so go up to the castle first."
          facts={[
            { label: 'Now', value: '72°', note: 'feels like 74°' },
            { label: 'Wind', value: '9 mph', detail: 'Gusts reach 17 mph around five.' },
            { label: 'Rain', value: '40%', share: 0.4, detail: 'Mostly between seven and nine.' },
          ]}
        />
      </SurfaceBody>
    </Surface>
  );
}
```

## 6. Outside the chat

A card on a board (`BareTile`), on the gallery wall or in a settings page has no frame. There `Surface` keeps an edge and
its old 8 px margin, `useCardFrame()` says `framed: false`, and `showAll` is missing. Do not assume a frame.
