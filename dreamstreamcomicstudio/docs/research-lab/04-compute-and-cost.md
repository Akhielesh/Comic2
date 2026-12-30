# 04. Compute, infrastructure and money

- **Status:** Proposed, 2026-12-30. Nothing here is built except phase 0. This is the benefit and cost memo that
  `docs/VISION.md` requires before paid infrastructure.
- **What this decides.** Where each kind of Research Lab work runs, which Cloudflare products carry it, what it costs
  per job, per run, per person and per month, how that cost passes through the ledger the product already has, and
  what the owner must decide.
- **How to read the numbers.** Marks are the README's. Prices and limits for Cloudflare Workers, Durable Objects,
  Workflows and Containers were read in the source files of Cloudflare's own documentation on 2026-12-30 (**read**).
  Every other vendor price was seen only in search-result summaries, as indexed December 2026, and is marked **not
  verified**. Job lengths and usage volumes are assumptions (section 12). Companions, cited by number:
  `01-experience.md`, `02-research-and-agents.md`, `03-build-engines-and-assets.md`, `05-safety-and-policy.md`.

## 1. The answers first

1. **Most of Research Lab costs nothing to run.** The 3D design engine, its topic engines and small calculations run
   on the person's device or in the server we already have. Phases 0 to 2 add **$0 of fixed monthly cost**.
2. **The money is in model tokens, not in compute.** A design turn on a strong model is about **$0.13** (assumed), a
   team round about **$0.64** and a project about **$3.97** (`02`). Steering a run costs about **$0.002**; a 60-second
   cloud job **$0.0027**; ten 4-core minutes **$0.067**.
3. **Four tiers.** T0 this device. T1 the existing server-side Python runner. T2 new Cloudflare Container classes,
   apart from the backend. T3 a GPU vendor. The agent uses the lowest tier that can do the job. T2 and T3 wait for Approve.
4. **No new currency.** Compute and paid vendor calls are priced in dollars, held and settled through today's reserve
   and settle path, and shown as a share of the person's usage. Nobody on the included usage sees dollars.
5. **Cloudflare has two hard limits.** No GPU for our own code, and a largest container of 8 vCPU and 24 GiB.
   Recommended: Cloudflare Containers for T2; Modal and fal.ai for T3 (prices not verified), chosen in phase 4.
6. **Runs outlive a closed tab without polling.** A Cloudflare Workflow drives a run step by step and waits for
   events. The backend is awake only while a step runs. An approval stored with the run is what lets a step spend.
7. **Guards from day one.** A daily dollar cap for the platform, a cap per person, a time cap per job, a hard ceiling
   on parallel containers, and one switch per tier.
8. **The owner's decisions** are in README section 5 (section 10 lists the ones this memo feeds). The largest: the
   budget is $10 for life, and one project is about 40% of it.

## 2. What runs where

A **tier** is a place where work runs. Lower tiers are cheaper and are tried first.

| Tier | Where | Used for | Limits | Cost to the platform | The person pays | Status |
|---|---|---|---|---|---|---|
| **T0** this device | The browser. The 3D design engine's solver and topic engines (`shared/design3d`) are pure functions; they also run inside the chat turn on the existing server, with no network and no model call of their own | The 3D design card (`three`, MIT): hologram, solid, x-ray and blueprint looks; STL, GLB, PNG and JSON downloads made on the device; browser Python (standard library only); later, WebAssembly engines from our own origin | Device memory. Each hosted file at most 25 MiB (Cloudflare Pages). Permissive licences only in the browser | $0 | Nothing | Built: phase 0, switch `CHAT_3D_DESIGN` |
| **T1** existing server | Pyodide (Python compiled to WebAssembly) in a worker thread of the backend, `server/src/services/pyodideRunner.ts` | Short calculations and formulas. Lab steps keep to a short import list (`03`, section 6) | 15 s per script as called (the runner allows 30 s); one script at a time for the whole platform; 20 MB of output; no network; shares 1 GiB with the backend | About $0.0001 per run (15 s x $0.00000778) | Nothing | Exists; **drops most output files** |
| **T2** cloud CPU | New Cloudflare Container classes, apart from the backend, one per tool family and machine size (section 4.2), started per job by a Workflow | Native tools that cannot run in a browser: exact CAD, meshing, circuit and structural solvers, parameter sweeps | Machines from `standard-1` (1/2 vCPU, 4 GiB) to `standard-4` (4 vCPU, 12 GiB); 10 minutes per job by default. Ceiling 8 vCPU / 24 GiB / 40 GB disk. No GPU | $0.0027 per 60 s job; $0.067 per 10 minutes on 4 vCPU | A share of usage, after Approve | New: phase 3, needs part B of decision record 0009 |
| **T3** GPU vendor | An outside vendor, called from a Workflow step | Concept meshes from text or a picture, training in simulation, jobs larger than T2 | Per-job quote, hard timeout, one GPU job per person at a time | $0.02 to $0.60 per concept model; about $0.48 per 30 GPU-minutes (**not verified**) | A share of usage, after Approve | Later: phase 4 |

