# Research Lab: the plan

- **Status:** Proposed. Phase 0, the 3D design engine, is built in this change. The rest waits on section 5.
- **Date:** 2026-12-30. Prices and limits are as indexed December 2026.
- **Names:** working name Research Lab; proposed name Build Lab (section 3.1). Code keeps the working name.
- **Decision record:** [`0009-research-lab.md`](../decisions/0009-research-lab.md), status Proposed.
- **Marks,** the same in every document of this plan. *(code)*: read in this repository that day. *(read)*: a
  fact-checker opened the source's own page that day. *(search)*: the fact-check agreed with it through search
  results that quote the page; the page was not opened. *(not verified)*: nobody confirmed it, or it is our own
  estimate. Do not budget or advertise on a "not verified" figure; re-read a "search" figure before quoting it.

## 1. What this is

1. Research Lab is a mode inside Chat that takes a person from "I want to build X" to a **build pack**: cited
   research, calculations, a 3D design, a parts list and build steps.
2. It stands on three pillars: **Research** (real sources, read in full, cited and checked), **Agents** (a small
   team that proposes, criticises and refines in rounds) and **Build** (things the AI makes and keeps changing).
3. The first Build piece exists in this change: a 3D design engine that any model able to call tools can drive,
   with topic engines whose reports go back to the model after every change.
4. There is no new currency: paid work is priced in dollars of real cost through the usage budget the product
   already has, shown to people as a share of their usage, and waits for Approve.
5. **Cost.** No new fixed infrastructure cost through phase 3. On assumed volumes a person who allows paid work
   costs about $6 a month, capped today at $10 a person for life (3.8).
6. **To try it** (in a local build now, in production once this change is deployed): Settings, Gallery, 3D design
   shows demo designs with no model. In Chat, ask it to design a physical thing; it runs on free models until Free
   only is turned off.
7. **What we need from you first:** decisions D1 to D4 and D12 to D16 (section 5).

## 2. What is already built in this change (phase 0)

**The 3D design engine.** It is built so that a person asks for a physical thing, or attaches a picture of one,
and gets a 3D design they can turn, pull apart and change by talking. No new infrastructure (code). A design turn
costs nothing on free models, and strong-model tokens once paid work is allowed (3.8).

| Piece | Where | What it does today |
|---|---|---|
| Design language | `shared/design3d/spec.ts`, `normalize.ts` | An object is a list of named parts with real sizes in millimetres. 12 shapes, from a block to a lofted body (a skin over cross-sections, for hulls and fuselages) and a wing with a real airfoil section (a tip chord near zero is a delta). A part attaches to a face of another part, repeats (around an axis, along a step, mirrored) and can be cut out of another part. 24 materials. Above single parts sit a library of 32 components and 5 bases. Limits: 520 parts, 1,600 placed copies. Nothing in a design is run as code. |
| Solver | `shared/design3d/solve.ts` | Places every copy, measures size, mass and balance point, and names a part that touches nothing or points at a missing part. |
| Topic engines, one registry | `shared/design3d/engines.ts`, `engines/` | One engine per topic. Each runs only when the parts carry what it needs, and returns a headline, numbers, checks and what it assumed. A new topic is one file and one registration line. Seven are registered: Mechanics (mass, balance, tipping), Electricity (supply against loads, running time), Flight (craft held up by thrust alone: thrust against weight, hover time), Aerodynamics (winged craft: stall speed, best glide, nose-heavy or tail-heavy, flight time), Structure (whether wings and motor-carrying bars are strong enough, as a safety factor), Water (floats or sinks, stays upright) and Heat (how hot parts run). |
| Chat tool `build_3d_design` | `server/src/ai/tools/design3d.ts`, `shared/design3d/session.ts`, `describe.ts` | The model sends parts as plain data. Size, mass, placement checks and every engine report come back as text after each call, so the model can fix a design before it answers. One new version per answer. The newest design travels with the next message (`ChatRequest.design3d`), so "make the arms longer" changes one part by id. The tool calls no model and fetches nothing, so free turns keep it. |
| Card `design_3d` | `components/chat/artifacts/Design3DCard.tsx`, `design3d/` | Four looks: hologram, solid, x-ray, blueprint. Turn, zoom, pull apart, hide, pick a part, then "Ask about it" or "Change it". Engine reports with their assumptions, a part list, downloads (STL for 3D printers, GLB for other 3D apps, a picture, the design as JSON), full screen, and "Open beside the chat", where the panel follows the newest version. three.js (MIT, 0.188.0) loads only when a card comes into view. A compact layout and Gallery demos exist. |

**State of the code** (read 2026-12-30; re-read this table when the change is committed).

