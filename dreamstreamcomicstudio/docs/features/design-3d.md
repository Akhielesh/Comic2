# 3D design: an object built from named parts, in the chat

Ask the chat for a physical thing ("design a delta-wing drone with sci-fi styling", "a wall bracket for a 2 kg speaker",
or a picture of one) and the answer carries a **3D design** card: the object as named parts with real sizes, materials
and notes, drawn live in 3D. Turn it, pull it apart, cut it open, measure it, pick a part to read about it, ask about
it or change it. Keep talking and the model changes the same design part by part; what a version changed is marked.
Engines check the design on every change (how it stands, whether the battery lasts, whether it flies, floats, holds
together, overheats) and their reports go back to the model, so it fixes its own design before it answers.

Nothing here is a CAD kernel or a certified analysis: shapes are simple solids, and every number is an estimate that
says what it assumed. It costs nothing beyond the chat turn: no new service, no paid call, no model call of its own.

| What | Where |
| --- | --- |
| The design language: part shapes, placement, limits, materials | `shared/design3d/spec.ts` |
| **Bases**: whole machines laid out by calculation (motorcycle, fixed-wing aircraft, multicopter, robot arm, rover) | `shared/design3d/bases/*` |
| **Components**: the parametric library (wheel, fork, motor, propeller, ducted fan, wing, battery pack, camera and 24 more), joined at named ports | `shared/design3d/components/*` |
| **Knowledge**: what a designer knows about 25 sorts of object (proportions, layout, what it must have) | `shared/design3d/knowledge.ts` |
| Putting a call's input together with the design in the chat; "top is up" placement | `shared/design3d/compose.ts`, `upright.ts` |
| True gaps between true shapes, and which parts are really joined | `shared/design3d/measure.ts` |
| What is put right by itself, and what is sent back to the model | `shared/design3d/repair.ts`, `review.ts` |
| The gate every design passes (a model's arguments, a design sent back by the page) | `shared/design3d/normalize.ts` |
| Curved shapes as numbers (smooth outlines, lofted bodies, airfoil wings) | `shared/design3d/shapes.ts` |
| The solver: placement, copies, sizes, mass, cuts, placement checks | `shared/design3d/solve.ts` |
| The engines and their one contract | `shared/design3d/engines.ts`, `shared/design3d/engines/*` |
| What the model reads: the guide, the design in the chat, the result of a call | `shared/design3d/describe.ts` |
| One answer's work on a design (one version per answer), the tool's arguments | `shared/design3d/session.ts` |
| The chat tool `build_3d_design` | `server/src/ai/tools/design3d.ts`, registered in `registry.ts`, listed in `toolCatalog.ts` |
| When the tool is offered, and the design sent back by the page | `server/src/routes/chat.ts` (`is3DDesignIntent`, `design3dTurn`, `readRequestDesign`) |
| The newest design of a chat, sent with each turn; one card per answer | `services/chatDesign3d.ts`, `shared/design3d/request.ts`, `ChatRequest.design3d` in `apiTypes.ts` |
| The card | `components/chat/artifacts/Design3DCard.tsx` |
| The interface around the stage | `components/chat/artifacts/design3d/Design3DWorkspace.tsx`, `Hud.tsx`, `ToolRail.tsx`, `PartFilters.tsx`, `PartList.tsx`, `PartInspector.tsx`, `ReportTabs.tsx`, `StageMenu.tsx`, `uiModel.ts` |
| The live stage and the rendering engine (the only files that load three.js) | `components/chat/artifacts/design3d/Design3DStage.tsx`, `engine.ts`, `geometry.ts`, `engineShapes.ts`, `engineCuts.ts`, `fxShaders.ts`, `fxPost.ts`, `stageColors.ts` |
| The flat drawing (no WebGL) | `shared/design3d/preview.ts`, `components/chat/artifacts/design3d/IsoPreview.tsx` |
| The side panel beside the chat | `components/chat/artifacts/design3d/Design3DPanel.tsx`, `AIChatPlatform.tsx` (`panel.type === 'design_3d'`) |
| Sample designs, Gallery demos, QA scene | `design3d/demoMotorcycle.json`, `demoDelta.json` (made by the library, `shared/design3d/demos.test.ts`), `demoDesign.ts` (written part by part), `ComponentGallery.tsx`, `qa/app/scenes/design-3d.tsx` |
| The switch | `CHAT_3D_DESIGN` (`off`, `admins`, `all`; `docs/infrastructure/ENV_MATRIX.md`) |

## 1. The design language

A model builds at three levels, the highest that fits first:

1. **A base** (`base: {use, params}`): a whole machine from a few figures. The code does the layout a designer would
   work out: steering geometry and wheelbase for a motorcycle, the battery's place for a balanced aircraft, rotor
   spacing for a multicopter.
2. **Components** (`components: [{id, use, params, on | attach | position}]`): real, detailed things from the library,
   each many parts. `on: "fork.axle"` mounts one on a named port of another, exactly in line, and it follows when what
   it is mounted on changes.
3. **Parts**: single shapes, for what the library does not have.

The result of a base is ordinary components and parts, so everything in it can be changed by id afterwards. The page
stores the expanded parts and sends back only the components and the hand-written parts; the server expands them again
to the same design. **The library stays on the server**: no browser chunk holds it.

A design is a list of parts. Axes: X is width, Y is depth (front is −Y), Z is height. Sizes are millimetres.

- **Shapes** (`kind`): `box` (with rounded edges), `cylinder` (tapered, or with flat sides), `cone`, `sphere`,
  `capsule`, `tube`, `torus`, `extrude` (a flat outline given thickness, with holes, optionally a smooth curve),
  `lathe` (a closed cross-section turned about Z), `loft` (a smooth body skinned over cross-sections: hulls, fuselages,
  bottles), `wing` (a lifting surface with a real four-digit NACA section: span, root and tip chord, sweep, dihedral,
  twist, thickness, camber, one side or both) and `pipe` (a round bar along a path).
- **Placing a part.** `attach {to, face, offset, gap}` sits it flush on a face of another part and makes it that
  part's child: "top" is up and "front" is −Y whatever way that part was turned. `position` is the part's centre,
  measured from its parent's when it has one; `rotation` is degrees about X, then Y, then Z.
- **Repeating a part.** `radial`, `linear` or `mirror`. Parts attached to a repeated part repeat with it: one motor
  written on one arm becomes a motor on every arm.
- **Openings.** A part with `cut: "<part id>"` is not drawn: its shape is taken out of that part (an intake, a
  window, a slot). It must sit on the part it cuts.
- **What is known about a real part** (`specs`, per copy): real mass, voltage, capacity, power or current, duty,
  thrust, heat, a temperature limit, sealed. `environment` says where the design is used (fresh or sea water, air
  temperature). Engines use what is there and say what they assumed.
- **Looks.** `material` (25 named, each with a density), `color`, `opacity`, `glow` (the part gives off light), `fill`
  (the solid share of a hollow or printed part, for mass).

Limits are in `DESIGN_LIMITS` (`spec.ts`): 200 hand-written parts and 60 components, 520 parts and 1,600 placed copies
in all, sizes from 0.01 mm to 100 m, and a design sent back by the page is ignored above 160,000 characters. Text loses control
characters and angle brackets before it reaches a prompt or the page.

## 2. The solver and the engines

`solveDesign` orders parts so a part is placed after the part it sits on, places and repeats them, and measures: the
box around every copy, the overall size, each part's volume and mass (its real mass when given, else volume × density
× fill), the balance point. It reports what looks wrong in plain words: a part that names a missing part, a loop, a
cut that does not sit on its target, a design cut short by the copy limit.