These tiers replace the T0 to T3 ladder in `docs/agent-runtime/` for Research Lab. Examples follow; job lengths are
engineering estimates, not measurements.

| Job | Tier | Cost |
|---|---|---|
| Place the parts of a delta-wing drone; check balance against the neutral point, stall speed, flight time and battery current after every change; export it | T0 | $0 |
| A beam formula, a unit conversion, a small table of numbers | T1 | about $0.0001 |
| A 2-minute sweep of an airfoil with a native solver (`standard-1`) | T2 | $0.0025 |
| A 60-second CAD export or mesh (`standard-2`), with start-up and idle tail | T2 | $0.0027 |
| A 5-minute stress analysis of a bracket (`standard-3`) | T2 | $0.018 |
| A 20-minute airflow simulation (`standard-4`), held as two 10-minute slices | T2 | $0.134 |
| One concept mesh from a sentence or a picture; 30 minutes of training on one small GPU | T3 | $0.02 to $0.60; about $0.48 (not verified) |

| Rule | Detail |
|---|---|
| Two kinds of engine | Instant engines are plain TypeScript formulas with no network, no native code and no model-written code; they run in the browser and inside the `build_3d_design` call on the backend. Job engines (CAD kernels, solvers, anything native or model-written) never run inside the 1 GiB backend (decision record 0008). T1 stays a calculator; heavier work is T0 or T2 |
| T1's fix | `server/src/ai/tools/runPython.ts` keeps pictures and text files of 2,000 bytes or less and discards every other file a script writes. The fix saves them as assets (`03`), in phase 2. T1 stays free; its one-at-a-time queue is the limit |
| The Compute chip | Sets `research.compute` on the request (`01`), read in `prepareChat` (`server/src/routes/chat.ts`). `device`: the server offers no metered tool, whatever the model asks. `cloud`: the job tools are offered and every job still runs under an approval. A Free only request never gets them |

## 3. Cloudflare, product by product

| Product | Use in Research Lab | Limits that matter | Price | In the repo today | Evidence |
|---|---|---|---|---|---|
| Workers | Front door for lab routes; signed asset links answered at the edge | 128 MB memory; CPU 30 s, up to 5 minutes; no time limit on an open stream; 30 s of work after a response ends | 10M requests then $0.30 per million; 30M CPU-ms then $0.02 per million | 6 Workers | Read |
| Containers | T2 jobs | Predefined up to 4 vCPU / 12 GiB / 20 GB; custom up to 8 / 24 / 40 since 2026-12-17; linux/amd64 only; disk is lost on stop; start often 1 to 3 s; an image may be no larger than the instance's disk, and an account holds 50 GB of images | CPU $0.000020 per vCPU-second while busy; memory $0.0000025 per GiB-second; disk $0.00000007 per GB-second; billed per 10 ms | 1 class (`Backend`, `basic`) | Read |
| Workflows | The driver of a detached run, and one instance per T2 or T3 job | 10,000 steps an instance; 30 s CPU a step (5 minutes max), no limit on a step's waiting time; 1 MiB per step result; 1 GB state; a wait can last 5 years and counts as a step | 500,000 steps a month then $0.80 per 100,000; state 1 GB-month then $0.20; billed since 2026-08-10 | None | Read, two corrections applied |
| Durable Objects | Optional live push for a project, later | 10 GB per object; alarm handler 15 minutes; an idle hibernating socket bills nothing | 1M requests then $0.15 per million; 400,000 GB-s then $12.50 per million | 5 classes | Read |
| R2 | Every stored asset; large WebAssembly files on our own origin | None that bind here | $0.015 per GB-month; writes $4.50 and reads $0.36 per million; no download fee; 10 GB free, shared with two buckets | 2 buckets | Repo price table, checked 2026-10-22; not re-checked |
| Workers AI, Browser Run | PDF to text and embeddings; report to PDF. Only if `02` and `03` choose them | Catalogue models only; 60 s browser idle | 10,000 neurons a day free then $0.011 per 1,000; 10 browser-hours then $0.09 an hour | None | Not verified |
| Queues, Hyperdrive, Vectorize | Not needed: a job counter in Postgres caps concurrency, the edge reports back to the backend, and Postgres already has a vector index (`server/sql/user_memory_rag.sql`) | n/a | n/a | 1 queue | Code |
| Sandbox SDK, Dynamic Workers, Agents SDK | Do not adopt now: one-shot jobs need none of them, and parts are beta | n/a | Dynamic Workers: $0.002 per unique snippet per day | None (the Sandbox SDK left with decision record 0005) | Not verified |

