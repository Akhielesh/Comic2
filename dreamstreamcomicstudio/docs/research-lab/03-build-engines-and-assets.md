# 03 · Build: engines and assets

- **Status:** plan for Research Lab (working name). Section 2 describes code in this change (phase 0). The rest is proposed.
- **Date:** 2026-12-30. Prices are "as indexed December 2026".
- **Reads with:** `01-experience.md` (composer chips, cards), `02-research-and-agents.md` (sources, agent rounds, the project record), `04-compute-and-cost.md` (tiers, budgets, Approve, the compute decision record), `05-safety-and-policy.md` (what may be built, the two checks).
- **Evidence marks,** as in the README. `[read]` = a fact-checker opened the source's own page, package registry or repository on 2026-12-30 (a corrected figure is given at its corrected value). `[search]` = the fact-check agreed through search results only. `[once]` = the researcher read the source and the fact-check did not cover it: treat it as not verified until it is re-read. "Not verified" = seen only in search summaries, or an estimate. Run times in cost examples are assumptions until measured.

## 1. The answer first

| Question | Answer |
|---|---|
| What is "Build"? | Assets the AI makes and keeps changing while the person talks: first the 3D design, then exact parts, circuits, drawings, parts lists, calculations, simulation results and reports. |
| What exists today? | The 3D design engine: a typed language of named parts, a solver, seven topic engines behind one registry, the chat tool `build_3d_design`, and a card with four looks. It runs in the browser and on the existing server: no new infrastructure. A design turn costs nothing on free models, and strong-model tokens on a paid turn. |
| What is it not? | Not solid modelling on a CAD kernel, and not certified analysis. Sizes, mass and checks are estimates from simple shapes, and the card says so on every design. |
| How does it grow? | By topic engines. A new topic is one file and one registration line. Next: making (printability), parts list and cost, a second pass of structure. |
| How do we get exact geometry and STEP files? | A second layer: build123d (Apache-2.0) on the OpenCASCADE kernel, run **server-side** as a metered container job. The kernel is LGPL, and this repository does not allow GPL or LGPL code in the browser. |
| Circuits? | tscircuit (MIT) in the browser for the live preview and first checks; KiCad's command-line checker (GPL, a separate process) in the container before a board may be called "Checked". |
| Simulation? | By tier: this device first, the existing Python runner for short sums, the container for solvers, a GPU vendor later. |
| Generated meshes? | Optional, paid, labelled "concept mesh". Never a part to build from. Phase 4. |
| Where do assets live? | Today inside the chat turn. From phase 2: an asset with an id and versions in Postgres, its files in object storage. |

## 2. Phase 0: the 3D design engine as it is in the code

Code: `shared/design3d/` (language, solver, engines, the words a model reads), `server/src/ai/tools/design3d.ts` (the
tool), `components/chat/artifacts/Design3DCard.tsx` and `components/chat/artifacts/design3d/` (the card),
`services/chatDesign3d.ts` (which design goes back with the next message). Tests sit beside each: the main suite is
`shared/design3d/design3d.test.ts`.

### 2.1 The language (`spec.ts`, read through `normalize.ts`)

A design is a list of named parts with real sizes in millimetres. X is width, Y is depth, Z is up.

| Element | What a model can write |
|---|---|
| Part shapes (12) | `box` (with an edge radius), `cylinder` (taper; 3 to 64 flat sides), `cone`, `sphere`, `capsule`, `torus`, `tube`, `extrude` (an outline with round or rectangular holes, optionally smoothed), `lathe` (a turned cross-section), `loft` (a body skinned over 2 to 24 cross-sections, each from an ellipse to nearly a box, with offsets so it can lean or sweep), `wing` (span, root and tip chord, sweep, dihedral, twist, thickness, camber, on a four-digit NACA section; one panel or both), `pipe` (a round bar along a path) |
| Placing | `attach` to a face of another part (top, bottom, left, right, front, back) with an offset and a gap; or `position` in the parent's axes; `rotation` in degrees |
| Repeating | `radial` (count, axis, start, sweep), `linear` (count, step), `mirror` (axis). A part attached to a repeated part repeats with it: one motor on one arm becomes four |
| Openings | A part with `cut: "<part id>"` is not a part of the design; its shape is taken out of that part (an intake, a window, a slot, a pocket) |
| Materials (24, plus "not chosen") | Metals, plastics, carbon fibre, wood, glass, rubber, foam, circuit board, battery cells and others, each with a density and a look |
| Real-part facts (`specs`, per copy) | `massG`, `voltage`, `capacityMah` or `capacityWh`, `maxCurrentA`, `powerW` or `currentA`, `duty`, `thrustG`, `heatW`, `maxTempC`, `sealed` |
| Where it is used (`environment`) | `fluid` (fresh or sea water), `ambientC` |
| Looks and words | `color`, `opacity`, `glow`, `fill` (the solid share, for mass), `note`, `group`, and per version `focus` and `callouts` |

