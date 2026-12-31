# Project conventions

## Product ideology — build hungry, ship excellence (READ FIRST)

This is the core operating principle for anyone (human or AI) working on this app. It is
not optional polish — it is how we work.

- **Go beyond the literal ask.** A request is the floor, not the ceiling. Deliver what was
  asked, then ask "what would make this genuinely excellent?" and build that too. A task is
  not done when it works — it's done when it's something to be proud of. Assume your first
  pass is "decent, not good enough" and push it further.
- **Be proactive and smart, especially across connectors.** The whole point of connecting
  so many sources (Calendar, Gmail, Drive, Maps, finance, web…) is for the AI to *notice
  patterns and act*, not to passively answer one literal question. If the user is planning
  an event, the AI offers to add it; if an email implies a task, surface it; if data implies
  a next step, propose it. Find the patterns the user *didn't* spell out. Anticipate.
- **Push, push, push.** Plan ahead, look around the corner, and keep improving. When you
  finish something, look for the adjacent feature/flow/edge case that makes it shine and do
  that without being asked. Hunger for features and quality is part of the product, not a
  favor to the user — they shouldn't have to keep asking for excellence.
- **Always ask: how is this better?** Before calling something done, articulate what makes
  it better than the obvious version — better UX, fewer steps, smarter defaults, more
  honest failure states, one less thing the user has to think about. If you can't name how
  it's better, it isn't finished.
- **Guardrails stay.** Hunger never means cutting safety, honesty, or user consent: writes
  to a user's accounts still confirm; sensitive actions stay gated; we never fabricate. We
  go beyond *within* the honesty contract below, not around it.

## Rich-output components (chat artifacts) — MUST READ before adding one

The chat renders typed "artifact" cards (weather, stock, news, charts, maps, …).
The pipeline is: a server tool returns `{ type, data }` → `apiTypes.ts` declares the
type → `components/chat/artifacts/ChatArtifacts.tsx` maps the type to a component →
the component renders it.

### RULE: every new component / asset / visual MUST appear in the Gallery view

Whenever you add (or significantly change) a rich-output component, asset, or visual,
it **must** show up in the live Gallery (Settings → Gallery tab, rendered by
`components/chat/ComponentGallery.tsx`).

Concretely, to add a new artifact component:

1. Declare its data type in `apiTypes.ts`.
2. Register the renderer in `components/chat/artifacts/ChatArtifacts.tsx`
   (`ARTIFACT_RENDERERS`).
3. **Add a demo entry to `GALLERY_DEMOS` in `components/chat/ComponentGallery.tsx`,
   with its `type`,** using realistic sample data.
4. (If a model should emit it) add a tool in `server/src/ai/tools/registry.ts` and a
   catalog entry in `toolCatalog.ts`.

This is enforced by `components/chat/gallery.coverage.test.ts`: every artifact type in
`ARTIFACT_TYPES` must have a matching entry in `GALLERY_DEMO_TYPES`. If you add a
renderer without a gallery demo, that test fails. **Do not skip the gallery demo.**

### Shared visual kit

Build new visuals from the dependency-free Primitive Kit in
`components/chat/artifacts/kit/` (Surface, SurfaceTitle/Subtitle, Chart, Sparkline,
gauges, RangeTabs, TrendPill, theme/palette, formatters, density). Charts are inline
SVG — no charting libraries.

How a card sits in an answer is in `docs/design/widgets.md`; its icons come from the one set in `docs/design/icons.md`.

