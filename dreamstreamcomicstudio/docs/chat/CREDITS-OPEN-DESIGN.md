# Credits: Open Design, refero_skill and Codex Slides

The brand-grade **design-system presets** (`DESIGN_PRESETS` in
`server/src/ai/studio/designSystem.ts`, first built for the now-retired Code Studio and kept for
chat — see ADR 0005) are onboarded from the open-source
[nexu-io/open-design](https://github.com/nexu-io/open-design) project, licensed under
**Apache-2.0**. Open Design publishes design systems as portable `DESIGN.md` files that are
injected into a coding agent's system prompt — the same pattern this studio uses for its design
directive — so its approach (and several of its systems, e.g. the warm "Claude" literary-salon
system that inspired our `warm-editorial` preset) maps directly onto ours.

## How we onboarded it (and why not the whole repo)

Open Design is a full local-first **desktop app** (Next.js 16 + Electron + Express + SQLite). We do
**not** vendor that application — it's irrelevant to our backend and a maintenance trap. Instead we
onboarded the part that makes our agents design better:

1. **Curated preset library (baked in):** a set of concrete, pickable design languages in the
   `DESIGN.md` spirit, attributed here. The agent picks the best fit per the user's ask
   (`pickDesignPreset`) and applies it, grounded in proven systems instead of inventing one.
2. **Optional MCP (local OD instance):** Open Design ships a real **stdio MCP server**
   (`od mcp install <agent>`) that exposes a *running, local* Open Design instance to an agent via
   `od search-files` / `od get-file` / `od get-artifact` / `od plugin run` (loopback by default).
   It's designed to let a coding agent read **your own local OD projects** — it is NOT a hosted
   catalog of the 142 systems. So for the studio it's a niche/power-user path (front the stdio
   server with an HTTP bridge and set `STUDIO_OPENDESIGN_MCP_URL`); the **design systems themselves
   come from the baked-in `DESIGN_PRESETS`** above, sourced from the repo's Apache-2.0 `DESIGN.md`
   files — that's the real onboarding, not the MCP.

## License

Apache-2.0, Copyright 2026 Open Design contributors. The licence is kept in
[`licences/open-design-APACHE-2.0.txt`](licences/open-design-APACHE-2.0.txt).

## Pages and games built in chat (2026-12-30)

[ADR 0011](../decisions/0011-build-in-the-answer.md) says why these are used as rules and not as MCP servers.

| Ours | From | Licence | Changed |
|---|---|---|---|
| `server/src/ai/studio/websiteStyles.ts` | open-design at `aab2390249f4`, `design-systems/*/tokens.css` (each look names its source) | Apache-2.0 | Trimmed to what a page uses, sizes made fluid, loadable fonts, new names, colours under 4.5:1 darkened |
| Page rules in `server/src/ai/studio/websiteGuidance.ts` | open-design at `aab2390249f4`, `craft/` (anti-ai-slop, typography, color, accessibility-baseline) and its one-document output | Apache-2.0 | Condensed, rewritten for one answer in a chat |
| The parts of those `craft/` files that come from [refero_skill](https://github.com/referodesign/refero_skill) | as above | [MIT](licences/refero_skill-MIT.txt) | as above |
| Slide rules in `server/src/ai/studio/slideBuilder.ts`, palettes in `shared/slideDeck.ts` | [codex-slides](https://github.com/nexu-io/codex-slides) at `f33cb5d54bd2`: its scenario rules and template palettes | [MIT](licences/codex-slides-MIT.txt) | Condensed, laid out by our own code, colours set so words stay readable |

Codex Slides' community styles and pictures (CC BY 4.0) are not used. No code of these projects runs here.