Prices are for the Workers Paid plan, which the account already has ($5 a month). It includes 375 vCPU-minutes,
25 GiB-hours and 200 GB-hours of Containers a month: about $0.73 at list price (22,500 x $0.000020 + 90,000 x
$0.0000025 + 720,000 x $0.00000007), and the backend already draws on it. **Treat T2 as fully billed.**

| Hard blocker | Consequence |
|---|---|
| No GPU for our own code. Cloudflare's product page says "GPU support (coming soon)", no date (seen through a search index only) | Every GPU job goes to another vendor (T3) |
| Largest container: 8 vCPU, 24 GiB, 40 GB disk; more only by asking Cloudflare | Bigger simulations go to T3 or are refused in plain words |
| Workers, Durable Objects and Workflow steps: 128 MB, at most 5 minutes of CPU, 30 s of work after a response ends | They only steer. A run cannot be a background task of a request |
| Container disk is temporary; a Workflow step returns at most 1 MiB | Outputs go to R2 before the container stops; steps pass keys, not bytes |
| The backend container cannot bind R2 or Workflows; bindings belong to a Worker | Assets reach R2 through a Worker route |
| Model keys, the database service client and the ledger exist only in the backend | Model calls stay in the backend; the edge only drives and reports |
| A long stream can be cut by a platform update or a network drop | The client must be able to re-attach to a run |

## 4. Runs that outlive a closed tab

**4.1 Agent runs (phase 2).** Today a chat turn ends when its connection closes (`stopOnClose` in
`server/src/routes/chat.ts`). The steps that change this are designed in `02`, section 8. Model calls stay in the
backend, where the keys and the ledger are. This document owns the Cloudflare pieces and the stored approval.

| Step | What ships | Cloudflare pieces | Backend awake |
|---|---|---|---|
| 2a Resumable | Every finished step is a row (`research_runs`, `research_steps`). A dropped connection loses only the step in progress. On return the client reads once (`services/resume.ts`) and continues | None new | While the person is connected |
| 2b Detached | A Workflow in the `dreamstream-api` Worker calls the backend step by step through the existing `BACKEND` binding. A checkpoint is a wait for an event | Workflows, new to this account | Only while a step runs. It sleeps while the run waits for the person |

| Rule | Detail |
|---|---|
| The stored approval | It lets a step spend when nobody is watching. When the person taps Approve, the backend writes it on the `research_runs` row: the ceiling in dollars (approved estimate x 1.15 + $0.01, the plan-of-work rule), approved at, expires at. Each driver step carries a short-lived signed claim that names the run, of at most 300 seconds, as the wire contract's claims are (`claimTtlMaxSeconds`). The backend checks the claim against the stored ceiling, reserves that step's hold, and refuses when the ceiling, the budget or the expiry would be passed; the run then waits for the person. Each hold is claimed once (`claim` in `MeterPort`, `packages/platform-core`), so a retry cannot spend twice. How long an approval stays valid is an owner choice (proposed: one hour of running time; time spent waiting for the person does not count). Without a valid claim a step may read, never spend |
| No polling | The Workflow waits; it does not ask. The person hears through one stream that the server closes at the checkpoint (the attach pattern of `server/src/comic/liveAttach.ts`), one read on return, or the existing alert |
| Sleep, deploys and cost | A running step counts in `generationBusy` (`server/src/index.ts`), so the idle window and the deploy gate wait for it. A step cut by a restart is retried from the last saved row; retries are not billed as steps. A run costs about $0.002 at list price; a backend hour is $0.010 idle to $0.028 at full CPU |