**Then the design is reviewed** as a person would look it over, from the true shapes and not their boxes:

- **Put right by itself** (`repair.ts`), and said so: a ring of spokes written at a hub but turning about the design's
  origin; a small group of parts hanging a little off what it belongs to.
- **Must be fixed** (`review.ts`): parts that float (with how far, and which way to move them), a propeller or a wheel
  that would hit something, a craft built back to front, a light buried in a solid, a thing without the parts or the
  proportions of what it claims to be, and every problem an engine found.
- **Should be better:** bare blocks where the library has the real thing, too little detail.

While a must-fix finding is open the result ends with "NOT READY: do not answer yet". After five calls it says to
answer and to say plainly what is still wrong.

An engine is one topic behind one contract (`DesignEngineModule` in `engines.ts`): `applies` says whether the design
carries what it needs, and `run` returns a headline, a few numbers with units, checks (fine, note, warning, problem)
and the assumptions it made. Engines are pure functions: no network, no state.

| Engine | Answers | Runs when |
| --- | --- | --- |
| Mechanics | mass, the base it stands on, the balance point, the lean at which it tips | always |
| Electricity | supply energy, full and normal draw, running time, supply current against the loads, a load on the wrong voltage, wire size | a part has a capacity, a power or a current |
| Flight | thrust against weight, balance against the centre of lift, hover power and time | thrust points up and no wing carries the craft |
| Aerodynamics | wing area, aspect ratio, wing loading, stall speed, best glide, neutral point and static margin, thrust to weight | the design has a lifting wing |
| Structure | bending at a wing root and in bars that carry a motor, as a safety factor against typical material strengths | a wing, or a bar carrying a thruster |
| Water | floats or sinks, how deep it sits, spare lift, whether it stays upright | `environment.fluid` is set |
| Heat | the temperature each heat-making part settles at, in still air or with the air its fan or its travel moves | a part has `heatW` |