Limits (`DESIGN_LIMITS`): 200 hand-written parts and 60 library components, 520 parts and 1,600 placed copies in all,
260 outline points, 24 loft sections, 32 holes, 96 path points, 8 callouts, attach depth 12, sizes from 0.01 mm to
100 m, and 160,000 characters for a design sent back with a message. Above single parts sit the component library and
the bases (`docs/features/design-3d.md`, section 1).
`normalize.ts` is the gate on both sides: unknown shapes are dropped and named, sizes are clamped, ids are made unique,
and text loses control characters and angle brackets. Nothing in a design is run as code.

### 2.2 The solver (`solve.ts`)

1. Orders the parts so each is placed after the part it sits on. A missing holder or a loop is reported.
2. Places each part on the named face of its holder, or at its position, then applies its repeats and every copy of its holder.
3. Measures the box around every copy, the overall size, each part's volume and mass, and the balance point.
4. Checks for parts that name a missing part, parts that touch nothing, cuts that do not sit on the part they cut, and a design cut short by the copy limit.

Approximations to know. Placement and the "touches" check use the box around each part, so a part attached to a curved
body sits on the face of that body's box. Mass is volume times density times `fill`, or `massG` when it is given. A cut
removes mass by the share of its box inside its part's box. The balance point uses the centre of each copy's box.

### 2.3 The topic engines (`engines.ts`, `engines/`)

Each engine is a pure function over the solved design: no network, no state. It runs only when the parts carry what it
needs. It returns a headline, a few numbers, checks at four levels (fine, note, warning, problem) and its assumptions,
which the card always shows. Seven are registered.

| Engine | Runs when | Works out | Formula and assumptions |
|---|---|---|---|
| Mechanics | Always | Mass, heaviest parts, base, balance height, tip-over angle | Base = the outline around the boxes of everything on the ground. Tip angle = atan(distance from the balance point to the base edge / balance height). Problem when the balance point is outside the base; warning under 10 degrees |
| Electricity | A part stores energy or draws power | Supply energy, full and normal draw, running time, lead size | Running time = 80% of stored energy / normal draw. Problem when full current is over the supply's rating; warning for a load more than 10% off the supply voltage. Lead size from a table for short runs (3.5 A at 24 AWG to 73 A at 8 AWG) |
| Flight | A part's thrust points upward and no wing carries the craft | Thrust to weight, centre of lift against balance, hover power and time | For craft held up by thrust alone; a thruster leaning more than 60 degrees from upright is left out. Under 1: cannot take off. Under 2: handles heavily. Hover power = full-throttle power x (weight / thrust)^1.5 x 1.35, plus the other loads. Hover time uses 80% of the battery, in still air |
| Aerodynamics | A `wing` part lies mostly flat (fins and propeller blades are left out) | Wing area, span, aspect ratio, wing loading, stall speed, best glide, neutral point against balance point, thrust to weight, cruise power and flight time | Sea-level still air (1.225 kg/m3). Stall at a lift coefficient of 1.2. Drag = 0.03 + lift squared / (pi x 0.8 x aspect ratio). Each surface lifts a quarter of the way back along its mean chord; a tail counts for half its area. Problem when the balance point is behind the neutral point (tail-heavy); warning under 5% or over 25% of the mean chord. 40% of battery power becomes push. Not checked: body lift, propeller effects, flaps, control authority, wind |
| Structure | A wing lies mostly flat, or a straight bar carries a motor or thruster | A safety factor for each wing panel and each motor-carrying bar; the weakest part; the load on the wing | Each is a beam held at one end. The wing carries 4 times the craft's weight (a hard pull-up), spread evenly; a bar is bent by the full thrust it carries. Strength is a typical figure for the material (where it yields or breaks); a material with no figure is not checked. Problem under a safety factor of 1; warning under 1.5. Not checked: tails, control surfaces, twisting, flutter, buckling, joints, landings |
| Water | `environment.fluid` is set | Floats or sinks, depth under water, spare lift, upright margin | Fresh water 1.000 and sea water 1.025 g/cm3. Sealed parts push water aside with their whole outer shape. Each part is sliced as a box. The upright margin is the classic metacentric height: problem below zero |
| Heat | A part has `heatW` | The temperature of each warm part | Each part alone, cooling from the surface of its own box in still air at 8 W per m2 per degree; 25 C air unless given. Problem over `maxTempC`; warning over a 60 degree rise |

### 2.4 The tool, and how a model iterates

