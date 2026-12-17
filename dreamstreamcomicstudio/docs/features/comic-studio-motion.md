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
| `lift` | a balloon held to drag, a timeline clip held to reorder, a page card or clip held for its menu, a handmade page picked up, a swipe through the cast | `.ds-lifted` (`LIFTED`), a held state: 4 % larger by `scale` on `--ds-shadow-lift`; the shadow alone under reduced motion | 8 ms |
| `snap` | a balloon catches a guide; a dragged clip's gap moves to another slot | `.ds-settle` (`SETTLE`) | 8 ms, once per catch / slot |
| `commit` | a free edit saved: a balloon put down, a page moved in the timeline, a redo | `.ds-settle` on what landed (the moved clip) | 8 ms |
| `undo` | an edit taken back (the pill, Ctrl/Cmd+Z, two fingers, a typed "undo") | `.ds-settle` | 8 ms |
| `ready` | a page (or a sheet, a cover, a run's thumbnail, a chat tile, a redraw's take) just drawn | `.ds-develop` (`DEVELOP`): one glow pass, an inset ring in ART_GLOW's mix of `--ds-art` on its own layer, opacity only, over the develop's own time | 10-30-10, at most once per 1.5 s (a batch landing together buzzes once) |
| `needs-you` | an approval opens while you work | `ds-pop` on the phone Chat tab's amber dot (never on the approval card: it holds the price) | 8 ms |
| `refuse` | nothing to undo, a drawing still in progress, Alt+arrow past the first or last page, a swipe past the end of the cast | `.ds-refuse` (`REFUSE`): a 3 px `translate` nudge and back | 8 ms |

The one-shot classes move `scale` and `translate` (the individual properties), never `transform`, so a clip's drag shift
or a balloon's turn composes with the moment instead of being replaced. `feel(moment, el?)` plays the vibration and, given
an element, replays the class on it (taken off on its own `animationend`: no timers); `momentClass(moment)` is the class
for a surface that renders it (a held lift); `useMomentOnce(moment, key)` plays a moment once per key in a visit (the
Change card's take). iPhones have no web vibration, so the moment reads on screen there; when the iPhone app's bridge
(IOS-1) ships, `feel()` is the one place to route `MOMENTS[m]` to its `haptics.play`.

**Off states.** The vibration needs motion allowed (no OS reduced motion, no Save-Data) and the **Haptics** preference on.
The on-screen half follows reduced motion (the one block in ds-motion.css) and Save-Data (feedback.ts): it is how the moment
reads on an iPhone and for anyone who turned the buzz off, so Haptics off silences only the vibration. Moments never touch
a price or a control that spends, and never play in a reader (the reader renders pages with `develop={false}`).

**Haptics in Preferences.** Settings › Preferences › Touch has a Haptics switch beside "Tap with two fingers to undo",
on by default, applying at once with no Save. It is kept with the account (`services/comicVoicePrefs.ts` `haptics`, synced
through cloudSync as `studios.comic`) and every write mirrors it to this device's `HAPTICS_KEY` (`cs.haptics`), which the
gesture handlers read synchronously (`pointerPolicy.ts hapticsEnabled`).

**A page develops in, once.** `ImageDevelop` keeps its opacity-and-transform develop (above); fn-feel adds: the box waits on
the comic's own placeholder (`ART_PLACEHOLDER`, the neutral well until an ART_SCOPE sets `--ds-art`), the glow pass while it
develops (not on a Save-Data or clearly low-end device), `onDevelop` when a develop starts (the `ready` vibration), and
`once`: a key per picture per surface (`page:`, `frame:`, `thumb:`, `tile:` + the stored path) so a picture that developed
in this visit only appears on a remount or a tab switch back. Wired in ComicPageView (the board's pages, PagesTab), ImageFrame
(sheets, style boards, covers), the run's progress strip (RendersCard: KID-4's pages developing in), chat tiles
(renderTile) and the Change card's new take (VIS-2; the glow on the take's picture only).

**The Board's page count.** The phone tab bar's Board badge and the board's Pages tab badge count up through `CountUp
mode="change"` (components/ds/CountUp.tsx): the value at once, then a count from the number on screen when pages land
(180 ms a step, at most 1.1 s), a jump when it falls, and plain under reduced motion or Save-Data. The badge's spoken words
are unchanged.

**QA.** Scene `?surface=app&scene=feel` (qa/app/scenes/feel.tsx): a page developing in, a tile to play each moment on,
the count landing, and Preferences › Touch; the layout smoke records it with motion on (the `motion-on` project) and off
(every other project). Tests: `mobile/feedback.test.ts` (the grammar and every off state), `account/TouchGesturesCard.test.tsx`,
`studio/kit/streamMotion.feel.test.tsx`, `ds/motion.test.tsx` (CountUp change mode), `tests/config/dsMotion.test.ts`,
`board/CharacterDetail.test.tsx`, `qa/app/scenes/feel.test.tsx`.

## Browse the cast in the character inspector (fn-feel)

The character inspector (`board/CharacterDetail.tsx`, opened from a cast card's portrait or "View character") pages through
the whole cast without closing (codex-asks-17; the hand port of #295): Previous and Next (ds IconButtons; the one that reaches an end of the cast hands its focus to the
other) with "2 / 5" and a polite "Arjun, character 2 of 5" for screen readers, a strip of the cast's names (the CHIP recipe; the current one on the
accent-soft tint with the accent edge, as the portrait-source chips; arrow keys, Home and End move along it with focus), and
a sideways swipe on the portrait (48 px, mostly horizontal; the lift tick, or the refuse nudge past either end). Each
character keeps the tab and the portrait source it was left on while the inspector is open; its saved sheets are its own
VersionStack (keyed by the character); Edit character opens the one shown. A cast of one shows none of it. Nothing here
edits or spends.