**House style for widgets is the Atlas language** (approved by the owner as "Atlas
everywhere"; `docs/design/design-system.md`, `docs/design/atlas-skin.md`): **opaque
surfaces** — a hairline, a soft shadow, the panel radius — with **blur only on the sticky
header** (`STICKY_HEADER` / `HEADER_GLASS`, `--ds-header-blur`; `GLASS`, `GLASS_STRONG` and
`MENU` read `--ds-glass-blur`, which is 0 under the skin). **Tokens and recipes only**:
compose from the `components/ds` primitives and the `studioDesign.ts` recipes, never a
spelled hue, radius, duration or z-index; `tabular-nums` for columnar numbers. **No comic
chrome outside content**: no `border-2 border-black`, no `shadow-comic`, no
`font-display` (Bangers) / `font-comic` — lettering and comic art are content and keep their
faces; the display face for chrome is `FONT_DISPLAY` / `HEADING` only.

**Colors MUST come from the theme tokens** (light + Claude-style dark themes, set
as `--ds-*` CSS vars in `index.css`, toggled by a `dark` class via
`services/theme.ts`): `text-[var(--ds-ink)]`, `text-[var(--ds-muted)]`,
`bg-[var(--ds-canvas|sidebar|surface|surface-soft|surface-strong|raised|well)]`,
`border-[var(--ds-hairline)]`/`[var(--ds-hairline-soft)]`,
`hover:bg-[var(--ds-hover)]`, accent `bg-[var(--ds-accent)]`
`hover:bg-[var(--ds-accent-hover)]`, or the **named `ds` colours** (`bg-ds-surface`,
`text-ds-muted`, `border-ds-hairline`; `tailwind.config.cjs`), which **make `/NN` legal**:
`text-ds-ink/60` compiles to a `color-mix()` over the token. Never hardcode the paper/ink
hexes; never put a slash opacity on a bare `var()` arbitrary value (`text-[var(--ds-ink)]/60`
is invalid CSS) — accent tints use `bg-[var(--ds-accent-soft)]` (`ACCENT_SOFT_BG`), not the
old literal `bg-[#D97757]/10`.
Colour layer **"Ink, Paper & Colour"** (docs/design/design-system.md § Colour layer): text stays ink on paper,
buttons that spend stay ink, colour never replaces a word. Colour has five jobs, each with its recipes in
`studioDesign.ts`: tell things apart (seven hues `--ds-hue-1…7`, ultramarine, magenta, orange, teal, violet, leaf, sky;
a tag is **ink text on the soft tint**, `hueChip(i)`; coloured words only on slots 1, 5, 7 via `HUE_TEXT`; words on a
`HUE_SOLID` only on slots 1, 5, 6 in light, icons otherwise), show data (series take the hues in
`CHART_HUE_ORDER` via `chartHue(kind, i)`, ultramarine, magenta, leaf, sky first; `CHART_SEQ_*` / `CHART_DIV_*` ramps; the
ink steps `--ds-chart-1…5` stay for tiers and "Other"; a plot sits on `CHART_PLOT_BG`, never the raised step), warm a page
(`WASH_HERO` / `WASH_EMPTY`, a hero or empty state only, once per page), a comic's own colour (`--ds-art` inside
`ART_SCOPE`: `ART_SOFT_BG`, `ART_EDGE`, `ART_PLACEHOLDER`, `ART_GLOW`), and the studio you are in (`STUDIO_*` by
`[data-ds-studio]`; Comic Studio has none). **No colour on or beside a price or a spend control** (Approve, Draw, Redraw,
Translate, Get more); usage and spend *charts* may use hues from magenta on, never ultramarine or a ramp next to money.
Never in the reader; no ultramarine or wash in navigation. `tests/config/colourUseGuard.test.ts` holds every use;
`VITE_DS_COLOUR=off` (build time) turns every new token neutral with no component change. The spark (`--ds-spark*`,
SPARK_FILL / the Button `create` variant, MAKING_DOT / MAKING_SWEEP / MAKING_TEXT, `Progress tone="making"`,
SPARK_RING_ON_ART) still means creation only: one fill per view (never in a list), never on a price or a control that
spends, never the panel, never the reader (tests/config/sparkGuard.test.ts).