- **Tool.** `build_3d_design` takes parts to add or replace by id, ids to `remove`, `fresh` to start a different object, `focus` and `callouts` to point at parts, and `environment`. Its guide is generated from the engine registry (`designToolGuide`), so it lists every engine and what each needs.
- **Feedback.** Every call returns the size, the mass, the placement checks and each engine's report as text (`describeUpdate`). The guide tells the model to fix what it can with another call before it answers, to say when a figure is an estimate, and never to invent a figure to pass a check.
- **Memory between messages.** The page sends the newest design back with each message (`ChatRequest.design3d`). The server reads it as data (`readRequestDesign`) and puts it in the tool's description (up to 14,000 characters; notes are dropped first when it is long), so "make the arms longer" changes one part instead of starting again.
- **Versions.** All calls in one answer share a session (`createDesignSession`): one new version per answer, with the changed parts marked.
- **Routing.** On a design turn (a design is in the chat, or the message asks for a physical thing) the server puts the tool on the table and takes the strong model path (`routes/chat.ts`). Any model that can call tools can drive it: the arguments are plain JSON. Any turn in a chat that holds a design carries the guide and the design (up to about 7,000 tokens on every model call) and skips the fast lane; `02` section 7 costs it at about $0.13 a turn on a strong model (assumed).
- **From a picture.** A model that can see reads the picture and writes the parts, with sizes estimated from familiar things in it. This is the model's reading of the picture, not a scan of it.
- **Switch and cost.** `CHAT_3D_DESIGN` is `off`, `admins` or `all` (`all` in the config; README decision D14). The tool calls no model and no service of its own, so free turns keep it. Tool deadline: 20 seconds.

### 2.5 The card (`design_3d`)

- **Four looks:** hologram (glowing edges on a dark stage with a slow scan), solid (materials, lit), x-ray, blueprint (a flat line drawing with the overall sizes). View presets, fit, labels, full screen.
- **Working with it:** turn and zoom, pull the design apart with a slider, hide parts, pick a part to read its facts, then "Ask about it" or "Change it" (both start a message about that part). Engine reports with their assumptions, a part list by sub-assembly with counts and mass, a version chip and marks on changed parts.
- **Beside the chat:** the same workspace opens in the side panel and follows the newest version while the person talks.
- **Downloads:** STL (millimetres), GLB, a picture of the view, and the design itself as JSON.
- **House rules met:** a compact layout (flat drawing, size, mass, worst finding) listed in `DENSITY_AWARE_TYPES`; three Gallery demos; colours from theme tokens; three.js (MIT, 0.188.0) loads only when a design card scrolls into view; one live 3D view at a time; a flat SVG drawing everywhere else, including browsers without WebGL.

### 2.6 Limits, and what to confirm before phase 0 is called done

Which pieces are committed is kept in one place, README section 2. What to confirm when the change is committed:

| Item | State |
|---|---|
| Aerodynamics and Structure engines | In this change, registered, each with its own test file of hand-worked numbers. The main suite (`design3d.test.ts`) pins the order of the seven engines |
| Openings in the live 3D view | The solver places cuts and lightens the part, and `design3d/engineShapes.ts` subtracts them from the drawn shape through `engineCuts.ts` (on `three-bvh-csg`, MIT). The flat drawing does not show openings |
| Interface layers | In this change, used by the workspace: a heads-up layer, a stage menu, a tool rail, part filters and shader effects (`Hud.tsx`, `StageMenu.tsx`, `ToolRail.tsx`, `PartFilters.tsx`, `fxPost.ts`, `fxShaders.ts`), on the logic in `uiModel.ts` (cut-away section, measure, check colours, filters, assembly, scale bar). The logic is tested in `uiModel.test.ts` and `Design3DWorkspace.test.tsx`; the Gallery and the QA scene show it on the delta-wing sample |
| `glow` | Drawn by the viewer in every look |
| Engine time on the server | Every engine runs inside the tool call. No test yet states how long each may take on an 800-copy design: add one (README section 4, step 1) |
| STL download | The drawn triangles, one mesh per copy, not merged into one solid. Fine for simple prints; not a manufacturing file |
| Hand editing, identity | A person changes a design by talking; the part inspector has no editable field yet (direct edits: phase 1). A design lives in its chat turn: no id, no link, no history outside the chat (section 8) |

## 3. Topic engines: how one is added, and which come next

**Adding one** (all in `shared/design3d/`):

1. Write `engines/<topic>.ts` exporting a `DesignEngineModule`: `id`, `label`, `about`, `inputs` (what a model must say about parts), `applies(ctx)` and `run(ctx)`, which returns an `EngineReport`.
2. Add it to the list in `engines/index.ts`.
3. If it needs a new fact about a part, add the field to `DesignPartSpecs` (`spec.ts`), read it in `normalize.ts` and list it in `DESIGN_TOOL_PARAMETERS` (`session.ts`).
4. Add its cases to `design3d.test.ts`. A test there already proves that one registration reaches the guide and the reports.

Nothing else changes: the tool's guide, the model's feedback and the card all read the registry. Rules for every
engine: pure and fast, the same answer in the browser and on the server, assumptions always returned, and a figure it
does not have is asked for, never guessed. An engine that throws reports that it could not run, and the rest go on.

**Two kinds of engine, one report.** Instant engines are plain TypeScript formulas with no network, no native code and
no model-written code; they run in the browser and inside the `build_3d_design` call on the backend. Job engines (phase
3: CAD kernels, solvers, anything native or model-written) never run inside the 1 GiB backend (decision record 0008).
They run in a compute tier and return the same `EngineReport` plus files, so the card shows both the same way, marked
"estimate" or "solved". A paid job waits for Approve. The same contract is how engines made by others
attach in phase 4: a manifest (id, inputs, tier, limits, licence) and the report shape. One code note: the guide is
built once when the module loads, so engines added at run time need it built per request.

