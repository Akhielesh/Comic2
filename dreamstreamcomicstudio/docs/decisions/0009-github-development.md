# 0009. Development happens on the person's own GitHub

- **Status:** Proposed
- **Date:** 2026-12-30
- **What it does today:** [`docs/features/github.md`](../features/github.md)
- **Owner setup:** [`docs/connectors/github-setup.md`](../connectors/github-setup.md)
- **Related:**
  - ADR 0005: Code Studio and its sandbox are retired. This record does not bring them back.
  - ADR 0001: the AI control plane, which stays as it is.
  - ADR 0002: people see usage, never dollars.
- **Scope:** Chat Studio. One account connector (`github`), six chat tools, three cards. No new infrastructure, no new
  table, no SQL.

## Context

People ask Chat to build software. Since ADR 0005 it could answer with a preview or a block of code, and nothing more:
no project with many files, no commit, and no way to know that the code runs.

ADR 0005 removed our own answer to that, a sandbox on our infrastructure. It was the one Cloudflare resource that could
spike the bill, it was barely used, and the code in it lived with us instead of with the person.

**Constraints:**
- The backend is one small container that sleeps. It must not run people's code, hold their repositories or poll.
- Anything that writes to a person's account is confirmed by that person (`CLAUDE.md`, "Guardrails stay").
- Content from a linked account never goes to a free model (`docs/DATA_CONNECTORS.md`).
- This repository is public, so no secret and no private data may be needed to describe or test the feature.

## Decision

**The person's own GitHub account is the development environment.** DreamStream signs in to it. Here we keep only the
sign-in, the list of allowed repositories with the branch some work started from, and the chat itself.

| Need | Where it happens |
|---|---|
| The code and its history | A repository in the person's account, or in an organisation they name |
| Running and testing it | GitHub Actions in that repository, on a throwaway branch `dreamstream-run/<id>` |
| A full workspace | GitHub Codespaces, opened by the person from a card |
| A quick edit by hand | github.dev, opened by the person from a card |
| Review | A draft pull request |

### Why not a sandbox of ours

- **Ownership.** The result is a normal repository. It works without DreamStream, and stays when the account here goes.
- **Real tools.** A run is a fresh Ubuntu machine with the language, database and package registry the project needs.
  Our container has 1 GiB and must sleep.
- **Cost and upkeep.** We run no build machines, store no code and patch no sandbox. The work uses what the person's
  GitHub plan already includes.
- **Nothing new to learn.** Branches, commits, checks and pull requests are what a developer already uses.

### The approval model

1. **Linking the account** is a sign-in at GitHub, or a token the person made there and pasted. It lets the agent read
   every repository that account or token can read. The text beside the button says so.
2. **One yes for each repository before anything in it changes or runs.** The person presses **Allow** on a card, or
   **Create repository** for a new one. From then on the agent may commit to `dreamstream/…` branches there, open pull
   requests (as drafts where GitHub allows them) and run its code, without a question each time. In a repository made
   from here it may also commit to the default branch. A commit or a pull request can start the repository's own
   workflows, with its secrets, so this yes covers that too, and the card says it.
3. **A card every time** for what is harder to take back, or speaks for the person: creating a repository, merging a
   pull request, opening an issue, and changing a file GitHub runs by itself (`.github/workflows/`, `.github/actions/`).
   A new branch that starts from one with other such files than the default branch counts as such a change. The card
   shows exactly what will be done, and a merge is done only at the commit, into the branch and with the workflow files
   the card named.
4. **Never:** deleting a repository, force-pushing a branch, or writing to or running a repository that is not on the
   list. The sign-in does not ask for the scope that deletes. A pasted token can carry that right: the Administration
   permission, filled in on the token form because it creates repositories, covers deleting them too. DreamStream has no
   call that deletes one.

The list is kept with the connection and matched by GitHub's own id for the repository, so a rename keeps it and a
different repository under an old name does not get it. Only the card's button writes to it. The model has no tool that
can. The person takes a repository back in Settings. The agent can still read it, until the account is disconnected.

The rules sit in the engine (`server/src/connectors/github/`), below the chat tools, so another way in would meet the
same ones.

### What we did not choose

- **A sandbox on our own infrastructure.** The reasons above, and ADR 0005.
- **A third-party sandbox service.** A new bill, a new processor of people's code, and a second place where the project
  lives.
- **A question before every commit.** People stop reading a question that comes ten times. One clear yes for each
  repository, and a card for the few things that matter, is easier to mean.
- **A GitHub App, for now.** It is the better long-term fit (see below). It adds an installation step for every account
  and organisation, and a second set of permissions to explain. An OAuth App gives these features with one sign-in, and
  shares its code with the pasted token.
- **Copying code here to index it.** Nothing is synced. Files are read when a question needs them.

## Consequences

- "Build me an app" can end in a working project: written, run, fixed and ready to review, in the person's account.
- A coding turn is longer than an ordinary one: up to 24 tool rounds, and none that starts after ten minutes
  (`server/src/ai/longTurn.ts`). It counts against the same usage limits.
- It needs a standard model. Free turns get no GitHub tools and say so.
- GitHub's limits are now ours to explain: rate limits, repositories where Actions is off, organisations that must
  approve an app, an account whose included usage is spent. Each has its own plain message.
- Tests use an in-memory GitHub (`github.fake.ts`). Nothing in the test suite calls the real one.
- Ventures stays a planning tool. Automatic building is still ADR 0005's "new decision", and this is not it.

## Open points for the owner

1. **Register the OAuth App** ([setup guide](../connectors/github-setup.md)). Until then a pasted token works and the
   sign-in window does not.
2. **Actions usage comes from the repository owner's allowance.** GitHub:
   ["Usage is charged to the repository owner, not the person who triggered the workflow runs."][billing] Standard runners
   are free in public repositories. For private ones each plan includes a monthly amount, and without a payment method
   GitHub stops the runs when it is used up. The Allow card says that running code uses the owner's Actions minutes,
   unless the repository is public. Decide whether that is enough, or whether the first run in a private repository
   should say it again.
3. **GitHub's terms for Actions.** Read the [Actions section of the terms][terms] (version of August 27, 2026) before
   the feature is announced. Two of the things it says Actions should not be used for matter here:
   - "If using GitHub-hosted runners, any other activity unrelated to the production, testing, deployment, or publication
     of the software project associated with the repository where GitHub Actions are used."
     Our runs fit this: a run checks out one repository and runs that repository's own code, in that repository.
   - "The provision of a stand-alone or integrated application or service offering the Actions product or service, or any
     elements of the Actions product or service, for commercial purposes".
     Our reading is that we start a person's own workflow in their own repository, under their own plan, and do not offer
     or resell Actions. Confirm that reading, with GitHub if in doubt, before any paid plan names this feature.
4. **An OAuth App cannot be limited to chosen repositories.** GitHub:
   ["Authorizing an OAuth app grants the app access to the user's accessible resources. For example, repositories they can
   access."][differences] That is why DreamStream keeps its own list and asks once for each repository. A person who wants
   GitHub to hold the limit as well can paste a fine-grained token made for the repositories they pick.
5. **A GitHub App is the later improvement.** The person would pick the repositories on GitHub's own page, and
   permissions would be finer than scopes. The engine's rules, the tools and the cards would stay. The sign-in and the
   meaning of the list would change. Worth doing once people use the feature.

[billing]: https://docs.github.com/en/billing/concepts/product-billing/github-actions
[terms]: https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions
[differences]: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps
