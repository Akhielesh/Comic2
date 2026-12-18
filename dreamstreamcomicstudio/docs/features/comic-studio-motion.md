# Comic Studio v3 — Motion design

The Agent Stream should *feel* alive — cards arrive, the agent thinks, images develop,
costs tick up — without ever feeling busy or blocking. This is the motion layer for the
v3 redesign (`comic-studio-v3-agent-stream.md`).

## Principles

1. **Springs over linear eases.** Physical motion reads as "next-gen". We use the kit's
   `springSoft` (panels/reveals; settles without overshoot) and `springSnappy`
   (press/hover/selection). Durations are reserved for one-shot reveals (`easeOut`).
2. **Choreography, not chaos.** Things enter in sequence (staggered), newest last, so the
   eye follows the agent's "train of thought" down the column.
3. **Motion is meaning.** Every animation maps to a real state change (a card resolved, an
   image rendered, money was spent). Nothing animates for decoration alone.
4. **Always reversible to calm.** Every primitive honors `prefers-reduced-motion` via
   `usePrefersReducedMotion()` and degrades to an instant, static fallback. Reduced motion
   is a first-class path, tested.
5. **Cheap and non-blocking.** Transform/opacity/filter only (GPU-friendly); content is
   never gated behind JS — it renders, then enhances.

## Tokens (`components/studio/kit/motion.ts`)

| Token | Value | Use |
|---|---|---|
| `springSoft` | stiffness 320 · damping 30 · mass 0.9 | card entrance, layout, reveals |
| `springSnappy` | stiffness 520 · damping 32 | hover/press, selection, panel pop |
| `easeOut` | 0.45s · cubic(0.2,0.7,0.2,1) | one-shot framer transitions. The develop and its sheen no longer use it: they read the `--ds-motion-enter-slow` / `--ds-motion-slow` / `--ds-motion-fast` tokens (MO-1) |
| `STAGGER_STEP` | 0.06s | per-child delay in a stream/grid |

## The signature beats (`components/studio/kit/streamMotion.tsx`)

| Primitive | The moment | Motion |
|---|---|---|
| `StreamList` / `StreamItem` | agent cards arrive in the column | blur-up + rise + faint scale on `springSoft`, staggered; `layout` keeps the column smooth as heights change |
| `AgentThinking` | "composing the next card" | three accent dots looping opacity + lift; `role="status"` for SR |
| `ImageDevelop` | an AI render resolves once its image has loaded and decoded | over-exposed and 3 % large → crisp, with one sheen sweep (opacity and transform only, never a filter); a static token surface holds the box until then; a picture already in memory and a box with no picture never develop; reduced motion swaps it in; a develop cut short cancels its animations |
| `SelectPop` | lock a style board / cover | spring lift on hover, scale-down on press, accent ring + check-mark pop on select (`AnimatePresence`) |
| `CountUp` | the `$X.XX` cost chip updates | rAF ease-out-cubic tween; jumps instantly under reduced motion |
| `PanelGrid` / `PanelPop` | page panels finish rendering | each panel pops in (scale + rise) on `springSnappy`, staggered |

`ImageDevelop` takes `loading` (lazy by default), `decoding` (async by default), `srcSet` and `sizes`. The gate is
`useImageReveal` (`components/ds/useImageReveal.ts`; docs/design/design-system.md, motion hooks). The light it
develops out of and the sheen are the `--ds-develop-light` / `--ds-develop-sheen` tokens (index.css, both skins;
softer in dark, `rgb(255 255 255 / 0.55)` and a 0.15 sheen, so a noir page does not start milky). A chat tile keys its
`ImageDevelop` by the stored file, so a redraw in a mounted tile re-gates and develops.

S2a lead decision (MO-1): the library test now asserts the procedural fallback is gone after the image loads
(`toBeNull`), not merely invisible; the fallback that stayed underneath is what MO-1 removed.

## How it maps to the stream

- **Plan card** approve → cost chip `CountUp` ticks; the next `StreamItem` slides in under it.
- **Style gallery** → tiles are `SelectPop`; the chosen board rings + checks, others dim.
- **Cast card** → reference thumbs are `ImageDevelop` (develop-in as each sheet renders).
- **Page card** → `PanelGrid` pops panels in as `render_panel` events land; cost `CountUp`s.
- **Confirm gate / Done** → enter/exit via `AnimatePresence` on the stream.

## Preview & tuning

`components/studio/kit/ComicMotionShowcase.tsx` is a self-contained demo of every beat
(with a **Replay** button). Render it on any route to judge and tune feel — the springs and
stagger live in `motion.ts`, so tuning is one file. Reduced-motion can be exercised via the
OS setting or the matchMedia mock used in `streamMotion.test.tsx`.

## Status

Motion **foundation** shipped (tokens + primitives + showcase + tests). Wiring these into the
real v3 stream cards happens with the stream UI build (Phase A of the v3 plan).

## Studio feel (fn-feel): one grammar for motion and haptics

Every lift, snap, save and arrival in Comic Studio plays the same way, from one file:
`components/comicstudio/mobile/feedback.ts`. A surface names a **moment**; the grammar decides how it reads on screen and,
on Android, in the hand.

| Moment | When | On screen (styles/ds-motion.css, studioDesign recipe) | Vibration |
|---|---|---|---|
| `lift` | a balloon held to drag, a timeline clip held to reorder, a page card or clip held for its menu, a handmade page picked up, a swipe through the cast, a pose figure's joint picked up or its two-finger twist begun (VIS-4) | `.ds-lifted` (`LIFTED`), a held state: 4 % larger by `scale` on `--ds-shadow-lift`; the shadow alone under reduced motion | 8 ms |
| `snap` | a balloon catches a guide; a dragged clip's gap moves to another slot; a Draw it stroke that made, split or removed a frame (VIS-4, on the sketch layer) | `.ds-settle` (`SETTLE`) on what the hand carries: the balloon, the lifted clip | 8 ms, once per catch / slot |
| `commit` | a free edit saved: a balloon put down (moved, its tail aimed, resized, turned, made taller), a page moved in the timeline, a redo, a pose figure put down (never a drag the system cancelled), Draw it's Use this layout (on the page stage), a pin's or a person's drawing saved (a tick) | `.ds-settle` on what landed (the balloon, the moved clip, the page a redo changed), on the next frame once the lift has come off | 8 ms |
| `undo` | an edit taken back: the editor's undo (the pill, the toolbars, Ctrl/Cmd+Z, two fingers) and Ctrl/Cmd+Z on a timeline clip | `.ds-settle` on the page being edited (the editor) or the focused clip (the timeline). Undo from elsewhere (a card's Back, the notice's Undo, a typed "undo") answers with the change itself and its words, and ticks | 8 ms |
| `ready` | a page (or a sheet, a cover, a run's thumbnail, a chat tile, a redraw's take) just drawn | `.ds-develop` (`DEVELOP`): one glow pass, an inset ring in ART_GLOW's mix of `--ds-art` on its own layer, opacity only, over the develop's own time, started once the picture has decoded | 10-30-10, at most once per 1.5 s (a batch landing together buzzes once) |
| `needs-you` | an approval opens while you work (not when a comic opens with one waiting, not on a comic switch) | `ds-pop` on the Chat tab's amber dot where the studio nav shows (the phone bar or the rail), played by the moment, never on a mount (never on the approval card: it holds the price) | 8 ms |
| `refuse` | nothing to undo, a drawing still in progress (both on the page being edited), Alt+arrow past the first or last page (that clip), a swipe past the end of the cast (the portrait), a Draw it stroke the sketch couldn't read or a layout it refused (the sketch layer) | `.ds-refuse` (`REFUSE`): a 3 px `translate` nudge and back | 8 ms |

The one-shot classes move `scale` and `translate` (the individual properties), never `transform`, so a clip's drag shift
or a balloon's turn composes with the moment instead of being replaced; the settle has only its start, so a thing still
held (LIFTED, 4 % up) clicks into place instead of dropping to resting size. `feel(moment, el?)` plays the vibration and,
given an element, replays the class on it (taken off on its own `animationend`: no timers); every moment above names its
element, so it reads on screen without the vibration. A class added while React is about to re-render that element (a
drop takes the lift off; a touch drop selects the balloon) would be replaced, so a drop plays its settle on the next
frame. `momentClass(moment)` is the class for a surface that renders it (a held lift); `feelOnce(moment, key, el)` plays
a moment once per key in a visit (the Change card's take). Undo and redo take the element they play on
(`StudioController.undo(at?)` / `redo(at?)`): the page editor passes its page (`data-moment-stage`), the timeline the
focused clip. Safari on an iPhone has no web vibration, so the moment reads on screen there. Inside the DreamStream iOS
app, `feel()` hands every moment to the app's own haptic instead (Studio bridge `haptics.play`, IOS-1;
`ios-app-bridge.md`): the contract's one `selection` tick for each moment, `ready` included and throttled the same way,
and the page never vibrates. An app build that does not offer `haptics.play` falls back to the on-screen moment alone.

**Off states.** The vibration needs motion allowed (no OS reduced motion, no Save-Data) and the **Haptics** preference on.
The same off states hold for the iOS app's tick. The on-screen half follows reduced motion (the one block in ds-motion.css)
and Save-Data (feedback.ts): it is how the moment reads in Safari on an iPhone and for anyone who turned the buzz off, so
Haptics off silences only the vibration. Moments never touch
a price or a control that spends, and never play in a reader (the reader renders pages with `develop={false}`).