| Order (phase) | Engine | Why | What it adds | Tier |
|---|---|---|---|---|
| 1 (phase 1) | Making (printability) | "Can I print it?" is the first question after "does it work?" | Bed fit, overhangs, thin walls, rough print time and filament from volume | Instant |
| 2 (phase 2) | Parts list and cost | Feeds the parts list asset | Bought against made parts, counts, mass, prices the person or a parts source gives | Instant |
| 3 (phase 2) | Motion and drive | Rovers, arms, gear trains | Torque, speed and reach from motor and gear facts | Instant |
| 4 (phase 3) | Structure, second pass | "Will it hold?" beyond wings and motor bars: shelves, brackets, booms, stiffness | Beam formulas for other loaded parts, with a stiffness figure per material, labelled a nominal check | Instant; solved stress later as a job |
| 5 (phase 3) | Water and Heat, second pass | Today's box slices and lone-part cooling are first checks | Hydrostatics from real sections; heat shared between touching parts | Instant |
| 6 (phase 3) | Job engines | When an estimate is not enough | Stress (CalculiX), aerofoil polars for the Aerodynamics engine, rigid-body motion (section 6) | This device or container |

## 4. From concept to exact geometry and manufacturing files

The phase 0 engine places shapes. It cannot fillet, shell or merge solids, and it cannot write STEP, the file that
machine shops and other CAD programs need. Exact geometry needs a CAD kernel.

| Option | What it is | Licence | Where it could run here | Verdict |
|---|---|---|---|---|
| build123d 0.15.0 + nanocct 8.0.2.2 | Python CAD on the OpenCASCADE kernel: real fillets, chamfers, shells, STEP | build123d Apache-2.0; the kernel wheel is Apache-2.0 AND LGPL-2.1-only WITH OCCT-exception-1.0, plus bundled libraries `[read]` | Server container | **Adopt, server-side** |
| CadQuery + cadquery-ocp | The Python CAD dialect most models have seen | Apache-2.0; kernel wheel LGPL `[once]` | Server container, native only | Later, as a second input dialect |
| Replicad 1.2.2, opencascade.js 1.1.1, occt-wasm | The same kernel built for the browser | Kernel files LGPL-2.1-only (occt-wasm with the OCCT exception) `[read]` | Browser, only by owner exception | Not now |
| OpenSCAD (openscad-wasm 0.0.4) | Script CAD on meshes: no STEP, no true fillets | GPL-2.0; the playground build is GPL-3 `[read]` | Server, as a separate process | Later, only to accept a pasted `.scad` |
| Manifold (`manifold-3d` 4.0.0) | Mesh boolean engine with closed output guaranteed; no STEP | Apache-2.0, 0.84 MB unpacked `[read]` | Browser and server | **Adopt** for merged printable meshes and clearance checks |
| JSCAD (`@jscad/modeling` 2.13.0) | Pure JavaScript mesh CAD | MIT `[once]` | Browser | Optional, for flat profiles |
| Zoo text-to-CAD API | A hosted engine | $0.0083 per second, which is $0.50 per minute `[search]` | Vendor | Not the core: cost per use and lock-in |
| Onshape and Autodesk APIs | Hosted CAD | Quotas and prices not verified | Vendor | No |
| Fornjot, Truck, Blender | Two Rust kernels; a mesh modeller | Fornjot was shut down and archived on 2026-06-19 `[read]`; Truck has no releases `[once]`; Blender is GPL and not CAD `[search]` | | No |

**Why the kernel cannot ship in the browser here.**

- The licence gate (`scripts/licence-policy.json`, enforced by `scripts/licence-check.mjs`) allows only permissive licences in the browser. GPL and LGPL are "never in the browser" and server-only for allowlisted names. AGPL is blocked everywhere. `OCCT-exception-1.0` is not on the list of accepted exceptions `[read]`.
- The upstream WebAssembly kernel wheel is 29,767,515 bytes (28.39 MiB). Cloudflare Pages refuses a file over 25 MiB `[read]`.
- A kernel is a job engine: it never runs inside the 1 GiB backend (decision record 0008), so it runs in the separate container tier.

**What runs server-side instead.**

- An exact-geometry image for a T2 container class of its own in the `dreamstream-lab` Worker (`04-compute-and-cost.md`, section 4.2), run as jobs. No secrets inside, no outbound network.
- It needs: part B of decision record 0009; a kernel entry in `copyleft.serverAllowlist`; `OCCT-exception-1.0` read and added to `withExceptions.allow`; an engine row in `platform-engine/engines.lock.json` (that folder does not exist yet); the licence texts kept in the image; the kernel unmodified.
- Open: native Python in the container, or the WebAssembly wheel under Pyodide as a second sandbox layer. The WebAssembly path is weeks old (wheel uploaded 2026-12-14, build123d 0.15.0 on 2026-12-18 `[read]`). The upstream pull request reports its tests on Pyodide 314.0.8: 3,308 passing, five skipped `[read]`. This app pins 314.0.0, untested. A spike decides.
- A browser kernel stays an owner option. LGPL allows use from another program when the library stays a separate, replaceable file and its licence texts and source location are passed on. The gain is free compute and instant sliders (one person measured a trimmed kernel at 14.46 MB and a warm rebuild at 318 ms `[read]` as reported; re-measure). It changes a written house rule, so it must be a recorded exception. This is not legal advice.

