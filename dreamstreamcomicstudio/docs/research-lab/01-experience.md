# 01. The product and the experience

- **Status:** Proposed. Section 13 lists the owner decisions it feeds. "Research Lab" is the plan's working name.
- **Date:** 2026-12-30
- **Reads with:** `02-research-and-agents.md` (sources, reading PDFs, citation checks, agent rounds, runs that
  outlive a tab), `03-build-engines-and-assets.md` (the 3D design engine, topic engines, circuits, stored assets),
  `04-compute-and-cost.md` (compute tiers, prices, the money path), `05-safety-and-policy.md` (tiers and checks).
- **This document:** what a person sees and does, and which code makes each control true.
- **Marks,** as in the README. **(code)**: read in this repository on 2026-12-30. **(read)**: a fact-checker opened
  the source's own page that day. **(search)**: confirmed only through search results that quote the page. **Not
  verified**: nobody could confirm it, so do not budget or advertise on it.

## 1. The answer first

| Question | Answer |
|---|---|
| What is it? | A mode inside Chat. A person turns it on in the message box. The chat then researches an idea, argues about the design, and builds things the person can open, turn and change. |
| Why not a new studio? | The vision parks "new product surfaces" (`docs/VISION.md`). A new studio id must agree in five places (four lists in code and a SQL check applied by hand) plus a platform manifest before the tests pass (code). A mode needs none of that. |
| What do we lead with? | The **build pack**: research, numbers, a 3D design, parts and steps, with a source or a calculation behind every number. Not "chat makes a 3D part": Anthropic shipped that as Claude 3D Builds on 2026-12-21, on its $20 plan and up (read). |
| What exists today? | Phase 0, in this same change: the 3D design engine (section 4). It adds no infrastructure. A design turn costs nothing on free models, and strong-model tokens once paid work is allowed (`04`, section 6.2). |
| What does a person pay with? | Nothing new. There is no new currency. Paid work is priced in dollars of real cost, shown to people on the included usage only as a share of their usage, and waits for Approve (`04`). |
| What does a free turn get? | Free models, the 3D design engine and its checks, quick research by one agent (standard depth too if the owner agrees), and compute on the person's own device (section 12). |
| What is the standard for the interface? | Technical and deep inside the workspace: looks, filters, overlays, measurements and motion. Plain controls around it. Section 9 says what the 3D stage does today and which instruments come next, by phase. |

## 2. Who it is for, and the gap

**For:** hobbyists, students, makers and teams of two to five who want to get from "I want to build X" to a pack
they can order parts for and build, without learning three professional tools. **Not for:** certified engineering
work, safety-critical work, production board layout. The first screen says so. Adults only at launch (`05`). This
is a new audience: Chat's starters and tool categories name everyday life and comics, not engineering (code).

What each kind of product leaves out, December 2026:

| Need | General assistants | Claude 3D Builds | Paper-research tools | CAD and circuit-board tools | "Idea to build" generators |
|---|---|---|---|---|---|
| Cited research on earlier designs, datasheets and standards | Yes | A separate feature | Papers only | No | No |
| Calculations a person can open and run again | Sometimes | A stress estimate | Rare | Rule checks | No |
| A 3D model changed by talking | No dedicated feature found | Yes | No | CAD tools only | A picture |
| Mechanics, circuit and firmware in one pack | No | Not described | No | No, one field each | Unchecked |
| Do the parts agree (battery, motors, mass, fit)? | None found | Not described; its stress test checks one part at a time | None found | None found | None found |
| Critique by several agents that the person can see | Hidden | Not described | Hidden | No | No |
| A price before a heavy run | None found | Not described | None found | None found | None found |

| The evidence behind the table | Mark |
|---|---|
| Claude 3D Builds: beta since 2026-12-21 on Pro ($20 a month), Max ($100) and Ultra ($200). It starts from a description, photo, sketch or CAD file, gives a physics scene, a stress test, parts lists, how to make each part, how they fit and step-by-step guidance, and exports STL, 3MF and STEP (3D file formats). Its help page says stress tests "check one part at a time, and don't account for joints, tipping, or sudden impacts", and describes no circuits, boards or firmware. That is an absence on a page, not a promise that it stays so. | read |
| Research modes in other assistants: a switch in the message box, questions first, a plan to approve, live progress, a cited report. Treat this as the pattern people expect, not as quoted fact. | search |
| Prices before a run: one agent vendor's help centre says its system "is not yet equipped to provide accurate predictions of credit usage" before a task. One research agent sold runs at a flat $200 at launch. Microsoft publishes the clearest quota: 25 research queries a person a month on a $30 plan. | search; the $30 price was read |
| Prices of AI circuit-board tools. Do not quote them. | not verified |

