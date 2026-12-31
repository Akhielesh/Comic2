# 02. Research and agents

- **Status:** Proposed, 2026-12-30. Prices and limits are as indexed December 2026: Anthropic's list prices were
  read on the vendor's page; source terms and limits were confirmed through search results only. No code yet.
- **Reads with:** `01-experience.md` (composer and cards), `03-build-engines-and-assets.md` (the 3D engine and other
  assets), `04-compute-and-cost.md` (compute tiers and money), `05-safety-and-policy.md` (tiers and the two checks).
- **Terms.** An *agent* is one model given its own instructions and tools for one job. A *round* is one pass of
  agents that ends where the person decides. A *passage* is a few stored paragraphs of a source. A *hold* is usage
  set aside before work and trued up after. A *token* is the unit models are priced in: about 3/4 of a word on
  older models, and about 30% more tokens for the same text on the models priced here (read).
- **Marks,** as in the README. *read:* a fact-checker opened the source's own page on 2026-12-30. *search:* the
  fact-check agreed through search results that quote the page; no source-survey page and no paper could be
  opened. *not verified:* nobody confirmed it. *code:* read in this repository.

## 1. The answer first

1. **Revive the research engine that exists.** `runDeepResearch` already plans, searches, reads and writes a cited
   brief, and stops when it finds no sources. Phase 1 adds scholarly sources, full text and citation checks.
2. **Sources come in waves.** Wave 1 is the seven sources the fact-check agreed on: OpenAlex as the backbone, with
   Crossref, arXiv, Europe PMC, NASA NTRS, Zenodo and the US patent office. They are free or cost cents. Their
   terms were confirmed through search results only, so a person reads each terms page before launch (section 11).
3. **Reading is a ladder.** Structured full text, then a PDF's text layer, both free. Paid page reading comes last
   and only after Approve (section 4).
4. **Citations are checked claim by claim.** The writer may cite only passages the engine fetched. Code checks
   each claim's quote against its passage and resolves each DOI (a paper's permanent id). A number with a unit
   must come from a quote, an executed calculation or a 3D engine report (section 5).
5. **One lead writes; helpers read, propose, calculate and review.** No debating agents. One agent is the default
   and a team is the person's choice. The literature supports this narrow shape (section 6).
6. **The person steers at checkpoints** between rounds: approve the plan, pick a concept, triage the issues.
7. **Cost.** At list prices and assumed token volumes a team round costs about $0.64 in model tokens and a whole
   project about $3.97: about 6% and 40% of the default $10 budget. The owner decides who pays (section 7, D7).
8. **Runs become durable in two steps:** resumable first (every step saved), then detached (a Cloudflare Workflow
   drives the run with the tab closed). Nothing polls, and the backend sleeps while a run waits (section 8).

## 2. What exists today, and its limits

| Piece (under `server/src/ai/`) | What it does today | The limit that matters |
|---|---|---|
| Research engine, `runDeepResearch` (`research/deepResearch.ts`) | Plan, search, read, number the sources, write. Two model calls. Depths: quick (3 questions, no page reads), standard (5 questions, up to 8 pages), exhaustive (8 questions, a second search for thin ones, up to 14 pages) | General web search only. Reads the top 2 results per question and uses 900 characters of each page. Refuses PDFs (`readable.ts` takes HTML and plain text). Citations are numbered but never checked |
| Ways in | The `/research` skill (recipe route, live trace); the `deep_research` tool when the message uses a research phrase (no live trace); Recipe Studio | OpenRouter turns only. No composer control |
| `search_papers` (`tools/knowledge.ts`) | arXiv: 5 results, abstracts cut to 320 characters | The only scholarly source. The research engine never calls it |
| Swarm, `runSwarm` (`agents/orchestrator.ts`), and delegation (`agents/delegate.ts`) | A planner picks up to 4 of 9 built-in agents, all run at once, a rule-based verifier scores them, the turn's model writes. Delegation is a lighter version: up to 4 helper calls with no tools | One round. Agents never see each other's work. No critique pass. No engineering, calculation or review agent. The Web Researcher can search but cannot open a page. No visible control turns the swarm on |
| Verifier, `verifyFindings` (`agents/verify.ts`) | Scores a finding by rules: has a source, a tool worked, hedging words | Reads no source. Flags unsourced money and percent figures only: "450 g" passes |
| Spend | Every call's usage is summed into one settle per turn | Phase 2 records each agent call and gives every call the run's budget |
| Lifetime | A run lives inside one HTTP connection (`stopOnClose` in `server/src/routes/chat.ts`) | Stop, a reload or a closed tab ends it. Nothing about a run is stored on the server except one ledger line |
| Free and paid | With Free only on (the default), the engines run on free models with no paid fallback. When the included usage is used up, the turn is re-planned onto free models and the three agent tools are removed (`PAID_META_TOOLS`) | Research has no defined behaviour once usage runs out |
| Ventures loop (`server/src/ventures/`) | A retired goal loop with a budget gate and human checkpoints | No agents, and it needs Redis, which the backend must not have. Only its patterns carry over: state in Postgres, a budget gate, checkpoints, an event log |

