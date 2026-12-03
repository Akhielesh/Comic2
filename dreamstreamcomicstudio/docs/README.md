# DreamStream Comic Studio — Documentation

This folder is the source of truth for how the system is built, why decisions
were made, and how problems were solved. It exists so a human **or a future AI
agent** can get oriented quickly and avoid re-deriving context.

## How docs are organized

| Path | What lives here | When to add/update |
|------|-----------------|--------------------|
| `VISION.md` | Long-term product vision, Connector Standard (3 lanes), Google-services phased plan + costs, prioritized roadmap. | When long-term product direction or priorities change. |
| `launch/JUNE_25_STREAM_STUDIO_MVP.md` | **Active June 25 launch source of truth:** Stream Studio wedge, ICP, cuts, blockers, smoke checklist, approval guardrails. | Every launch-scope/product-positioning change until the beta is proven. |
| `launch/STREAM_STUDIO_SYSTEM_MAP.md` | Stream Studio system/infra/data-flow map: app routes, worker API, Durable Object/R2, Supabase sync, route blockers, smoke path. | When changing Stream Studio routes, worker config, account sync, or launch smoke checks. |
| `launch/STREAM_STUDIO_READINESS_REPORT.md` | Current granular launch-readiness report: status, blockers, risks, approvals, and prioritized remediation roadmap. | When briefing the council/user or changing launch go/no-go status. |
| `plan/comic-studio-plan.md` | **Comic Studio's living plan:** how releases ship, what shipped, what is in the current release, what is building now and what comes next, and the rules every release keeps. | With every Comic Studio release to production. |
| `ARCHITECTURE.md` | System overview: frontend, backend, data, AI gateway, billing, deploy. | When a major module or data flow changes. |
| `decisions/` | **ADRs** (Architecture Decision Records) — one file per significant decision, numbered. | Whenever you make a non-obvious, hard-to-reverse, or cross-cutting choice. |
| `SOLUTION_LOG.md` | Chronological **problem → root cause → fix** log, with files + commit. | Every time you fix a real bug or land a feature worth explaining later. |
| `features/` | One doc per feature: what it does, key files, flows, gotchas. | When you ship or materially change a feature. |
| `ventures/` | Autopilot (Ventures) specs, moved from `docs/studio/autopilot/`. **Target design**; the build stage was retired with Code Studio (ADR 0005) — its `README.md` says what works today. | When Ventures behaviour changes. |
| `chat/` | Chat agent-tool integrations kept from Code Studio: Nango connectors, HTML→MP4 video, Open Design credits (Apache-2.0 attribution). [`chat/streaming-and-billing.md`](chat/streaming-and-billing.md): how a reply streams, Stop ending the server's work, what a stopped turn is billed, the client's no-silent-re-run rule ("Connection lost · Retry") and follow-up chips bought once per answer. | When those tools or their sidecars change; when chat streaming, stopping or its billing changes. |
| `email/` | Transactional + newsletter email (Cloudflare Email Sending): cost/limits, setup, security, design previews. | When email templates, routes, or the worker change. |
| `platform/` | **The shared docs/design/agent platform** (`packages/platform-core`, `packages/platform-render`): what it is and what wave 1 ships, the flags, the [wire contract](platform/contract.md), [onboarding](platform/onboarding.md) and the [security model](platform/security.md). Decisions in ADR 0008. | When the platform contract, its flags, its release or its security controls change. |
| `production/` | Runbooks, go-live checklist, alerting, scaling (pre-existing); `production/originals-artwork-check.md`, a read-only check that every Studio Original's public artwork is in place. | Ops changes. |
| `OVERHAUL_PLAN.md` | The original product/tech overhaul strategy (historical context). | Read-only history. |
| `ai_flow_documentation.md` | Deep dive on the AI generation pipeline. | When the pipeline changes. |
| `RAILWAY_DEPLOY.md` / `OPENROUTER_TESTING.md` | Backend deploy + OpenRouter testing guides. | When deploy/testing steps change. |

### Feature docs (`features/`)