**The path from a design to an exact part.**

1. The person asks to "make it exact" on a design (a Build kind under the chip in `01-experience.md`).
2. A new translator, `shared/design3d/toBuild123d.ts`, writes a build123d script from the design without a model: each part shape has a solid counterpart, cuts become subtractions, and the placements are the solver's own.
3. The model then edits that script, not rewrites it, to add what the concept language cannot say: fillets, chamfers, shells, bosses, threads. Parameters are a typed list beside the script (name, unit, default, minimum, maximum), so the card can show sliders without running code to find them.
4. The job builds it and returns a mesh for the card and a measured report: valid solid, body count, closed volume, bounding box, volume, mass, centre of mass, minimum wall, holes, clearances.
5. The report goes back to the model as facts. An edit is kept only when no measured check gets worse, and the loop stops after three rounds (the cap in `02`). A model that looks at renders may propose a fix; it never judges one.
6. The script, parameters, files and report are saved as a new asset version (section 8).

| Format | For | Made by | From |
|---|---|---|---|
| STEP | Other CAD programs, machining and moulding quotes | The kernel. Exact surfaces, no feature history. A mesh cannot become STEP | Phase 3 |
| STL | Every slicer | three.js `STLExporter` today; one merged solid from Manifold or the kernel later | Phase 0, then 3 |
| 3MF | Slicers, with units, parts and colours | Our own writer (a zip of XML; `jszip` is already in the app) | Phase 3 |
| GLB | Viewers, AR, game engines | three.js `GLTFExporter` | Phase 0 |
| DXF, SVG | Laser cutting, routing, 1:1 paper templates, dimensioned drawings | The kernel; the blueprint look for a simple SVG | Phase 2 (SVG), 3 |
| JSON; script and parameters | The editable source, always downloadable | | Phase 0; 3 |
| Not promised | IGES, native SolidWorks or Fusion files, G-code, feature history inside STEP | | |

- **Printing.** Start with our own estimate (mass, time and filament from volume, infill and flow rate), labelled rough. Real slicing later with Kiri:Moto (MIT, runs in a browser worker `[read]`; no ready print-time output was found in it). CuraEngine and PrusaSlicer are AGPL-3.0 `[read]`: blocked. For stress meshes pin Gmsh below 5: the 5.0.0 build must be treated as AGPL `[read]`.
- **Ordering.** At launch a hand-off: the person downloads the files and uploads them at the maker's own site. Vendor quoting and ordering APIs: not verified.
- **Cost.** A 60-second CAD export or mesh job is $0.0027 at `04`'s prices (Cloudflare unit prices `[read]`; the run time is an assumption). Model tokens, not the kernel, are the cost of a design. How one approval covers a run of rebuilds is `04`'s rule.

## 5. Circuits, boards and firmware

The rule from the electronics findings: the model writes code in a language with a compiler, deterministic tools
return specific errors, and the loop repeats. A model never writes raw board files.

| Tier | What runs there | Components and licences |
|---|---|---|
| T0 this device | Compile circuit code; schematic, board and 3D preview; built-in routing; first rule checks; Gerber, pick-and-place and parts-list export | tscircuit, MIT `[read]`: `@tscircuit/eval` in a Web Worker `[read]`, `@tscircuit/checks` (MIT `[read]`) |
| T0 this device | Run Arduino Uno and Pico firmware; a MicroPython scratchpad | `avr8js`, `rp2040js`, `wokwi-elements`, the MicroPython WebAssembly port: all MIT `[once]` |
| T0 and T1 | Diagrams and sums (power budget, trace width, battery life) | `schemdraw` 0.23, MIT, pure Python `[read]` |
| T2 container | Independent rule checks and KiCad files; fallback routing; firmware compile; analog sanity runs | KiCad 10 `kicad-cli` (GPL-3.0 or later; official image 777.77 MiB compressed `[read]`), SKiDL 3.1.0 (MIT `[read]`), Freerouting (GPL-3.0, needs Java 25 `[read]`), Arduino CLI (GPL-3.0 `[once]`). ngspice runs here by default; in the browser (as WebAssembly through `eecircuit-engine` 2.2.0, wrapper MIT, 50.5 MB unpacked `[once]`) only if a licence audit of that build finds no GPL or LGPL part (search results say ngspice has some: not verified) |
| T3 vendor, later | Optional premium routing | DeepPCB: 0.50 credit per minute; packs of 1 hour for $30, 10 hours for $280, 30 hours for $800 `[search]`, through search results of the vendor's own pages. Pass-through behind Approve |