## 3. Knowledge sources, in waves

Every row is plain HTTPS returning JSON or XML, and needs no new infrastructure. Parts and datasheet sources
(Mouser, DigiKey, jlcsearch) are in `03-build-engines-and-assets.md`, section 5.

| Wave 1, built in phase 1 | Used for | Licence verdict for a paid consumer app | Limits | Cost | Mark |
|---|---|---|---|---|---|
| OpenAlex API | Finding papers in every field, citation links, where a free copy is | CC0: may store, show and redistribute | 30 requests a second with a free key (keys required since 13 Feb 2026). Meaning-based search: 1 a second | $1 a day free with a key. One record: free. List or filter: $0.10 per 1,000. Search: $1 per 1,000. Content download: $10 per 1,000 | search (rate limits corrected) |
| Crossref REST API | Proving a DOI exists and that title, author and year match | Metadata are facts, free to reuse. Abstracts may be under copyright | One record: 5 a second, 10 with a `mailto`. Lists: 1 a second, 3 with a `mailto` | Free | search (dates corrected) |
| arXiv API and arXiv HTML | Physics, computing, electronics, robotics, control. Full text as HTML | Metadata CC0. Each paper has its own licence: read on demand, never re-host | One request every 3 seconds, one connection, for our whole service. HTML exists for about 97% of submissions, error-free for about 75% | Free | search |
| Europe PMC REST API | Biomedicine and biomechanics. Open full text as XML | Staff say it may be used in a commercial web service (a forum reply, not formal terms). Full text per article | 10 a second, 500 a minute, per IP address | Free | search |
| NASA NTRS | Aerospace reports: airfoils, propulsion, structures | Each record carries a copyright field. Credit NASA and link to the record | No sign-in. A third party reports 500 requests per 15 minutes | Free | search; the rate limit is a third party's report |
| Zenodo | Datasets and hardware documentation | Metadata CC0. Files per record | 30 searches a minute. Generic client names may be throttled | Free | search |
| USPTO Open Data Portal | US patents | US government data | A key needs a personal USPTO.gov account verified through ID.me. Rate limits not verified | Free | search (account rule) |
| The web (the existing 8-provider search chain, `read_url`) | Everything else | Per page: cite and link | The call budgets in `providerUsage.ts` | Free to the person | code |
| The person's own files | "My files" | Theirs | 10 files and about 6 MB a turn today | Free | code |

| Wanted for wave 1, each after its terms are read | Used for | What is said of its terms | Limits | Cost | Mark |
|---|---|---|---|---|---|
| EPO Open Patent Services | Patents worldwide | Terms are said to allow use inside products | 4 GB a week free; EUR 2,800 a year above that | Free at our volume | not verified |
| OSTI.gov | Energy, batteries, motors, materials | Link out and read on demand | Not published | Free | not verified |
| Standards | Free ones (NIST, NASA-STD, public MIL documents): requirements and test methods. Paid ones (ISO, IEC, ASTM, SAE): designation, title and a purchase link only | Never ingest paid text. ISO's terms are said to forbid AI processing | None found | Free | not verified |
| Materials Project, PubChem | Material and chemical properties | Said to be CC BY 4.0 and unrestricted | Not verified | Free | not verified |
| GitHub search, OSHWA certified list | Earlier open designs | Per project. Store the licence id with anything imported | Not verified | Free | not verified |