| Doc | What it covers |
|-----|----------------|
| `features/public-library.md` | What the public Library and public profiles list: current Comic Studio publications only (the rule, where it runs, older comics hidden, old direct links moving to `/c/<slug>`, the small-Library layout, signed-out reading); no owner ids on cards; one like record per comic; one error when nothing loads; the Studio Originals' cards, synced places and downloads (two ask-first migrations); the 320 px search and the side safe areas; a classic comic is never made public (Project info, saves, shares, the database gate) and what a public row carries. |
| `features/component-library.md` | The chat widget system end to end: artifact pipeline, calm-studio design language, Primitive Kit API, dual density, resize, theming, full artifact-type table, add-a-widget checklist. |
| `features/live-widgets.md` | Live data in widgets: origin stamping, `REFRESHABLE_TOOLS`, the `/api/chat/tool-refresh` contract, `useLiveData()`, and the NewsDigest topic-chip refresh pattern. |
| `features/chat-composer.md` | Chat's composer on every screen: the full-width box on phones (a container query on the composer), 44 px touch targets, why there is no Web switch, the shared Enter rule (`components/ds/enterKey.ts`: IME never sends, touch Enter is a newline), the 1440 px reading column, where-you-left-off scroll, a new chat's welcome on short screens, Chat home's gutter snap and the code playground's controls. |
| `features/chat-models-voice.md` | Chat's models and handoffs: which model answers (pinned, a Settings lock shown as "Locked · <name>" with a no-key state, Auto, which takes pictures), the hidden selector opening Settings, the Library and QuickFinder handoffs (a queue, a new chat, after the draft, "Ask the Director" in the studio), QuickFinder's right-click opt-outs, "Talk by voice" (read once, "Tap to talk", spoken replies) and Listen (finished replies only, plain spoken text in pieces, the reply's language, a local voice). |
| `features/voice-dictation.md` | On-device voice dictation: recorder → 16 kHz PCM → transformers.js Whisper (WebGPU/WASM), engines + fallback, 4 s live partials, model self-hosting, UI states, failure modes. |
| `features/guided-learning.md` | Guided learning: the `create_learning_path` tool, `LearningPathArtifact`, the progress-tracked course card, `/learn` skill + recipe, composition with quiz/flashcards/exercises, study-mode auto-detection. |
| `features/travel-planner.md` | Travel planner: the `plan_trip` tool (coercion, Nominatim + Open-Meteo enrichment), `ItineraryArtifact`, the day-tabbed itinerary card, `/trip` skill + recipe, related tools and travel MCPs. |
| `features/mcp-directory.md` | MCP support: per-user registry + SSRF guards, `/api/mcp` routes, tool proxying into the agentic loop, the 13-entry curated catalog, marketplace UI, and the outbound `/api/connect/mcp` endpoint. |
| `features/comic-studio.md` | The finalized comic creation flow: Story/Cast/Pages stages, Phase 0 auto style anchor + reference sheets, soft gates, models, sharing. (ADR 0004 removed ComicForge + Test Lab.) |
| `features/handmade-books.md` | Handmade Books: a child's photographed book becomes a comic — the ways in, the Book bench (Photos), the shared cleanup (detect, warp, deskew, rules, light, show-through, residue, 3:4 pad), the phone worker and the server flatten, the cover adopted as is and never redrawn, Read (one small paid step that states its price: every page and the cover read, the order from the writing, missing pages flagged, never paid twice) and Check (every word against its handwriting, speakers, spelling and every-word switches, the free Confirm after the text check), Cast & look (the child's figures adopted as their sheets, never drawn; the drawing-only style board and the measured look; notebook lettering) and the Storyboard (every word kept in order, each scene on a new page, a simple fallback, the badge, free line edits), Draw (page 1 first on the approval card, the Style check beside the cover with free look chips, the rest after a second Approve, the child's notebook paper laid under every page and its paper-free sibling, the style meter and the page check against the artist's own drawing, a drifted page's priced redraw, the Comes Alive reveal and the owner's "Their page"), privacy and sharing (the artist's name hidden on every shared copy by one masked cover, the family link, Names in this story, Remove the photos of the book), the dev-only eval, the ops and actions, storage and the privacy of the originals. |
| `features/comic-reader.md` | Every reader's page turns (flip by default, paper, slide, fade; who chooses; past comics; reduced motion) and Comic Studio's immersive reader contract (RD-A): the reader token set, never-blank turns, stand-ins, the device-sized page cache, preloads, the reserved `--ds-reader-*` names and the S2a decisions; true page totals, every reader language with lang/dir for screen readers, legacy links moving to `/c/<slug>` and the owner preview's renewal; the cover-intro request and the owner-only "Their page" of a handmade book; a handmade book's masked cover in the public reader. |
| `features/comic-library.md` | The comic library's admin spend (ST-A): the model-test key, the monthly cap and key check, the call ledger, public provenance and LQIPs, with the S2a lead decisions. |
| `features/live-agent.md` | Comic Studio's live agent: the "Up next" message queue (A1), steering a running turn (A2), conflict cards and contradiction questions (A3; the creator's edit wins), their flags, limits, tests, and the S1 wave summary with its lead decisions. |
| `features/composer-drafts.md` | Never lose a draft (G20): the one drafts store every message box renders (Comic Studio's box and Ask sheet, options cards' own answers, Chat, the assistant), per account and conversation in memory and this tab's sessionStorage (text and file refs, never bytes; debounced, saved on pagehide; seven days; dropped on an account change), prefills that go after the words, Edit restoring a failed message's photos, Chat keyed per chat, and the turn-id reconcile that never sends a file twice. |
| `features/dialogue.md` | Comic Studio's dialogue understanding: the tool-hint fix, the dialogue vocabulary, the reserved `dialogue_edit` seat, named styles, and the B-RESOLVE engine (grammar, speakers, resolver, placement, compiler, fast-path condition, phrase corpus), dormant until B-TOOL. |
| `features/pro-edit.md` | Comic Studio's Pro Edit: the Easy \| Pro editor contract (effects, stickers, motion, opaque layers), its flags, ops and the packages that fill the PE-0 stubs. |
| `features/reply-ratings.md` | Comic Studio's reply rating: which Director replies carry the thumbs, the optional note shared only when ticked, what is sent (general chat's `user_feedback` row), and the Undo that removes the person's own rating. |
| `features/settled-cards.md` | Comic Studio's settled chat cards: when a card settles, its one-line summary, the gate outcome stamps and plan counts, the SETTLED_CARDS stage, and the director wave note. |
| `features/link-previews.md` | Link previews on comics.dreamstreamstudio.ai: the home and Library heads (edge), the `/library` redirect, share-link heads and `?lang=`, the preview pictures (`scripts/og-cards.mjs`, the per-comic card's ink mark) and how each part ships. |
| `features/alerts.md` | Alerts: the chime and toast when a comic or a chat finishes or waits on you while you are elsewhere — where-you-are rules, the moments, fixed copy, the two chimes' numbers, the audio lifecycle, the tab-title count, Chat's new-answer dot, the bus API for sources, two sites. |
| `features/discovery.md` | Discover's public listing: the edge routes /api/comic/public/discover[/shelves], the item allow-list (bylines only with Show my username), the ask-first SQL comic_discovery.sql, featured seeding, tests. |
| `features/pricing.md` | One true price: the shared price book (list or what you really paid, never under the list), the one quote path every Draw / Redraw / Approve / chip / credit card uses, the price sheet the studio reads (`GET /api/comic/models/prices`), text rates from the usage ledger (planning, style ideas, translation, page checks), the one formatter, and the Images workspace's per-image price. |
| `features/credit-safety.md` | Comic Studio money safety: a drawing run stops at once when its key runs out of credit (or continues on the same payer's other key), the balance check before a paid step starts (own key or allowance, never blocks on unknown), the `credit` card, and your own OpenRouter key's real balance in the studio header and Settings. |
| `features/comic-research.md` | Comic Studio research as it works today: the composer's research sheet and the Director's `research_comic` tool, what goes to Wikipedia and Wikimedia Commons, the link and picture-licence allowlist, budget, cache, failure states and key files. |
| `features/comic-stages.md` | Every comic's stage (Story, Style, Plan, Draw, Publish): the boundaries from real doc fields, progress and the navigate-only next step, the saved summary lists read ("Open to see" before stages), the studio's stage strip (under the header, or at the top of the board on a phone), and the stage map (done, now, next or later, what is left, a way there). |
| `features/my-comics.md` | My comics: the cards (cover, title, stage, status, the navigate-only next step, Read, the ⋯ menu), the one stage read for every card, Needs you first, the filters, the phone row, Continue and the empty state. |
| `features/universal-assistant.md` | The floating help assistant: free models only on the platform key, what the model is told (the Director-flow knowledge, the money rule), how people on the included usage hear only their percent left (no CT or dollar figures, no comic cost), the browser-context allowlist, and Comic Studio comics summarized from their listing mirror. |
| `MODELS_WORKSPACE.md` (top level) | The `/models` workspace: sources, prices for each viewer (dollars only where no usage limit applies; relative words and usage shares otherwise), private examples, freshness, connections and verification. |
| `features/comic-navigation.md` | Comic Studio's one side panel (My comics, New comic, Images, inside a comic): where you are, the comic's own section, Your comics (the merged AI activity: Needs you, In progress, Finished, Recent; older comics never freshly finished), Go to; when it fetches (never on a timer), open or rail per viewer, phone drawers, keyboard; inside a comic, its parts tree (each character, each page's drawn state, the cover, Find a page) and the header's breadcrumb. |

## Conventions

- **ADRs** are immutable once `Accepted`. To change a decision, add a new ADR
  that supersedes the old one (note it in both). See `decisions/README.md`.
- **SOLUTION_LOG** entries are append-only and dated. Newest at the top.
- Keep docs **close to the truth in code** — link to `file:line` where useful and
  prefer updating a doc in the same change that alters the behavior.
- Top-level `CHANGELOG.md` (in the app root) tracks user-facing changes per release.

## Quick orientation for a new agent

1. Read `ARCHITECTURE.md` for the lay of the land.
2. Skim `decisions/` newest-first to learn *why* things are the way they are.
3. Check `SOLUTION_LOG.md` for recent fixes and known sharp edges.
4. For a specific feature, open its file under `features/`.