**The gap in one sentence:** among the products surveyed in December 2026 (most through search results only),
none at a consumer price hands over a build pack that is cited, calculated, checked across mechanics and
electronics and criticised in the open, and none shows a price for a heavy run before it starts. **Where not to
compete:** the quality of one generated part, the length of a report, automatic board routing.

## 3. Positioning and the name

> For makers, students and small teams who want to build a real thing: the lab inside your chat. Claude 3D Builds
> gives you a 3D design with a parts list and steps. This adds the research behind it, the calculations you can
> run again, the electronics, and a price before anything heavy runs.

| | Name | Why | Collisions seen for the Studio form of each name (search only; the Lab forms were not searched; no legal clearance: not verified) |
|---|---|---|---|
| **Proposed** | **Build Lab** | Says the outcome. Fits a drone, a keyboard or a shelf. "Build pack" follows from it. Short enough for a chip (a small labelled button). | Not searched. For Build Studio: US trademark applications for BUILDER STUDIO and BUILDERS STUDIO (2026). Claude's feature is "3D Builds". |
| Alternative | **Maker Lab** | Names the audience. | A 3D-printer maker runs a tool called MakerLab for the same audience. That is why it is not the pick. |
| Alternative | **Invention Lab** | Aspirational; suits students. | Not searched. For Invention Studio: no filing found in one search; a university makerspace is said to use the name. |

The family comes from the landscape research, whose first choice was "Build Studio" with "Lab" as the mode in
chat. This is a mode, not a studio, so "Studio" goes and "Lab" stays. The rules for the words:

- Controls say **Lab** ("Open in Lab", "Lab run"). What comes out is a **build pack**. The group in the "+" menu
  is labelled **Research**: the findings advise against that word as a mode name, so it names only the group.
- Avoid "Design Studio" (used twice in this field) and "Assets" as a label (Comic Studio's image tab; one name per
  thing is tested in `tests/config/naming.test.ts`). Code keeps the working name until the owner picks (D2).

## 4. The three pillars, as a person meets them