| Rule | Detail |
|---|---|
| Wave 2, each after one named step | Semantic Scholar: a written yes on commercial use (its licence wording could not be verified). CORE: a commercial API licence (no public price). PubMed Central's open subset on AWS |
| Avoid | IEEE Xplore's API (non-commercial terms), Papers with Code (retired July 2025) and Unpaywall (terms forbid republishing its data): all three search. PyMuPDF (AGPL; the sandbox already refuses it). Scraping Google Scholar, Google Patents or CAD sites |
| What text may be kept | Store and show at length only CC0, CC BY-family and public-domain text, and the person's own files. For a free-to-read copy with no reuse licence, keep the short quotes used and our own notes, link out, and drop the fetched text when the run ends. A standard we cannot read is named, never summarised |
| Cost | A research turn with 6 searches, 2 meaning-based searches, 10 list calls and 30 single lookups costs 6 x $0.001 + 2 x $0.001 + 10 x $0.0001 = $0.009 at OpenAlex (prices search, the mix assumed). The free $1 a day covers about 110 such turns; 300 turns a day cost (300 x $0.009) - $1 = $1.70 a day. Recommended cap: $1 a day above the free dollar, then paper search falls back to arXiv and Crossref (D12). The rest of wave 1 is free |
| Adding a source | Follow the checklist in `docs/DATA_CONNECTORS.md` (licence first, the metered HTTPS helpers, a call budget, a catalogue row), plus a kill switch and a "terms last checked" date per adapter. arXiv's 3-second rule covers the whole service: one in-process queue, a one-day cache, and discovery through OpenAlex |

## 4. Reading papers and PDFs

Nothing in the chat path reads a PDF today. The plan, cheapest first:

| Step | When | With what | Cost | Phase |
|---|---|---|---|---|
| 1. Structured full text | The paper has an arXiv id or a PubMed Central id | arXiv HTML or Europe PMC XML through the existing reader, with larger caps | Free | 1 |
| 2. Text layer of the person's own PDF | "My files" | pdf.js (`pdfjs-dist` 6.4.299, Apache-2.0, already a dependency, used today by Comic Studio's script import), in the browser as a lazy chunk | Free, on this device | 1 |
| 3. Text layer of a fetched PDF | A datasheet or report with no structured version | An edge route, never the backend process. Two candidates: Cloudflare Workers AI `toMarkdown`, or pdf.js inside a Worker | `toMarkdown` is said to be free for PDFs: not verified. If the chosen route costs money per call, it is platform overhead under a daily cap with its own budget line, like OpenAlex, or a paid reading step behind Approve: decide with the 50-PDF test | 1, after a 50-PDF test |
| 4. Scans, tables, equations, figures | The text layer is too thin, or the person asks about a figure | A paid "deep parse": page images to a vision model, or dedicated OCR (reported at $2 to $4 per 1,000 pages: not verified) | In dollars through the hold, after Approve | 3 |
| 5. Reference lists | Always | Taken from OpenAlex or Crossref by DOI. A model never transcribes one | Free | 1 |

- Step 3 is chosen by test. A Worker has 128 MB of memory (read), and neither candidate has been measured on
  two-column papers with equations. Proposed caps: 10 MB and 80 pages a file.
- Not available: `pypdf` is absent from the pinned Pyodide package set (checked in its lock file). GROBID needs
  about 4 GB of memory (not verified) and waits for the metered compute tier.
- Code: `readable.ts` and `read_url` (`tools/readArticle.ts`) gain a content-type branch and per-source caps, so a
  datasheet link in any chat stops coming back empty. An attached PDF's page texts travel with the turn and the
  engine picks passages from them; today an attachment's text is cut at 8,000 characters.

## 5. Retrieval and claim-by-claim checks

**Retrieval.** The planner writes 4 to 8 queries, which go to the sources the Sources chip allows. Results merge
on DOI, arXiv id or OpenAlex id, and ranking prefers open full text, citations and recency. The top papers are
read through the ladder and cut into passages of 300 to 500 tokens that keep their section and page. Phase 1
keeps passages in memory for the run (a phase 1 run lives in one open chat) and ranks them in process by
exact-term match, which suits part numbers, alloy names and units. The Postgres full-text index arrives with
`research_passages` in phase 2a. Vectors wait for a priced decision (D11): the app's memory embeds with a hosted
model (`gemini-embedding-001`, 768 wide, `server/sql/user_memory_rag.sql`), so passage text and a person's own
files would go to that provider, and its price was not researched.

**Checks.** Each one changes what the person sees. Four of the six use no model.

