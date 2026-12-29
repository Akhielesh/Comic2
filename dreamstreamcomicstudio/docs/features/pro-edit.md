# Pro Edit (Comic Studio): the Easy | Pro editor

**Status:** PE-0 landed (S1, 2026-11-05): the contract only. The object model, the motion ops, the flags and every
seam exist with their final names; nothing a creator or reader sees changes. Owner sign-off **D5** (the schema: effect
layers, sticker references, `Page.motion`, the new text-style fields; plus the video reveal default): D5 confirmed for
S2b (§10); review before the flip. The contract stays **additive and invisible** while `PRO_EDIT_OPS_PATCHABLE` is off:

- every stored comic normalizes to the same object as before (fingerprint goldens in `proEdit.contract.test.ts`);
- no `pageSpecHash` (or any other spec hash) moves: no Pro edit ever marks the art out of date;
- no client can write a Pro op or a Pro field (the server sanitizer refuses them until PE-SERVER);
- no UI: the client parts are stubs that render nothing.

**S1 integration** (on `integ/s1`; nothing visible changes):
- `studioApi.asCaps` copies `proMotion`, `proStickers` and `readerMotion` when the server sends them as booleans. The
  client therefore sees the three caps, though no Pro UI reads them yet.
- The B9 frame engine's split and join leave opaque layers as written (§7).
- `COMIC_READER_MOTION` follows the lead's rule (§1).
- The exit preset and ease names are accepted (§7).

**S2b (on `integ/s2b`, local until PE-0 is in production one deploy earlier; master plan §6 item 4):** PE-SERVER (S2):
server gate built, still behind `PRO_EDIT_OPS_PATCHABLE = false`. PE-MOTION-ENGINE, PE-FX, PE-LETTER, PE-COMPOSE,
PE-FONTS, PE-SHELL and PE-INSPECT are merged (§6); the parts `compose`, `kit`, `inspector` and `layers` are ready
(`proEdit.contract.test.ts` pins the list). With the switch off no client can write a Pro op or field (C-9): the Pro
controls in the inspector render but stay behind it. The lead decisions taken at the S2b integration are in §10, with
the invented numbers and designs to review before the flip.

**Release 4, dr-panelfix:** Fix one panel (§11). A drawn panel's quick fixes (hands, match the sheet, closer, brighter,
an expression, say what's wrong) redraw only that panel in the same hand, with the cost stated, Undo and History. They
are the Panel sheet's Fix tab on the Pages board (VIS-1, [direct.md](direct.md)), in the page editor and through the
Director. This is not behind the Pro switch: it is a paid
image step like an edit.

**Release 4, LAY-3:** Layout mode (§12). In the page editor, beside Lettering and Point & say, in Easy and in Pro: drag the
lines between panels, their corners and slants, draw a new panel on empty paper, and use the panel bar (Bigger, Split,
Join, Edge, More). On a drawn page every change re-crops the drawing for free and says honestly whether it still fits;
"Redraw panel 2 to fit" and "Redraw page 3 to fit" are direct asks with their price. Where composed pages are off for
the person, the editor is as it was.

Plan: the master plan, Program 2 (§2.1–§2.12). Packages after PE-0: PE-1 (S2) PE-SERVER, PE-COMPOSE, PE-FX,
PE-MOTION-ENGINE, PE-LETTER, PE-FONTS, PE-SHELL, PE-INSPECT; PE-2 (S3); PE-3 (S4); PE-4 (S5).