**To add a component:** `defineComponent` in the file for its family, one line in `components/index.ts`. Its test runs by
itself: whole and joined up at every size and in every style (`components/components.test.ts`). **To add a base:**
`defineBase`, one line in `bases/index.ts`, and its cases in `bases/bases.test.ts`, which must pass the review clean.

**To add a topic:** write a module with the `DesignEngineModule` shape and add one line to
`shared/design3d/engines/index.ts`. The tool's guide, the model's feedback and the card's report tabs all read the
registry, so nothing else changes. `shared/design3d/design3d.test.ts` pins the order.

## 3. The tool and the turn

- `build_3d_design` takes a `base`, `components` and `parts` (and optional `object`, `remove`, `fresh`, `focus`,
  `callouts`, `environment`). No code runs
  and nothing is fetched: the arguments are data, read through `normalizeParts`.
- **Changing a design.** The page sends the newest design of the chat with each turn (`ChatRequest.design3d`, the
  scene alone). The server reads it through `readRequestDesign`, names it in the tool's description, and the model
  sends only what is new or different: an id and the fields that change. One answer is one new version, however
  many calls it took (`createDesignSession`), and only the last design card of an answer is drawn.
- **What a designer knows** about the thing asked for goes into the tool's description, matched to the person's words
  (`knowledge.ts`).
- **Feedback.** Every call returns the size, the mass, each engine's report, what was put right and the review.
- **One design is kept per answer.** Once an answer is done its drafts are emptied (`keepLastDesign`).
- **When it is offered.** The tool is forced onto the turn's tool list when the request carries a design or the last
  message asks for one (`is3DDesignIntent`); the catalogue's keywords route the rest. Such a turn is kept off the
  fast lane, so it leads with the stronger model. The tool is free and stays on free turns.
- **The words alone are not a request.** "3D", "hologram" or "CAD" make a design turn only where the message also
  asks for something to be made or shown ("show this in 3D", "3D model of a drone"). A question about the subject
  ("how does 3D printing work?", "what does CAD stand for?") stays an ordinary turn on the fast lane, so it does
  not take more of a person's allowance than it needs.
- **The switch.** `CHAT_3D_DESIGN=off` removes the tool and ignores a design in the request; `admins` offers it to
  admin accounts only; `all` is the default.

## 4. The card

- **One card, two sizes.** The small view is the flat drawing with size, mass, one mark per engine and the worst
  finding. The full view is the instrument below.
- **Stage.** Four looks: **Hologram** (lit faces, glowing edges, a scan, bloom), **Solid** (studio light, floor
  shadows, materials), **X-ray** (see-through shells), **Blueprint** (flat camera, hidden lines removed, the overall
  measure lines). The first click on the model hands it the wheel and the drag, so a card never steals a scroll.