| # | Check | How | Model call | When it fails |
|---|---|---|---|---|
| 1 | Closed list of sources | The writer gets passages with ids and may cite only those. Code builds the reference list from stored records | No | An id that is not on the list is removed |
| 2 | Quote behind each claim | A checker pass returns claim, passage id and a quote for every cited sentence. Code checks the quote is in the stored passage, ignoring spacing | One cheap call for the pass; the match is code | The sentence is marked "not verified" or cut |
| 3 | Identifier resolves | DOI through doi.org and Crossref, with title, first author and year compared. arXiv id through arXiv. A link is fetched once | No | The reference is not shown as a citation |
| 4 | Quote supports the claim | A cheap model answers yes, partly or no for each pair | Yes | "Partly" is shown as such. "No" is cut |
| 5 | Numbers with units | The number must be in the quote, or come from a `run_python` run or a 3D engine report | No | Marked "assumed" |
| 6 | Ledger | Every claim is labelled read, computed or assumed, and the report prints the three counts | No | n/a |

Check 2 follows the separate citation pass in Anthropic's 2025 post (read by the researcher; the fact-check did
not cover that passage). Check 4 is a filter, not a guarantee. Check 5 extends `verify.ts`, whose rule today sees
money and percent only. With no sources the engine still writes no brief. No citation-accuracy audit is quoted.

## 6. Agents: the evidence, the roster, the rounds

### 6.1 What the literature supports

Only works the fact-check confirmed are cited, by venue or identifier: this plan names no person. Anthropic's post
was read; every paper was confirmed through search results only (section 10). The last column is our reasoning,
not a finding. Other leads in the findings were not fact-checked, so choices that lean on them are inference.

| Choice | Evidence (Anthropic: read; papers: search) | Our inference |
|---|---|---|
| Several agents only for parallel reading, independent concepts and review. One writer, one coordinator | Anthropic, "How we built our multi-agent research system" (2025): a lead with subagents beat a single agent by 90.2% on its internal research test, at about 15 times the tokens of a chat. "Capable language models can outgrow the benefits of collaboration", Nature Machine Intelligence 8, 1157-1172 (2026): across 260 configurations, from +80.8% on a task that splits into parallel parts to -70.0% on step-by-step planning; independent agents amplified errors 17.2 times, centrally coordinated ones 4.4 times | That design splits into a parallel part (search, concepts) and a step-by-step part (detailed design) is our mapping |
| One agent by default; a team by choice | arXiv 2604.02460 (2026): a single agent matches or beats multi-agent systems at equal thinking-token budgets on multi-hop questions. arXiv 2606.13003 (2026): automatically designed multi-agent systems trail one model that answers several times and votes, at up to 10 times the cost. arXiv 2606.05670 (2026): at most one of six multi-agent workflows beats the single agent | "If a team does not beat one agent on our own briefs, ship one agent" |
| No free-form debate | ICML 2024 (PMLR 235:11733-11763): debate beats one-model baselines on six tasks. ICML 2024 (PMLR 235:45883-45905) and arXiv 2502.08788 (2025): it does not reliably beat simpler methods. NeurIPS 2025 (arXiv 2508.17536): majority voting does as well as debate | Disagreement is settled by a calculation, an engine report or the person |
| Generate, review, rank, refine, with a person in the loop; ranking by tournament only at deep depth | Nature 655, 487-496 (2026), the Co-Scientist: that loop with a scientist steering; two new laboratory validations | Ranking on computed margins before judged quality is ours. No confirmed study measures steering of design agents |
| Fix loops only with a real failure signal | arXiv 2303.11366 (2023), Reflexion: 91% against 80% on a coding test when the agent learns from failed tests | The cap of three loops per asset |
| A role is its tools, inputs and exit rule; checking is a required round | NeurIPS 2025 Datasets and Benchmarks, a study of why multi-agent systems fail: 14 failure modes in three groups (specification, agents out of step, checking), from 1,642 traces of 7 frameworks | The brief template in 6.2 |
| The strongest model writes; models are not mixed for the final text | ICLR 2025 (Mixture-of-Agents), against arXiv 2502.00674 (2025): repeating the best model beat mixing models by 6.6% | Different models only for concept generation |
| Do not embed an autonomous "AI scientist" | Nature 651, 914-919 (2026), and AI Scientist-v2 (arXiv 2504.08066): its licence requires disclosure, and it runs model-written code (licence and README read) | n/a |

### 6.2 Roster for an engineering-design run