**4.2 Compute jobs (phase 3).** The same driver pattern with a second Workflow class, `LabJob`, beside the container
classes in a new Worker, `dreamstream-lab` (own wrangler file, deploy workflow and `tests/config/deployPaths.test.ts`
entry), so an engine image never redeploys with the backend or receives its secrets. A machine size is fixed per
container class (`instance_type` in the Worker's config), so each tool family has its own class and size: sweeps
`standard-1`, CAD export `standard-2`, stress `standard-3`, flow `standard-4`, each with `max_instances: 2`.

| Step | Who | What happens |
|---|---|---|
| 1 | Backend | The person taps Approve. The backend reserves the hold, writes a `research_jobs` row and sends a signed request with an idempotency key (the wire contract in `packages/platform-core/src/wire`) |
| 2 | Workflow | Starts one container for the job with its input files from R2. No outbound network: no host is allowed at launch (`05`). How a container is started that way is not verified: a test job must fail to reach an outside host before T2 opens (section 9) |
| 3 | Workflow | Waits for the finish event (`step.waitForEvent`) with the job's cap as the timeout. A waiting Workflow uses no CPU. When the job ends, the runner tells the Worker, which delivers the event |
| 4 | Workflow | Copies outputs to R2, stops the container, and works out the metered seconds from its own start and stop times |
| 5 | Workflow | Sends one signed callback to the backend with the meter. The backend settles the hold and records the assets |
| 6 | Person | Sees the result on the open stream, or on return (one read on focus) with the existing alert |

| Point | Detail |
|---|---|
| Sleeping backend | Steps 2 to 4 never touch the backend. Step 5 is one request caused by an event, not a timer. If the backend was asleep, that wake costs about $0.0025 (15 idle minutes of `basic`), the price of a small job |
| Failure | A timeout stops the container and reports "failed". The backend settles what ran, or releases the hold if nothing ran. A job is about 8 Workflow steps, $0.00006 |
| Idle billing | Build each class on the current container API (`ctx.container`) with an explicit inactivity timeout. Cloudflare's guide calls the older `@cloudflare/containers` package deprecated; its 10-minute default sleep costs $0.0095 on `standard-2`, more than the job. The backend still uses that package; moving it is separate work |

**4.3 Where the bytes live.** Assets go to a new R2 bucket bound to a Worker (`03` owns the rows and keys). The backend
writes through a signed Worker route. The person downloads through a short-lived signed link checked at the edge, so
a download stays on our origin and never wakes the backend. The alternative is R2's S3-compatible interface with keys
held as backend secrets. No code exists for either today. Account deletion must learn the bucket.

## 5. Heavy compute and GPU vendors

**CPU (T2).** A 5-minute job on 2 vCPU and 8 GiB costs **$0.0183** on Cloudflare (read). Not verified: E2B
$0.0192, Modal as a function $0.0093, Modal as a sandbox $0.0278. Cloudflare is not the cheapest, but it is the same
account and bill, it sleeps to zero, and its unit prices are already in `server/src/services/costCentre.ts`.

**GPU (T3).** Dollars per hour, all **not verified**, as indexed December 2026. Sources disagreed in places.
Cloudflare has none; Google Cloud Run offers two GPU types only (0.67 to 2.05).

| Vendor | 16 GB class (T4) | 24 GB class (L4 / A10) | 48 GB class (L40S) | 80 GB class (A100 / H100) | Billing |
|---|---|---|---|---|---|
| **Modal** | 0.54 | 0.74 / 0.99 | 1.99 | 2.69 / 4.29 | Per second; CPU and memory extra; sleeps to zero; a free plan with $30 of credit a month is reported |
| RunPod Serverless | 0.58 | 0.69 to 0.75 | 1.75 | 2.72 / 4.79 to 5.89 | Per second, bundled, prepaid |
| Hugging Face Jobs | 0.40 | 0.80 / 1.00 | 1.80 | 2.50 / not found | Per minute; which plans may use it was not confirmed |
| Replicate | 0.81 | not found | 3.51 | 5.04 / 5.49 | Per second |

Concept 3D models through a hosted model service (fal.ai), per generation, **not verified**: $0.02, $0.25 to $0.35,
$0.375 or $0.60 by model (the dearest was raised from $0.40 in the last week of 2026). Licence limits are in `03`;
one model family excludes the EU, the UK and South Korea (read).

1. **Recommended for T2: Cloudflare Containers**, in classes of their own, never the backend. No new vendor, secret or
   dashboard. If `05` asks for stronger isolation, E2B is the alternative on record (`docs/agent-runtime/`).
2. **Recommended for T3: Modal** for custom GPU jobs and CPU jobs above 8 vCPU. Example, not verified: 16 vCPU for
   5 minutes is about $0.053, against $0.134 on Cloudflare (4 vCPU for 20 minutes, or 8 vCPU for about 10 if the
   job scales: the 8 vCPU machine costs exactly twice `standard-4` a second).
3. **And fal.ai** for concept models: one request replaces a GPU deployment. Always labelled a concept, never a part
   to build from. Keep RunPod as the fallback. Choose nothing until phase 4, and re-read each price on the vendor's page.

## 6. Worked costs

**6.1 Per cloud job.** Per second at full CPU = vCPU x $0.000020 + GiB x $0.0000025 + GB x $0.00000007 (read).

| Machine | vCPU / GiB / GB | Per second | Per hour busy | Per hour idle |
|---|---|---|---|---|
| `basic` (the backend) | 1/4 / 1 / 4 | $0.00000778 | $0.028 | $0.010 |
| `standard-1` | 1/2 / 4 / 8 | $0.00002056 | $0.074 | $0.038 |
| `standard-2` | 1 / 6 / 12 | $0.00003584 | $0.129 | $0.057 |
| `standard-3` | 2 / 8 / 16 | $0.00006112 | $0.220 | $0.076 |
| `standard-4` | 4 / 12 / 20 | $0.00011140 | $0.401 | $0.113 |
| Custom maximum | 8 / 24 / 40 | $0.00022280 | $0.802 | $0.226 |

60 s on `standard-2`: 60 x $0.00003584 = $0.00215, plus a 3 s start ($0.00011) and a 30 s idle tail ($0.00048) =
**$0.0027**. 5 minutes on `standard-3`: 300 x $0.00006112 = **$0.0183**. 10 minutes on `standard-4`: 600 x $0.0001114 =
**$0.0668**; 20 minutes: **$0.134**. A warm 20-minute run of CAD rebuilds on `standard-1`: $0.013 idle to $0.025 busy.

**6.2 Per turn and per research run.** Tokens decide the cost. `02`, section 7, works them out role by role at a
vendor's list prices (read 2026-12-30) with assumed token volumes, and warns that real runs may be 2 to 3 times larger.
Steering a 10-minute run costs about $0.002 on Cloudflare (220 Workflow steps x $0.80 per 100,000, plus requests and
state). A design turn is the built feature's own cost: every message in a chat that holds a design is one.

| Run | Model tokens (`02`) | Steering | Share of a $10 budget |
|---|---|---|---|
| A 3D design turn on a strong model | not measured; about $0.13 on 3 model calls of 15,000 input tokens and 4,000 output tokens in all: 45,000 x $2/M + 4,000 x $10/M (assumed; measure in phase 0) | none | about 1.3% |
| One agent, standard depth | about $0.11 | under $0.002 | about 1% |
| Team, standard depth | $0.64 | about $0.002 | 6.4% |
| Team, deep | $1.33 | about $0.002 | 13.3% |
| A whole project: brief, one deep round, three standard rounds, ten follow-ups | $3.97 | about $0.01 | about 40% |
| Any of these on free models | $0 | the same | 0% |

**6.3 Per active person per month.** Volumes are assumptions. GPU prices are not verified.

| | Light (Free only, the default) | Regular (allows paid work) | Heavy (a builder) |
|---|---|---|---|
| Activity | 30 design turns, 4 runs on free models, 10 Python runs, 50 MB stored | 20 design turns, 8 one-agent runs, 2 team rounds, 10 follow-ups, 30 short and 4 ten-minute cloud jobs, 0.5 GB | 60 design turns, 2 whole projects, 20 one-agent runs, 150 short and 30 ten-minute jobs, 10 concept models, 4 GPU runs, 5 GB |
| Model tokens | $0 | $5.41 | $17.94 |
| Cloud CPU (T2) | $0 | $0.35 | $2.41 |
| GPU and hosted models (T3) | $0 | $0 | $4.92 |
| Steering and storage | $0.002 | $0.03 | $0.14 |
| **Total** | **about $0.002** | **$5.79** | **$25.41** (needs a budget above today's $10) |

| How the totals were made |
|---|
| Light: 10 x $0.0001 + 0.05 x $0.015 = about $0.002; about $0.01 once its four runs are detached. Regular: tokens 20 x $0.13 + 8 x $0.11 + 2 x $0.64 + 10 x $0.065 = $5.41; cloud CPU 30 x $0.0027 + 4 x $0.0668 = $0.35; steering 10 x $0.002 plus storage 0.5 x $0.015 = $0.03. Heavy: tokens 60 x $0.13 + 2 x $3.97 + 20 x $0.11 = $17.94; cloud CPU 150 x $0.0027 + 30 x $0.0668 = $2.41; GPU 10 x $0.30 + 4 x $0.48 = $4.92. If runs are three times larger, the totals are $16.61 and $61.29. Tokens are 93% of a regular person's cost. A $10 lifetime budget lasts a regular person under two months and a heavy person about 12 days. The budget binds, not the compute price |

**6.4 The platform's fixed monthly cost, before and after.**

| Line | Today | After phases 0 to 2 | After phase 3 | After phase 4 |
|---|---|---|---|---|
| Cloudflare Workers Paid | $5 | $5 | $5 | $5 |
| Backend container. The database is recorded as Pro, verified 2026-11-23 (`INFRA_MAP.md`); if it is on Free, a move to Pro adds $25 (README D11) | About $0 to $1 recorded (about $1.50 by one estimate; not measured) | The same, plus up to $0.028 per hour of detached run | The same | The same |
| New fixed cost | None | **$0** | **$0**: Containers and Workflows bill only while a job runs | **$0** only if the GPU vendors bill by use with no minimum (not verified) |
| New usage cost | None | Tokens inside each person's budget; R2 after the shared 10 GB, $0.015 per GB-month | T2 jobs, capped per day | Vendor jobs, capped per month |

| 100 active people (70 light, 25 regular, 5 heavy) | Cost |
|---|---|
| Under today's rule: at most $10 a person, once | The first month is at most 70 x $0.002 + 25 x $5.79 + 5 x $10 = **about $195**; 30 people who allow paid work cost at most $300 in all |
| With a monthly budget (README D7) of at least $25.41 for heavy users | 70 x $0.002 + 25 x $5.79 + 5 x $25.41 = **about $272 a month**: tokens about $225, Cloudflare compute about $21, vendor GPU about $25, steering and storage under $2 |
| Not in any figure here, and not priced | The lawyer's review, insurance, a trademark clearance, and staff time for the safety review and the rules pack (`05`) |

## 7. How compute is metered, held, settled and shown

**One rule: a job is priced in dollars before it runs, held, then settled at what it used.** The pieces exist.

| Step | Existing mechanism | What Research Lab adds |
|---|---|---|
| Price | `CONTAINER_UNIT_PRICES` in `server/src/services/costCentre.ts` (the owner's cost view only, today) | One shared price table for T2 machines and T3 vendors, each price with the date it was checked, read by the reserve path |
| Hold | `reserveForOperation` in `server/src/services/usageEnforcer.ts`, with `estimateFloorUsd` as the amount | Provider `internal`; operations `lab.compute.cpu`, `lab.compute.gpu`, `lab.vendor.<name>`. The hold is the job's ceiling (machine rate x time cap, plus start and idle tail), so the quote is never under the real price |
| Approve | Comic Studio's Approve and its stale-price rule (a fresh price more than 15% + $0.01 above the quote asks again) | The same rule on the `compute_job` card (`01`). One approval can cover a run of jobs, such as a session of CAD rebuilds: the person approves a ceiling for the run, each job holds and settles under it against the same stored approval, and the run stops when the ceiling would be passed. Use the word **Approve** so the existing colour and price guards cover it; register the price formatter in `tests/config/priceDetect.ts` |
| Settle | `settleReservedOperation` with the real dollar cost | Cost from the Workflow's own start and stop times, CPU counted at the full machine size (an upper bound the job cannot alter). A job that used nothing **releases**: the ledger reads a settle of exactly $0 as "not reported" |
| Show | `formatCostForUser` in `services/costDisplay.ts` | "Up to ≈0.7% of your usage" before, the real share after. Dollars only for admins and exempt accounts. A compute or vendor job always draws on the included usage, so its quote and receipt are a share of usage also on an own-key turn (build the display context with `byok: false`). Muted ink; no colour on or beside it; never inside the 3D stage |
| Owner's view | `productForOperation` in `costCentre.ts` | A `lab.` prefix, so the admin Costs page shows Research Lab on its own line instead of "other" |

Shares of the default $10 budget: a 60 s job is 0.03% (shown as "<0.1% of your usage"); 10 minutes on 4 vCPU is 0.7%;
a concept model 0.2% to 6% and a 30-minute GPU run about 4.8% (not verified).

| Change the ledger needs | Why, and where |
|---|---|
| A durable handle | A hold lives on the HTTP request today. The `research_jobs` row (state, hold id, quote, cap, metered seconds, cost, output keys; a new hand-applied file in `server/sql/`) lets a job that outlives the request be settled. States follow the wire contract: queued, running, succeeded, failed |
| Holds in slices | A hold counts against the budget for 20 minutes. A job is held in slices of at most 10 minutes; the next slice is reserved before it starts, and if it cannot be, the job stops and keeps what it wrote |
| Who pays on an own-key turn | A person's model key cannot pay Cloudflare. Compute and vendor calls are always platform-paid and count against the person's usage, whichever model answered |
| The sweep | `server/src/jobs/strandedHolds.ts` settles or releases forgotten holds for three surfaces. Add the lab surface and schedule `npm run billing:reconcile` from the repository-root workflows folder; the script talks to the database, so it does not wake the backend |
| Storage is a level, not an event | Stored bytes are not charged. Each person gets a fair-use allowance in gigabytes, checked when an asset is written (never on a timer); the cost is booked as platform overhead |
| The meter contract | `packages/platform-core` defines reserve, claim, settle and release (`MeterPort`), wired today to a meter that refuses everything. Make the lab meter its first ledger-backed implementation (decision record 0008). Its job floors, $0.002 and $0.003, already match a 60 s job |
| Wording | The usage pill counts what is left in comic pages. Research Lab needs neutral words (`01`) |

## 8. Free turns and paid work

Free only is on by default. The split below follows `01`; standard depth on a free turn is an open owner decision
(README D3), and until it is taken the Depth chip defaults to Quick while Free only is on.

| | On a free turn (the default) | After the person allows paid work |
|---|---|---|
| Models | Free models only; never a silent switch to a paid one. The agent tools run on free models with no paid fallback; the three agent tools are removed only when the included usage has run out and the turn is re-planned onto free models (`PAID_META_TOOLS`) | A strong model. Approve on a priced plan card is the consent to paid work for that run; a team run is proposed and approved once per run |
| Research | One agent at quick depth; standard depth too if the owner agrees (D3) | Deep depth and team rounds on paid models |
| Build | The 3D design engine, every topic engine, downloads | The same |
| Compute | T0 and T1 | T2 and T3, under an approval (one job, or a ceiling for a run of jobs) at its stated share |
| When usage runs out | Everything in this column keeps working | New paid jobs are refused in plain words; nothing is spent; a running job ends at its slice |

## 9. Budget guard and kill switches

Code Studio's sandbox was retired as "the one Cloudflare resource that could spike the bill" (decision record 0005).
T2 ships only with these. Names and values are proposals; switches follow the house pattern `off | admins | all`.

| Guard | Proposed setting | Effect |
|---|---|---|
| `CHAT_RESEARCH_LAB` | `admins` first | The whole mode. `off` hides the composer group and ignores its request fields |
| `CHAT_3D_DESIGN` (exists; `all` in the config) | `admins` until the phase 0 measurements and the guide wording are in, then `all` (README D14) | Phase 0's switch |
| `LAB_COMPUTE_CLOUD`, `LAB_COMPUTE_GPU` | `off`, then `admins` | One switch per paid tier. `off`: jobs are never offered; T0 and T1 keep working |
| Time cap per job | 600 s default, 1,800 s maximum | The Workflow's wait times out and stops the container |
| Parallel jobs | 1 per person; `max_instances: 2` on each container class | A hard ceiling in the `wrangler` file, enforced by Cloudflare |
| Daily cap per person | An owner-set dollar figure for every account, admins included (README D8 recommends $0.25) | Refuses new jobs in plain words |
| Daily cap for the platform | $2 a day to start: about 740 short jobs or 29 ten-minute jobs | At the cap, cloud jobs stop for everyone until the next day; worst case about $62 a month |
| Monthly cap per vendor | Set at the vendor (prepaid or a spend limit) and in `PROVIDER_BUDGETS` call counts | A vendor cannot run past its limit even if our meter fails |
| Cloudflare budget alert | Raise from $10 when phase 3 ships | The backstop that still fires if metering breaks |
| Outside-host test | A test job that tries to reach an outside host must fail | T2 does not open until it does. Otherwise: the outside sandbox vendor on record (section 5), or a recorded allowlist decision |
| Stop test | A container must stop when its Workflow fails | Tested before T2 is switched on |
| Fail closed | Existing rule | If the budget cannot be read, nothing starts and the message says nothing was spent |
| If the job-level guards fail | Cloudflare still enforces `max_instances: 2` and the container's own inactivity timeout | Two containers of one class flat out for a month would cost $107 (`standard-1`) to $578 (`standard-4`), or $1,155 at the 8 vCPU maximum. The daily cap and the budget alert exist to catch that within a day |

`METERING_ENABLED=false` is **not** a kill switch for Research Lab: it removes the budget gate. Use the stage switches.

## 10. What the owner must decide

The decisions are kept in one list, README section 5. This memo supplies the detail for these:

| README id | What this memo adds | Recommendation |
|---|---|---|
| D5, D9 | Approve part B of decision record 0009 (B1 Workflows, B2 containers, B3 the asset bucket). Decision record 0005 and `docs/agent-runtime/README.md` require a record before a container tier returns | Workflows for phase 2b and containers for phase 3, with section 9's guards and tests written into it |
| D6 | Does paid compute share the usage budget or get its own allowance? Stream Studio chose separate allowances in gigabytes and hours | Share the budget for T2, T3 and vendor calls; a separate allowance in gigabytes for storage, never charged |
| D7 | Self-serve top-up is dormant (decision record 0002): today a top-up is an email and an admin edit. One project is about 40% of $10 | Manual through phase 3; a monthly budget for people let into team runs, with the existing admin control; a billing decision record before phase 4. Top-ups sold inside the iOS app would fall under Apple's purchase rule (`05`) |
| D8 | Raw cost or a margin; whether admins and exempt accounts are capped; the platform's daily cap and the Cloudflare alert | Raw cost, including each job's start and idle tail; caps apply to every account; $2 a day and a $25 alert to start |
| D11 | Which database plan the account is on: it sets storage limits and $25 a month | Confirm Pro before phase 2 |
| D18 | GPU vendor accounts and their spend limits | Defer to phase 4; re-check every price first |

## 11. Cost and proof by phase

| Phase | Ships (compute and money parts) | Needs | Cost to run | Proves |
|---|---|---|---|---|
| 0 | The 3D design engine on T0 | Nothing new | $0 of compute; tokens only on a paid turn, about $0.13 a design turn (assumed) | To prove: a live model designs with engine feedback at no compute cost |
| 1 | Research mode on free and paid models | The usage budget as it is | $0 fixed; tokens inside each budget | Research is worth using before any new infrastructure |
| 2 | 2a resumable runs; 2b the Workflow driver and the stored approval; the R2 bucket; a hold per step; T1 keeps its files as assets | SQL files applied by hand; an R2 binding and route; D5, D6, D7 and D11 | $0 fixed; about $0.002 a run; up to $0.028 per detached backend hour; R2 after 10 GB | A run finishes with the tab closed and the backend sleeps while it waits |
| 3 | The `dreamstream-lab` Worker (its container classes and `LabJob`); the lab meter; Approve on jobs; every guard and test of section 9 | D6, D8 and D9; `INFRA_MAP.md`, `ENV_MATRIX.md` and `COST_RUNBOOK.md` updated in the same change | $0 fixed; $0.0025 to $0.134 a job; at most about $62 a month under the starting cap | People approve metered compute, and every job settles within its ceiling |
| 4 | GPU and hosted-model jobs through Workflow steps | D7 and D18; vendor terms read | Vendor prices (not verified), under a monthly cap | Whether GPU work earns its cost |

## 12. Evidence, and what is not verified

- **Read** (the source files of Cloudflare's documentation, 2026-12-30): prices and limits of Workers, Durable
  Objects, Workflows and Containers; the 8 vCPU / 24 GiB / 40 GB maximum; the image limits; no GPU type.
- **From the repo:** container unit prices (`costCentre.ts`), R2 prices (`shared/stream/usage.ts`, checked 2026-10-22),
  the $10 lifetime budget (`server/src/services/platformAllowance.ts`), every T1 limit, how the ledger behaves.
- **Not verified:** every price for Modal, fal.ai, RunPod, Hugging Face Jobs, Replicate, Google Cloud Run and E2B;
  Modal's $30 monthly credit; Cloudflare prices for Queues, Hyperdrive, Workers AI, Browser Run and Dynamic Workers;
  the "GPU support (coming soon)" line; start-up time of a large engine image (measure it before setting caps); every
  job length; the backend's real awake hours; the name of the Workflows call that delivers an event; how a Cloudflare
  Container is started with no outbound network.
- **Assumptions:** the token volumes behind `02`'s run costs and the design turn; the activity of a light, regular
  and heavy person; the mix of 100 people; every proposed cap, name and expiry.