- **Heads-up layer.** Size, mass, parts and copies, version; a live view readout (axis triad, azimuth, elevation, a
  scale bar); the part under the pointer; one mark per engine report.
- **Tools.** Pick, Measure (two clicks give a distance), Section (a cut-away along X, Y or Z), Pull apart, Assemble
  (the design builds itself part by part). View presets, fit, labels, open beside the chat, full screen, and
  downloads: STL (millimetres, Z up, for a slicer), GLB, a PNG of the view and the design's data as JSON.
- **Filters and parts.** By group, by material, named by a check, changed in this version, and by name; parts that do
  not match are ghosted. The list orders as designed, by mass or by name, with each part's share of the mass;
  as designed, a component is one row that opens onto its parts, and can be hidden as one.
- **Reports.** An overview and one tab per engine, worst first. "Show it" picks, frames and tints the parts a check
  names.
- **A picked part** shows its sizes, material, mass and share, what it sits on and what sits on it, its real-part
  figures, and **Ask about it** / **Change it**, which fill the composer through the `dreamstream:compose` event.
- **Keys** (stage in focus): 1 to 4 looks, F fit, M measure, X section, [ and ] pull apart, L labels, Escape.
- **Beside the chat.** The card opens in the chat's side panel, and an open panel follows the newest version.

## 5. Rules this keeps

- **The card solves the design itself** and runs the engines itself: what it shows never depends on a number a model
  wrote.
- **The 3D library is lazy and single.** three.js loads only when a card comes into view, and one card is live at a
  time (`activeViewer.ts`); the rest, the small view and a browser with no WebGL draw the flat picture. It renders on
  demand, pauses off screen and when the tab is hidden, steps its quality down on a slow device, and gives every
  resource back on unmount.
- **Nothing of it is in the first load.** The card itself (title, key figures, flat drawing) is small and ships with
  the chat; the instrument around the stage (`Design3DWorkspace` and everything it draws) is a chunk of its own, and
  so is its stylesheet, `uiHud.css`. A style only the instrument uses is a `d3-` class in that file, not a new
  one-off utility class: the stylesheet every page waits for has a size ceiling
  (`tests/config/platformChunks.test.ts`), and it is never raised for this.
- **Read aloud in one piece.** A part's row and a filter chip show figures side by side with no words between them,
  so each is read from one hidden sentence that starts with the word on screen ("Wing, 954 g, 12.9% of the mass");
  the figures themselves are for the eye. No `aria-label` on a control that shows text.
- **Reduced motion:** nothing moves by itself. **Colours on the canvas** come from the theme's tokens
  (`stageColors.ts`).
- **Estimates are said to be estimates,** in the card's footer, in every report's assumptions and in the tool's
  guide. The model is told never to present a design as safe to build from without checking.

## 6. What it is not, yet

Exact solid modelling (fillets, shells, STEP files), circuits and boards, stored designs with their own identity
outside a chat, runs that outlive a closed tab, and simulations that need real compute are the next phases:
`docs/research-lab/README.md`.

## 7. Tests

`shared/design3d/components/components.test.ts` (every component over its whole range), `bases/bases.test.ts` (every base
passes its own review), `measure.test.ts`, `review.test.ts` (each fault a real design came back with, written small),
`compose.test.ts` (round trip to the page, edits by id, placing), `demos.test.ts` (the Gallery's designs; after a meant
change to the library, run it with `-u`),
`shared/design3d/design3d.test.ts` (the language, the solver, cuts, wings, each engine with hand-worked numbers),
`shared/design3d/engines/aero.test.ts`, `structure.test.ts`, `flight.test.ts`, `server/src/ai/tools/design3d.test.ts`,
`server/src/routes/chat.design3d.test.ts`, `services/chatDesign3d.test.ts`,
`components/chat/AIChatPlatform.design3d.test.tsx`, `components/chat/artifacts/design3d/*.test.ts(x)`, and the layout
smoke over `qa/app/scenes/design-3d.tsx`.
