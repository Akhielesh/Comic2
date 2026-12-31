# 0009. Research Lab: a research, agents and build mode inside Chat

- **Status:** Proposed (parts A, B and C). The owner accepts each part on its own, with its date written on this
  line. An accepted part is immutable and changes only by a new record; the record reads Accepted when all three are.
- **Date:** 2026-12-30
- **Overview:** [`docs/research-lab/`](../research-lab/README.md) is the plan: what is built, the answers to the
  owner's questions, the phases, the costs and the open decisions. Its five section documents hold the detail.
- **Code (phase 0):** `shared/design3d/` (the design language, the solver, the topic engines),
  `server/src/ai/tools/design3d.ts` (the chat tool), `components/chat/artifacts/design3d/` (the card).
- **Related:**
  - ADR 0001: the AI control plane. Research and agent tools work on OpenRouter turns only.
  - ADR 0002: billing UI removed. Self-serve top-up is dormant, and governed users see usage, never dollars.
  - ADR 0005: the container sandbox was retired. A container tier needs its own decision: part B is that decision.
  - ADR 0007: Stream Studio protects its limits with fair-use allowances, not prices.
  - ADR 0008: large outside engines never run inside the 1 GiB backend; the meter contract (`MeterPort`); the
    licence gate.
- **Scope:** three parts. The owner approves each on its own.
  - **Part A:** the product shape, with the 3D design engine as its first shipped part. It approves no new
    infrastructure and no new budget. It lets people use more of the usage budget they already have (up to the
    standing $10 a person; about $5.41 a month in tokens for the plan's regular profile, on assumed volumes), and
    it leaves OpenAlex spend above its free $1 a day to the plan's decision D12.
  - **Part B:** paid infrastructure. Nothing in part B is built, bought or switched on by approving part A.
  - **Part C:** the safety policy.
- **Name:** "Research Lab" is a working name. The plan proposes "Build Lab"; code keeps the working name until the
  owner picks.

## Context

The owner asked for a research feature inside Chat for science and engineering: ideate and build anything (drones,
3D designs, circuits), with real research and sources, research options in the message box, assets the agent makes
and keeps changing, several agents working together, and a straight answer on what needs paid compute and what it
costs on Cloudflare. They then asked for a 3D design engine in chat that any model can drive, with attachable
topic engines (physics, water, heat, electricity) and an excellent, highly technical interface.

**What the app has today (from the code).**

- A research engine (`runDeepResearch`): two model calls, web search only, no PDFs, citations never checked.
- A one-pass swarm of up to 4 agents and a helper tool, with their entry points in the composer on hold.
- A Python runner inside the backend: 15 seconds a script, one at a time, and most output files are dropped.
- Typed chat cards with a Gallery, a compact layout for each, and a side panel beside the chat.
- One live money system: a per-person budget in dollars of real provider cost (default $10, for life), shown only
  as a share of usage, with one reserve before work and one settle after. Free only is on by default.

**Constraints.**

- `docs/VISION.md` makes Chat Studio the centre of gravity, parks new product surfaces, proactive background
  agents, more free-API tools and broad-suite claims, and allows no paid-infrastructure decision without owner
  approval and a benefit and cost memo.
- A new studio id must agree in five places plus a platform manifest before the tests pass.
- The backend is one 1 GiB container that must be able to sleep. Nothing calls it on a timer. It has no Redis.
- A chat turn ends when its connection ends.
- The licence gate allows only permissive licences in the browser. GPL and LGPL are server-only, by allowlist.
  AGPL is blocked everywhere.
- Cloudflare Pages refuses a file over 25 MiB, and Cloudflare has no GPU for our own code (read).
- People on the included usage never see dollars. No colour sits on or beside a price. Paid steps wait for Approve.
- Schema changes are hand-applied SQL files. New cards need a Gallery demo and a compact layout.
- This repository is public.

**The market fact that shapes the lead.** Anthropic shipped Claude 3D Builds on 2026-12-21, in beta on its $20 plan
and up (read on its own pages). "Chat makes a 3D part" is no longer a reason to choose this product.

## Decision

Build Research Lab as a mode inside Chat on three pillars, and ship the 3D design engine first.

| # | Decision | Part | Phase | Status |
|---|---|---|---|---|
| A1 | Research Lab is a mode inside Chat, not a studio | A | 1 | Proposed |
| A2 | Three pillars: Research, Agents, Build. The lead is the build pack, not a single 3D part | A | 0 to 4 | Proposed |
| A3 | The 3D design engine is the first shipped part | A | 0 | Built in this change; the owner confirms |
| A4 | One Research group in the "+" menu. A chip ships only when the server honours it | A | 1 to 3 | Proposed |
| A5 | No new currency. Reserve, settle, Approve, and a share of usage | A | 1 | Proposed |
| A6 | Topic engines behind one registry and one report shape. Heavy engines never run in the backend | A | 0 | Built; the rule is proposed |
| A7 | Runs become resumable, then detached. A server-side project. Assets with identity and versions. Nothing polls | A | 2 | Proposed |
| A8 | Knowledge: free sources first, each after its terms are read; a reading ladder; six citation checks | A | 1 | Proposed |
| A9 | Phases 0 to 4, each with a proof before the next | A | all | Proposed |
| B1 | Cloudflare Workflows drive detached runs | B | 2b | **Open:** owner approval |
| B2 | A container compute tier (T2) in its own Worker, with guards | B | 3 | **Open:** owner approval |
| B3 | A third R2 bucket for stored assets, under a storage allowance per person | B | 2 | **Open:** owner approval |
| B4 | A GPU vendor (T3) | B | 4 | Not decided here: a later record |
| C1 | Four risk tiers applied by code, and one Tier 3 list for every country | C | 1 | **Open:** owner approval |
| C2 | Two checks: before agents start, and before an asset is released | C | 1 | **Open:** owner approval |
| C3 | 18 and over at launch, a hand-kept rules pack, honest wording, designs only | C | 1 | **Open:** owner approval |

### Part A. The product shape

**A1. A mode inside Chat.**

- One optional request field, `ChatRequest.research` (depth, sources, team, build, compute), and one stage switch,
  `CHAT_RESEARCH_LAB` (`off`, `admins`, `all`), in the pattern of `CHAT_3D_DESIGN`.
- No new studio id, app view or product row. New cards follow the chat card rules.
- The iOS contract is untouched: Chat is not in the app, and every addition is an optional field or a card type,
  logged in `docs/ios/COORDINATION.md`.

**A2. Three pillars.**

| Pillar | What it is | Built on |
|---|---|---|
| Research | Real sources, read in full, cited and checked claim by claim | The existing research engine, revived |
| Agents | One lead that writes, with helpers that read, propose, calculate and review, in rounds the person steers at checkpoints. No free-form debate. One agent is the default | The existing swarm, rebuilt for rounds |
| Build | Things the AI makes and keeps changing: the 3D design first, then reports, drawings, parts lists, calculations, exact parts, circuits | The chat card pipeline and the 3D design engine |

**A3. The 3D design engine ships first.** It is the plan's phase 0 and stands on its own if nothing else is built.

- A typed design language of named parts in millimetres: 12 shapes from a block to a lofted body and an airfoil
  wing, with attach, repeat and cut, 24 materials, a library of 32
  parametric components, 5 bases, and limits of 520 parts and 1,600 placed copies.
- A solver that places every copy and measures size, mass and balance.
- Topic engines behind one registry: Mechanics, Electricity, Flight, Aerodynamics, Structure, Water and Heat.
- The chat tool `build_3d_design`. Every engine report goes back to the model after each call. The tool calls no
  model and fetches nothing, so free turns keep it. On a strong model a design turn costs tokens: about $0.13
  (assumed, not measured). Not yet shown: a live model driving the tool end to end.
- The `design_3d` card with hologram, solid, x-ray and blueprint looks, behind the switch `CHAT_3D_DESIGN`.
- It gives estimates from simple shapes. It is not solid modelling on a CAD kernel and not certified analysis.

**A4. The composer.** One "Research" group in the existing "+" menu with five chips: Depth, Sources, Team, Build,
Compute. The product removed a Web switch because the server ignored it, so each chip names its server gate before
it ships, and a chip the turn cannot honour is not offered.

**A5. Money.**

- Compute and paid vendor calls are priced in dollars of real cost, through the existing path
  (`reserveForOperation`, `settleReservedOperation`), and shown as a share of usage. There is no new unit.
- A run that is more than one ordinary turn of paid work shows a plan with a quote and waits for Approve. A price
  that passes the approved estimate × 1.15 + $0.01 asks again (Comic Studio's rule).
- A free turn keeps free models, the 3D engine and its topic engines, quick research by one agent, and compute on
  the person's device. Recommended: standard depth too, since free models carry no model fee. Until the owner
  agrees (D3), the Depth chip defaults to Quick while Free only is on. Approve on a priced plan is the consent to
  paid work for that run.
- Compute is always paid by the platform and counts against the person's usage, also on an own-key turn. Its
  quote and receipt are therefore a share of usage on an own-key turn too; dollars show only to admins and exempt
  accounts.

**A6. Engines.**

- One contract: a `DesignEngineModule` returns an `EngineReport` (a headline, numbers, checks, assumptions).
- An engine is pure, gives the same answer in the browser and on the server, always returns what it assumed, and
  asks for a figure it does not have.
- Two kinds, one report shape, marked "estimate" or "solved". Instant engines are plain TypeScript formulas with
  no network, no native code and no model-written code. They run in the browser and inside the `build_3d_design`
  call on the backend, bounded by 520 parts, 1,600 copies and a 20-second tool deadline. Job engines (CAD kernels,
  solvers, anything native or model-written) never run inside the 1 GiB backend (ADR 0008): they run in a compute
  tier. The owner confirms this reading of ADR 0008 (D10).

**A7. Long runs and storage.**

- Step 2a, resumable: every finished step is a row, and a dropped connection loses only the step in progress.
- Step 2b, detached: a Workflow drives the run with the tab closed. It needs B1.
- A server-side project holds the brief, sources, passages, claims, decisions, runs and steps.
- An asset has an id, versions, an editable source, files, a report and a record of what made it. Files live in
  object storage (B3) behind a Worker route.
- Nothing polls the backend. A person hears through one stream that the server closes, one read on return, and the
  existing alert.

**A8. Knowledge.**

- First-wave sources are free or cost cents: OpenAlex as the backbone, with Crossref, arXiv, Europe PMC, NASA
  NTRS, Zenodo and the US patent office. Their terms allow this use as far as search results show; a person reads
  each terms page before launch.
- Reading is a ladder, cheapest first: structured full text, a PDF's text layer, then paid reading after Approve.
- Six checks on every cited report. The writer may cite only fetched passages. Code checks each quote and resolves
  each identifier. A number with a unit needs a quote, a calculation or an engine report.

**A9. Phases.**

| Phase | Ships | Proves |
|---|---|---|
| 0 | The 3D design engine | To prove: a live model can build and revise a physical design by talking |
| 1 | Research mode: the composer group, sources, PDFs, citation checks, the safety check | Citations resolve and quotes match on a fixed set of briefs |
| 2 | Agent rounds, durable runs, projects, stored assets | A team beats one agent on our briefs, or one agent stays the default |
| 3 | The metered compute tier, circuits, more engines | People approve metered compute and it settles correctly |
| 4 | GPU jobs, engines other people can add | Whether GPU work earns its cost |

### Part B. Paid infrastructure

Part B is the decision the benefit and cost memo asks for. The memo is
[`04-compute-and-cost.md`](../research-lab/04-compute-and-cost.md). Part B adds no fixed monthly cost: Workflows,
Containers and R2 bill by use, on the $5 a month Cloudflare plan the account already has.

**B1. Cloudflare Workflows for detached runs (phase 2b).**

- A Workflow in the existing API Worker calls the backend step by step and waits for the person at checkpoints.
- Cost: about $0.002 a run at list price. 500,000 steps a month are included, then $0.80 per 100,000 (read).
- Condition: the approval is stored on the run's row (ceiling, approved at, expires at). Each step carries a
  short-lived signed claim of at most 300 seconds that names the run, as the wire contract's claims do, and the
  backend checks the stored ceiling. Without a valid claim a step may read, never spend.
- If the owner says no, runs stop at resumable (step 2a) and need an open tab.

**B2. A container compute tier, T2 (phase 3).**

- A new Worker, `dreamstream-lab`, with one container class per tool family and machine size and a Workflow class
  `LabJob`. One job per container. No secrets in a job. No outbound network.
- Condition: a test job that tries to reach an outside host fails, and a container stops when its Workflow fails.
  T2 does not open until both tests pass. If the first cannot be made to pass, T2 uses the outside sandbox vendor
  on record, or a recorded allowlist decision.
- Why Cloudflare: the same account and bill, it sleeps to zero, and its unit prices were read in its documentation
  source. Its limits are no GPU and a largest machine of 8 vCPU, 24 GiB and 40 GB of disk.
- It is never the backend container and never redeploys with it.

| Job (lengths are estimates) | Cost at the unit prices read |
|---|---|
| 60 seconds of CAD export on 1 vCPU and 6 GiB, with start-up and idle tail | $0.0027 |
| 5 minutes of stress analysis on 2 vCPU and 8 GiB | $0.018 |
| 10 minutes on 4 vCPU and 12 GiB | $0.067 |

| Guard that must ship with B2 | Proposed value |
|---|---|
| A switch per paid tier (`LAB_COMPUTE_CLOUD`, `LAB_COMPUTE_GPU`) | `off`, then `admins` |
| Time cap per job | 600 seconds by default, 1,800 at most |
| Parallel jobs | 1 per person; at most 2 containers per class |
| Daily cap per person, for every account | An owner-set dollar figure (the plan recommends $0.25, D8) |
| Daily cap for the platform | $2 a day to start: at most about $62 a month |
| Approve before every job, or one approved ceiling for a run of jobs | Always |
| The outside-host test and the stop test | Both pass before the tier opens |
| Fail closed | If the budget cannot be read, nothing starts |

Before B2 is switched on: a ledger-backed meter (the first real `MeterPort`), a durable job row, holds taken in
slices of at most 10 minutes, the sweep for forgotten holds, the licence allowlist entries for server-side engines,
and the infrastructure docs updated in the same change.

**B3. A third R2 bucket for assets (phase 2).** Storage is priced by use, with no fixed cost. Stored bytes are not
charged to people: each person gets a fair-use allowance in gigabytes, checked when an asset is written.

**B4. A GPU vendor, T3.** Not decided here. Every vendor price the plan saw is not verified. A later record
decides it, with billing, before phase 4.

### Part C. The safety policy

Product policy only. The detail is [`05-safety-and-policy.md`](../research-lab/05-safety-and-policy.md). It is not
legal advice, and a lawyer reviews eight points before launch.

- **C1. Four tiers, applied by code** to each element of a project: open, allowed with notes, concept only,
  refused. The refused list is the same in every country, on every model and key: weapons and their parts and
  files, explosives, armed drones, jammers, chemical, biological, radiological and nuclear agents, life-critical
  devices. From phase 0 the 3D tool's guide carries that list.
- **C2. Two checks.** One before agents start, on the whole project. One before an asset is released, on the asset
  itself. A check that cannot run falls to the stricter answer. Free turns run both.
- **C3. The rest.** 18 and over at launch, and unknown age stays closed. Legal thresholds come only from a dated,
  hand-kept rules pack. Every engine result is an estimate, shown with what it assumed and did not check. Version 1
  designs; it never drives a machine.

## Alternatives considered

| Alternative | Why not |
|---|---|
| A new studio with its own id | The vision parks new product surfaces, and a studio id costs changes in five places plus a manifest. Revisit if the mode proves demand |
| Lead with text to one 3D part, or with generated meshes | It competes head-on with a $20 feature from a model lab. A generated mesh has no sizes to trust and needs a GPU |
| A CAD kernel in the browser | The kernel is LGPL, which the licence gate bars from the browser, and its WebAssembly wheel is over the Pages file limit. It stays an owner exception for later |
| Resell a hosted CAD agent | About $0.50 a minute at the one vendor checked (through search summaries of its own page), and lock-in |
| Run kernels or solvers (job engines) inside the backend | 1 GiB, and WebAssembly memory is never given back. ADR 0008 forbids it |
| An outside sandbox vendor for CPU jobs | A new vendor, secret and dashboard, at prices that are not verified. It stays the alternative on record if stronger isolation is wanted |
| A new credit currency | The product already has one budget and hides dollars (ADR 0002). An invented unit means nothing to a beginner |
| Free-form agent debate, or an autonomous "AI scientist" | The literature the plan cites does not show debate reliably beating simpler methods, and the checked autonomous system runs model-written code under a licence that requires disclosure |
| A new research engine from scratch | The existing one already plans, searches, reads and writes |
| Polling or a timer for run status | It keeps the backend awake all day |
| A queue with Redis, as the retired Ventures loop used | The backend must not have Redis |
| Refusal rules by country | Unmaintainable for a small team. The rules pack carries what differs by place |
| Stop after phase 0 | A real option. The 3D design engine works without the rest |

## Consequences

**Easier.**

- Once this change is deployed, a person can design a physical thing in chat, with checks returned to the model
  after every call, at no added infrastructure cost.
- A new topic is one engine file and one registration line.
- Research, agents and compute reuse the ledger, the Approve step and the card rules the product already has.

**Harder.**

- A second audience. Chat's starters and tool categories name everyday life and comics today.
- Two stage switches, a project record, stored assets and, in part B, a second Worker to deploy and watch.
- Tokens, not compute, are the cost. On assumed volumes one project is about 40% of the default $10 budget.
- A rules pack and a weekly review need a named owner.

**Follow-ups.**

- Phase 0: commit the Aerodynamics and Structure engines and the technical interface with their tests; add a test
  that every registered engine finishes an 800-copy design within a stated time on the server; put the
  refused-list wording into the tool's guide with a test.
- On accepting part A: update `docs/VISION.md`, whose parked list names new product surfaces, proactive background
  agents, more free-API tools and broad-suite claims.
- Phase 1: `docs/features/chat-composer.md`, `docs/DATA_CONNECTORS.md`, `docs/infrastructure/ENV_MATRIX.md`, a
  feature doc for the mode, and a hand-applied SQL file for the safety log.
- Phase 2: hand-applied SQL for projects and assets; account deletion and data export learn the new rows and bucket.
- Phase 3: `INFRA_MAP.md`, `ENV_MATRIX.md` and `COST_RUNBOOK.md` in the same change as the new Worker; the
  licence-policy entries; a deploy workflow and its path test.

**Rules out.**

- A new studio id, a new currency, job engines inside the backend, GPL or LGPL code in the browser, anything that
  polls the backend, and paid infrastructure switched on without part B's approval.

## What would make us revisit

- A team does not beat one agent on our own briefs: Team stays an option or is dropped.
- Real token volumes are 2 to 3 times the assumed ones: the budget decision is reopened before phase 2.
- Cloudflare ships a GPU machine type: T3 is re-costed against it.
- The CAD kernel's licence or size changes, or the owner records a browser exception: instant exact geometry on the
  person's device becomes possible.
- The mode outgrows Chat (its own navigation, its own audience): the studio question is asked again in a new record.
- A model provider's usage policy or a launch country's law changes a tier: part C is updated by a new record.
- Free models cannot write a design of many parts well: the free-turn floor is redrawn.
- Any guard in B2 fails in practice: the tier's switch goes to `off` until it is fixed.

## Evidence

The plan's findings were fact-checked on 2026-12-30. Cloudflare prices and limits for Workers, Workflows and
Containers, the Anthropic pages and the package licences were read at their source. The scholarly sources' terms and
the papers were confirmed through search results only. Every GPU vendor price, every job length and every token
volume is not verified or assumed. The plan's README, section 6, lists what is not known; its section 5 holds the
owner's decisions (D1 to D20) that this record cites.