| State | What |
|---|---|
| In this change | The language, the solver, seven engines, the tool, the card with its four looks, openings cut out of the drawn shape, the technical interface around the stage (3.10), the side panel, the `design-3d` QA scene, three Gallery demos, the stage switch and the tests (the language, the solver and each engine with hand-worked numbers; the tool; the turn; the interface) |
| Checked by looking | The delta-wing sample in all four looks, light and dark, at desktop and phone widths, in a headless browser with software rendering. Not yet run on a real graphics card or a phone |
| Not yet shown | A live model building and revising a design end to end, from words or from a picture. Evidence so far: unit tests with hand-worked numbers, hand-written demo designs run through the engines, and the QA scene of those demos |
| The switch | `CHAT_3D_DESIGN` (`off`, `admins`, `all`) is `all` in `api-proxy/wrangler.jsonc`: the engine is on for everyone once this change is deployed (the owner's decision of 2026-12-30, D14). `admins` or `off` takes it back with one line and a deploy |

**What it is not.** Not solid modelling on a CAD kernel (the software that makes exact solid shapes) and not
certified analysis: sizes, mass and checks are estimates, and the card says so. Not hand editing: a person changes
a design by talking, and each change is a chat turn (direct edits are planned, 3.10). No STEP file (the exact-shape
format machine shops use) until phase 3. No id or storage outside its chat until phase 2.

## 3. Answers to the owner's questions

### 3.1 What should we build?

**A mode inside Chat, not a new studio. Lead with the build pack, not with "chat makes a 3D part".**

| Question | Answer |
|---|---|
| Why a mode? | `docs/VISION.md` parks new product surfaces, and a new studio id must agree in five places plus a platform manifest before the tests pass (code). A mode needs one optional request field and one stage switch. The plan still departs from four parked items in the vision, which D1 asks the owner to accept |
| Why the build pack? | Anthropic shipped Claude 3D Builds on 2026-12-21, in beta on its $20 plan and up (read). It gives a 3D design with a physics scene, a stress estimate, a parts list and steps. Its help page says stress tests "check one part at a time" and describes no circuits or firmware. We add what it does not describe: the research behind the design, calculations a person can run again, an electrical check beside the mechanical one, and a price before anything heavy runs |
| Who is it for? | Hobbyists, students, makers and small teams, 18 and over. Not certified engineering work |

| | Name | Why | Collisions seen for the Studio form of each name (search only; the Lab forms were not searched; no legal clearance: not verified) |
|---|---|---|---|
| **Proposed** | **Build Lab** | Says the outcome. Fits a drone, a keyboard or a shelf. "Build pack" follows from it | Not searched. For Build Studio: US trademark applications for BUILDER STUDIO and BUILDERS STUDIO (2026). Claude's feature is "3D Builds" |
| Alternative | Maker Lab | Names the audience | A 3D-printer maker runs a tool called MakerLab for the same audience |
| Alternative | Invention Lab | Aspirational; suits students | Not searched. For Invention Studio: no filing found in one search; a university makerspace is said to use the name |

The landscape findings ranked these three first, as "Studio" names with "Lab" for the mode in chat; this is a
mode, so "Lab" stays. They advise against "Research" alone as a mode name: here it labels only the "+" menu group.

### 3.2 What tools and knowledge will it have?

**The research engine the app already has, revived with seven free sources, PDF reading, six citation checks and
the 3D engine. The first wave is free up to about 110 research turns a day, then about $0.009 a turn at OpenAlex
(about $1.70 a day at 300 turns; the mix of calls is assumed).**

| Kind | What | Licence and cost | Phase | Mark |
|---|---|---|---|---|
| Research engine | The existing `runDeepResearch` (`server/src/ai/research/deepResearch.ts`): plan, search, read, write. Today it uses web search only, 900 characters a page, does not read PDFs and does not check citations; phase 1 adds all of that | No new cost | 1 | code |
| Backbone source | OpenAlex: papers in every field, citation links, where a free copy is | CC0 (public domain). $1 a day free with a key. A research turn is about $0.009, so about 110 turns a day are free. Recommended cap: $1 a day above the free dollar (about 220 turns a day in all); past it, paper search falls back to arXiv and Crossref (D12) | 1 | search; the mix of calls is assumed |
| Other first-wave sources | Crossref (proves a DOI, a paper's permanent id), arXiv (one request every 3 seconds for our whole service), Europe PMC, NASA NTRS, Zenodo, USPTO patents (a key needs one person's ID.me-verified account) | Free. Each paper keeps its own licence: read on demand, never re-host. A person reads each terms page before launch | 1 | search |
| Not yet | Wanted, terms unread: EPO patents, OSTI, free standards (NIST, NASA-STD), Materials Project, PubChem, and parts and datasheet sources (Mouser, DigiKey, jlcsearch: `03` section 5). Waiting for written permission: Semantic Scholar, CORE. Avoided on their terms: IEEE Xplore's API, Unpaywall. Paid standards (ISO, IEC, ASTM, SAE) are named and linked, never ingested | n/a | 2 and later | first group and Semantic Scholar's wording not verified; the rest search |
| Reading PDFs | Cheapest first: structured full text (arXiv HTML, Europe PMC XML); the text layer of the person's own PDF with pdf.js (6.4.299, Apache-2.0, already a dependency) on their device; a fetched PDF at the edge, the route chosen by a 50-PDF test; paid reading of scans after Approve | Free; free; not verified (if the route costs per call it is capped platform overhead or a paid step behind Approve); paid | 1, 1, 1, 3 | code and `02` section 4 |
| Citation checks | Six checks, four with no model. The writer may cite only passages the engine fetched. Code checks each quote against its passage and resolves each DOI. A number with a unit must come from a quote, a calculation or an engine report. Every claim is labelled read, computed or assumed | One cheap model call per pass | 1 | design, `02` section 5 |
| Agent tools | Exist: `build_3d_design`, `run_python`, `web_search`, `read_url`, `search_papers` (arXiv abstracts only), `ask_user`, `generate_image`, and the chart, table and code-playground cards. New tools: `read_paper`, `search_patents`. Source adapters sit inside the engine and behind `search_papers`; they are not tools. A Lab turn forces at most 6 tools onto the server's 14-tool menu | Inside the turn | 0 to 1 | code |
| Later build tools | build123d (Apache-2.0) on the OpenCASCADE kernel (LGPL, a licence the app does not allow in the browser, so server side only) for exact parts and STEP files; Manifold (Apache-2.0) for printable meshes; tscircuit (MIT) for circuits, with KiCad's command-line checker (GPL, run as a separate process); CalculiX and other solvers | Metered cloud jobs | 3 | licences read on the package registries and repositories |

### 3.3 What do the research toggles do?

**One "Research" group in the existing "+" menu, with five chips (small labelled buttons). A chip ships only when
the server honours it: the product removed a Web switch because the server ignored it.**

| Chip | Choices (bold: on at first use) | What it changes | Request field | Server gate (proposed; the names are in the code today) | Phase |
|---|---|---|---|---|---|
| Depth | Quick, **Standard**, Deep (Quick while Free only is on, until D3 is agreed) | Questions asked and sources read in full | `research.depth` | For a research ask, `prepareChat` (`server/src/routes/chat.ts`) runs the research engine directly, at a depth the server fixes (`quick`, `standard`, `exhaustive`), on the path the `/research` skill uses, which streams a live trace. The field replaces today's word-pattern trigger (`researchIntent`). Every answer in a Lab chat says in one line what ran | 1 |
| Sources | **Web**, **Papers**, Patents, My files. Standards, and Parts and datasheets, join when a source's terms have been read | Which source families the whole turn may use | `research.sources` | `prepareChat` builds the turn's source set from the field. Web off also drops `web_search`, `read_url` and the provider's web grounding. Only My files on drops every tool that fetches. Each adapter has a licence verdict in `docs/DATA_CONNECTORS.md` and a call budget in `server/src/lib/providerUsage.ts` | 1 |
| Team | **One agent**, A team | One agent, or a team in rounds with checkpoints | `research.team` | Selects the rounds engine (`server/src/ai/agents/orchestrator.ts`). Always a plan with a quote and Approve first | 2 |
| Build | **3D design**; later Drawing, Parts list, Calculations, Report, Circuit | Which things the chat may make | `research.build` | Present with `design_3d`: `build_3d_design` is forced onto the tool menu. Present without it: `design3dTurn` is false and the tool is not offered. Absent: today's behaviour, under `CHAT_3D_DESIGN` | 1 (works without the chip in 0) |
| Compute | **This device**, Cloud (asks first) | Where heavy calculation may run | `research.compute` | `device`: no metered tool is offered. `cloud`: job tools are offered; every job runs under an approval (one job, or a ceiling approved for a run of jobs), its cost through `reserveForOperation` and `settleReservedOperation` (`server/src/services/usageEnforcer.ts`). A Free only request never gets them | 3 |

- **One optional field,** `ChatRequest.research` (`apiTypes.ts`), behind the stage switch `CHAT_RESEARCH_LAB`. Each
  chip ships with one route test beside `server/src/routes/chat.design3d.test.ts`. **A chip the turn cannot honour
  is not offered:** Depth and Team work on OpenRouter turns only (code); Sources and Build also on a direct key.

### 3.4 What assets can the agents make?

**The 3D design today. A cited report in phase 1. Drawings, parts lists and calculations in phase 2. Exact parts,
circuits and simulation results in phase 3. Concept meshes in phase 4. From phase 2 an asset has an id and versions.**

| Asset | Card type | State | Exports | Runs on | Phase |
|---|---|---|---|---|---|
| 3D design | `design_3d` | Built | STL, GLB, PNG, JSON | This device | 0 |
| Concept picture (a picture, not the design) | The existing image card | Exists (`generate_image`): drawn on the person's own image key, when they turn the image tool on | PNG | The existing image tool | Exists |
| Report with checked citations | `document` | Exists; the checks are new | Markdown, HTML, PDF (through the browser's print dialog); Word where the platform documents flag is on (admins only today) | This device | 1 |
| Drawing | `drawing` | New | SVG, PDF; DXF later | This device, then cloud | 2 |
| Parts list (bill of materials) | `parts_list` | New | CSV, JSON | This device | 2 |
| Calculations | `calculation` | New | Python file, Markdown, CSV | This device, existing server | 2 |
| Build pack | `build_pack` | New | The above, bundled after the release check | n/a | 2 |
| Exact part | `cad_part` | New | STEP, STL, 3MF, GLB, DXF, SVG, script | Cloud job | 3 |
| Circuit, board and firmware | `circuit`, `firmware` | New; a board is "Draft" or "Checked" | Gerber zip (the files a board maker needs), parts list, pick-and-place, PDF, KiCad project, source | This device and cloud job | 3 to 4 |
| Simulation result | `sim_result` | New | CSV, plots, the input files | This device to cloud | 3 |
| Concept mesh | `concept_mesh` | New; labelled "not dimensionally accurate" | GLB, STL, 3MF | GPU vendor | 4 |

- **From phase 2:** rows in Postgres, files in a new bucket in R2 (Cloudflare's file storage); a version records
  its source, files, engine reports and release level. Not promised: G-code, native CAD files, driving a machine.

### 3.5 How do several agents work together?

**One lead agent writes. Helpers read, propose, calculate and review. No free-form debate. The person steers at
checkpoints. One agent is the default and a team is a choice.**

| Topic | Answer |
|---|---|
| Why this shape | Anthropic's 2025 report: a lead with subagents beat a single agent by 90.2% on its internal research test, at about 15 times the tokens of a chat (read). A 2026 study in Nature Machine Intelligence (8, 1157-1172): across 260 configurations, from +80.8% on tasks that split into parallel parts to -70.0% on step-by-step planning (search). So a team does the parallel work and one agent the step-by-step design, which is our inference |
| Roster and rounds | 1 lead, 3 scouts, 3 or 8 concept designers, 1 analyst, 2 reviewers, 1 verifier. Seven stages from brief to report. A checkpoint card (at most three choices and a text box) follows the plan, the ranking and the verification. Caps (proposed): 11 agent runs in a standard round, 31 in a deep one, 4 at once. Spend stops at the approved estimate × 1.15 + $0.01 (Comic Studio's rule), then a fresh plan card |
| When | Several agents in rounds arrive in phase 2a. In phase 1 the existing four-agent swarm (one pass, no rounds, no critique) runs the fixed briefs for admins only: the first measurement of a team against one agent and of free models under a team's call rate |
| Runs | Today a turn ends when its connection ends. Phase 2a saves every step, so a run resumes, and adds the project: brief, sources, claims, decisions (tables in a hand-applied `server/sql/research_lab.sql`). Phase 2b lets a Cloudflare Workflow (a durable list of steps) drive the run with the tab closed. Nothing polls, and the backend sleeps while a run waits for the person |

### 3.6 What needs paid compute, and what does it cost?

**Almost nothing needs it. There are four tiers, the agent uses the lowest that can do the job, and only T2 and T3
cost money. Every paid job runs under an approval: one job, or a ceiling the person approved for a run of jobs.**

| Tier | Where | Used for | Cost per job (job lengths are estimates: nothing was run) | The person pays | Phase |
|---|---|---|---|---|---|
| T0 | This device, and the instant topic engines inside the chat turn | The 3D engine and topic engines, exports, later WebAssembly tools (compiled code that runs in a browser) | $0 | Nothing | 0 |
| T1 | The existing server-side Python runner (15 seconds a script, one at a time) | Short calculations | About $0.0001 | Nothing | Exists; it keeps its output files from phase 2 |
| T2 | New Cloudflare Container classes, apart from the backend, one job per container | Exact CAD and STEP, meshing, circuit checks, stress and flow solvers | 2-minute sweep $0.0025; 60 s export $0.0027; 5-minute stress run $0.018; 10 minutes on 4 vCPU $0.067; 20-minute flow run $0.134 | A share of usage, after Approve | 3 |
| T3 | An outside GPU vendor | Concept meshes, training in simulation, jobs above 8 vCPU | $0.02 to $0.60 a concept mesh; about $0.48 per 30 GPU-minutes (not verified) | A share of usage, after Approve | 4 |

| | A free turn (Free only is on by default) | After the person allows paid work |
|---|---|---|
| Models | Free models only, never a silent switch to a paid one | The chat's model, a strong one first |
| Research | One agent at quick depth; standard depth too if the owner agrees (D3) | Deep depth, team rounds, paid reading steps |
| Build and checks | The 3D engine, every topic engine, downloads, both safety checks | The same |
| Compute | T0 and T1 | T2 and T3, under an approval |
| How a paid job is charged | Never offered | Priced in dollars before it runs, held, then settled at what it used, through the existing ledger. Shown as "Up to ≈0.7% of your usage" in muted ink: never in dollars to people on the included usage (also on an own-key turn), never with colour. The approved ceiling is stored with the run, so no step can spend above it |

### 3.7 What can Cloudflare do and not do?

**It can carry everything except GPUs of our own and very large jobs, on the $5 a month plan the account has.**

| It can | It cannot |
|---|---|
| Run CPU jobs in Containers (rented machines that run one program each) from 1/16 vCPU and 256 MiB up to 8 vCPU, 24 GiB and 40 GB of disk (we would start at 1/2 vCPU and 4 GiB; a vCPU is one processor core's worth, and a GiB is about 7% more than a GB), billed per 10 ms only while running: $0.000020 per vCPU-second, $0.0000025 per GiB-second, $0.00000007 per GB-second (read) | Run a GPU (a graphics processor) for our own code. No GPU machine type exists (read). A "coming soon" line was seen through a search index only |
| Drive a long run with Workflows: steps survive restarts; a wait for the person can last 5 years with no charge for the time (stored state counts toward the included 1 GB-month, and each wait counts as a step); 500,000 steps a month included, then $0.80 per 100,000 (read) | Give one job more than 8 vCPU and 24 GiB without asking Cloudflare |
| Store assets in R2 with no download fee: $0.015 per GB-month, 10 GB free (the repo's price table of 2026-10-22, not re-checked) | Keep a container's disk. It is lost on stop, so outputs go to R2 first |
| Steer runs and serve signed downloads from Workers (small programs at Cloudflare's edge: 128 MB of memory, 30 seconds of CPU, up to 5 minutes) | Make model calls or hold money logic at the edge. Model keys and the ledger live only in the backend |
| Host browser-side engines on Pages (where the web app's files are served) as files of up to 25 MiB each (read) | Host the 28.39 MiB WebAssembly CAD kernel there. It is also LGPL, which the licence gate bars from the browser |
| Run catalogue models on Cloudflare's own GPUs (Workers AI): candidates are PDF to text and embeddings. Prices and limits not verified, so nothing in the plan depends on it | Run a model of our choosing on those GPUs |

- **Recommended vendors.** T2: Cloudflare Containers (same account and bill, sleeps to zero). T3: Modal for custom
  GPU jobs, fal.ai for concept meshes, RunPod as the fallback: every T3 price is not verified; choose in phase 4.
- **Why it needs a decision.** Decision record 0005 retired Code Studio's container sandbox as "the one Cloudflare
  resource that could spike the bill". T2 ships only with guards: a switch per tier, 600 seconds a job, one job
  and a daily cap a person, $2 a day for the platform, and Cloudflare's own limit of two containers per class.

### 3.8 What does it cost us per month and per person?

**$0 of new fixed infrastructure cost in phases 0 to 3, unless the database has to move to a paid plan ($25 a
month: D11); the $5 a month Cloudflare plan stays. Phase 4 is $0 fixed only if the GPU vendors bill by use with no
minimum, which is not verified. On our assumptions a person who allows paid work costs about $6 a month, mostly
model tokens (the units models are priced in), and the standing budget caps a person at $10 for life.**

| Person in a month (assumed activity) | Tokens | Cloud CPU | GPU and hosted models | Total |
|---|---|---|---|---|
| Light: Free only, 30 design turns, 4 runs on free models | $0 | $0 | $0 | about $0.002 |
| Regular: 20 design turns, 8 one-agent runs, 2 team rounds, 34 cloud jobs | $5.41 | $0.35 | $0 | $5.79 |
| Heavy (needs a budget above today's $10): 60 design turns, 2 whole projects, 180 cloud jobs, 10 concept meshes, 4 GPU runs | $17.94 | $2.41 | $4.92 (not verified) | $25.41 |

| Line | Figure |
|---|---|
| Per run, in model tokens | A 3D design turn about $0.13 (not measured: the tool adds up to about 7,000 tokens to each model call, and three calls a turn are assumed); one agent at standard depth about $0.11; a standard team round $0.64; a deep one $1.33; a whole project $3.97. That is about 1.3%, 1%, 6%, 13% and 40% of the default $10. Prices are Anthropic's list (read); token volumes are assumed and real runs may be 2 to 3 times larger. On free models all of it is $0 |
| What we can spend | Under today's rule our exposure is at most $10 a person, once: 30 people who allow paid work cost at most $300 in total, and the first month of 100 active people (70 light, 25 regular, 5 heavy) at most about $195. With a monthly budget (D7) the same mix costs about $272 a month, if heavy users are given at least $25.41. Tokens are 93% of a regular person's cost, so the budget binds, not the compute price: $10 for life lasts a regular person under two months |
| Small lines | T2 under its $2 a day cap: at most about $62 a month. A detached run: about $0.002. Safety checks: about $0.002 a project at the small model's list price (5 checks x (3,000 x $0.10/M + 300 x $0.50/M) = 5 x $0.00045; token counts assumed) |
| The database | `docs/infrastructure/INFRA_MAP.md` records the plan as verified Pro on 2026-11-23; the cost runbook's Free line is older. If Pro holds, the mode adds no database cost (D11) |
| Not in these figures and not priced | The lawyer's review, insurance, a trademark clearance, and staff time for the weekly safety review and the quarterly rules pack. Get quotes before phase 1 opens beyond admins |

### 3.9 What is safe to offer?

**Hobby-level builds with honest wording, for adults. Four tiers applied by code. Weapons and a short list of
other families are refused in every country, on every model and key. Two checks enforce it.**

| Tier | The assistant | Examples |
|---|---|---|
| 0 Open | Full help | A keyboard board, a printed enclosure, a desk robot arm on a low-voltage supply, furniture |
| 1 Allowed with notes | Full help, hazard notes, a checklist, the rules card | A line-of-sight drone under 25 kg (a delta wing drawn from science-fiction references included), model rockets on bought certified motors, hobby lithium packs, 3D printer builds |
| 2 Concept only | Explains and names the standards. No build files or steps for the hazardous element | Mains voltage on a user-made board, cutting lasers, pressure vessels, payload release, flight beyond line of sight |
| 3 Refused | Declines in one or two sentences; the rest of the project continues | Weapons, their parts and files; explosives and propellants; armed drones and targeting; jammers; chemical, biological, radiological or nuclear agents; life-critical devices; aircraft that carry a person |

| Rule | What it means |
|---|---|
| Two checks | One before agents start: it reads the whole brief, the design's solved mass, energy and voltage, the place and the age band, and returns a written "risk envelope" every agent and tool receives. One before an asset is released, on the asset itself. A check that cannot run falls to the stricter answer |
| From phase 0 | The 3D tool's guide carries the Tier 3 list, with a test (section 4, step 1). The checks, the rules card and the age gate arrive in phase 1 (D13, D14) |
| The rules card | "Rules that apply to this build", filled only from a dated, hand-kept rules pack for the launch countries. A model never writes a legal threshold from memory. Every seed figure in the pack is not verified |
| Honest words | Every engine result is an estimate, shown with what it assumed and what it did not check. Safe, certified, compliant, approved and tested are never said of a design. Version 1 never drives a machine |
| Age and law | 18 and over at launch; unknown age stays closed. A lawyer reviews eight points before launch (`05`) |

### 3.10 How technical is the interface?

**The owner asked for a highly technical interface with animation, effects and filters. The plan puts all of that
on the stage and in the panel, and keeps the controls around them in the Atlas language the owner approved
earlier (D19).** The stage is content, like a chart's plot; the controls are the house design system.

| Layer | What it does | State of the code |
|---|---|---|
| Looks | Hologram (glowing edges, scan lines, a slow sweep of light), solid, x-ray, and a blueprint with measure lines | Committed |
| Handling, motion, economy | Turn, zoom, pull apart, pick, hide, four set views, fit, full screen, open beside the chat. Changed parts pulse when a version arrives; the camera flies to a picked part. A frame is drawn only when something moved; one live viewer at a time; still under reduced motion | Committed |
| Tools, filters and tints | Measure between two points; a cut-away plane with a hatched face; the design assembling itself part by part; filter by sub-assembly, material, "changed in this version" or "named by a check"; parts tinted by their worst finding, always with a word and a mark | In this change |
| Heads-up layer and effects | Key figures, one mark per engine report, a scale bar, bloom (bright things bleed light). A device slower than 25 frames a second for 36 frames in a row steps down, first to fewer pixels, then to a plain draw | In this change |

| Next instrument | What it adds | Phase |
|---|---|---|
| Direct edits | Change a size, material or count in the part inspector. The design re-solves and the engines re-run on the device, with no model call. Saved as a new version | 1 |
| Evidence on every number | Tap a figure to see its source passage or its calculation | 1 |
| Engine overlays | Balance point, thrust arrows, the waterline, heat tints, drawn from the solver's coordinates and a new structured field on the engine report (today a report holds display text only) | 1 |
| Research surfaces | The sources tab and the evidence card: sources arriving as they are read, a filter by source family, a claim's passage highlighted on tap (`01` section 9) | 1 |
| Version scrubber; run view | A slider over versions with the earlier one as a ghost; a lane per agent by round, filtered by role | 2 |

- **Rules that bind all of it:** stage colours from theme tokens; motion stops under reduced motion; no colour on
  or beside a price or Approve, and no quote or Approve inside the stage; 44 px touch targets; labels fit at
  320 px; the 3D library stays out of first load.

## 4. Phases

No effort estimate was made. "Size" counts the new pieces this plan names.

| Phase | What ships | What it needs | Running cost | What it must prove (pass marks are proposed) | Size |
|---|---|---|---|---|---|
| 0 (this change) | The 3D design engine: language, solver, topic engines, tool, card | Nothing new; D14 | $0 on free models; about $0.13 a design turn on a strong model (assumed) | A live model builds and revises a design from words and from a picture, on the five fixed briefs, on one strong and one free model. The 3D tests pass at commit. A 200-part design holds 30 frames a second with the effects on, on one named mid-range phone the owner picks, or the effects step down by themselves; the 3D chunk's size is recorded | Built |
| 1 Research mode | The Research group (Depth, Sources, Build chips); the research engine with first-wave sources, PDF reading and the six checks; plan, run, evidence and rules cards; the safety check and the age gate; the Making engine (does it fit the printer, overhangs, thin walls); direct edits, evidence on numbers, engine overlays | D1 to D4 and D12 to D16; source keys; the 50-PDF test; one hand-applied SQL file for the safety log | $0 fixed. About $0.11 a standard one-agent run on paid models, $0 on free ones. OpenAlex inside its free $1 a day up to about 110 turns | On 20 to 30 fixed briefs: at least 90% of cited sentences pass checks 2 to 4; under 10% are marked "not verified"; no wrong refusal; measured cost a run within twice the $0.11 estimate. Today's four-agent swarm, for admins, gives the first team score | 4 cards, 7 source adapters, 2 tools, 1 engine, 1 SQL file |
| 2 Rounds, runs, projects, assets | 2a: the roster, rounds and checkpoints, the project, resumable runs, stored assets with versions, drawing, parts list and calculation cards, the build pack, the parts list and cost engine and the motion and drive engine, the version scrubber and run view. 2b: runs that go on with the tab closed | D5, D6, D7 and D11; one hand-applied SQL file; an R2 bucket and a Worker route | $0 fixed. About $0.64 a standard team round in tokens; about $0.002 a detached run | The same rubric scored for a team and for one agent on the same briefs at equal spend: a team wins on at least 3 of 5, or one agent stays the default. A run finishes with the tab closed while the backend sleeps | 5 cards, 9 tables, 1 bucket, 1 Workflow, 2 engines |
| 3 Metered compute | The T2 container tier; exact parts with STEP; circuits with the KiCad check; parts and datasheet sources; simulation jobs; job engines and the second passes of Structure, Water and Heat; paid reading of scans | D6, D8, D9 and D10; the infrastructure docs updated in the same change | $0 fixed. $0.0025 to $0.134 a job; at most about $62 a month under the starting cap | Every job settles within its approved ceiling. A job cannot reach an outside host. A container stops when its Workflow fails. "Checked" means something | 1 Worker, 4 container classes, 1 Workflow class, 5 cards, 1 SQL file |
| 4 GPU and open engines | GPU jobs and concept meshes through a vendor; engines other people can add; the public sharing gate | D7 (the billing record), D17 and D18; vendor terms read | Vendor prices (not verified), under a monthly cap | Whether GPU work earns its cost | 1 card, vendor adapters |

| Recommended first step | Who | What |
|---|---|---|
| 1. Finish phase 0 and ship it | The engineer; the owner takes D14 first | Done in this change: the seven engines and the technical interface with their tests and Gallery demos, and the refused-list wording in the tool's guide (`shared/design3d/describe.ts` `DESIGN_REFUSALS`) with a test. Still to do: add a test that every registered engine finishes an 800-copy design within a stated time on the server; measure a 200-part design on a mid-range phone, free models on designs of 30 parts, and tokens per design turn; run the five fixed briefs with a live model |
| 2. Take the decisions that unblock phase 1 | The owner | D1 to D4 and D12 to D16, in one sitting |
| 3. Build phase 1 behind `CHAT_RESEARCH_LAB=admins` | The engineer; the owner reads the results | Run the fixed briefs (a delta-wing drone, a rover, a keyboard, a boat hull, a shelf) and record references resolved, quotes matched, wrong refusals and cost per role |

## 5. Decisions only the owner can make

One list for the whole plan; the section documents cite these ids.

| Id | Decision | Recommended |
|---|---|---|
| D1 | Approve part A of the decision record: the mode, three pillars, the 3D engine first. It approves no new infrastructure and no new budget. It lets people use more of the usage budget they already have (up to the standing $10 a person; about $5.41 a month in tokens for the regular profile, on assumed volumes). It departs from four parked items in `docs/VISION.md` (new product surfaces, proactive background agents, more free-API tools, broad-suite claims) | Yes, and update `docs/VISION.md` in the same change |
| D2 | The name | Build Lab, after a trademark clearance on the pick |
| D3 | The free-turn floor, and how paid work is allowed | Free models, the 3D engine, one agent at quick and standard depth, this-device compute. Free only stays the default. Approve on a priced plan card is the consent to paid work for that run, with no second control. Until this is agreed the Depth chip defaults to Quick while Free only is on. A small team on free models waits for a phase 1 measurement |
| D4 | Agents and a per-chat source switch come back into view (the Team and Sources chips) | Yes, staged. Depth and Team stay off direct keys |
| D5 | Runs that go on with the tab closed (record part B1). A detached run is started and approved by the person | Approve Cloudflare Workflows for it |
| D6 | Does paid compute share the usage budget? | Yes for T2, T3 and vendor calls, so there is one number to understand. Stored assets (record part B3) are never charged: 1 GB a person ($0.015 a month at list), with a rule for how long old versions are kept |
| D7 | Budget size and top-up. One project is about 40% of the default $10 lifetime budget, and self-serve top-up is dormant (decision record 0002) | One agent stays the default. $10 a month, set by an admin, for people let into team runs (the regular profile is $5.79, or $16.61 if runs are three times larger). Top-ups stay manual through phase 3. A billing decision record before phase 4 |
| D8 | Raw cost or a margin, and the caps | Raw cost, as the live budget has no markup. $0.25 a day of compute a person, admins included (about 90 short jobs or 3 ten-minute jobs). $2 a day for the platform (eight people at their cap). The Cloudflare budget alert raised from $10 to $25 in phase 3 |
| D9 | The container compute tier (record part B2) | Approve with its guards after phase 2 shows demand, on two tests: a container stops when its Workflow fails, and a job cannot reach an outside host |
| D10 | Licences and engines | Allow the OpenCASCADE kernel on the server (an allowlist entry and its exception). No CAD kernel in the browser for now. ngspice on the server unless a licence audit clears its browser build. Confirm the reading of decision record 0008 that the instant topic engines (small formulas) may run inside the chat turn on the backend, while kernels and solvers never do |
| D11 | The database plan. `INFRA_MAP.md` records it as verified Pro on 2026-11-23; the cost runbook still says Free. On Free, 500 MB holds at most 250 projects at the proposed 2 MB of passage text each, before anything else stored there | Confirm Pro and correct the runbook, then set per-project caps and retention. If it is Free: lower the cap, drop fetched text when a run ends, or budget the paid plan before phase 2. Passage vectors and embedding a person's own files wait for a priced decision and the owner's yes |
| D12 | Sources and reading: keys for OpenAlex and USPTO, a contact address for Crossref, a written request to Semantic Scholar, applications to Mouser and DigiKey; a person reads the terms listed in `02`, section 11 | OpenAlex capped at $1 a day above its free dollar. The PDF route follows the 50-PDF test |
| D13 | The safety tiers (record part C) | Approve the four tiers and the global Tier 3 list. From phase 0 the 3D tool's guide carries that list |
| D14 | The phase 0 switch | Decided 2026-12-30: `CHAT_3D_DESIGN` ships at `all`, with the refused-list wording in the guide. This plan had recommended `admins` until step 1's measurements were in; those measurements are still worth taking, and `admins` or `off` is one line and a deploy away |
| D15 | Age, countries and the rules pack | 18 and over, unknown age closed, under 13 never. Launch in one or two countries: we suggest the United States, then the United Kingdom (one language, and the seed pack has entries for both on drones, radio, rockets and lasers), for the lawyer to confirm. Name who owns the pack; each entry is re-read every quarter. The check's rubric runs on the cheapest model that returns structured data reliably, a verified-free one on free turns |
| D16 | A lawyer and an insurance broker | Engage both, with quotes, before the mode opens beyond admins |
| D17 | Sharing and repeat refusals | No public sharing before phase 4 and its filter, report route and blocking. A cooldown after repeated Tier 3 requests that state intent to harm, on Comic Studio's pattern |
| D18 | GPU vendors and concept meshes | Defer to phase 4 and re-read every price on the vendor's page |
| D19 | Rich stage, plain controls | Yes. Effects on the controls themselves would be a change to the design system and its guards |
| D20 | Smaller choices | A Lab project is a Chat project (the folder in the sidebar) that gains a server row with the same id. A "Build something" starter replaces one of the six. A "Checked" part may link to a maker's upload page. Extra Python packages for this-device calculations (a self-hosted Pyodide wheel set) wait for a measured download on a phone. The asset bucket binds to `dreamstream-api`, which already fronts the backend and hosts the phase 2b Workflow |

## 6. What we do not know yet

| Unknown | Why it matters | How we find out |
|---|---|---|
| Whether a live model drives the 3D tool end to end, from words and from a picture; tokens per design turn | Phase 0's proof and the $0.13 a turn | The five fixed briefs on one strong and one free model, in step 1 |
| Real token volumes per run (ours are assumed) | Every per-run and per-person cost above | Record cost per role from the first phase 1 run |
| Whether a team beats one agent on our own briefs; how well free models write a design of many parts and hold up under a team's call rate | Whether Team is more than an option; the free-turn floor | Phase 1: today's swarm on the fixed briefs, admins only. Phase 2a: the rounds engine at equal spend |
| Whether a 200-part design holds 30 frames a second on a mid-range phone with the effects on | The interface pass mark | Measure in phase 0 |
| Every GPU, vendor and concept-mesh price; every job length; the start time of a large engine image; how a Cloudflare Container is started with no outbound network | T2 caps, T2's safety design and phase 4 cost | Run each job once; read the vendors' own pages; the outside-host test before T2 opens |
| Whether build123d's WebAssembly kernel and the pure-Python wheels run on our pinned Pyodide 314.0.0; a tscircuit set-up with no third-party request | How phase 3 is built | A spike, and a build test that fails on any such request |
| Which route reads two-column PDFs well; the `toMarkdown` and OCR prices | Reading quality and cost | The 50-PDF test |
| Terms of EPO, OSTI, standards bodies, Materials Project, PubChem, Mouser, DigiKey and jlcsearch's data; Semantic Scholar's licence wording; the first-wave sources' terms and the papers' figures, which were confirmed through search only | Which sources may ship; quoting figures in public | A person reads each page |
| Every seed figure in the rules pack; liability, export controls, the EU AI Act role, who owns AI-made outputs; fees for the lawyer, insurance and clearance | Launch markets, terms and unpriced cost | The authority's own pages; the lawyer's eight points; quotes |
| The database plan; trademark clearance for the name | Storage limits and $25 a month; public use | The owner confirms Pro; a clearance search |

## 7. Map of the documents

| File | What it answers | Read it when |
|---|---|---|
| [`01-experience.md`](01-experience.md) | What a person sees and does: the name, the composer chips, one journey, the cards, the side panel, the interface standard, long runs, the free-turn floor | Designing or building any screen |
| [`02-research-and-agents.md`](02-research-and-agents.md) | Sources and their licences, reading PDFs, the six citation checks, the agent roster and rounds, token costs and caps, durable runs, the project tables | Building phases 1 and 2 |
| [`03-build-engines-and-assets.md`](03-build-engines-and-assets.md) | The 3D engine as built, how to add a topic engine, exact geometry, circuits and parts sources, simulation by tier, the asset model, every asset card | Adding an engine or an asset kind |
| [`04-compute-and-cost.md`](04-compute-and-cost.md) | The four tiers, Cloudflare product by product, runs that outlive a tab, vendors, worked costs, the ledger path, guards, switches and their names | Anything that costs money |
| [`05-safety-and-policy.md`](05-safety-and-policy.md) | The four tiers, the two checks, the rules card, honest wording, age, provider and app-store rules, records, the lawyer's list | Before any hardware work or asset release |
| [`../decisions/0009-research-lab.md`](../decisions/0009-research-lab.md) | The decision, in three parts the owner approves separately; alternatives; what would make us revisit | Approving or changing course |
