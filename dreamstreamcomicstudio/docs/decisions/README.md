# Architecture Decision Records (ADRs)

Each ADR captures one significant decision: the context, the choice, and the
consequences. ADRs make the *why* durable so future work (human or AI) doesn't
relitigate settled questions or accidentally undo them.

## Format

Copy `0000-template.md` to a new numbered file. Sections:

- **Status:** Proposed | Accepted | Superseded by NNNN
- **Context:** the forces at play, constraints, what prompted the decision.
- **Decision:** what we chose, stated plainly.
- **Consequences:** trade-offs, follow-ups, what this rules in/out.

Rules:
- Numbers are sequential and never reused.
- An `Accepted` ADR is immutable. To change course, write a new ADR and mark the
  old one `Superseded by NNNN` (and link forward).

## Index

| # | Title | Status |
|---|-------|--------|
| 0001 | OpenRouter gateway + BYOK as the AI control plane | Accepted |
| 0002 | Remove pricing/billing UI; keep billing backend dormant | Accepted |
| 0003 | Multi-key API configuration + per-key usage limits | Accepted |
| 0004 | [Consolidate on the classic comic engine; remove ComicForge and Test Lab](0004-consolidate-comic-engine-remove-comicforge-testlab.md) | Accepted |
| 0005 | Retire Code Studio (and the Ventures build stage with it) | Accepted |
| 0006 | [Native apps, watch companions, local-first, and security](0006-native-apps-watch-local-first-security.md) — Phase 0 in progress; operations in [`live-security-runbook.md`](../infrastructure/live-security-runbook.md), owner steps in [`phase0-owner-checklist.md`](../infrastructure/phase0-owner-checklist.md) | Proposed |
| 0007 | [Stream Studio cost transparency and frugality](0007-stream-studio-cost-transparency-and-frugality.md) | Proposed |
| 0008 | [One shared, owned docs, design and agent platform](0008-shared-platform.md) — contract-first `platform-core`; hosts own auth, models, money and consent; no send. Overview in [`docs/platform/`](../platform/README.md) | Proposed |
| 0009 | [Research Lab: a research, agents and build mode inside Chat](0009-research-lab.md) — the 3D design engine ships first; paid infrastructure (Workflows, a container compute tier, an asset bucket) and the safety policy are parts the owner approves separately. Plan in [`docs/research-lab/`](../research-lab/README.md) | Proposed |
| 0010 | [Development happens on the person's own GitHub](0010-github-development.md) — their repositories, Actions and Codespaces instead of a sandbox of ours; one yes for each repository. Setup in [`github-setup.md`](../connectors/github-setup.md) | Proposed |