**Haptics in Preferences.** Settings › Preferences › Touch has a Haptics switch beside "Tap with two fingers to undo",
on by default, applying at once with no Save. While this device's Reduce motion or Data Saver holds the vibration back, a
line under the switch says which ("Off on this device while Reduce motion is on."), so a switch that reads On is never a
mystery. It is kept with the account (`services/comicVoicePrefs.ts` `haptics`, synced
through cloudSync as `studios.comic`) and every write mirrors it to this device's `HAPTICS_KEY` (`cs.haptics`), which the
gesture handlers read synchronously (`pointerPolicy.ts hapticsEnabled`).

**A page develops in, once.** `ImageDevelop` keeps its opacity-and-transform develop (above); fn-feel adds: the box waits on
the comic's own placeholder (`ART_PLACEHOLDER`, the neutral well until an ART_SCOPE sets `--ds-art`), the glow pass while it
develops (not on a Save-Data or clearly low-end device), `onDevelop` when a develop starts (the `ready` vibration), and
`once`: a key per picture per surface (`page:`, `frame:`, `thumb:`, `tile:` + the stored path) so a picture that developed
in this visit only appears on a remount or a tab switch back. Those keys and the grammar's own (`ready:` + the comic and
the take) live in one bounded played-once store, `components/ds/playedOnce.ts` (600 keys, oldest out first; one reset,
`__resetFeel`, for tests and the QA harness). Wired in ComicPageView (the board's pages, PagesTab), ImageFrame
(sheets, style boards, covers), the run's progress strip (RendersCard: KID-4's pages developing in), chat tiles
(renderTile) and the Change card's new take (VIS-2): the glow plays once that picture has loaded and decoded (never over
the empty well while it loads), on the after crop, or on a phone on the slider's frame (the earlier take covers the
after's left half), and on the take's picture only, never the card that holds a price.

**The Board's page count.** The phone tab bar's Board badge and the board's Pages tab badge count up through `CountUp
mode="change"` (components/ds/CountUp.tsx): the value at once, then a count from the number on screen when pages land
(180 ms a step, at most 1.1 s), a jump when it falls, and plain under reduced motion or Save-Data. The badge's spoken words
are unchanged.

**QA.** Scene `?surface=app&scene=feel` (qa/app/scenes/feel.tsx): a page developing in, a tile to play each moment on,
the count landing, and Preferences › Touch; the layout smoke records it with motion on (the `motion-on` project) and off
(every other project). Tests: `mobile/feedback.test.ts` (the grammar, every off state, the played-once store),
`account/TouchGesturesCard.test.tsx`, `studio/kit/streamMotion.feel.test.tsx`, `ds/motion.test.tsx` (CountUp change mode),
`tests/config/dsMotion.test.ts`, `board/CharacterDetail.test.tsx`, `qa/app/scenes/feel.test.tsx`, and the wiring:
`ComicStudio.feel.test.tsx` (needs-you only on closed → open in the same comic; the phone Board count), `board/BoardPane.test.tsx`
(the Pages count), `timeline/BookTimeline.test.tsx` (Alt+arrow at both ends, a drag across two slots, the drop),
`board/BalloonLayer.test.tsx` (a guide caught once, the drop), `useStudio.undo.test.tsx` (undo, redo, an empty stack) and
`layout/direct/RedrawTray.test.tsx` (the Change card's glow after the take loads, once).

## Browse the cast in the character inspector (fn-feel)

The character inspector (`board/CharacterDetail.tsx`, opened from a cast card's portrait or "View character") pages through
the whole cast without closing (codex-asks-17; the hand port of #295): Previous and Next (ds IconButtons; the one that reaches an end of the cast hands its focus to the
other) with "2 / 5" and a polite "Arjun, character 2 of 5" for screen readers, a strip of the cast's names (the CHIP recipe; the current one on the
accent-soft tint with the accent edge, as the portrait-source chips; arrow keys, Home and End move along it with focus), and
a sideways swipe on the portrait (48 px, mostly horizontal; the lift tick, or the refuse nudge past either end). Each
character keeps the tab and the portrait source it was left on while the inspector is open; its saved sheets are its own
VersionStack (keyed by the character); Edit character opens the one shown. A cast of one shows none of it. If the one shown
leaves the comic while the inspector is open (a Director edit, its add undone, another tab), the nearest one still in the
cast takes its place (the one after it, or the new last), a line says "Arjun is no longer in the comic." and the polite
status reads it with the new position; only an empty cast is a dead end. Nothing here edits or spends.