**Design skins** (`docs/design/atlas-skin.md`): the whole app renders in the Atlas
language through one attribute, `data-ds-skin="atlas"`, which `index.html` ships on `<html>`
for every host (and the boot sets on the comics host, `services/dsSkin.ts`; the Comic Studio
and reader roots carry it too); a skin is one block of `--ds-*` overrides at the end of
`index.css`. The build kill switch `VITE_DS_SKIN_EVERYWHERE=off` strips only the attribute (the
token block; the comics host still boots it): dark on every page from first paint
(`public/theme-boot.js` + the root `initTheme()` in `index.tsx`) and the bridge token moves stay, and
reverting those is a code change. Compose from the semantic tokens the skin adds — `--ds-on-accent`,
`--ds-accent-soft`, `--ds-active`, `--ds-success|warning|danger|info` (+ `-text` for
readable status text, always with a word or icon; `--ds-danger-mark` for dots and edges),
`--ds-ring`, `--ds-focus`, `--ds-control-border(-hover)`, `--ds-overlay-edge|hover`, `--ds-scrim`,
`--ds-segment-pill|track`,
`--ds-font-sans|display`, `--ds-radius-panel|control|chip|sm|feature|hero`,
`--ds-shadow-soft|panel|lift|overlay`, `--ds-motion-fast|medium|slow|panel|modal|theme|enter|exit`,
`--ds-motion-enter-quick|enter-slow|stagger`, `--ds-ease(-enter)`, `--ds-glass-blur`, `--ds-header-blur`,
`--ds-on-danger`, `--ds-z-*`, `--ds-density-*`, `--ds-text-xl|2xl|3xl`, `--ds-chart-1…5` (the ink steps), `--ds-grid-dot`,
`--ds-spot-ink` — via the `studioDesign.ts` constants (`RADIUS_*`,
`SHADOW_SOFT`, `TRANSITION`, `TONE_*`, `PRESS`, and the Atlas wave 5 recipes `FOCUS_RING`,
`FIELD*`, `OVERLAY`, `SCRIM`, `CHIP*`, `STATUS_*`, `SEGMENTED_*`, `SECTION_*`, `TOAST*`, and the
wave 8 recipes `OVERLINE` (every small uppercase eyebrow label), `STATUS_EDGE` and `DIALOG_TITLE` /
`DIALOG_TITLE_FROM_SM` (centred modal titles only; sheet headers stay 15 px), and the DS-1a and
bridge recipes `Z`, `DENSITY`, `TEXT_XL/2XL/3XL`, `DANGER_FILL(_HOVER)`, `LIFT`, `RISE_IN`,
`STICKY_HEADER`, `HEADER_GLASS`, `SEGMENTED_ACTIVE_FILL`), and the shared motion classes in
`styles/ds-motion.css` (`.ds-rise-in`, `.ds-stagger`, `.ds-live-dot`, … one reduced-motion block). New
UI composes the primitives in `components/ds` (docs/design/design-system.md: Button, Field, Segmented,
Tabs, Card, states, `LiveDot`, `CountUp`, `Collapse`, `useInViewPause`); no local `cx` (compose with
`cn`, and never the Tailwind 3 aliases cn cannot dedupe: `components/ds/cnAliases.test.ts`); z-index
only via `Z`. Never spell out `rounded-2xl` / `duration-200` / a hue (a selected segment is
`SEGMENTED_ACTIVE` on `bg-[var(--ds-segment-track)]`, never a raised fill). Status text and icons use
the readable `TONE_TEXT` / `TONE_CHIP` / `STATUS_*` inks, never a raw `text-red-…`/`text-amber-…`:
`tests/config/statusInkGuard.test.ts` and `overlineGuard.test.ts` fail on a new hand-rolled use (their
allowlists pin each entry, with the reason), and `legacyKitGuard`, `terracottaGuard`, `localCxGuard` and
`zLadderGuard` ratchet the whole app (components/**, App.tsx, qa/**) against `tests/config/baselines/*.json`,
which only shrink (`UPDATE_BASELINES=1`; see the README there). A token derived with
`var()` inherits as a computed colour: a skin block or a subtree that changes its source must restate
it. Theme changes go through `services/theme.ts` (under the skin: one view-transition cross-fade).

### Two versions per widget (density)

Every artifact is wrapped by `components/chat/artifacts/WidgetFrame.tsx`, which
provides resize (drag handle, persisted per type) and a compact ⇄ detailed density
toggle. Cards read the mode with `useCompact()`/`useDensity()` from the kit and
should render a real glance layout when compact. When a card gains a bespoke
compact layout, add its type to `DENSITY_AWARE_TYPES` in `ChatArtifacts.tsx`
(unlisted cards get an automatic clamped preview instead). The AI can pre-pick a
mode by emitting `density: 'compact' | 'detailed'` in the artifact data.

## Build / verify

- Client typecheck: `npm run typecheck`
- Server typecheck: `npm run build:server`
- Tests: `npx vitest run`  (the SessionStart hook writes placeholder Supabase env vars,
  so the full suite runs out of the box on Claude Code on the web. Running elsewhere
  without those vars set, a few suites fail at import on `supabaseUrl is required` —
  environmental, not a regression; set dummy `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.)
- Frontend build: `npm run build`

## Database migrations (Supabase)

Schema lives in `server/sql/*.sql` (idempotent files, applied manually — there is no
auto-migration runner). When a change adds or edits one of these files, **apply it to
the production Supabase project as part of shipping**: project **"Comic"**
(ref `bdjfmxfmhqhzvgrhbbzm`), via the Supabase MCP `apply_migration` tool when
available (use a descriptive snake_case migration name so it's recorded), otherwise
tell the user exactly what to run. Inspect the live table first (`list_tables`,
information_schema) — several tables predate their SQL files, so reconcile rather
than assume a blank slate. Ordering matters for hardening steps: anything that
revokes the CLIENT's direct table access (e.g. the commented revoke in
`server/sql/user_settings.sql`) must only run AFTER the frontend that stops using
direct access is deployed and old tabs have had time to reload.

## Deploy

Production is the **`Dreamstrream-v1`** branch (Cloudflare Pages builds the frontend from
it; GitHub Actions deploy the Workers and the backend container). Publishing = fast-forward/merge the feature branch into
`Dreamstrream-v1` and push. It often diverges between sessions, so fetch and merge first.

**STANDING RULE — always ship to production.** The user wants every completed change
pushed straight to production (`Dreamstrream-v1`), NOT left on a preview/review branch.
So after committing + verifying (typecheck, tests, build), automatically:
1. push the feature branch, then
2. fetch `Dreamstrream-v1`; if it diverged, merge it in and resolve conflicts faithfully
   (keep both sides' features; honor the user's explicit intent on semantic conflicts);
3. fast-forward/merge the work into `Dreamstrream-v1` and push it.
Do this without waiting to be asked. Never force-push production; if the merge is
genuinely ambiguous or risky, pause and ask. (The auto-mode classifier may still prompt
for the production push — that's fine, proceed once allowed.)

## Backend hosting & cost control

> **Authoritative infra docs live in [`docs/infrastructure/`](docs/infrastructure/README.md):**
> `INFRA_MAP.md` (dependency map), `COST_RUNBOOK.md` (full optimization playbook +
> monthly checklist), `ENV_MATRIX.md`, `SECURITY_FINDINGS.md`. This section is the
> quick reference; the runbook is the source of truth.

**Since 2026-10-19 the Express backend runs on Cloudflare, not Railway.** It is the
`Backend` Container class inside the `dreamstream-api` Worker (`api-proxy/`): image
`Dockerfile.cloudflare` (esbuild bundle + only `sharp`/`pyodide`/`sql.js` installed),
`basic` instance, one instance, sleeps 15 min after the last request (billed only while
awake, on the Workers Paid plan — which Containers require, so keep it). Deployed
by `.github/workflows/deploy-api-proxy.yml` on pushes touching `server/**`, `shared/**`,
`api-proxy/**`, root `package*.json`, etc. The frontend (Pages) and the other Workers
(`-data-egress`, `-live`, `-email`) are unchanged; `-studio` (Code Studio's sandbox) was retired
on 2026-10-22 (ADR 0005). (The `atlasd` / `akhieleshpersonalwebsite` workers on the same
Cloudflare account are *not* DreamStream.)

- **Backend env:** non-secret config = `vars` in `api-proxy/wrangler.jsonc`; secrets = rows in
  D1 `dreamstream-backend-env` (`backend_env(name, value)`) or Worker secrets (which override
  D1). Every string var/secret except `BACKEND_TARGET`/`BACKEND_ORIGIN` reaches the container.
  **Never put a secret in `wrangler.jsonc` — the repo is public.**
- **Railway is a dormant fallback** (trial expired 2026-10-16; `railway.json` + root
  `Dockerfile` + the `hospitable-enthusiasm`/`Comic2` service and its variables are kept).
  Switch back with `"BACKEND_TARGET": "origin"` — see `INFRA_MAP.md` §3a. Don't delete them.
- **No Redis on the backend.** `REDIS_URL` unset is intentional: rate-limiting falls back
  to in-memory and connector sync runs in-process. (Redis *is* the BullMQ broker for the
  **separate** `ventures:worker` / `connectors:worker` processes — not run by default and
  never folded into the backend.)
- **Memory baseline (1 GiB instance):** Pyodide (`server/src/services/python/worker.ts`)
  runs in a process of its own, beside the server, and loads packages on demand — never re-add
  eager preloading (WASM memory never shrinks, so it permanently pins ~500MB). Node heap is capped in both
  Dockerfiles (`NODE_OPTIONS=--max-old-space-size=512`).
- **`pyodide` is one exact version for the backend AND the browser.** The chat's Python
  playground loads the same package's files from our own origin (`/pyodide/<version>/`), pinned by
  SHA-256 in `services/pyodideRuntime.ts`; `npm run build` stops if the installed version or any
  byte differs. Never load it (or any script) from a CDN. To update: follow the steps at the top
  of that file (`docs/features/component-library.md` § Python runtime).
- **Keep it sleepable:** nothing may call `/api/*` on a timer (an uptime ping every few
  minutes keeps the container awake 24/7). Background timers (`providerUsage` flusher,
  `modelCatalog` refresh) are `.unref()`'d and send no network when idle — keep them that way.
- **New server dependency?** If it ships native binaries or loads files from its package
  directory at runtime, add it to the `--external:` list *and* the generated
  `package.json` in `Dockerfile.cloudflare`; otherwise esbuild bundles it automatically.
  The backend runs **Node 22** everywhere (both Dockerfiles, `.nvmrc`, engines, every
  workflow); a dependency that needs a newer Node fails the `server-boot` job (it boots the
  bundle on the image's Node, in CI and before every API deploy) and
  `tests/edge/nodeRuntime.test.ts`, not production.

The Railway MCP (`.mcp.json`) needs an **Account/Team** token (railway.com/account/tokens)
in `RAILWAY_API_TOKEN` — a Project token (36-char UUID) fails account-level calls.

## Data connectors

Before answering "do we have data/API coverage for topic X?", adding a data
source, or changing provider chains: **read `docs/DATA_CONNECTORS.md`** — the
authoritative topic→API map with license verdicts, budgets, account-wise usage
logging, and the add-a-connector checklist. Keep it updated in the same PR as
any connector change.