| Role | Count (standard, deep) | Reads | Writes | Tools | Model |
|---|---|---|---|---|---|
| Lead | 1 | The project record and the person's turns | The brief, the plan, the design, the report. The only writer | `build_3d_design`, project tools | The turn's model |
| Scout | 3 | Sources | A digest of 1,000 to 2,000 tokens, plus source and passage records | `search_papers`, `read_paper`, `search_patents`, `web_search`, `read_url` | Cheapest capable, free first |
| Concept designer | 3, 8 | The requirements and a different slice of evidence each | One concept sheet | None | Mid; different models where affordable |
| Analyst | 1 | One concept, or the design | A calculation (the `calculation` asset): mass, power, thrust, cost, unit checks | `run_python`; the 3D engine's reports | Mid |
| Reviewer | 2 | The design, the requirements and the evidence. Never the author's reasoning | A list of issues: physics, safety, making it, cost, missed requirements | None | Mid or strong |
| Verifier | 1, plus code | The draft and the source records | The claim table of section 5 | The six checks | Cheapest capable |

Every brief to a helper states the goal, the output format, the tools, the limits and when to stop. Helpers return
results to the lead and never talk to each other. The safety check of `05-safety-and-policy.md` runs before stage
1, and its result limits what every role may produce. The analyst's `run_python` steps keep to the short import
list of `03`, section 6; if the shared queue does not answer in time, the figure is labelled "not calculated".

### 6.3 Stages, rounds and checkpoints

A round is the run of stages between two checkpoints. Stages 1 to 3 are the first round.

| Stage | What happens | Who | Checkpoint for the person |
|---|---|---|---|
| 0 Brief | Up to three questions; a requirements table with targets and units; a research plan with its estimate | Lead | Approve or edit the plan |
| 1 Scout | Parallel search and reading; an evidence board with quoted passages | Scouts | None |
| 2 Diverge | Independent concepts, near-duplicates merged, each with a quick feasibility calculation | Designers, Analyst | None |
| 3 Rank | Reviewers list defects per concept. At deep depth, pairwise comparisons ordered by computed margins first | Reviewers, Lead | Pick, merge or redirect |
| 4 Develop | The lead details the design and builds it in the 3D engine; the analyst calculates; at most three fix loops per asset | Lead, Analyst | Optional edits to parameters |
| 5 Verify | Review with a clean context; the six checks; pass or fail per requirement | Reviewers, Verifier | Triage the issues |
| 6 Report | A report with the read, computed, assumed ledger, the risks and a physical test plan | Lead | Export or continue |

**How the person steers.** A checkpoint is a card with at most three choices and a free-text box. The choice is
saved as a decision and goes into every later brief. The person can keep chatting at any time: a message is
answered from the project record (one call), makes a targeted change (the lead, plus the analyst), or starts a new
round (asked for first). "Keep going to the report" skips the later checkpoints inside the approved ceiling. Stop
ends the spend, and what finished is kept.

## 7. Token cost, sizing and caps