- **No CDN.** tscircuit fetches imports from a CDN by default. Switches to stop that exist (`disableCdnLoading`, `webWorkerBlobUrl`, base-URL options `[read]`), but a set-up with no third-party request is untested. It is required here, with a test that fails the build on any such request. The package is pre-1.0 (0.0.3396, 96.4 MB unpacked `[read]`): pin it, vendor it, and measure the real browser download.
- **Why a second check.** tscircuit's own autorouter repository lists 37 inputs that route with rule violations `[read]`. `kicad-cli pcb drc --exit-code-violations` returns 0 when clean and 5 on violations, and `--schematic-parity` checks the board against the schematic `[read]`.
- **KiCad.** Drive it through `kicad-cli` only and pin `kicad/kicad:10.0`. Its API works headless only from KiCad 11, and its old Python bindings are removed in KiCad 11 `[read]`. GPL programs run unmodified, as separate processes that exchange files, and are never sent to a person's device.
- **Not usable in a paid product without a contract:** Quilter's free tier (non-commercial `[search]`, through search results of the vendor's own pages); Wokwi's hosted simulator (terms not verified). CircuitJS1 is GPL code (v2 or later `[once]`) that would run in the browser: excluded by the house rule.
- **Card states.** "Draft" (a check failed or was skipped) and "Checked" (every automated check passed). Never "verified" or "guaranteed". Every card says what is not covered: radio interference, safety certification, heat under load, mechanical fit. Mains voltage and lithium charging follow `05-safety-and-policy.md`.
- **Link to the 3D design.** The board's outline and mounting holes come from the design's circuit-board part, and the Electricity engine's supply and loads seed the power budget.
- **Cost** (assumed run times): a KiCad check is a short job, under $0.003; a 5-minute routing run on 2 vCPU is about $0.02.

**Parts and datasheet sources** feed the parts list and the Sources chip's "Parts and datasheets" choice. Phase 3, and each
adapter only after a person has read its terms. Every row is not verified: none of these vendors' pages could be opened.

| Source | Gives | Limits | Terms | Verdict |
|---|---|---|---|---|
| jlcsearch | In-stock parts of one board assembler, as JSON; can be self-hosted on a Worker | No documented rate limit; clients are asked to revalidate within 24 hours | Code MIT `[once]`; the data's own licence is not stated | First, served through our own origin; ask the assembler about the data |
| Mouser Search API | Price and stock | 30 calls a minute, 1,000 a day, 50 results a call | A key by application, tied to the application it was issued for | Apply (README D12) |
| DigiKey Product Information API | Price and stock | 120 requests a minute, 1,000 a day | The agreement is said to forbid bulk download and building a database: cache per request only | Apply (README D12) |
| LCSC | Price and stock | By application; signed requests | Not published | Apply; do not depend on it |
| Nexar | Many distributors in one call | Counted per part returned; the free plan is small | Paid prices are not published | Avoid at launch |

At 1,000 calls a day, one distributor key prices about 40 parts lists of 25 lines a day. Until an adapter ships, the parts
list takes prices the person gives.

## 6. Simulation by tier

| Tier | Use it for | Tools and licences | Cost per job |
|---|---|---|---|
| T0 this device | Instant engines; rigid-body motion; mesh checks; small frame and finite-element models | The registry engines (ours). Rapier 0.21.0 (Apache-2.0 `[read]`). MuJoCo's official WebAssembly build 4.2.0 (Apache-2.0; upstream calls it work in progress `[read]`). Manifold. Later a self-hosted Pyodide wheel set: numpy, scipy, sympy (in the pinned 314.0.0 distribution `[read]`), `pint`, `scikit-fem`, `PyNiteFEA`, `control` (pure wheels with every dependency met `[read]`; not yet run) | $0 |
| T1 existing Python runner | Short sums an agent needs on the server: sizing, unit checks, small tables | The same Pyodide. 15 seconds per call as wired (the runner accepts 30), one queue for everyone | Free today |
| T2 container | Solvers | CalculiX stress (GPL-2.0 or later), Gmsh below 5, SU2 (LGPL-2.1) or OpenFOAM (GPL-3.0 or later) for small flow cases, XFOIL (GPL), PX4 (BSD-3-Clause) or ArduPilot (GPL-3.0 or later) flight software: licences `[read]` in each repository (XFOIL's wording and CalculiX's "or later" `[search]`), all as separate processes | 2-minute aerofoil sweep: $0.0025. 5-minute stress run on 2 vCPU: $0.018. 20-minute flow run on 4 vCPU: $0.134 |
| T3 GPU vendor, later | Learning a controller in simulation; generated meshes | Vendors in `04-compute-and-cost.md` | Prices not verified |