| Pillar | What the person sees | What the app has today (code) | What is new | Detail |
|---|---|---|---|---|
| **Research** | Real sources, read in full. Numbered citations. Under every number a "how we know" line: the source passage or the calculation. A claim that could not be checked says so. | A research engine with three depths (3, 5 or 8 questions; 0, 8 or 14 pages read) over general web search, paper search that returns short abstracts, a `research_report` card. Citations are numbered but not checked. PDFs are not read. | Scholarly and patent sources first, then standards and parts sources as their terms are read; PDF reading; checks claim by claim. | `02` |
| **Agents** | A small team with named jobs: scouts read, designers propose, an analyst runs the numbers, reviewers criticise, and one lead writes. It works in rounds. At checkpoints the person picks, steers or stops. | A swarm of up to 4 agents in one pass with a flat trace card, and helpers for up to 4 sub-tasks. Their entry points in the composer were removed and are on hold. | Rounds, roles, one written design state, checkpoint cards. | `02` |
| **Build** | Things the AI makes and keeps changing while the person talks: first the 3D design and its topic engines, then drawings, a bill of materials (the parts list with quantities and cost), calculations, reports and circuits. | The 3D design engine (below). Charts, tables, pictures, a small Python step, and documents (Markdown, HTML, PDF through the browser's print dialog; Word where the platform documents flag is on, admins only today). | Every other kind, and an identity and versions for each. | `03` |

### Phase 0 as the code shows it

What is in this change and what has not been shown yet is kept in one place: README, section 2.

| Piece | Where | What it does |
|---|---|---|
| Design language | `shared/design3d/spec.ts` | An object is a list of named parts in millimetres. Twelve shapes, from a block to a shaped body (a skin over cross-sections, for hulls and fuselages) and a wing with a real airfoil section (a tip chord near zero is a delta). A part attaches to a face of another part, repeats (around an axis, along a step, mirrored) and can be cut out of another part. 24 materials. Up to 200 parts. |
| Solver | `shared/design3d/solve.ts` | Places every copy, measures size, mass and balance point, and names a part that touches nothing. |
| Topic engines, one registry | `shared/design3d/engines.ts`, `engines/` | Seven registered: Mechanics, Electricity, Flight (craft held up by thrust alone), Aerodynamics (winged craft: stall speed, glide, whether the nose holds steady), Structure (whether wings and motor-carrying bars are strong enough), Water and Heat. Each returns a headline, numbers, checks and what it assumed, and runs only when the parts carry what it needs. A new topic is one module and one line. |
| Chat tool `build_3d_design` | `server/src/ai/tools/design3d.ts` | The reports go back to the model after every call, so it can fix a design before it answers. An answer makes one new version. The newest design travels with the next message (`ChatRequest.design3d`), so "make the arms longer" changes parts by id. It calls no model and fetches nothing, so free turns keep it. Stage switch `CHAT_3D_DESIGN` (`all` in the config; D14). |
| Card `design_3d` | `components/chat/artifacts/Design3DCard.tsx`, `design3d/` | Four looks, a pull-apart slider, part picking with "Ask about it" and "Change it", the engine reports, a part list, downloads (STL for 3D printers, GLB for other 3D apps, PNG, JSON), full screen and "Open beside the chat". The 3D library (three.js, MIT) loads only when a card comes into view; a flat drawing serves the small view and browsers without 3D. |

It is not an engineering drawing. The card says sizes, mass and checks are estimates, and from a picture the model
estimates sizes and must say so. A person changes a design by talking; direct edits are planned (section 9).

## 5. The composer: one Research group

**The rule.** A control in the message box ships only when the server honours it. The Web switch was removed
because the server ignored it (`docs/features/chat-composer.md`). Every chip below names its server gate, and
ships with one route test beside `server/src/routes/chat.design3d.test.ts` (`chat.researchDepth.test.ts` and so on).

**Where it lives.** The existing "+" menu gains one group, **Research**: one row that opens a sheet
(`AdaptiveSheet`) holding the five chips, since five sets of options do not fit a menu on a 320 px phone. What is
on shows above the words: a chip per setting from tablet width, one summary chip on a phone ("Lab: Deep, Team").

| Chip | Choices (bold: on when the group is first used) | What it does | What it costs the person | The server gate that honours it (proposed; the names are in the code) | Phase |
|---|---|---|---|---|---|
| **Depth** | Quick, **Standard**, Deep. While Free only is on the default is Quick, and Standard and Deep are marked as needing paid work, until D3 is agreed | How many questions are asked and how many sources are read in full. | Quick and Standard by one agent: inside the chat turn. Deep: a plan with a quote first. | When `research.depth` is set, `prepareChat` (`server/src/routes/chat.ts`) runs the research engine directly for a research ask, at a depth the server fixes, on the path the `/research` skill uses (`server/src/ai/recipes/runRecipe.ts`), which already streams a trace. A research ask is the message sent with the chip newly set, a message that matches today's research pattern (`researchIntent`), or a tap on "Research this". Every answer in a Lab chat says in one line what ran. The names map to the engine's `quick`, `standard`, `exhaustive`. | 1 |
| **Sources** | **Web**, **Papers**, Patents, My files. Standards, and Parts and datasheets, appear when a source's terms have been read (`02` section 3, `03` section 5) | Which families of sources the whole turn may use. With only "My files" on, nothing outside the person's files is read. | Nothing of its own. A paid step, such as reading a scanned PDF by OCR (text recognition), asks first. | `prepareChat` builds the whole turn's source set from `research.sources`. With Web off it also drops `web_search`, `read_url` and the provider's web grounding. With only My files on it drops every tool that fetches. Each source is a first-party adapter with a licence verdict in `docs/DATA_CONNECTORS.md` and a call budget in `server/src/lib/providerUsage.ts`. | 1; files kept across turns: 2 |
| **Team** | **One agent**, A team | One agent, or a team that works in rounds with checkpoints. | More model work. `02` estimates a standard team round at about 6% of the default $10 budget, from list prices and assumed token volumes; Anthropic reports about 15 times the tokens (the units models are priced in) of a chat for its own multi-agent research (read). Always a plan with a quote first. | Today the server reads two names from `ChatRequest.tools`; one is `run_agent_swarm`, on OpenRouter turns only. The new field selects the rounds engine in `02`. | 2 |
| **Build** | **3D design**; later Drawing, Parts list, Calculations, Report, Circuit | Which things the chat may make and keep changing. | 3D design: nothing on free models; strong-model tokens on a paid turn. Later kinds: per kind in `03`. | A present `research.build` with `design_3d` forces `build_3d_design` onto the tool menu. A present field without it makes `design3dTurn` false. An absent field keeps today's behaviour: the tool is offered when the message asks for a physical thing or a design is in the chat, under `CHAT_3D_DESIGN`. | 0 without the chip; chip 1 |
| **Compute** | **This device**, Cloud (asks first) | Where heavy calculation may run. | This device: nothing. Cloud: a quote as a share of usage, behind Approve: for one job, or as a ceiling for a run of jobs. | This device: the server offers no metered compute tool. Cloud: a metered tool is offered, each job runs under an approved plan, and its cost goes through the existing reserve before and settle after (`reserveForOperation`, `settleReservedOperation` in `server/src/services/usageEnforcer.ts`). A Free only request (`X-Free-Only`) never gets it. | 3 |

- **"This device"** also keeps the small free Python step every chat already has on the server (15 seconds a
  script, one script at a time for everyone; code). It is not metered, so the chip does not govern it (`04`).
- **One spend word.** A plan card with **Approve** appears whenever a run is more than one ordinary turn of paid
  work: Deep, a team, a cloud job, a paid reading step. Approve on a priced plan is the consent to paid work for
  that run, said in the card's text, with no second control (`SPEND_LABEL` in `tests/config/priceDetect.ts`).
- **Usage words.** A quote reads as a share ("≈1.3% of your usage"). The usage pill today counts what is left in
  comic pages (`friendlyUnitsFor` in `server/src/services/platformAllowance.ts`); in a Lab chat it says the share.
- **A chip the turn cannot honour is not offered.** The agent tools work on OpenRouter turns only (code), so on
  a person's own direct key Depth and Team are left out. Sources and Build are offered there.

**The request.** One optional field, so older pages and the iOS contract are untouched (`docs/ios/COORDINATION.md`:
new things are "an added field, an added card type"). The page also sends `clientContext.researchLab: true` (added
to `sanitizeClientContext`), so the server makes new cards only for a page that can draw them, as for `savesBoards`.

```ts
// apiTypes.ts ChatRequest; the same shape on ChatSession (services/chatStorage.ts)
research?: {
  depth?: 'quick' | 'standard' | 'deep';
  sources?: Array<'web' | 'papers' | 'patents' | 'files'>; // 'standards' and 'parts' join later
  team?: 'one' | 'team';
  build?: Array<'design_3d'>; // grows with each kind in 03
  compute?: 'device' | 'cloud';
  projectId?: string; // phase 2: the Chat project this chat belongs to (section 8)
  design3dRef?: { assetId: string; version: number }; // phase 2: replaces the design sent back in full
};
```

## 6. One journey: "design me a delta-wing drone"

| # | The person | The Lab | On screen | Works today? |
|---|---|---|---|---|
| 1 | Opens "+", Research: Deep, Web + Papers, A team, 3D design, This device. Types: "Design me a delta-wing drone, 1 m span, electric, hand-launched, that looks like the fighters in my favourite space film." | Checks the whole brief against the policy before any agent starts (`05`). A hobby aircraft passes with safety notes. A request to arm it is refused there. The film sets the spirit; a copy of a named craft is declined and an original offered. | A "Rules that apply to this build" card, filled from a dated rules pack, never from a model's memory. | Chips and check: phase 1 |
| 2 | Answers a question card: budget, tools owned (printer, soldering iron), skill, where it will fly. Defaults are shown; it can be skipped. | Keeps the answers as the brief. | The `clarify` card (tool `ask_user`). Once answered it is one line. | Card: yes. Stored brief: phase 2 |
| 3 | Reads the plan and taps Approve. | Plans the questions to answer, sources to read, calculations, things to make, the team, the rounds, a time range and the quote. Nothing runs before Approve. | A plan card: rows say what will be done; one quote, on Approve in ink; "Free" only on a row that stands beside a priced one; "Change something", "Not now". | Phase 1 (one agent), 2 (team) |
| 4 | Watches, or leaves. | Scouts read papers and datasheets in full. Designers each propose a concept. The analyst runs the numbers. | One live line. A run card with a lane for each agent. Sources arrive in the panel. | Phase 1 to 2 |
| 5 | Picks concept B at the checkpoint and adds "lighter; I only have a 3-cell battery". | Reviewers list B's defects in the open (balance too far back, motor heavier than needed). The lead builds B in the 3D engine. | A checkpoint card with at most three choices and a text box. Then the first 3D design: a `wing` with a near-zero tip chord and 45 to 65 degrees of sweep, a shaped body, fins, a motor with its thrust, a battery with its capacity. | 3D design: yes. Checkpoints: phase 2 |
| 6 | Reads the engine reports. | Mechanics, Electricity, Aerodynamics and Structure give mass, balance point, supply against draw, stall speed, glide, whether the nose holds steady, thrust to weight, flight time and whether the wing is strong enough. | Reports on the card; "Show it" points at the part; what each engine assumed. | Yes. All of it is an estimate |
| 7 | Taps the wing, "Change it", types "5 degrees more sweep". | Changes that part by id. The engines run again. | A new version with the changed parts marked. The panel beside the chat follows the newest design. | Yes |
| 8 | Asks "how do we know the motor is enough?" | Shows the source passage for the thrust figure and the calculation, which the person can run again. | A "how we know" popover; a calculation card. | Phase 1, calculation card 2 |
| 9 | Asks for a check in moving air beyond the estimate. | Offers a cloud job with a quote. | An approval card that reads "≈1.3% of your usage" (a 20-minute flow run at `04`'s price; job length assumed): ink, no colour. | Phase 3 |
| 10 | Asks for the pack. | Checks each thing before release (`05`), then assembles the pack. | The build pack: a cited report, assumptions, "what we did not check", parts list, steps, files. | Downloads: yes. Pack: phase 2 |
| 11 | Comes back the next day. | Nothing ran on a timer. The project holds the brief, sources, decisions and versions. The run's state and the asset list arrive with the one read on return (`services/resume.ts`). | A "For you" card says what is waiting, drawn from that copy: Home and the Library make no request of their own. The panel reopens at the newest version. | Phase 2 |

## 7. Cards and things made: what exists, what is new

| Card (type) | Job | State | Note |
|---|---|---|---|
| `design_3d` | The 3D design and its engine reports | New in this change | Compact layout, Gallery demos, QA scene `design-3d` |
| `clarify` | Questions before a run | Exists | Acts once, then one line. Older styling held in guard baselines: restyle, do not copy |
| `research_report` | Head of a research run: depth, questions, sources | Exists | Older styling; shows the first 12 sources. Rebuilt in phase 1 |
| `swarm_trace`, `agent_activity` | Steps of agents and tools | Exist | A flat list with no rounds; developer-only on the Gallery wall |
| `document`, `chart`, `data_table`, `resource_bundle`, the image card | Report, plots, tables, a zip of text files, a concept picture | Exist | The report stays a `document`, with checked citations (`02`). A picture is labelled a picture, not the design |
| `learning_path`, `quiz`, `flashcards`, `code_exercise` | Learning (section 11) | Exist | |
| `research_plan` | The plan, its quote, Approve | New, phase 1 | A card that acts: joins `ACTING_TYPES` and `CHAT_WAITING_KINDS`, gets an identity in `cardOutcomes.ts`, settles to one line ("Approved, 2 rounds"; "Not now, nothing spent") |
| `research_run` | Lanes, rounds, sources read | New, phases 1 to 2 | A progress card (`PROGRESS_TYPES`); replaces `swarm_trace` for Lab runs |
| `evidence`, `rules` | Each claim with its passage and verdict; "Rules that apply to this build" | New, phase 1 | From `02` and `05` |
| `checkpoint` | Up to three choices and a text box between rounds | New, phase 2 | Acts; the choice is saved as a decision (`02`) |
| `drawing`, `parts_list`, `calculation`, then `cad_part`, `circuit`, `sim_result` and others | The other things made | New, phases 2 to 4 | Types, layouts and exports are in `03`, section 9 |
| `build_pack` | The pack's contents and downloads, after the release check | New, phase 2 | Named here; its parts come from `03` |
| `compute_job` | A cloud job's quote, Approve, progress and receipt | New, phase 3 | A card that acts, in the chat column, never inside the 3D stage (`04`, section 7) |

Every new card owes the same things (`CLAUDE.md`, held by tests): a type in `apiTypes.ts`, a renderer in
`ARTIFACT_RENDERERS`, a demo in `GALLERY_DEMOS`, wall copy with an example prompt, a tool mapping
(`widgetStudioMeta.ts`), a real small layout in `DENSITY_AWARE_TYPES` and a QA scene. Heavy parts load lazily.

**Identity.** Today a card is data inside its chat turn, with no id of its own and no history beyond the versions
of an answer (code). The 3D design carries a version number and returns with each message, which is enough inside
one chat. From phase 2 each made thing has an id and stored versions, so it can be reopened and compared (`03`).

## 8. The side panel as a workspace

Today (code) the chat opens a card beside the conversation: a 60/40 split, 320 to 760 px wide, full screen on
phones. It takes a map, the code playground, media and, since this change, the 3D design, which follows the
newest version after each answer on a wide screen. The Lab makes that panel the place where the project lives:

| Tab | Holds | Phase |
|---|---|---|
| Design | The 3D stage, reports, part list (exists as the `design_3d` panel) | 0 |
| Sources | What was read, with licence and link; what each source supports | 1 |
| Brief | The question card's answers, the limits from `05`, decisions taken | 2 |
| Numbers | Calculations; every figure opens its cell | 2 |
| Parts, Steps | Bill of materials; build steps | 2 |
| Circuit | Schematic and board | 3 |

**What a project is.** A Chat project today is a folder of chats kept only on the device (`ChatProject` in
`services/chatStorage.ts`). Proposed (D20): a Lab project is that same folder, which gains a server row with the
same id (`research_projects`, `02`) when its first run needs one. On a phone the panel is full screen behind a
`Chat | Lab` switch, the pattern Comic Studio uses for `Chat | Board`. One tab is live at a time.

## 9. The interface standard: technical inside, plain around

The owner asked for an excellent, highly technical interface with depth, animation, effects and filters. The
plan's reading, for the owner to confirm (D19): **the stage and the panel are content, like a chart's plot, and
may be rich; the controls around them stay in the Atlas language** (tokens and recipes only, ink buttons).

| Layer of the 3D stage | What it does | State of the code (README section 2; confirm at commit) |
|---|---|---|
| Looks | Hologram: glowing edges and see-through faces on a dark stage, fine scan lines and a slow sweep of light (a shader); it turns slowly until first touched. Solid: lit materials. X-ray: faint faces with full edges. Blueprint: a flat line drawing without perspective, with overall sizes on measure lines | Committed |
| Handling | Turn, zoom, pull apart with a slider, pick, hide, four set views, fit, full screen, open beside the chat | Committed |
| What changed, labels | Changed parts pulse when a version arrives; the camera flies to a picked part. Up to 8 labels pinned by the AI, plus the picked part's name, follow the parts | Committed |
| Economy | Draws a frame only when something moved; one live viewer at a time; still under reduced motion; a flat drawing without 3D | Committed |
| Filters and check tints | By sub-assembly, material, "changed in this version", "named by a check", or a word; the rest fades to a ghost. Each part tinted by its worst finding (fine, look at this, problem), always with a word and a mark | In this change |
| Tools and keys | One tool in hand at a time: pick, measure between two points, a cut-away plane along width, depth or height with a hatched face, pull apart, and the design assembling itself part by part. Keys: 1 to 4 looks, F fit, M measure, X cut, [ and ] move the cut, L labels, Esc | In this change |
| Heads-up layer and effects | Corner marks, the design's key figures, one mark for each engine report, how the view is turned, a scale bar. Bright things bleed light around them (bloom), smoothed edges, a fade between looks. A device slower than 25 frames a second for 36 frames in a row is stepped down, first to fewer pixels, then to a plain draw | In this change |

| Research and agent surface | Layers, filters and motion | Phase |
|---|---|---|
| Sources tab | Sources arrive one by one as they are read, each with its family, licence and link. Filter by source family and by "used in the report". Tap a source to see every claim it supports | 1 |
| Evidence card | One row per claim: its basis (read, computed, assumed), its verdict as a word and a mark, never colour alone. Tap a claim and its passage opens with the quoted words highlighted. Filter by verdict | 1 |
| Run view (`research_run`) | A lane per agent on a timeline by round; filter by role; a finished lane folds to one line; a checkpoint shows as a stop on the timeline. One live pulse a view | 1 (one lane), 2 (team) |
| All three | Under reduced motion nothing slides or pulses: rows appear in place. Compact layout: counts and the worst verdict | With each card |

| Next instrument for the stage | What it adds | Phase |
|---|---|---|
| Direct edits | Change a size, material or count in the part inspector; the design re-solves and the engines re-run on the device, with no model call; saved as a new version | 1 |
| Evidence on every number | Tap a figure anywhere to see its source passage or calculation (`DetailPopover`) | 1 |
| Engine overlays, one at a time | Balance point, neutral point, thrust arrows, the waterline, parts tinted by temperature. Drawn from the solver's coordinates and a new structured field on `EngineReport` (for example `marks`: kind, position, value, unit); today a report holds display text only | 1 |
| Version scrubber | A slider over versions with the earlier one as a ghost, and the list of what changed (versions already exist inside a chat) | 2 |

Rules that bind all of it: every stage colour comes from a theme token (`stageColors.ts`); motion stops under
reduced motion; one live pulse and one primary action a view; no colour on or beside a price or Approve; no quote
and no Approve inside the stage or the workspace (they live on their own card in the chat column); 44 px touch
targets; labels fit at 320 px; the 3D library stays out of the first load (ceiling 300,000 bytes gzip); a QA scene
at nine sizes, light and dark. **Pass mark for phase 0 (proposed):** a 200-part design holds 30 frames a second
with the effects on, on one named mid-range phone, or the effects step down; the 3D chunk's gzip size is recorded.

## 10. Long runs: plan first, approve, progress, come back

Today (code) a chat turn ends when its connection ends: Stop, a reload, a closed tab or a dropped network stops
the server's work, and chat has no run to rejoin. So in phase 1 a run lives inside one open chat and the plan
card says "Keep this chat open while it runs". Phase 2 lifts that in two steps (`02`): first a run that resumes
from its last saved step, then one that goes on with the tab closed.

| State | What the person sees | Rule |
|---|---|---|
| Planned | The plan card: rows, a time range, one quote | Nothing runs and nothing is charged before Approve. A free plan has a plain "Start" |
| Running | One live line above the answer; the run card; things arriving in the panel; Stop | The person can keep chatting: a message is answered from the project, makes one change, or asks for a new round (`02`) |
| Waiting for you | A checkpoint card. Elsewhere in the app: an alert and the unseen dot (exist). "Keep going to the report" skips later checkpoints inside the approved ceiling | A waiting run costs nothing |
| Away | Nothing. From phase 2 the run goes on without the tab | No timer calls the backend. On return the page rejoins with one stream that the server closes, or reads once |
| Paused | "Paused" with the reason, Resume and End | Reasons: Stop, usage used up, a failed step, a restart. A restart pauses and says so |
| Re-priced | A fresh plan card. The old Approve no longer works | When the plan grew, or the price passed approved × 1.15 + $0.01 (Comic Studio's rule) |
| Done or stopped | The run card becomes one line; the pack; a receipt of what changed | What was spent is settled, the rest released. Receipts carry no amounts and no colour |

Not promised: a notification to a closed browser (the web app has none today), and time ranges on the plan card
before phase 1 has measured real runs.

## 11. Learning while building

The learning cards exist: a course card with steps, quizzes, flashcards and code exercises (code). The Lab
connects to them without new machinery, through the event that fills the message box (`dreamstream:compose`):

- **"Explain this"** on any engine report, number or part drafts a question at the person's level.
- **"Learn what this build needs"** drafts a course from the project: steps to read, practise, quiz and build.
- **Skill level** from the question card shapes the pack: more steps and a glossary for a beginner, terse for an
  experienced builder. **Calculation cells** open in the code playground.
- **Limits today:** Python in the browser has the standard library only, so cells that need numeric packages run
  on the server step. Course progress is kept in one browser and is not tied to a project; phase 2 ties it.

## 12. What a free turn gets

"Free only" is on by default in every browser (code). The floor below is common to this plan's documents.

| | A free turn | After the person allows paid work |
|---|---|---|
| Who answers | Free models only, with no paid retry. If none is available the turn says so | The chat's chosen model, a strong one first |
| 3D design and topic engines | Yes, with exports. Picture to 3D only when the free model can read pictures | Yes |
| Research | One agent, free sources, the app's own search tool, at quick depth; standard depth too if the owner agrees (D3). The provider's paid web add-on stays off (code) | Deep depth, paid reading steps |
| Team | Not on the floor. The plan card explains and offers the one-agent run | Yes, after Approve |
| Compute | This device, plus the small free Python step | Cloud jobs, under an approval |
| Connected accounts | Their content is never sent to free models (existing rule) | As today |
| Safety checks | Always run (`05`) | Always run |

**Recommended (D3):** quick and standard depth on a free turn, since free models carry no model fee. Until the
owner agrees, the Depth chip defaults to Quick while Free only is on, and Standard and Deep are marked as needing
paid work. A small team on free models waits for a phase 1 measurement. On a Free only turn the agent tools run
on free models with no paid fallback; only when included usage runs out does the server drop them (code).

## 13. Owner decisions this document feeds

The decisions are kept in one list, README section 5. This document supplies the detail for these:

| README id | What this document adds |
|---|---|
| D1, D2 | A mode, not a studio, inside "Chat Studio is the center of gravity" (`docs/VISION.md`). The name: Build Lab, Maker Lab or Invention Lab, then a trademark clearance (section 3) |
| D3 | The free floor of section 12, and Approve on a priced plan as the only consent to paid work |
| D4 | The Sources chip is the first real per-chat source switch, which the composer doc calls "a server and cost change". The Team chip brings agents back into view; their entry points are on hold today (code) |
| D19 | Rich stage, plain controls (section 9) |
| D20 | Six starters fill the start grid: a "Build something" starter replaces one. A Lab project is a Chat project with a server row (section 8) |

## 14. For the engineer: where things are

| Topic | Files |
|---|---|
| Composer group, chips | `components/chat/ChatComposer.tsx` ("+" menu, `SourceChip`), `services/chatStorage.ts` (`ChatSession`, `ChatProject`), `components/chat/AIChatPlatform.tsx` (`reqBody`, `freshSessionFrom`), `apiTypes.ts` (`ChatRequest`); tests `components/chat/ChatComposer.keys.test.tsx`, `tests/e2e/chat.responsive.spec.ts` |
| Server gates | `server/src/routes/chat.ts` (`prepareChat`, `PreparedChat`, `sanitizeClientContext`, `design3dTurn`, `researchIntent`, `PAID_META_TOOLS`, `MAX_MODEL_TOOLS`), `server/src/ai/recipes/runRecipe.ts`, `server/src/ai/tools/toolDeadline.ts`; route tests beside `server/src/routes/chat.design3d.test.ts` |
| 3D design engine | `shared/design3d/*`, `server/src/ai/tools/design3d.ts`, `services/chatDesign3d.ts`, `components/chat/artifacts/Design3DCard.tsx`, `components/chat/artifacts/design3d/*`, `qa/app/scenes/design-3d.tsx`, `docs/infrastructure/ENV_MATRIX.md` (`CHAT_3D_DESIGN`) |
| Cards | `components/chat/artifacts/ChatArtifacts.tsx`, `components/chat/ComponentGallery.tsx`, `components/chat/gallery/widgetCopy.ts`, `components/chat/widgetStudioMeta.ts`, `components/chat/artifacts/cardOutcomes.ts`, `services/alerts/chatAlerts.ts` |
| Panel | `components/chat/panelContext.ts`, the `panel` switch in `AIChatPlatform.tsx` |
| Progress words, live line | `components/chat/turnStage.ts`, `TurnActivity.tsx`, `shared/chatStream.ts` |
| Start screen, return | `components/chat/starters.ts`, `startCards.ts`, `StartScreen.tsx`, `services/resume.ts` |
| Learning | `server/src/ai/tools/learningPath.ts`, `components/chat/artifacts/LearningPathCard.tsx`, `docs/features/guided-learning.md` |
| Money words and guards | `services/costDisplay.ts` (`formatCostForUser`), `tests/config/priceDetect.ts`, `colourUseGuard`, `sparkGuard`, `sleepabilityGuard` |
| Design rules | `docs/design/design-system.md`, `docs/design/clean-and-smooth.md`, `components/chat/studioDesign.ts`, `components/ds/*` |
| iOS | Chat is not in the app. Log any change to chat's wire format in `docs/ios/COORDINATION.md` |