**What it is for:** one Easy | Pro switch on the same editor, document and undo stack. Pro adds layers, effects,
assets, numeric fields and an animation timeline anchored to reading beats. Every Pro edit is free software ("Free —
done by the editor, no AI cost"); "Pro" is never "paid".

## 1. Flags

| Env var | Cap | Default | Stages | Turns on |
|---|---|---|---|---|
| `COMIC_PRO_EDITOR_V2` (W0) | `caps.proEditorV2` | `admins` | off \| admins \| all | The workspace: header switch, docked inspector, numeric fields, Layers |
| `COMIC_PRO_MOTION` | `caps.proMotion` | `off` | off \| admins \| all | Easy Animate row, timeline, motion edits, "Export this page as video" |
| `COMIC_PRO_STICKERS` | `caps.proStickers` | `off` | off \| admins \| all | The Stickers tab (after D6, PE-LICENCE and the credits block) |
| `COMIC_READER_MOTION` | `caps.readerMotion` | `off` | off \| all (`on` = all) | Readers play the creator's motion |

**Production value of `COMIC_PRO_EDITOR_V2` (recorded 2026-11-13, R00 SF-3).** The lead checked that the D1
`backend_env` table has no `COMIC_*` row and that `api-proxy/wrangler.jsonc` sets no `COMIC_PRO_EDITOR_V2`, so the code
default (`'admins'`, `LIVE_FLAG_DEFAULTS.proEditorV2` in `shared/comic/capabilities.ts`) applies, unless a Worker secret
of that name overrides it; Worker secrets cannot be listed from here, so that last part is unverified. In practice:
admins get the Pro workspace (Layers, the docked inspector, numeric fields); everyone else gets the S2 editor, whose
Easy | Pro switch still opens the older Pro lettering panel (every lettering setting for a selected balloon, no Layers).
It is **not** "off" in production. The studio's Easy | Pro switch words its hint from the same flag (`ModeToggle.tsx`).

`server/src/comic/access.ts` reads them once per request (`proCapsFromEnv`, `shared/comic/capabilities.ts`). The client
reads only the caps (`asCaps` in `studioApi.ts`, then `proMotionOn`, `proStickersOn`, `readerMotionOn`). A bare `on` means admins only for motion and stickers;
reader motion has no admins stage (readers are not signed in), so a bare `on` (`true`, `1`, `all`, `everyone`) turns it on
for everyone and `admins` stays off (`readerMotionStage`, lead decision S1). Details and
rollout criteria: `docs/infrastructure/ENV_MATRIX.md`, "Comic Studio: Pro Edit".

`PRO_EDIT_OPS_PATCHABLE` (`shared/comic/ops.ts`) is a code constant, `false`: the package that flips it does so after
the PE-SERVER deploy (never in S2b; D1).
`FX_LAYERS_PATCHABLE` (`shared/comic/ops.ts`, `true` since fn-effects) opens effect overlays and `blend` to every client
ahead of the rest (§13).

## 2. The object model (`shared/comic/doc.ts`, all optional, never hashed)

| Object | Stored as | Behaviour (PE-0, then S2b) |
|---|---|---|
| Effect | `PageLayer {kind: 'effect', fx: {gen, v, seed, params}}` (`LayerFx`, ≤ `FX_LIMITS.fxBytes`) | Kept when structurally valid (`normalizeLayerFx`). 14 generators are registered (`fx/registry.ts`). Their drawings load lazily with `fx/generators.ts`: compose calls `import()` the first time a page holds an effect and before exports, and the Pro editor's pickers do the same. Until then `renderFx` draws nothing. An unregistered `gen@v` is inert. Nodes are fill-only paths, circles and rects in the 0..1 box (≤ 400 segments), drawn under one box transform; generators use `ctx.aspect` so marks keep their shape |
| Sticker | `PageLayer {kind: 'image', src: {lib: {pack, id, v}}}` (exactly one of `src.path` / `src.lib`) | Kept when well formed; resolves to `/library/<pack>/<v>/<id>.svg` (`libAssetUrl`); has no storage path, so GC, signing and History path homes skip it |
| Blend | `PageLayer.blend: 'multiply' \| 'screen' \| 'overlay'` | Kept on any kind; drawn (PE-COMPOSE) |
| Panel border | `PanelFrameBorder.style` (clean, rough, brush, double, dashed, wavy, jagged, film, bleed) + `seed` | Kept when valid; absent = today's clean line; drawn (PE-COMPOSE) |
| Motion | `Page.motion = {clips: MotionClip[] (≤ 48), camera?: {panelId, move}[], hold?}` (`shared/comic/motion/types.ts`) | `normalizePageMotion`: structural only, so a newer build's presets survive a rollback |
| Reader default | `ReaderSettings.motion?: 'on' \| 'off'` | Kept by `pickReader` when set; absent stays absent |
| Text styling | `LetterStyle.fillGradient`, `strokes` (≤ 3), `glow`, `warp`, `warpAmount` (`lettering/style.ts`) | Neutral `PRO_LETTER_DEFAULTS`. Drawn by PE-LETTER: glow as stacked strokes, gradient as a userSpaceOnUse linearGradient (mapped into each warped glyph's frame), ≤ 3 stacked outlines superseding textStroke, per-glyph warp for Latin and CJK editions; client writes only with `allowPro` (= `PRO_EDIT_OPS_PATCHABLE`). A stored one is kept on load (see "Rollback" below) |
| Bubble shapes, SFX effects, fonts | `PRO_BUBBLE_SHAPES`, `PRO_SFX_EFFECTS` (`style.ts`), `PRO_FONT_IDS` / `ProFontId` (28 faces, `lettering/proFonts.ts`; metadata `PRO_FONT_REGISTRY` in `lettering/fonts.ts`) | 6 Pro shapes and 5 S2 SFX effects draw (`DRAWN_PRO_SFX_EFFECTS`); `halftone_fill` is kept, not drawn, until S3; the Pro fonts draw (PE-FONTS). A client writes them only with `allowPro`; a stored id this build cannot draw is kept on load and `resolveLetterStyle` draws the cascade's value instead |
| Named styles | `LetteringStyle.named` (≤ 32, names ≤ 40 characters), `Line.styleId` (W0) | In the cascade between `doc.kinds` and `doc.speakers`; delete folds back (`foldNamedStyle`; refused calmly via `foldRefusal` when a fold would pass 2 KB); a reset keeps them. Client-writable only with `allowPro`. The server `line` op keeps a `styleId` that names a saved style while the switch is on and drops every `styleId` while it is off, as before PE-SERVER; the publication carries it |
| Looks | `PRO_LETTERING_PRESET_IDS` (16) beside the 8 | A stored unknown look keeps its patches and draws as classic |
| Rotation | `Balloon.rot`, `Balloon.minH` | Drawn; the tail tip stays on its point; a linked chain turns by its head's `rot`. Not gated (C-9) |

**Opaque passthrough (rollback, graft 1).** The server hydrates through `normalizeDoc` and writes the whole doc back, so a
rolled-back build would strip a newer build's layers for good. `normalizePageLayers` therefore keeps a layer of an
unknown kind exactly as written (valid `ly_…` id, a word for a kind, a valid box, ≤ `FX_LIMITS.opaqueLayerBytes`,
unsafe keys dropped). `isKnownLayerKind` is false for it; it is never drawn (`knownLayersOf`), never in the editor's
scene, never client-writable (the strict `normalizePageLayer` refuses it, so the sanitizer does) and the `layer` op
neither patches nor deletes it. This ships in PE-0 so it is in production one deploy before any effect or sticker
writer (§6).

**Rollback: what a newer build stored survives this one.** The same rule covers lettering: `normalizeDoc` calls the
lettering sanitizers with `{keepStoredPro: true}` (`normalizeLine` and the doc's `letterStyle`), which keeps the Pro text
keys, a Pro shape, SFX effect or font id and `letterStyle.named`, structurally checked. Client sanitizers never pass the
option, so a client still cannot store any of them. `resolveLetterStyle` skips a value this build cannot draw, so every
line draws exactly as before and the exhaustive records keyed by shape, effect and font only ever see drawn ids. An opaque
layer is also left as written by frame edits (`followFrames`) and panel removal, and no inverse ever patches one, so the
server accepts the undo.

**Load bounds vs write bounds.** The load normalizers apply only the plan's own bounds (48 clips, 12 keys, at −2000..10000
ms, dur 100..4000 ms, repeat 0..20, 3 strokes, 32 named styles, one camera move per panel) and the byte budgets
(`MOTION_LIMITS.pageBytes`: clips past it are dropped from the end; `FX_LIMITS.fxBytes`; `FX_LIMITS.opaqueLayerBytes`).
Every other number is kept as stored when finite (sign checks only), and text as stored. The bounds PE-0 invented (marked
"WRITE, LEAD TO CONFIRM" in `limits.ts`: key ranges, `holdMaxMs`, `paramsPerClip`, `paramTextChars`, `paramsPerFx`,
`strokeWMax`, `glowSizeMax`, `warpAmountMax`) belong to the PE-SERVER sanitizer and the players, so S2 can change one
without another load-side deploy.

**Dangling targets are inert.** A clip whose target is gone is skipped by every player, so undoing a delete brings the
animation back. `normalizeDoc` prunes a clip (or camera move) only when its target is absent from the whole document,
trash included (`pruneDanglingMotion`).

## 3. Ops (`shared/comic/ops.ts`, `undo.ts`)

- **`layer` (existing)** carries `fx`, `src.lib`, `blend`; the border style rides `page_frames`. No new op for objects.
- **`{op: 'motion', pageId, id, patch: MotionClipPatch | null, index?}`** upserts (null clears an optional key) or
  deletes one clip.
- **`{op: 'page_motion', pageId, patch: {camera?, hold?} | null}`** replaces the camera list and/or the hold; patch null
  clears both (the clips stay).
- Both sit in `PRO_EDIT_OPS`, behind `PRO_EDIT_OPS_PATCHABLE = false`, and are in `INVERTIBLE_OPS` and `KNOWN_DOC_OPS`
  from day one (an old tab that receives one refetches). Each has an exact inverse in `undo.ts`.
- **Server gate (PE-SERVER):** `motion` / `page_motion` go through `server/src/comic/sanitize/motion.ts` (registry ids
  and schemas, clamps, 12 keys, 48 clips, 16 KB page, 256 KB doc, ≤ 3 Hz per clip and per page). A batch that holds a
  motion op is checked as it will be stored (`motionPatchScreen`), but only on the pages its motion ops touch and only
  against the page-wide maximum; a batch without a motion op is not screened at all (§7, "The flash and size screen").
  A batch that would lose a clip it did not delete (the op's
  49th-clip skip or `normalizePageMotion`'s 16 KB trim from the end) is refused; only targets, start panels and camera
  moves the batch adds or changes must be on the page (dangling stored values are inert).
- `'motion'` is in `PAGE_OBJECT_KEYS`: the generic `page` op strips it.
- `page_duplicate` renames the copy's motion: line targets through its line map, panel targets, `at.panelId` and camera
  moves through `remapPanelIds`; layer ids stay (unique per page).

## 4. History, editor scene, seams

- `history/touched.ts`: `motion` / `page_motion` touch `page:<id>` and are the editor's when a job writes them;
  `resolve_conflict` is in `AI_ACTIONS` (the director's held-back changes, applied on "Use the director's").
- `history/describe.ts`: moments `effects`, `stickers`, `motion` ("changed the animation on page 2") and
  `proEditLabel(doc, op)` ("Added speed lines", "Animated “BOOM”: Shake", "Removed the animation from panel 2").
- `editor/scene.ts`: effects and stickers sit in the overlay bands (lettering always on top); `layerWord` names them.
- Effect names come from `fx/names.ts` (`FX_NAMES`, `fxName`; metadata only). The editor scene and History import it,
  never `fx/index.ts` or `fx/registry.ts`, so generator code never follows into those bundles (a source scan holds it).
- Shared modules with final names: `shared/comic/{fx,motion,assets,pro}/{types,index}.ts`, `fx/registry.ts`
  (`FX_GENERATORS`: 14 generators with names, groups and parameter schemas, frozen all the way down; the barrel carries
  these schemas only), `lettering/proFonts.ts`. `renderFx` dispatches to drawings registered by `fx/generators.ts`,
  which is never imported by the barrel or statically by anyone (a source scan holds it). It reads parameters through
  `fxParamsOf` and memoizes by (gen, v, seed, aspect, params). Drawing helpers are in `fx/draw.ts` (Pro chunk). The
  library's seeded geometry is in `fx/seed.ts`, the only fx module the library shim and the reader reach. `FX_PRESETS`
  (42 named presets: lines 6, bursts 8, emanata 12, atmosphere 6, borders 10) live in `fx/generators.ts`. The barrel
  exposes the modules as `comic.fx`, `comic.motion`, `comic.assets`, `comic.pro`.
- Client stubs: `components/comicstudio/{compose,render}/index.ts` and
  `components/comicstudio/editor/{kit,inspector,layers,assets,animate,stage}/index.ts`, each `part: {id, ready}`. After
  S2b `compose`, `kit`, `inspector` and `layers` are ready; `render`, `assets`, `animate` and `stage` are still stubs
  (S3). The shell mounts a part only when it is ready and its flag is on.
- Limits (`shared/comic/limits.ts`): `MOTION_LIMITS` (48 clips, 12 keys, 16 KB per page, 256 KB per doc, ≤ 3 Hz
  flashes), `FX_LIMITS` (1 KB per effect, 400 segments, 2 KB opaque layer), `PRO_LETTER_LIMITS`.

## 5. Contract tests

`shared/comic/proEdit.contract.test.ts` (and `server/src/comic/proEdit.server.test.ts`): stored fixtures normalize
deep-equal; `pageSpecHash` goldens unchanged; every new op followed by its inverse returns the original document; a
duplicated page carries renamed motion; the `page` patch strips `motion`; an unknown layer kind round-trips and is never
drawn; `PRO_EDIT_OPS ∩ CLIENT_PATCHABLE_OPS = ∅` while the switch is false; the Pro ops contain no spend action; a
source scan (TypeScript AST) proves `components/comicstudio/editor/**` (and `compose`, `render`) never imports
`editActionFor` and never calls `studio.act`; the server refuses every Pro op and field a client could send.

## 6. What each later package fills in

| Package | Fills |
|---|---|
| PE-SERVER (S2) | **Done** (behind `PRO_EDIT_OPS_PATCHABLE = false`): `sanitize/motion.ts` (registry ids, clamps, 48 clips, 12 keys, 16 KB per page, 256 KB doc budget, ≤ 3 Hz, target on the page after the batch: `motionPatchScreen`); `layerPatchOf` accepts `fx` (registry + `fxParamsOf`), `src.lib` (catalogue), `blend`, border style, and refuses unknown kinds; lettering keys, `named`, `styleId`; `reader.motion`; `publicLayers` / `publicMotion` / `layoutGeometryOf`. Also: lib triples are refused calmly until PE-ASSETS; with the switch off a client may re-send layer `kind: 'effect'`, `fx`, `blend` and `src.lib` only when they equal the stored JSON of the same layer id (A1, lead decision D1), and stored Pro lettering is kept on an inverse; the border look is carried through with the switch off; `reader.motion` is accepted on, and re-asserted off; the publication carries fx, `src.lib`, blend, the border look and `styleId`; page motion is published, and counted in the fingerprint, only while `COMIC_READER_MOTION` is `all` (`snapshot.ts` `readerMotionPublished`, lead decision D2); turning it on shows comics with motion as changed until they are republished |
| PE-FX (S2) | **Done:** 14 generators, 42 named presets, `FX_NAMES` per generator. `library/procedural/textures.ts` re-exports the moved seed, speed, focus, bokeh and rain code from `fx/seed.ts`. Tones and paper are PE-TONES's (S3). (The plan row said 36 entries; the 42 presets are on the D5 review list, §10) |
| PE-MOTION-ENGINE (S2) | **Done:** `motion/{beats,easing,presets,sample,reduced,budget}.ts` — `pageBeats` (the export's beats, golden-tested), every `EASE_IDS` curve, one pure curve + param schema + flash count per preset and camera move, `sampleAt` / `planMotion` / `samplePlan` (anchored to beats, keys override channel by channel, dangling inert, chain keyed by head, write bounds clamped at draw time, ≤ 3 Hz guard), Calm/reduced/poster readings, byte and flash budgets for PE-SERVER; `words.ts` label leaf; ≤ 3 Hz verdict per target and per panel area (visibility: opacity, reveal, collapsing scale) |
| PE-LETTER (S2) | **Done;** client acceptance behind `allowPro`: draws the Pro text styling, shapes and SFX effects, the 16 Pro looks, named styles in the cascade, rotation and minimum height (§2) |
| PE-FONTS (S2) | **Done:** `PRO_FONT_IDS` (28 faces), self-hosted Noto (no Google CSS2), lazy face tables (`fontFiles.ts` `LAZY_FONT_FILES`, each wait bounded by the caller's timeout) and the picker sprite (`fontSpecimens.ts`, under 60 KB; regenerate with `npx tsx scripts/build-font-specimens.mjs`). Lead decisions at the S2b integration: **D15** keeps the six CJK weights (the deploy stays within the Pages limits of 20,000 files and 25 MiB per file); **D16** the new packages come only through `package.json` and the lockfile (no npm install, ci or prune against a shared tree; the integration worktree used its own node_modules overlay) |
| PE-COMPOSE (S2) | **Compose part ready:** one page node tree for screen, print, PNG, PDF, ZIP; effects via `renderFx` with drawings loaded lazily through compose's `setFxLoader` seam (exports and print await it); stickers via `libAssetUrl`; blend as mix-blend-mode / globalCompositeOperation, composited once per layer through one pooled buffer (`docs/features/pro-pages.md` §9, B1 composition; lead decision D18) |
| PE-SHELL, PE-INSPECT (S2) | **Done:** the Easy \| Pro switch and the Pro workspace (§8); the docked inspector and Layers (§9) |
| PE-ANIMATE, PE-ASSETS, PE-STAGE, PE-PROPS (S3); PE-STICKERS, PE-READER-MOTION (S4) | the remaining client parts |
| S2 integration | **Done at S2b:** `conflicts.ts` keys `motion` per clip and `page_motion` per page (camera moves and hold); the history property tests run over random books with page motion. **Not in S2b:** flip `PRO_EDIT_OPS_PATCHABLE` (the lead, after the PE-SERVER deploy), and the dangling-motion prune (§7, lead decision D3), both in the package that flips the switch |

## 7. Known limits (PE-0, amended in S2b)

- **Accepted by the lead (S1), as named:**
  - the exit preset names: `EXIT_PRESET_IDS` mirrors the entrances (pop-out, fade-out, slide-out, zoom-out, drop-out,
    ink-wipe-out);
  - the ease ids: `ease`, `enter`, `spring`, `linear`, `in`, `out`, `in-out`, `damped`;
  - the reader-motion rule (§1).
- **Lead to confirm (invented by PE-0; the plan names none):**
  - the write bounds in `limits.ts` (`holdMaxMs` 10 s, `paramsPerClip` 8, `paramTextChars` 32, key ranges ±1 / 0..8 /
    ±720°, `paramsPerFx` 16, FX `paramTextChars` 32, `strokeWMax` 0.3, `glowSizeMax` 0.5, `warpAmountMax` 1). The load
    path never applies them (§2), so changing one needs no extra deploy;
  - `CALM_EXCLUDED_PRESETS` adds `jitter` (a shake) and `blink` (a flicker) to the plan's shake, flicker and zoom-punch;
  - the Layers note copy `LETTERING_ON_TOP_NOTE` (§2.4 gives no words);
  - `proEditLabel` quotes a line with the house curly quotes (“BOOM”) where §2.3's example uses straight ones.
- **PE-MOTION-ENGINE amendments (S2b):**
  - Amendment 1: the `sy` channel.
  - Amendment 3: visibility counts as a flash (opacity, reveal, collapsing scale), read with the one-second-window rule,
    summed per drawn target and per panel area (lead decision D4 confirms it as built).
  - Amendment 4: the ≤ 3 Hz guard holds visibility (the opacity hold over 3 Hz).
  - Amendment 5: playback follows `MOTION_PRESETS[id].role`; the stored role is ignored.
  - Amendment 6: `'reveal'` anchors on panels and overlays mean panel start + 450 ms (`REVEAL_LEAD_MS`); a `'panel'`
    anchor without `panelId` uses the target's own panel; chain members are timed from the head.
  - Amendment 8: the poster drops exits; under reduced motion entrances and exits jump at their start and the rest is
    off; `explicitPlay` overrides reduced motion.
  - Amendment 12: entrances and exits play once.
  - Amendment 13: flicker is seed-free, so the server's seed-0 count bounds every player.
- **Dangling motion and reloads (latent until S2 writes motion).** Ops never prune a clip whose target is deleted (so undo
  brings the animation back), but `normalizeDoc` prunes one whose target is gone from the whole doc. Every reload does
  that: the server hydrate (`store.ts`), a client refetch and History's `joinSections`. Once motion is writable:
  - the History invariant I5 (`history/apply.ts`, "normalizeDoc(after) deep-equals after") fails for a doc that holds a
    dangling clip;
  - a client that refetches drops the clip while the server's session doc keeps it;
  - undo after a reload no longer brings the animation back.
  **Lead decision D3 (S2b):** prune in the deleting op (line, `panel_remove` and layer deletes, and a trash purge, emit
  the clip removal and the inverse restores it), so History stays exact and the target check stays strict. It is not
  built in S2b: the package that flips `PRO_EDIT_OPS_PATCHABLE` builds it first. The random-book case with motion is in
  the history property tests (S2b). The dangling-targets test in `proEdit.contract.test.ts` and PE-SERVER's pinned test
  keep today's behaviour.
- **Undo after a rollback: mostly closed by PE-SERVER (re-assert).** Still lossy: re-adding a deleted Pro-styled line
  or a deleted effect/sticker overlay, undoing a lettering reset or a `line_style` replace that dropped the Pro keys,
  and (switch off) undoing `panel_remove` of a styled panel.
- **Undo of a lettering edit on a newer build's look (fixed at S2b-INT):** every `letter_style` inverse is a reset, then
  the stored look with its base, kinds and speakers. The shared op used to drop that restore when the look was an id this
  build does not know (kept on load), so one undo after a rollback reset the comic's whole lettering to classic. The op
  now applies any well-formed stored look id (`isStoredLookId`, `lettering/style.ts`); which look a client may send stays
  the server's call (a pickable look, or the doc's own stored one re-asserted). Pinned by `proEdit.contract.test.ts` and
  `server/src/comic/sanitize/lettering.pro.test.ts`.
- **The flash and size screen sees only motion batches (latent; for the package that flips the switch).**
  `motionPatchScreen` returns early when a batch has no `motion` / `page_motion` op, and checks only the pages those ops
  touch. But a page's flash count also depends on non-motion state: a line's panel (`line_move`, `panel_remove`'s
  `linesTo`), chain heads (`balloon` / `balloons` `linkTo`) and an overlay's clip panel (`layer` clip), and
  `page_duplicate` copies a page's motion, so repeated duplicates can pass the 256 KB doc budget. `checkPage` also
  compares only the page-wide maximum, so on a page already over 3 Hz (a newer build's motion) a batch can push a second
  target or panel area past the limit. The S2b review confirmed both gaps with the switch flipped as `motion.test.ts`
  does it. Today nothing can store motion (`PRO_EDIT_OPS_PATCHABLE` is false and the screen is not registered), and every
  player holds opacity over 3 Hz at draw time. **On the flip package's checklist, next to D3:** drop the early return;
  for every page with motion in the doc before or after the batch, compare `pageFlashCheck` before and after and refuse
  when any target or region over the limit afterwards flashes faster than before (the `targets` and `regions` lists,
  not the page maximum); always run the `docMotionBytes` check; return the screen from `patchScreens()` whatever the
  switch says (it is not a sanitizer); tests in `motion.test.ts` for `line_move`, balloon `linkTo`, `layer` clip and
  `page_duplicate`.
- **Named styles (PE-LETTER):** trashed lines that use a deleted named style keep the link (and draw without it if
  restored). `Line.styleId` was not kept by the server `line` op or by the publication on PE-LETTER's branch (its notes
  19-20); PE-SERVER and the S2b integration close both: the `line` op keeps a link to a saved style while the switch is
  on, and a published linked line resolves the studio's lettering.
- **An opaque layer clipped to a panel (fixed in S1):** the B9 frame engine's split and join (`editor/frames.ts`) now
  loop over `knownLayersOf(page)`, as `panel_remove` and frame edits already did. They never emit a `layer {clip}`
  patch for an opaque layer, which the server would refuse. An opaque layer's lock never refuses the edit (frame edits
  never move one), and known overlays still follow their panel. Pinned by `shared/comic/editor/frames.test.ts`.

## 8. The Easy | Pro switch and the Pro workspace (PE-SHELL)

Behind `COMIC_PRO_EDITOR_V2` (`caps.proEditorV2`); with the flag off the editor is exactly today's (the flag-off DOM is
pinned by `board/PageEditor.flagOff.test.tsx`).

- **The switch** (`editor/ProModeSwitch.tsx`, in the editor header): a view, never an op. It is the one Easy | Pro
  switch with the flag on; the floating and sheet lettering inspectors draw none of their own.
- **D7, phones:** a phone shows Easy until `useStudioMode`'s `comicstudio.mode` holds a choice, then follows it; there is
  no second key (`editor/useProEditor.ts` `editorViewFor`).
- **Coach tips:** `comicstudio.editor.proTips` is a JSON array of dismissed ids; tips only point at reachable panels and
  come back from `?`.
- **Layouts** (`editor/ProWorkspace.tsx`): docked from 1024 with a fine pointer (rail, canvas, docked inspector:
  Properties | Layers | Assets | AI), the 280 px Layers / Assets rail on the left at 1440 (only while a part fills it),
  the 768 tool row with a Layers / Assets drawer and the inspector sheet capped at 40%, and on phones a Layers sheet above
  the thumb bar (a side sheet in landscape).
- **Tools and keys** (`editor/keys.ts`, `editor/shortcuts.ts`): V T B S U M H Z pick Select, Text, Balloon, Sound effect,
  Shapes, Mark up (the area marker: a box or a circle for Edit with AI), Hand and Zoom; P turns on Point & say (pins with
  words on the art, VIS-3, `docs/features/direct.md` §12); Shift+P switches Easy | Pro; `?` opens the shortcut sheet; Tab / Shift+Tab walk the
  balloons in reading order; Cmd+A selects every balloon; R / Shift+R rotate 15°.
- **Parts contract:** each part is `{part, loadPanel, Panel, samples}`; `selectLayers` selects from the Layers panel; Edit
  lettering opens the lettering inspector; the arrow fix; the height floor (`minH`).
- **The lazy split:** the workspace, tool rail and Pro panels load through the `editor/proLazy.ts` doors only while the
  flag is on, so the Easy path and the reader download no Pro editor code.
- `PRO_EDIT_OPS_PATCHABLE` is unaffected: the shell writes no Pro field.
- **Lead decision D17 (S2b):** PE-SHELL's Easy-path budget is accepted for S2b. PE-SHELL measured the PageEditor chunk
  at +3.2 KB gz (within the 5 KB budget) and the studio route at +8.3 KB gz with the flag off; the remaining work goes
  to PE-SHELL-2 (S3), with PE-QA pinning the numbers.
- **The S2b re-measure (verify step, production build of 85ac6bca against 99b870c4, gzip -9):**
  - eager first load (the entry's static closure, 3 files): 278,505 → 301,800 B gz, **+23.3 KB** (+77.8 KB min). It is
    not PE-SHELL's: tailwind-merge (in the lazy DictationButton chunk at 99b870c4) and 17 `components/ds` modules moved
    onto the critical path through `App.tsx` (`cn`, Button, EmptyState, ErrorState, LoadingState, ToastHost), DS-3's
    eager AuthPage and DS-2's StaticSiteHeader. D17 does not cover it. **Lead decision D17b (the S2b release):** the
    growth is accepted for this release with the ceiling pinned (`tests/config/platformChunks.test.ts`), so nothing
    grows it unseen; the cut (AuthPage lazy, ToastHost and Toast through a dynamic import, AppLoader on plain classes,
    clsx-only `cx` in eager chrome) is scheduled as a later performance package;
  - merging production's three releases into S2b (the Comics home, the slim database reads, the share-page
    permissions): the eager first load went from 303,837 to 308,786 B gz, **+4.9 KB**, on a production build of the
    merged tree. By rendered code: `hooks/useProjectManager.ts` about +14 KB and `services/db.ts` about +9 KB (the
    card projection, the full-state load on open and the save guards), `ComicsHeader` with its routing and lockup
    about +8 KB (App draws it on the comics host's sign-in, Privacy, Terms and Library), `App.tsx` +2 KB, the
    public-page recipes in `studioDesign.ts` +2 KB, and the token `WaitlistForm` −4 KB. All of it already ships on
    production. The ceiling rose by the measured amount only, 306,000 → 310,950 B. **Lead decision D17c:** those
    numbers came from a build machine whose installed packages had drifted from the lockfile
    (`@supabase/supabase-js` 2.95.3 installed, 2.118.0 locked). CI, which installs from the lockfile, measured the
    same tree at 323,097 B (`index.html`) and 328,552 B (`live.html`): about 14.3 KB more on both entries. Production
    already ships 2.118.0, so this is not growth from the release. The ceilings are re-pinned to the CI measurement
    plus the same ~2 KB (325,300 and 330,850 B), and a ceiling is only ever set from a lockfile-exact build;
  - the ComicStudio chunk: 160,381 → 152,941 B gz, **−7.4 KB** (studioDesign moved into the eager chunks);
  - the ComicStudio route beyond the first load: 702,517 → 736,218 B gz, **+33.7 KB**, 62 → 72 files. Of the 82.6 KB of
    new rendered modules on the route, `editor/*` is 13.5 KB, compose 17.1 KB, `panelize/compose` 13.0 KB and settle
    24.7 KB; PE-SHELL's own share is the `editor/*` part plus ProModeSwitch;
  - the public reader route (PublicComicReader beyond the first load): 290,382 → 307,337 B gz, **+17.0 KB**
    (ComicPageView +16.9 KB gz), 28 → 32 files. No budget covers it.
  PE-QA (S3) pins an Easy-route budget and a reader-route budget in `tests/config/platformChunks.test.ts`.
- **The reader chunk keeps a little editor glue (accepted, option (a) of the S2b review).** BalloonLayer is in every
  reader's first load through ComicPageView, and it keeps the rotate and height commit glue (`commitOne`,
  `commitRotate`, `naturalHeight`, the drag state) and the Tab / Cmd+A cycling (`editor/readingCycle.ts`, 264 B). It
  holds no Pro field, no motion engine and no effect generator; only the transform kit (`editor/balloonTransform.tsx`)
  is lazy. So the string 'Reset balloon height' is in PublicComicReader and ComicReaderView. PE-QA's reader marker
  check points at 'rotate-handle', 'ProWorkspace', 'data-pro-tool', 'easeOutBack' and 'camera_push' (all 0 in the
  reader today), not at 'Reset balloon height'. Moving the glue into the kit (option (b)) is PE-SHELL-2's.

## 9. The docked inspector and Layers (PE-INSPECT)

- **The Properties tab:** the kind row with keys 1-6; typed X/Y/W/H/rotation in % or mm/in; typed size, tracking,
  leading, border, padding, tail width and opacity. A typed value always goes to the balloon it was typed for.
- **Align** to the selection, panel or page; one balloon aligns to its panel. Distribute across or down. Copy / Paste
  style with Cmd+Alt+C / V.
- **Behind `PRO_EDIT_OPS_PATCHABLE`:** gradient, 3 outlines, glow, warp (`WARP_SCRIPT_NOTE` outside Latin and CJK),
  6 shapes, 5 SFX effects, Pro fonts, Pro looks and saved styles (save, use, update, rename, duplicate,
  delete-folds-back).
- **Empty state:** the comic's lettering style and the page facts ("N with a set position").
- **Layers** (`editor/layers/LayersPanel.tsx`): front band first; reading-order groups for every panel, empty groups
  included as drop targets; the eye hides in this view only; lock; drag or Alt+Up/Down to restack; drag or
  Alt+Left/Right for `line_move`; overlay rows select; touch checkboxes; the "Director is editing" badge (an icon on
  touch); a polite live region.
- The Pro half is a lazy chunk (`lettering/pro/*`, `lettering/proStyleOps.ts`).

## 9a. Where the lettering inspector goes (fx-editor, 2026-11-26)

The lettering inspector never covers the page. `editorLayoutFor` (`mobile/editor/editorModel.ts`) names its presentation
in `EditorLayout.inspector` (the one field; the old `compactInspector` flag is gone), and the page editor reads only
that. Flag on or off, Easy or Pro, the same rule holds; the Pro workspace's own inspector part (Properties tab, the 768
tool row's sheet) keeps its place.

| Layout (`editorLayoutFor`) | When | Lettering inspector | Page tools while a balloon is selected |
| --- | --- | --- | --- |
| `phone` | narrower than 600 px | bottom sheet; the page holds still and slides up only when the selection would sit under it | hidden (the toolbar's Tools brings them back and puts the sheet away) |
| `tablet-portrait` | portrait, below 1024 px or touch (iPad Pro portrait too) | bottom sheet standing on the tools handle (`TOOLS_HANDLE_CSS`), centred at 720 px at most, capped so the page keeps 45 % of the whole screen (`inspectorSheetMaxHeight`, measured to the handle's top); same page rule | collapsed to their 44 px handle; the handle puts the inspector away and opens them; they come back as they were on deselect |
| `desktop` (the aside) | landscape from 600 px wide and 480 px tall (tablets in landscape, desktops, a 900 × 700 window), or a portrait window at least 1024 px wide with a mouse | docked in the Page tools aside, first, in place of the comic's lettering styles (`data-presentation="aside"`): its own close button, free footer and (flag off) Easy \| Pro switch | the aside, which gets the lettering styles back on deselect or close |
| `phone-landscape` | shorter than 480 px | floating beside the page's bounds (`placeBeside`: right, else left, else the roomier side narrowed to 260 px), inside the editor | the side sheet as it is; collapsed to its tab with less than 260 px free beside the page (zoomed in, a wide page: `roomBesidePage`), it opens for the selection and the panel sits over it, then collapses back when the panel closes |
| `fold-book`, `fold-tabletop` | two screens | floating on the tools screen, beside the page | the tools screen as it is |
| Pro docked workspace (≥ 1024) | the Pro view with the inspector part | the Properties tab (unchanged); while the part loads, floating inside the dock column | the dock |
| Pro 768 tool row | the Pro view with the inspector part | the Pro inspector sheet (≤ 40 %, unchanged) | collapsed to the handle under it |

`placeInspector` (beside the selection) stays only as a safety net: with the side sheet open there are always about 300 px
beside the page, and the other floating layouts (foldables, the Pro dock's stand-in) keep the page outside the panel's
bounds.

The balloon menu and the inline text editor are the one surface while they are up: a layered inspector (the sheet, the
floating panel) steps out for them and comes back after. The aside dock is in the page flow, under neither, so it stays:
the comic-wide style tiles never come back under a balloon that is still selected. A tablet's Page tools stay collapsed
to their handle through them too, and the stage keeps its inset (nothing springs up behind the menu or the keyboard).

A line picked in the Page tools' own script (its row, a field in it, Add line) selects its balloon, but the person is
working in the tools: under a layered presentation the panel waits, so the tools and the field being typed in stay (the
sheet on phones and tablets in portrait would take the tools' place; the floating panel's room on a landscape phone and a
foldable is the tools' own column). A tap on the balloon on the page (or the phone's Lettering button, on the rail too)
opens it. Docked in the aside, the panel takes the styles' place as usual, and the row picked holds still on screen (the
aside never jumps up to the panel for a pick made in it, also when the panel had been put away for the last balloon; a
balloon picked on the page still brings the panel into view).

On a landscape phone the floating panel's room starts at the stage column: it never covers the toolbar rail (Move /
Point & say, Undo, Lettering, Tools). The tablet's lettering sheet has hairlines on three sides, as the tools sheet it stands
on, and a drag up from the collapsed handle keeps the home-indicator inset under the handle row (the sheet's top follows
the finger from the first pixel).

Keyboard: Esc inside the inspector (or its close button) closes it, keeps the selection and puts focus back on the
balloon; F6 moves between the selected balloon and the inspector (`aria-keyshortcuts="F6"`); a status chip (crowded,
dense, overflow, too much text) or the balloon menu's "Style…" moves focus into it. Selecting on the balloon itself
never takes focus away (the arrows keep nudging).

The editor's focus trap (`useFocusTrap`, `board/ui.tsx`) wraps only at controls Tab can reach (`tabReachable`): the
tablet's Page tools, collapsed under their handle, stay mounted but `hidden` and `inert`, so Tab from "Show page tools"
wraps to the header and never leaves the modal editor.

**The four modes** (`board/EditorAreas.tsx`): the editor opens on **Layout** (a page with something already picked opens
on that thing's mode) and has one row of four, in Easy and in Pro: Layout (the panel handles on the page, Make panels
editable, the rows in words), Pictures (Point & say, Edit with AI, the page's actions, checks and versions), Words (the
lettering tools and styles, the script) and Effects (the overlays). The tools beside the page are the mode's own. The mode
follows what is in hand: a balloon taken in any mode goes to Words, an overlay to Effects, a pin to Pictures. A page that
is not drawn yet keeps its one priced draw action in every mode. The mode is the editor's own state, never a step in the
browser's history, so Back still closes the editor. In Pro the dock follows the mode: Pictures is the AI tab; Layout and
Effects take Properties' place until something is picked. The zoom control (minus, the drawing's own percent, plus, Fit)
stands at the canvas's foot, except on a phone at fit. On a phone the modes have a row above the toolbar, and in Layout
the tools sheet waits until it is asked for, because the panel bar stands there.

Chrome above a phone (fx-editor): it is one line of one height in every mode, so a change of mode never moves the page. The tools
(the four modes, Hide lettering, + Speech … Tidy, Easy | Pro) scroll sideways in `editor-tool-line`, never under 40 % of
the line, with the "there is more" fade on a clipped edge (`useEdgeClip`, `edgeFadeMask`); the warning chips, Fix edges,
undo / redo and the language switch hold a fixed slot at its end (`editor-tool-status`) that never scrolls away (the chips
truncate first). A touch tablet in portrait opens with the Page tools collapsed to
their handle unless the person opened them last time (`cs.editor.tools`), so the page keeps at least 60 % of a 768 × 1024
screen. The touch hint is one line inside the canvas (never above the stage, so it moves nothing), and the hint for the
current mode (+ Speech, Point & say) shows there too. It lets every tap and drag through to the page under it (only "Got it"
is a target), and while the zoom controls show at the canvas's foot it stands clear above them (`canvasHintBottom`).
"Got it" is remembered per account (`cs.coach.editor:<account>`, the device key when signed out; storage in try/catch).

Tests: `board/PageEditor.presentation.test.tsx` (presentation per width, focus and the trap at the collapsed handle, the
landscape side opening for the panel and the rail kept clear, the dock and the collapsed tools through the menu and the
text editor, a line picked in the script on a phone, a tablet, a landscape phone, a foldable and the aside, tablet chrome and its status slot, the hint
over the page and above the zoom controls), `lettering/LetteringInspector.test.tsx` (`placeBeside`, `roomBesidePage`), `lettering/letteringFixes.test.tsx`
(the sheet cap), `board/ui.test.tsx` (`tabReachable`), `mobile/editor/editor.test.tsx` (the handle and a drag up from it), and the
`editor-inspector` layout check (`tests/e2e/helpers/layoutAsserts.ts`) on the layout smoke's balloon-selected scenes at
768, 1024, 1180, 1280 and 1440 plus the 768 × 1024 touch-tablet scene.

## 10. Lead decisions at the S2b integration (2026-11-12)

- **D1 (a):** PE-SERVER's switch-off re-assert of layer fields stays as built (§6). `PRO_EDIT_OPS_PATCHABLE` stays
  `false`.
- **D2 (a):** page motion is published only while `COMIC_READER_MOTION` is `all`; the flag stays `off` until
  PE-READER-MOTION (S4) (`docs/infrastructure/ENV_MATRIX.md`, Pro Edit).
- **D3 (a):** dangling motion is pruned in the deleting op, built by the package that flips the switch (§7).
- **D4 (a):** the flash rule as built (§7, amendment 3). Where the server screens it is not yet complete (§7, "The flash
  and size screen"); that is on the flip package's checklist.
- **D5 (a):** the invented numbers and designs are confirmed for S2b. None is writable while the switch is off.
  **To review before the flip** (in the package that flips `PRO_EDIT_OPS_PATCHABLE`):
  - PE-MOTION-ENGINE build amendment 11: the preset defaults and the flashing defaults (≤ 3 Hz);
  - PE-SERVER build risk 5: the write bounds `holdMaxMs`, `paramsPerClip`, the key ranges and `paramsPerFx`, now
    enforced by `sanitize/motion.ts` (with PE-0's other invented bounds, §7);
  - PE-COMPOSE build amendments 4 and 5: the nine border looks; line shapes, radius, `strokeW` and image stretch;
  - PE-LETTER build amendment 1: its four extra looks (superhero, fantasy, comedy, zine);
  - PE-FX build amendment 1: 42 named presets where the plan row said 36.
- **D6 (a):** the new files outside the packages' Owns are granted: `shared/comic/motion/words.ts`,
  `shared/comic/fx/draw.ts`, `components/ds/overlayLayer.ts`, PE-SHELL's new editor files, PE-INSPECT's
  `lettering/pro/*` and `lettering/proStyleOps.ts`, and PE-FONTS's generated `fontTables/*` and `fontSpecimens.{ts,png}`.
- **D7 (a):** the test edits outside the Owns are accepted.
- **D15 (a), D16 (b):** the PE-FONTS row in §6.
- **D17 (a):** §8.
- **D18 (a):** `docs/features/pro-pages.md` §9 (B1 composition).

## 11. Fix one panel (dr-panelfix, release 4)

**What the person gets.** A drawn panel can be fixed on its own: it is drawn again in the same hand and pasted into a
copy of the page, a new version. The lettering stays exactly as it was, and Undo puts the earlier take back.

**Where.**

- **Pages board:** a drawn page card has **Change a panel** (VIS-1; it was "Fix a panel"). It turns on a layer over
  the art with a target on every panel (`PanelPickLayer`). A tap opens that panel's Panel sheet, and these quick fixes
  are its **Fix** tab ([direct.md](direct.md)); the thin host that showed them alone (`PanelFixHost`) is gone. A panel
  without checked edges can still be directed for free; its Fix tab gives `panelEditBounds`'s reason once, with **Open
  the page** to mark an area there. Clicks inside the layer never open the editor, and Escape on a target leaves pick
  mode with focus back on **Change a panel**. Compact cards (a phone's default two columns) have it too ("Tap a
  panel."), with the sheet as a bottom sheet.
- **Page editor:** choosing a panel under **Where** offers **Fix panel N** under the edit box, after "Mark an area
  for a local edit", when that panel's edges are checked: it opens the Panel sheet on its Fix tab (VIS-1's one way into
  a panel), where the quick fixes sit beside the panel's "Changed since drawn" bar and its Redraw panel N. Otherwise the
  scope line under **Where** gives the reason once.
- **Director:** "fix the hands in panel 2 on page 3" offers the `fix_panel` tool (Director group `layout`,
  `server/src/comic/tools/layout.ts`; its one `when` is a drawn page plus shared `PANEL_FIX_HINT_RE`). A fix the
  Director starts always waits for Approve (gate reason `redraw`): the card quotes it in the person's money words.
- **The reader:** no entry here. A tap there turns the page. The owner's storyboard (planned pages) has "Direct this
  panel" instead (VIS-1); a planned panel has nothing drawn to fix.

**A page shown in its frames** (`artMode: 'panels'`: drawn into its layout's cells, or made editable). Each frame shows
its panel's cut of the drawing, so a fix inside that cut is exactly what the frame shows. A panel there can be fixed
when its cut is confirmed: the layout guide's cuts on a page that followed its cells (ok or loose; page-compositions.md
§ 11), or cuts the person confirmed. Its target on the board and its dashed outline in the editor sit on the frame the
person sees (shared `panelShownBox`); the fix changes the cut. Each case that can't is refused in words (the Panel
sheet's Fix tab and the editor's scope line; the panel can still be directed), with "Mark an area" as the way: a shaped cell ("This panel is not rectangular."), a page whose guide said off or whose cuts need
review, a panel showing its own or a repositioned picture, and cuts the app only estimated, detected or read from the
page check ("This panel's edges on the drawing aren't confirmed yet."). A page made editable keeps its cuts' source, so
it is fixable when they were the person's or the guide's.

**The quick fixes** (`components/comicstudio/layout/PanelFixes.tsx`, one self-contained component in a lazy chunk;
props `studio, pageId, panelId, byok, prices`). The chips come from shared `quickFixesFor` in this order:

| Chip | Mode | Sends |
|---|---|---|
| Fix the hands | fix | natural, readable poses with the right number of fingers; nothing else changes |
| Match Maya to the sheet (the panel's first cast member with a drawn sheet) | fix | face, hair, outfit and colours as on the sheet |
| Closer shot | redraw | the same moment framed tighter on the main subject |
| Brighter | fix | lift the lighting and colours; keep the drawing |
| Change Maya's expression… (the panel's first named cast member) | fix | asks first ("Maya's new expression"), then sends it |
| Say what's wrong | fix | asks first ("What is wrong in this panel?"), then sends the words |

Kid words come from the person's voice (`useVoice`: "Make Maya look right", "Move in closer", "Tell me what to fix",
"Fix panel 2", "Only panel 2 changes. The words stay."). Nothing says "child", an age or a name other than the cast's.
Chips are `GhostButton size="sm"`, at least 44 px tall on coarse pointers. A typed field closes on Escape without
closing the sheet.

**Cost words.** One line names the price once for every chip (each chip's `aria-describedby` points at it): "Draws only
panel 2 again, in the same hand. The lettering stays. Each fix: ≈ $0.04." People on DreamStream's allowance read a
share of their usage, never `$`. The price is shared `estimateDocJobs(doc, panelFixJobs(), {byok, prices})`, the
same list the server's quote prices (one panel on the comic's model, plus the page check). Ink only: no colour on or
beside the price or a chip (`PanelFixes.test.tsx` checks every class).

**A tap is the direct ask.** It sends `fix_panel {pageId, panelId, mode, instruction, quotedUsd}` at once. The server's
pre-spend checks still stop it: the balance check refuses with its words, and a price that moved past the quote, the
confirm-always setting or the budget opens Approve instead. A tap the server blocks (the balance check, no key, a page
or panel it can't fix) is reported on the stream's closing `done` as `refused` (`fix_panel` is in the route's
`REFUSAL_REPORTED`, like the library and pick one-taps), so `act` resolves with its words and the tap's line shows them
with the chips again.

**States** (`layout/panelFixModel.ts`, pure; read from the doc the studio already streams, with no polling and no
timers):

| State | Shows |
|---|---|
| no fix can start | one quiet line: "Page 1 isn't drawn yet…", "Page 1 is being drawn…", the content-check sentence, or `panelEditBounds`'s own reason ("This panel has no verified rectangular boundary yet. Mark an area inside the panel to edit it safely.") |
| ready | the chips and the price line |
| fixing | "Fixing panel 2 · ≈ $0.04", the tapped chip busy, the others waiting |
| gated | "Waiting for your Approve in the chat." Declined with nothing drawn: the chips come back |
| failed / refused | the outcome's or the page's new error words; the chips come back. A run that ended without a new drawing (seen drawing, or the page's render touched since the tap while the sheet was closed, e.g. a Stop): "Panel 2 didn't change. Nothing on the page moved; you can try again." |
| landed | "Panel 2 fixed · ≈ $0.04", **Undo** (free: `restore_render` to the drawing it started from) and **History** (the page's versions); while the page draws something else (another panel's fix) the one busy line instead, with no chips and no Undo |
| undone | "Back to the earlier take." and the chips again |

The fix in hand is remembered per comic, page and panel while the studio stays open (a module map in the lazy chunk).
Closing the popover or the sheet keeps Undo. A reload forgets it, and History still has every version. A fix that is
over for sure (refused, a non-retryable error, or ended without a new drawing) keeps its words only while the page shows
the drawing it started from, and never reads a later drawing (another panel's fix) as its own. A dropped connection
keeps its words but lets the doc say whether the fix still draws and lands.

**What the server does** (core spend in `jobs.ts`; `actions/panelFix.ts`, `prompts.ts compilePanelFix`,
`panelize/raster.ts`):

1. `fixPanelProblem` refuses before any quote:
   - a page that isn't drawn or whose take is blocked;
   - mode `draw`, with its reason (`extend`, "Redraw panel N to fit", is §12's: refused with a region, or where
     shared `extendBox` finds no room to grow);
   - `fix` without words;
   - a marked area outside the panel;
   - a panel without checked edges (`panelEditBounds`, the editor's rule).
2. The run takes the panel's rectangle from `panelEditBounds`. Image 1 is the crop with a little context
   (`cropForPanel`, `PANEL_CROP_CONTEXT`) and Image 2 is the whole page for continuity. Then come the panel's cast
   sheets, and the best drawing (`sampleSet`) when the person's drawings lead, exactly as an edit carries them. It is
   one prompt, run as the `panel` job.
3. Before drawing and again before placing, the run checks that the page still shows the same drawing and the same
   rectangle ("The panel changed before this fix could be placed. Choose it again."). The crop is pasted into exactly
   that rectangle of a copy of the page (`pasteIntoCut`, no feather) and saved lossless as a new version (origin
   `edit`, `parentPath` the drawing it started from).
4. The balloons are left exactly as they were. The new version carries the frame geometry and shape at once
   (`fixPanelMeta`): the parent's cuts, the parent's stored `aspect` (or none: never the crop's), the parent's parts
   with only this panel's entry made current when the redraw drew its plan (VIS-1's Redraw panel N; a fix that repairs
   the drawing keeps the parent's entry, [direct.md § 5](direct.md#5-up-to-date-after-a-redraw)), and a pending report
   (shared `pendingPanelCheck`: the parent's frames and other panels' entries, first line "Panel 2 was redrawn and
   hasn't been checked yet. Run a page check to review it."). So panel edges measured only by the page check stay
   checked for the board's targets, the editor and a second tap. The page check then re-runs once (already in the
   quote; `letterPage` runs it although the version carries that report) and its report is scoped to that panel
   (shared `scopePanelCheck` onto the parent's report): the frames and every other panel's entries stay the parent's.
   It lands only while that version is still the page's drawing.
5. A failure leaves the page as it was, with the failure's words on it.

The fix's instruction is screened like an edit's (`routes/comic.ts actionInputText`).

**Tests:**

- `layout/PanelFixes.test.tsx`: chips, price words (governed: no `$`), the tap and its quote, the typed field, gated,
  refused (the shape `act` resolves for the route's `refused`), failed, landed with Undo and History, undone, the
  board's Change a panel layer and the Panel sheet's Fix tab, Escape's focus, and a phone's compact card.
- `layout/panelFixModel.test.ts`: the pure states (landed while the page draws again, stopped while the sheet was
  closed, a finished fix never reading another panel's drawing as its own).
- `board/PageEditor.test.tsx`: the editor block; a panel without checked edges says why once.
- `shared/comic/panelEdit.test.ts` § a page shown in its frames: guide and user cuts fixable on rectangular cells, the
  target on the frame, and every refusal (a shaped cell, off or mismatched cuts, a repositioned or separate picture,
  estimated, detected or vision cuts). `PanelFixes.test.tsx`: the board's targets on the frames (checked on guide cuts;
  every panel still gets a Change target, unchecked on estimated cuts, VIS-1).
- `qa/app/scenes/panel-fixes.tsx`: `&who=key`, `&state=landed`, `&open=0` (the Panel sheet opens on its Fix tab).
- Server: `jobs.panelFix.test.ts` (with edges from the page check alone, a page with no stored shape, and a page shown in
  its frames: only that panel's pixels change, the page keeps its frames and the guide's cuts, and detected cuts are
  refused before any spend),
  `prompts.panelFix.test.ts`, `panelize/raster.test.ts` (golden crop and paste geometry), `routes/comic.routes.test.ts`
  (a blocked tap's `done` carries `refused`), and shared `panelFix.test.ts` (client quote equals server quote; the
  pending report).

**Left out on purpose:**

- More than one panel from the UI: one panel per tap. A Director ask about several panels gates each one.
- Mode `draw`: refused with a reason. Mode `extend` landed with LAY-3 (§12, "Redraw panel N to fit").
- Guessing a panel's edges: the editor's marked-area edit stays the way to fix a panel without checked edges. On a page
  shown in its frames that includes cuts the app only estimated, detected or read from the page check: the frame shows
  them, but nothing confirmed they follow the drawn panel.

## 12. Layout mode (LAY-3, release 4)

**What the person gets.** A page's panels shaped by hand, in the page editor, with every change free and undoable. On a
drawn page every change re-crops the drawing at once and says honestly whether the panel still fits its picture; only a
redraw costs anything, and that is the person's own direct ask with its price. The words, the fit rules and the redraws
are in [page-compositions.md § Shape it by hand](page-compositions.md#12-shape-it-by-hand-lay-3).

**Where it shows** (shared `layoutModeOf`, `shared/comic/editor/handLayout.ts`): the handles are on the page in the
editor's **Layout** mode, in Easy and in Pro, only where the page's panels are its own to shape (elsewhere Layout says what
the page is and offers what it can: Make panels editable, a new layout):

| Page | Layout mode |
|---|---|
| composed pages off for this person (`composedPagesOn`), a handmade book, a page without panels | not offered: the editor is exactly as it was |
| drawn, shown in its frames (made editable, or drawn into cells that followed) | offered; every change re-crops the drawing for free |
| not drawn yet, while it draws into its cells for this person (`cellsMode`) | offered; its frames are what gets drawn |
| not drawn yet otherwise | not offered: the Layout sheet stays the way in |
| drawn, shown as one picture | not offered: Make panels editable (free) comes first |

Where it is not offered there is no Layout segment, no rail tool and no key: never a dead control. A page that stops
offering it while the mode is open (Make panels editable undone, the switch turned off) puts the editor back on the page.
The Pro rail's **Frames** tool (key **F**, `editor/keys.ts`, `shortcuts.ts`, `ToolRail.tsx`) opens the same mode.

**What the hands do** (`components/comicstudio/layout/`, one lazy chunk; `FrameHandles.tsx`, `FrameBar.tsx`,
`ReachOutline.tsx`, `FitWord.tsx`, `LayoutMode.tsx`):

- **The lines between pictures** are grab pills on each gutter. A drag moves the line, snapping at ⅓ · ½ · ⅔ of the room
  its pictures share (`GUTTER_DETENTS`, with a hairline tick while dragged). A round tilt handle turns the line into a
  slant (`slantGutterEdit`, bounded by `COMPOSE_LIMITS.slantMax`; both sides stay convex and the gap never narrows).
- **The chosen panel's corners** resize it (`resizeFrameEdit`); arrows move it.
- **Empty paper:** drawing a rectangle there adds a panel, snapped (`addFrameEdit`); a tap only clears the pick.
- **The panel bar:** Bigger · Split · Join · Edge (Straight, Slant, Open, To the edge) · More (Shadow, Breathing room,
  Mirror). Shadow is a toggle with one name: `aria-pressed` (and its pressed fill) says whether it is on, so a screen
  reader hears "Shadow, toggle button, pressed", never a label that changes under it. Pro adds the chosen panel's numbers, X / Y / W / H (`ScrubField`: a scrub previews live and commits once on
  release). Join picks the next panel in reading order first, then the one before, then any that joins cleanly, and says
  why when none can ("drawn separately" on a drawn grid).
- **One gesture, one edit.** The page re-crops under the finger while it moves (a preview doc, never saved), and the
  release lands as one patch with one "… · Undo" toast on the studio's one undo stack (`timeline/UndoToast`). Every
  edit is a shared pure edit wrapped by `handEdit`, so a page with a layout becomes the person's own (`custom`, by
  person) and one Undo puts the frames and the layout back together. A refusal is said in words; nothing half-applies.
- **Balloons** are not picked or moved while Layout mode is on (the modes take turns); they keep their places.
- **Offline:** an edit goes through the studio's patch queue, which holds it and sends it when the connection is back.
- **While the page draws** the handles show but wait: "Page 1 is being drawn. Change its layout when it's done."

**Keyboard and screen readers.** Tab reaches the lines first, then the panels (DOM order). Each line is a `slider`
("Line between pictures 1 and 2, 48% from the top", ", slanted" once tilted); each panel is a named button ("Panel 2,
tall, right side") just inside its top-left corner, set in by half a handle so the chosen panel's corner handles and the
line pills on its edges never cover it (a tap on the button never grabs a corner). Arrows move 1% of the page, Shift + arrow 5%, Page Up / Page Down 5% on a line. Enter cycles a
line's tilt handle, or a panel's corners (". bottom right corner" …); Esc steps back (a tilt, a corner, an open More)
and then leaves the mode, never the editor. Nothing in Layout mode animates, so reduced motion changes nothing: every
change is instant.

**Under a pinch.** The handles sit inside the zoomed page but keep their screen size: each pill, tilt handle, corner and
panel button is scaled by 1 / the stage's zoom (`useZoom`, as the balloon handles do), so a 44 px target (56 px for kids)
stays 44 px on screen, and so does its hit area, at any zoom. Zooming in on a small panel gives room to work, never
bigger handles over its neighbours.

**How it is presented** (`board/layoutPresentation.ts`, outside the lazy folder: the editor reads it before the chunk
loads):

| Device | The panel bar | Handles |
|---|---|---|
| Phone, portrait | docked above the editor's foot and the safe area, at most 40% of the stage above the foot (`dockMaxHeight`; the bar's tools, fit words, redraws and note scroll inside it), so the page always keeps at least 60%; the page re-fits above it | 44 px targets |
| Phone, landscape | a 300 px right rail where the page keeps at least 60% of the width beside it; otherwise docked | 44 px targets |
| Tablet | a popover beside the chosen panel (right, then left); where neither side has room (a full-width panel on a portrait tablet), above or below it, whichever has more room, clamped inside the stage; where none has room, docked at the stage's foot with the page re-fitted above it. Never over the panel or its handles (`popoverSpot`) | 44 px targets |
| Desktop | as on a tablet; a panel under the pointer shows a hairline | 44 px targets |
| Kids (any device) | Bigger · Split · Join · More (only Edges and Shadow inside More: Breathing room and Mirror stay adult tools), plain words ("The white line between pictures 1 and 2", "Picture 2", "Picture to the edge") | 56 px round handles |

Nothing says "child", an age or a name. No colour sits on or beside a price or a control that spends.

**Tests:** shared `editor/handLayout.test.ts` (each edit, its exact Undo, the slant's convex shapes and gap, shadow and
breathing room inside their limits, mirror for right-to-left books, the spoken names, the reading-order note, and
the panelize `cropReach` and `extendBox` rules, the outline grown from the side that moves); client
`layout/layoutModeModel.test.ts` (tools, kids' words and More, sizes, presentation, the dock's cap, where the popover goes
on every host, fit words, Split, Bigger and Join), `layout/LayoutMode.test.tsx` (sliders and their spoken values, 1% and 5% steps, one patch and
one Undo per gesture, Enter and Esc, DOM order, corners, Split, Join's refusal, Edge and More, Pro numbers, a page that
is drawing, the reading note and Renumber, kids, fit words and the dotted outline agreeing, the redraws (no page ask on a
page without a layout of its own), a governed person sees no `$`, no colour in the bar, Shadow's one name, handles under
a pinch, the phone dock's scroll, the editor's Layout segment and where it is absent), `layout/LayoutGallery.test.tsx`, `editor/shell.test.tsx`
(the F key), `qa/app/scenes/layout-mode.test.tsx`, and `tests/e2e/editor.touch.spec.ts` § Layout mode on touch (handle
sizes, one patch per drag with no page scroll, a tap that only picks, the phone dock inside the screen; run through the
release slot, not by this package).

**Left out on purpose:** dragging a panel's body to move it (arrows move it; a drag on a panel picks it, so a finger
never shifts a panel by accident); free polygons beyond slants (catalog shapes stay catalog-only); a separate pinch zoom
(the editor's stage zoom serves).

## 13. Effects for everyone (fn-effects, release 5)

Rain, snow, petals and sparkles; speed lines, focus lines, a burst and shock rings; sweat, hearts and anger marks; a
torn-paper edge; and sound words (BOOM!, WHOOSH, KRAK!, or your own) — for everyone, Easy or Pro, by tap or by asking.
Every one is a free software edit: nothing spends, nothing is redrawn, and a drawn page's spec hash does not move
(overlays are never hashed; sound words are refused where the lettering is painted into the art, the one case lettering
is hashed). One Undo each.

**What is writable.** `FX_LAYERS_PATCHABLE` (`shared/comic/ops.ts`, `true`) opens two things the server refused before
without `PRO_EDIT_OPS_PATCHABLE`: an effect overlay (`layer` kind `'effect'` + `fx`, every parameter inside its
generator's schema, exactly as §5 checks it) and any known overlay's `blend` (VIS-2's light filters ride it). `opacity`
0..1 was writable already. New limit `FX_LIMITS.effectsPerPage` (12): a new effect overlay, or a shape turned into one,
past it is refused (409 LIMIT, "A page holds up to 12 effects — remove one first."); a page that already holds more keeps
them and they still move, change and go. Library stickers and motion stay behind `PRO_EDIT_OPS_PATCHABLE` (and
`COMIC_PRO_STICKERS` and the licence gate). Tests: `server/src/comic/sanitize/panels.effects.test.ts` (real switches),
`panels.pro.test.ts` (holds the new switch off, so "off" still means the refusals from before PE-SERVER).

**One catalogue** (`shared/comic/assets/effects.ts`, metadata only, read by the drawer and the Director): `EFFECT_TILES`
(12 tiles in four rows: Weather, Action, Feelings, Border; each a registered generator, a seed and only the parameters it
changes) and `SOUND_WORDS` (3, each in a base SFX face; `SOUND_FACES` = the SfxStylePicker's six). `effectTileOps` places a
tile as ONE `layer` op: kind effect, the tile's name, a box in the panel (`fill` the panel, a `centre` box, a `mark` near
its top; the box every renderer clips it to, `panelBoxesFor`), `clip` = the panel (kept in it); "Whole page" puts it over
the page with no clip. The same tile again in the same place takes another seed. `soundWordOps` writes a `line` (kind
sfx, the word, `sfxStylePatch(face)`) and its pinned `balloon` in the panel's upper middle. `tileOfLayer` / `effectNameOf`
name a stored effect; `EFFECT_HINT_RE` is the Director's word list, built from the tiles' own names and words (plural
or not: "a heart", "it rains", "snowfall"), less the everyday ones (`HINT_SKIPS`: "dramatic", "love", "fast"), plus the
sounds as people type them (POW, BAM, CRASH, SPLASH, ZAP, …; never plural, "bangs" is hair). It is not re-exported from
`assets/index.ts` (doc.ts imports that barrel).

**The Effects drawer** (`components/comicstudio/editor/assets/`): `EffectsDrawer` (lazy; an AdaptiveSheet with `panel`:
a bottom sheet on phones, a side sheet on touch tablets, a popover under its button on desktops; it closes on a phone once
something lands, so the page and the new effect's handles are in view) around `EffectsPicker`:
- **Where**: Panel 1…N and Whole page (radios). It opens on the panel asked for (VIS-1's "Add weather" passes
  `panelId`), else the selected balloon's, else panel 1.
- **Tiles**: 3 columns on phones, 4 wider, each a 44 px+ button whose picture is the page's own drawing cropped to the
  place with the effect composed on it (`previewDocFor` → `composeScene` → `ComposeLayer`, the tree every renderer
  draws; the effect drawings load once through compose's loader). Previews are still pictures, as effects print.
- **Sound words**: BOOM!, WHOOSH, KRAK! in the comic's SFX font, the SfxStylePicker faces ("Sound word look": a face
  picked applies to every word), and "Your own" (≤ 24 characters). Off, with the reason, where lettering is painted
  into the art, in a translated edition (new lines start in the original) and on Whole page.
- **On panel N**: the effects there by name, Select (its handles show) and Remove.
- A tap: `studio.patch(ops, {undo: true, label: 'Add rain'})`, the new effect selected, a polite status line; the
  footer reads `PRO_FREE_FOOTER`. No price, no colour beside anything.
- The drawer has no scroller of its own: the sheet's body (or the popover's surface) scrolls it, so nothing is cut off at
  the bottom sheet's half detent.
- On a page effects can't go on (`effectsCanGoOn`: undrawn, being drawn, out of date, held back by the safety check, no
  panels) every host shows why (`effectsPageNote`) in place of the tiles: the drawer, and the Pro Assets panel, which is
  open on any page.

**Where it opens**: the page editor's page actions, "Effects · Free" beside Layout and Page design (named by those words,
no separate label), on a drawn page whose art the owner may see (`effectsCanGoOn` in `shared/comic/assets/effects.ts`,
which the Director asks too; `board/EffectsEntry.tsx`, thin: the drawer loads when it opens, and only the catalogue's
metadata ships with the editor), on the editor's "Where" panel. The drawer's controls hold still under reduced motion.
In Pro (`COMIC_PRO_EDITOR_V2`), the assets part is ready: its panel (`AssetsPanel`, the same picker) is the dock's
Assets tab and the 768 tablet's Assets drawer, and the "Effects & assets" coach tip shows.

**Handles** (`editor/stage/OverlayHandles.tsx`, the first piece of PE-STAGE; lazy, so the transform engine stays out of
the editor's first load): the selected overlay (`studio.selection.layerIds`) shows its box, a move area and four corner
handles (44 px targets on touch) and a small bar (its name, Remove, Done). A drag previews live (the stage draws the
preview doc) and lands as one `layer` op on release (`setBoxEdit`: clamped, a locked overlay refused, with a word why);
Shift keeps the shape. A tap on the box that doesn't move (`TAP_SLOP_PX`, a finger's jitter is no move and no Undo entry)
lets go of it, so the next tap reaches the balloons under it. Arrows nudge (the editor's overlay nudge); Delete or
Backspace removes it from anywhere in the editor (the box rarely has focus: a tap on it keeps focus where it was, and the
drawer selects without moving focus), never while typing or inside a sheet; Escape lets go of it first (the editor's
step-back, after an open sheet takes its own Escape and before the editor closes). The bar sits above the box, else below
it, else inside its top corner (a box as tall as the page, `overlayBarPlace`), and the page box lets the handles reach past
its edge while they show (comics lettered in the art too), so Remove and Done are always on the page. The stage part
itself stays not ready (no smart guides, carry or clipboard yet). Effects have no tap target of their own on the page
(they fill panels and would swallow balloon taps): they are selected from the drawer's list or the Pro Layers panel.

**The Director** (`server/src/comic/tools/effects.ts`, group `effects`, all FREE): `add_effect {pages, effect, panel?,
whole_page?}` (weather without a panel goes in every panel of the page; the others take the panel named, a one-panel page
needs none; undrawn pages, and pages whose art the safety check holds back, are named and left alone; an effect already
there is kept; a refusal such as the 12-effect limit is said once, naming every place), `remove_effects {pages, panel?,
effect?}` (a locked effect stays, named with how to unlock it, as the drawer and the handles keep it), `add_sound_word
{page, panel?, word, look?}` (overlay lettering only; painted-in lettering needs a paid redraw, which is not this tool;
like `add_effect`, a page not drawn yet or whose art the safety check holds back is named and left alone).
Offered on a turn about effects or sound words (`EFFECT_HINT_RE`, also `GROUP_HINTS.effects`) when the book has a drawn
page; the rule `EFFECTS_RULE` keeps them free and never a redraw, unless the person asks for the effect painted into the
art itself (then the redraw is quoted as usual). Each commits through the conflict guard with origin director, so the
work receipt words it ("Added rain"; weather spread over a page's panels "Added rain to 3 panels", "Removed rain from 3
panels"; mixed effects counted, "Removed 2 effects"; a turn that swaps one for another says both,
`shared/comic/receipt.ts`) with its own Undo. Summary line: "Effects: p1 panel 2 Rain, …".

**Every renderer draws them already** (verified): the editor, board and owner reader (`ComicPageView` → `ComposedArt`),
the immersive reader (`ReaderSlot`), print (`export/printView.ts`) and PNG / PDF / ZIP (`export/rasterize.ts`) compose
overlays through `compose/pageNodes.ts` and wait for the lazy effect drawings; published snapshots keep `fx`, `clip`
and `blend` (`publication/snapshot.ts publicLayers`).

**Gallery and QA**: the Effects showcase in the component gallery (`EffectsGallery.tsx`: every tile and sound word on a
synthetic drawn page, beside the page with what was added); the QA scene `effects` (`qa/app/scenes/effects.tsx`: the
drawer open on panel 2, `state=selected` for the handles).

**Tests**: `server/src/comic/sanitize/panels.effects.test.ts` (tiles, limits, round trips with the spec hash unchanged,
sound words), `server/src/comic/tools/effects.test.ts` (the group golden: free, no spend or gate, words, receipt),
`editor/assets/EffectsDrawer.test.tsx` (360 and 1024 px, the gallery holds every tile), `editor/stage/OverlayHandles.test.tsx`,
`board/PageEditor.effects.test.tsx`, `qa/app/scenes/effects.test.tsx`.

**Left out on purpose**: stickers (no catalogue yet; licence gate); per-effect sliders and rotation in the easy path (the
Pro inspector owns parameters); a page tap target for unselected effects (above); animated previews (effects are still
pictures in print).

## 14. Bubbles try themselves on (VIS-5, release 5)

The lettering style gallery can letter a real page (`PresetGallery sample`): each style drawn by the engine on that
page's own lines and balloons over a small copy of its art, planned only once a tile has been in view. With
`onPreview`, holding a tile (touch), resting on it (mouse) or holding Space tries the style with no op; a tap is one
undoable `letter_style`. In the page editor the try-on re-letters the page being edited itself (letting go reverts; never
in a translated edition, where the styles are disabled). The Panel sheet's Words tab shows it on its own copy of the
page, as one sideways row of styles on phones, and adds per-speaker bubble shapes, text size and Move bubbles off faces
(docs/features/direct.md § 11).


## Point & say replaces Mark up (VIS-3)

The Easy mode row and the phone toolbar's "Mark up" is now **Point & say** (`docs/features/direct.md` §12): a tap on the
art drops a numbered pin and the pin's card says what changes there, with the route and price on Send. The box and the
circle marks stay, as Edit with AI's "Mark an area" and "Circle an object" (the same `markup` mode, the area marker), and
the Pro rail's Mark up tool (M) is the area marker as before. P turns Point & say on and off on desktop. In Point & say
the balloons are not editable, so a tap on one is read against the lettering's drawn outlines: it drops no pin and goes
back to the lettering with that balloon picked and its editor open (its words, size and place change there for free).