Prices are Anthropic list prices per million tokens (read on the vendor's page, 2026-12-30): Haiku 5.5 $0.10 in
and $0.50 out for prompts up to 100,000 tokens; Sonnet 5.6 $2 and $10. The same page says current models count
about 30% more tokens for the same text than older ones (read). Token volumes are assumptions, sized from earlier
systems and not adjusted for that; it sits inside the researcher's warning that real runs may be 2 to 3 times
larger. The app calls models through OpenRouter, whose prices for the same models could not be confirmed.

| Run | Agent runs | Assumed tokens | Model cost | Share of the default $10 |
|---|---|---|---|---|
| One agent, the engine at standard depth (plan, write, check) | 3 | about 100,000 | about $0.11 | about 1% |
| One agent working with tools for about ten turns | 1 | 158,000 | $0.38 | 3.8% |
| A 3D design turn on a paid model (not measured) | 1 | about 49,000 | about $0.13 | 1.3% |
| Team, standard depth | 11 | 450,000 | $0.64 | 6.4% |
| Team, deep (adds 5 concepts, 12 comparisons, 3 refined concepts) | 31 | 660,600 | $1.33 | 13.3% |
| A follow-up answered from the project record | 1 | 26,500 | $0.065 | 0.65% |
| A whole project: brief, one deep round, three standard rounds, ten follow-ups | n/a | n/a | $3.97 | about 40% |

| How a figure was made | Working |
|---|---|
| Team rounds and the engine row | Team, standard: 171,000 in and 27,000 out on Sonnet 5.6 is $0.342 + $0.270; 240,000 in and 12,000 out on Haiku 5.5 is $0.024 + $0.006; total $0.642. Deep adds $0.690. The engine row is our estimate: 30,000 in and 4,500 out on the writer is $0.105, and the planner and checker on the small model add under one cent |
| Search | The app's own search chain is not billed per search. With a vendor's metered search tool at $10 per 1,000 searches, the tool, team, deep and project rows become $0.46, $0.82, $1.51 and $4.69 (the researcher's figures) |
| Team against one agent | A team uses 2.85 times the tokens of one agent for 1.7 times the dollars, because the small model does the reading. On free models the model cost is $0 |
| A 3D design turn | The tool adds up to about 7,000 tokens to every model call (guide 8,970 characters, parameters 5,073, the current design up to 14,000; code). Assumed: 3 model calls of 15,000 input tokens and 4,000 output tokens in all on Sonnet 5.6, so 45,000 x $2/M + 4,000 x $10/M = $0.13. Every message in a chat that holds a design is a design turn and skips the fast lane (`design3dTurn`). Measure it in phase 0 |

**Caps** (proposed; enforced in the orchestrator):

| Cap | One agent | Team, standard | Team, deep | Today |
|---|---|---|---|---|
| Agent runs a round | 3 | 11 | 31 | 4 agents, plus planner and writer |
| Agents running at once | 1 | 4 | 4 | All start together |
| Output tokens per helper | n/a | 3,000 (analyst 5,000) | 3,000 (analyst 5,000) | 1,400 |
| Full texts read | 8 | 8 | 14 | 8 or 14 pages, 900 characters each |
| Wall clock per round | 3 min | 10 min | 15 min | See phase 2a |
| Spend ceiling | The hold | Approved estimate x 1.15 + $0.01 (Comic Studio's plan-of-work rule) | The same | See phase 2a |

**Sizing the hold.** For each planned call: expected input tokens times the input price, plus the output cap times
the output price, at the dearest model that role may use. A paid vendor step is added in dollars. Each step
request makes one reserve and one settle. A hold not settled within 20 minutes stops counting
(`server/src/jobs/strandedHolds.ts`), so a round settles well inside that. Every agent call carries the run's
budget (`TurnBudget` in `server/src/ai/chat.ts`), checked before another agent starts. Each step records its model
and usage, so the owner sees cost per role. People on the included usage see a share of usage, never dollars.

**A free turn** (the default) gets one agent on verified-free models at quick depth, and at standard depth too if
the owner agrees (D3), the wave 1 sources, reading steps 1 to 3 and all six checks. Until D3 is agreed the Depth
chip defaults to Quick while Free only is on. **Paid work,** allowed by the person and behind Approve, adds deep
depth, stronger models, team rounds and the deep parse (the full table is in `04-compute-and-cost.md`, section 8).
A small team on free models, today's 4 helper calls, would cost no model money, but nobody has tested one under
free-model rate limits: decide after a phase 1 measurement. **When usage runs out,** research stays on, on free
models; today the three agent tools are removed.

## 8. Durable runs and the project record

**The project record** is new server-side state in the hand-applied file `server/sql/research_lab.sql` (phase 2a),
one of three such files in the plan: `research_lab_safety.sql` (phase 1, `05`), this one, and the jobs table
(phase 3, `04`). Each row is private to its owner and read through the API only. A Lab project is a Chat project
(the folder in the sidebar) with a server row of the same id (`01`, section 8).

| Table | Holds |
|---|---|
| `research_projects` | Title, the brief (requirements with targets and units), the chip settings, status, the last safety result (`05-safety-and-policy.md`) |
| `research_runs` | Depth, team, caps, approved estimate, round, status: `queued`, `running`, `waiting`, `succeeded`, `failed`, `stopped` (the job states of `packages/platform-core`, plus `waiting` and `stopped`) |
| `research_steps` | One row per agent call or check: role, round, status, model, usage, output, an idempotency key. The log a run resumes from |
| `research_sources` | Kind, DOI, arXiv id or link, title, year, licence, how it was read, resolved or not, when |
| `research_passages` | Text with section and page, and a full-text index. A vector column waits for a priced decision (D11) |
| `research_claims` | Claim, passage, quote, basis (read, computed, assumed), verdict |
| `research_decisions` | What the person chose at each checkpoint |

Assets and their versions are in `03-build-engines-and-assets.md`. On a research turn the server adds a bounded
project block to the prompt (brief, decisions, open issues, asset list, best passages), as `buildUserMemoryBlock`
does for memory. Proposed caps: 40 sources and 2 MB of passage text a project (D11).

**Step 2a, resumable (no new infrastructure).** New routes in `server/src/routes/research.ts` create a run, advance
it over one event stream, and read it. `advance` runs stages until the next checkpoint and saves each step as it
ends. A dropped connection stops the step in progress, as today; on return the client reads the run once and calls
`advance` again, from the last saved step. Each `advance` makes its own reserve and settle, as the ledger expects.

**Step 2b, detached.** A Cloudflare Workflow (a durable list of steps that survives restarts) in the
`dreamstream-api` Worker calls `advance` step by step, so the run goes on with the tab closed.

| Point | Detail |
|---|---|
| Waiting | A checkpoint is a Workflow wait for an event, which may last up to 5 years (read, corrected). Workflows are billed by steps, CPU time and stored state, not by time spent waiting; each wait counts as a step (read) |
| Hearing about it | Without any timer: one event stream that the server closes at the checkpoint (the attach pattern of `server/src/comic/liveAttach.ts`), one read on return (`services/resume.ts`), and the chat alert |
| Sleep and deploys | A running step must count in `generationBusy` (`server/src/index.ts`), so the idle window and the deploy gate wait for it. Today only Comic work counts |
| Cost and ownership | Workflows is new to this account. A 10-minute run of 220 steps costs about $0.002 at list (prices read, the researcher's arithmetic). `04-compute-and-cost.md`, section 4, owns the Cloudflare pieces, the infrastructure docs that change with them, and the stored approval that lets a detached step spend |

## 9. Phases and changes by file

| Phase | Ships | Needs | Costs to run | Proves |
|---|---|---|---|---|
| 1 Research mode | The Research chips honoured by the server (Depth, Sources, Build); the wave 1 sources; reading steps 1 to 3; the six checks; the `research_plan`, `research_run`, `evidence` and `rules` cards; the check before a run (`05-safety-and-policy.md`) | Keys (D12); the 50-PDF test; the safety-log SQL file | The turn's model tokens; about $0.009 a turn at OpenAlex, free up to about 110 turns a day | On 20 to 30 fixed briefs, at least 90% of cited sentences pass checks 2 to 4 and under 10% are marked "not verified" (proposed) |
| 2a Rounds and projects | The roster, rounds and checkpoints; the project record; resumable runs | `research_lab.sql` applied by hand; D7 and D11 | About $0.64 a standard round on paid models (section 7) | A team beats one agent on at least 3 of 5 briefs at equal spend (proposed), or one agent stays the default |
| 2b Detached runs | The Workflow driver | The owner's yes to a new Cloudflare product (D5); the stored approval (`04-compute-and-cost.md`) | About $0.002 a run at list | A run finishes with the tab closed, and the backend sleeps while it waits |

| Phase | File | Change |
|---|---|---|
| 1 | `apiTypes.ts`, `server/src/routes/chat.ts` (`prepareChat`, `freeModelsOnlyPlan`), route tests beside `chat.design3d.test.ts` | The server reads the optional `ChatRequest.research` field of `01-experience.md` (depth, sources, build; team and a project id from phase 2). With Depth set, a research ask runs the engine directly on the recipe path, which streams a trace. The Sources field sets the whole turn's source set, web search and grounding included. A Lab turn forces at most 6 tools onto the 14-tool menu (`MAX_MODEL_TOOLS`). A stage switch `CHAT_RESEARCH_LAB` (off, admins, all), like `CHAT_3D_DESIGN`. Research stays on in a free re-plan. OpenRouter turns only, so Depth and Team are left out on other sources |
| 1 | `server/src/ai/research/deepResearch.ts`, `readable.ts`, `server/src/ai/recipes/runRecipe.ts` | The gather step calls source adapters by chip. Evidence becomes passages kept in memory for the run (stored rows from phase 2a). The writer cites passage ids. A check step. "Deep" maps to `exhaustive`. The `/research` skill keeps working on the same engine |
| 1 | `server/src/ai/research/sources/` (new), `claims.ts` (new) | One adapter per wave 1 source; the six checks |
| 1 | `server/src/ai/tools/knowledge.ts`, `readArticle.ts`, `registry.ts`, `toolDeadline.ts`, `toolCatalog.ts` (app root), `server/src/lib/providerUsage.ts`, `.env.example`, `docs/DATA_CONNECTORS.md` | `search_papers` on the adapters; new `read_paper` and `search_patents`; the PDF branch in `read_url`; host patterns, call budgets, keys, the topic table |
| 1 | `server/src/ai/chat.ts`, `server/src/ai/agents/verify.ts` | A `researchGuidanceBlock` beside the study and trip blocks; numbers with units |
| 1 | `components/chat/artifacts/`, `ChatArtifacts.tsx`, `ComponentGallery.tsx`, `widgetStudioMeta.ts`, `turnStage.ts` | The `research_plan`, `research_run`, `evidence` and `rules` cards of `01-experience.md`, each with a Gallery demo and a compact layout (the `checkpoint` card follows in 2a); live words for the new tools. `ResearchReport.tsx` is legacy-styled and is not the model |
| 2a | `server/src/ai/agents/orchestrator.ts`, `registry.ts` | Rounds, roles, briefs, a shared record, a budget, 4 at a time. The research roster. Several instances of one role. The five places that spell 4. `toolCtxFrom` carries the chat's `design3d` and attachments, so a helper works on the design in the chat |
| 2a | `server/src/routes/research.ts` (new), `server/sql/research_lab.sql` (new) | The run routes; the tables |
| 2a | `apiTypes.ts` (`SwarmAgentRun`), `shared/chatStream.ts` | Optional round, role, model and times on a trace step; new events only behind `X-Chat-Stream: 2`; an entry in `docs/ios/COORDINATION.md` |
| 2b | `api-proxy/` (Workflow, `wrangler.jsonc`), `server/src/index.ts`, `docs/infrastructure/*` | The driver; `generationBusy`; the infrastructure docs |

Record per run from day one: references resolved, quotes matched, numbers traced, cost per role, time per round.

## 10. Evidence notes

- **Papers.** Section 6 cites only works the fact-check confirmed. It could not open arXiv or Nature and worked
  from search results that quote those pages, so re-read an abstract before quoting its figure elsewhere.
- **Sources.** No primary page could be opened for the source survey: "search" means independent searches agreed,
  and one verdict (Europe PMC) rests on a staff forum reply. A person reads the pages in section 11 before launch.
- **Not verified, and marked so in place:** EPO, OSTI, standards bodies, Materials Project, PubChem, GitHub and
  OSHWA terms; `toMarkdown` and OCR prices; GROBID's memory need; OpenRouter prices; the Semantic Scholar licence
  wording; NASA NTRS's rate limit. **Assumed by us:** every token volume in section 7, the caps and the limits.

## 11. Owner decisions this document feeds, and what stays undecided

The decisions are kept in one list, README section 5. This document supplies the detail for these:

| README id | What this document adds |
|---|---|
| D4 | Research and the swarm exist only on OpenRouter turns today: leave Depth and Team out on other sources (the plan above), or fund tool support for direct providers |
| D5 | Detached runs: approve Cloudflare Workflows as a new product (cents a month), or stop at resumable runs |
| D7 | How team rounds are paid for. A standard round is about 6% of the default $10 and a project about 40%: inside the lifetime budget, a monthly allowance, or only on a person's own key (`04-compute-and-cost.md`) |
| D11 | The database plan, then the per-project caps and how long fetched text is kept. Vectors and embedding a person's own files need a priced decision and the confirmation the connector rule already asks for |
| D12 | A free OpenAlex key and a contact address for Crossref; a USPTO key, which needs one person's ID.me-verified account; a written request to Semantic Scholar for commercial use. The OpenAlex cap. The PDF route after the 50-PDF test: Workers AI `toMarkdown` (a new binding) or pdf.js in a Worker |

**Terms a person must read before launch:** OpenAlex pricing and terms; arXiv API terms; Crossref's metadata
licence page; Europe PMC terms; NASA NTRS and OSTI API documentation; Zenodo's API terms; the USPTO Open Data
Portal terms; EPO OPS terms and fair-use charter; Semantic Scholar's API licence.

Undecided until measured: whether a team beats one agent on our own briefs; how free models hold up under a team's
call rate; which candidate reads two-column PDFs well enough; real token volumes per round and per design turn.