- **T1 must keep its files.** `run_python` returns pictures and text files of 2,000 bytes or less; every other file a script writes is named and then dropped (`server/src/ai/tools/runPython.ts`). The fix is to save output files as asset versions (section 8).
- **Keep T1 light.** Job engines never run inside the 1 GiB backend, and WebAssembly memory there is never given back. A Lab step on T1 imports nothing beyond a short named list (proposed: the standard library and numpy); a script that imports sympy, scipy or a plotting package runs on this device (the phase 2 wheel set) or in T2. T1 is one queue for the whole platform: when the wait runs out, the analyst reports "not calculated" and the figure is labelled assumed, never guessed.
- **Do not install in Pyodide as published:** `pymoo`, current `anastruct` (also GPL-3.0), `poliastro`, Python `rdkit` `[read]`. AeroSandbox must be pinned to 4.5.0 with NeuralFoil 0.4.x for our Pyodide `[read]`; it needs CasADi, which PyPI lists as LGPL `[once]`: server side only. RocketPy (MIT) installs without a self-built wheel `[read]`, but pulls an LGPL dependency: server side only.
- **Blocked:** FluidX3D (no commercial use `[read]`), Gmsh 5.0.0 (AGPL `[read]`), XFOIL or OpenSCAD in the browser (GPL).
- **Honesty.** Every result card carries its assumptions, the range it is valid for and what was not checked. A 2D aerofoil tool or a coarse flow run is indicative, never a certificate.

## 7. Generated meshes, and when they are worth paying for

A generative model turns words or a picture into a triangle mesh. It looks right. It has no sizes you can trust, no
parameters, no flat faces that are exactly flat and often no closed volume, and it can never become a STEP file.

- **Worth paying for:** organic or decorative shapes (a figurine, a creature, a sculpted shell), and a visual reference for the person or an agent. **Not for:** a mount, an enclosure, a gear, a frame. Those are parts (sections 2 and 4).
- **Rules.** A separate tool and card named "Concept mesh". "Not dimensionally accurate" on the card and in every export. No engine runs on it, so it never shows a mass or a strength. GLB, STL and 3MF only. Paid per generation through the same reserve and settle path, behind Approve. Phase 4.
- **Prices: not verified** (search summaries only): about $0.02 to $0.60 per generation across the hosted services the findings list. One of them raised a price by half in the last week of 2026, so keep one adapter with a dated price table.
- **Licences.** Do not self-host: Cloudflare Containers have no GPU type `[read]`. The Hunyuan3D-2.1 licence excludes the EU, the UK and South Korea, including use of its output there `[read]`: avoid it. Other model licences and each vendor's terms on output: not verified; read them before choosing.

## 8. The asset model: identity, versions, storage, export

**Today (phase 0).** A design is JSON on its chat turn, saved with the chat and sent back with each message. Its
version counts answers. There is no id, no link and no file storage for the chat.

**From phase 2.** An asset is something the AI made that outlives its chat turn and belongs to a project
(`research_projects` in `02-research-and-agents.md`).

| Field | Meaning |
|---|---|
| `asset_id`, `project_id`, `user_id` | Identity and owner |
| `kind` | `design_3d`, `cad_part`, `circuit`, `drawing`, `parts_list`, `calculation`, `sim_result`, `report`, `concept_mesh`, `firmware` |
| `version`, `parent_version` | A whole number that goes up with each answer or each edit by the person. Restoring an old version makes a new one |
| `source` | The editable truth: the design JSON, or a script with parameters, or circuit code, or calculation cells |
| `files[]` | Files made from the source: format, storage key, size, SHA-256 |
| `report` | Engine reports, checks, assumptions and the state (`draft` or `checked`) |
| `made_with` | Language version, engine ids and versions, kernel or solver version, model, and the run that made it |
| `release` | The release level and safety sheet from the check in `05-safety-and-policy.md` |
| `spend_ref` | The reserve and settle record of a paid run. No amount is stored on the asset or shown on its card |

- **Rows:** Postgres tables `research_assets` and `research_asset_versions`, added to the hand-applied `server/sql/research_lab.sql` that `02` introduces (idempotent, server access only). Sources up to 512 KiB stay in the row.
- **Files:** a new R2 bucket bound to a Worker (`04-compute-and-cost.md`); the account already has two buckets for other features. The backend container has no bucket binding, so it writes through a signed Worker route, and downloads use a short-lived signed link on the app's own origin. Keys: `lab/<user>/<project>/<asset>/v<version>/<file>`.
- **In the chat:** the card holds `{ assetId, version }` and a small copy so it draws at once. The design sent back with a message becomes a reference to the asset (request fields: `01-experience.md`).
- **No polling.** A card reads its asset when it is opened or when the page regains focus. A running job reports through the run's own stream.
- **Around it:** the Library lists assets (`services/chatLibrary.ts`, `components/chat/libraryWall.ts`) from the copy that arrives with the one read on return (`services/resume.ts`); it makes no request of its own. Account deletion and data export cover the rows and the bucket (`services/accountDeletion.ts`). The release check in `05` runs before a version can be saved or shared.

## 9. Each asset kind as a card

| Asset | Card type and tool | Compact layout | Detailed layout | Exports | Tier | Phase |
|---|---|---|---|---|---|---|
| 3D design | `design_3d`, `build_3d_design` (exist) | Flat drawing, size, mass, worst finding | Four looks, pull apart, part facts, engine reports, part list | STL, GLB, PNG, JSON | T0 | 0 |
| Report | `document` (exists), with the checked citations of `02` | As today | As today | Markdown, HTML, PDF (through the browser's print dialog); Word where the platform documents flag is on (admins only today) | T0 | 1 |
| Drawing | `drawing` (new) | Thumbnail and overall sizes | Front, top, side and pictorial views with dimensions | SVG, PDF; DXF with the kernel | T0, then T2 | 2 |
| Parts list | `parts_list` (new) | Line count, total mass, parts still to source | Table: part, count, material or part number, mass, bought or made | CSV, JSON | T0 | 2 |
| Calculations | `calculation` (new) | Headline result with its unit | Cells: inputs, formula, result, plot from the chart kit, assumptions | Python file, Markdown, CSV | T0, T1 | 2 |
| Exact part | `cad_part` (new) | Thumbnail, bounding box, volume, state | Viewer with section view, parameter sliders, measured report, versions | STEP, STL, 3MF, GLB, DXF, SVG, script | T2 | 3 |
| Circuit | `circuit` (new) | Schematic thumbnail, part count, Draft or Checked | Schematic, board and 3D tabs; check list; parts | Gerber zip, parts list, pick-and-place, PDF, KiCad project | T0 and T2 | 3 |
| Simulation result | `sim_result` (new) | Headline and worst finding | Plots, inputs, assumptions, valid range | CSV, SVG or PNG, the input files | T0 to T2 | 3 |
| Firmware | `firmware` (new) | Board name, compiles or not | Code, simulator, serial output | Source, compiled image | T0 and T2 | 3 to 4 |
| Concept mesh | `concept_mesh` (new) | Thumbnail and the "concept only" label | Viewer | GLB, STL, 3MF | T3 | 4 |

Every new card follows the house rules: a Gallery demo and a real compact layout (`GALLERY_DEMOS`,
`DENSITY_AWARE_TYPES`); the heavy library loads lazily and never in the compact layout; tokens only; plots from the
inline SVG chart kit; no colour on or beside a price; people on the included usage see a share of usage, never
dollars; a paid step waits for Approve; nothing polls the backend.

## 10. Order of work, cost, and what stays undecided

| Phase | Build ships | Needs | Cost to run | Proves |
|---|---|---|---|---|
| 0 (this change) | The 3D design engine: language, solver, seven engines, tool, card | Nothing new | $0 on free models; about $0.13 a design turn on a strong model (assumed) | To prove, not yet shown: a live model builds and revises a physical design by talking, on the five fixed briefs |
| 1 | The open items in 2.6; the Making engine; the Build chip honoured by the server (`01`); the check before hardware work (`05`); direct edits and engine overlays, on a structured field in `EngineReport` | Code only | $0 | The chip is real; the engine holds up on designs beyond a quadcopter |
| 2 | The asset store; `run_python` keeps its files; drawing, parts list and calculation cards; the parts list and cost engine and the motion and drive engine; assets in the Library | Tables in the SQL file, one bucket, one Worker route | Storage only | A design outlives its chat and can be reopened, restored and exported |
| 3 | Exact parts with STEP; circuits with the KiCad check; parts sources; simulation jobs; job engines; the second passes of Structure, Water and Heat | Part B of decision record 0009, licence-policy entries, the Approve path | $0.0025 to $0.134 a job (`04`) | Paid compute is small, metered and approved; "Checked" means something |
| 4 | Concept meshes; GPU jobs; engines others can add | A GPU vendor; a review step for engine manifests | Per generation or per GPU minute | Demand exists before we carry a GPU bill |

**Owner decisions this document feeds** (one list, README section 5).

| README id | What this document adds |
|---|---|
| D10 | Allow the OpenCASCADE kernel on the server (an allowlist entry and the OCCT exception): recommended yes. A kernel in the browser later, as a recorded exception: not now. ngspice on the server unless a licence audit clears its browser build. Instant engines may run in the chat turn on the backend; job engines never |
| D6 | A storage allowance per person, and how long old versions are kept |
| D12 | Applications to Mouser and DigiKey, and a question to the board assembler about jlcsearch's data (section 5) |
| D18 | Which mesh vendor, if any, and whether the feature is worth its support cost |
| D20 | A self-hosted Pyodide wheel set for this-device sums (a larger download on phones). Whether a "Checked" board or part may link out to a maker's upload page |

**Not verified, to check before relying on it.** Mesh generation prices and output terms. Maker quoting and ordering APIs. Hosted CAD quotas. Every run time used in a cost example. Whether the pure Python wheels run under our Pyodide. A tscircuit set-up with no third-party request. The licences inside the ngspice WebAssembly build. Wokwi's terms. Every row of the parts table in section 5. The `[once]` items: the firmware simulators, Arduino CLI, cadquery-ocp, Truck, JSCAD, `eecircuit-engine`, CasADi's licence.
