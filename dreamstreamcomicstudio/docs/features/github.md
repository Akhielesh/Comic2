# GitHub in Chat: write, run and ship code in your own repositories

People link their GitHub account and ask Chat to build something. The agent writes the files in a repository of theirs,
runs the code on their GitHub Actions, reads the output, fixes what failed, and opens a draft pull request. Nothing is
created, merged or allowed until the person presses the button on a card.

- **Why it works this way:** [ADR 0010](../decisions/0010-github-development.md)
- **Owner setup of the sign-in:** [`connectors/github-setup.md`](../connectors/github-setup.md)
- **The connector framework under it:** [`CONNECTORS_FRAMEWORK.md`](../CONNECTORS_FRAMEWORK.md)

## What people can do

- **Link GitHub** in the chat (the card appears when a request needs it), in Settings → Connectors, or under **Linked
  accounts** on the account page. Two ways, with the same result: the GitHub sign-in window, or a token they paste.
  Linking lets the agent read every repository that account (or that token) can see. It changes and runs nothing yet.
- **Start something new.** "Build a habit tracker in a new GitHub repository." A card shows the name, the owner and
  Private or Public. After **Create repository** the agent writes the project, runs its tests and fixes what fails.
- **Work on what exists.** "Add dark mode to me/habit-tracker." The first time, a card asks to **Allow** that
  repository.
- **Look around.** Their repositories, files, code search, open pull requests, issues, branches and workflow runs.
- **Run code** on a fresh Ubuntu machine: install, build, test, lint, a script.
- **Ship.** A pull request, as a draft where GitHub allows drafts, then a card to **Merge** it, or a card to **Open
  issue**.
- **Carry on elsewhere.** Every repository card links to GitHub, to github.dev (**Edit in browser**) and to Codespaces
  (**Run in Codespaces**). Codespaces uses the person's own Codespaces allowance.
- **Take it back.** Remove one repository, and the agent can still read it but no longer change or run it. Or
  disconnect. No repository changes either way.

Ways in: the starter **Build an app on GitHub**, **GitHub · Code** in the "/" menu, or just asking.

It needs a standard model. With **Free-Only Mode** on, or on a direct provider the owner has not confirmed for connected
content, the reply says that nothing was done on GitHub and why.

## The rules

They live in the engine (`server/src/connectors/github/`, stated at the top of `contract.ts`), so every caller meets the
same ones.

| Action | What it needs |
|---|---|
| Read: repositories, files, search, pull requests, runs | The linked account, for every repository it can see |
| Commit to a `dreamstream/…` branch, open or update a pull request, run code | The repository is allowed: one yes |
| Commit to the default branch | Only in a repository made from here |
| Put a first README in an empty repository | The button of an Allow card that says so |
| Create a repository, allow a repository | The card's button |
| Merge a pull request, open an issue | The card's button, every time |
| Change a file under `.github/workflows/` or `.github/actions/` | The card shows the whole file; its button, every time |
| Start a branch from one whose files there differ from the default branch's | The same card, with every file that differs |
| Delete a repository, force-push | Never |

- **The yes is the person's.** Cards call `POST /api/connectors/connections/:id/mutate` with `action: 'approve'` and the
  request as it was shown. No chat tool can call it, and a test holds that.
- **Allowed repositories** are kept with the connection (`user_connections.metadata.github.workspaces`, at most 200) and
  matched by GitHub's id for the repository, so a rename keeps the yes. Signing in again with the same account keeps the
  list. Disconnecting removes it.
- **Where work started** is noted beside that list (`branchStarts`) when it was not the default branch, for the newest 50
  branches. Later commits and the pull request go by it, and a base that is named comes first. If that branch is gone,
  the agent is told so and no pull request is opened. The note allows nothing, and goes when the repository is taken back.
- **A commit or a pull request can start the repository's own workflows**, as anyone's would. They run the code and can
  use the repository's secrets, and other services connected to the repository may start too. The Allow and Create cards
  say so.
- **A merge** happens only at the commit, into the branch and with the workflow files the card named. If one of them
  changed, it is refused and the agent looks again. A pull request with more files than can be listed (over 1,000) says
  on its card that there may be more workflow files. A draft is marked ready first. The first method the repository
  allows is used (merge, squash, rebase), and the next one if the branch does not take it.
- **The branch of a run** (`dreamstream-run/…`) is never committed to, merged into or used as a start.
- **Files that seem to hold a real credential are not committed.** The same check covers commit messages, commands, and
  the text of pull requests and issues (`credentialKindsIn` in `server/src/ai/guardrails.ts`).
- **Links on cards** go only to github.com, github.dev and codespaces.new (`isGithubLink`).

## The tools

`server/src/ai/tools/github.ts`. The names start with `repo_`; `github_repo` is another tool, which searches public
projects.

| Tool | What it does | Card |
|---|---|---|
| `repo_browse` | `repos`, `files`, `search`, `activity` | none |
| `repo_read` | Up to 20 files with line numbers, or a pull request with its diff | none |
| `repo_create` | Proposes a new repository, private unless asked otherwise | `github_action` |
| `repo_write` | One commit: whole new files, exact replacements, deletions. With only `repo`, it asks to allow the repository | `github_workspace`, or `github_action` when the repository or a workflow file needs a yes, or the repository is empty |
| `repo_run` | Runs commands on a branch and returns the output | `github_run`, or `github_action` when the repository needs a yes |
| `repo_ship` | `pull_request` (draft; `baseBranch` says where it goes, else it goes back to the branch the work started from), `merge`, `issue` | `github_workspace` or `github_action` |

- **When they are offered** (`repoTurn` in `server/src/ai/chatIntent.ts`, `server/src/routes/chat.ts`). A message that
  is about a repository, or carries such work on, is `work`: all six tools and the longer turn below. With a linked
  account that includes the answer when the agent asked which repository (its name, "2" from a list, "the travel blog",
  also when it asked in Spanish, Portuguese or French), a yes to its plan, and "continue" after work that was cut off.
  With a linked account a message that may be about one is `maybe` (a file path to change, or tests, a build or packages
  to mend): an ordinary turn that has the six tools as well, and becomes longer only when it uses them. After finished
  work a message belongs to it when it speaks of code or of what was just done ("merge it", "make it blue"); thanks and
  everyday talk are ordinary turns. After work that was cut off more is taken for it, but not everyday questions. Every
  other turn with a linked account starts with `repo_browse` alone, and once that has answered the other five join the
  same turn (`opensLater` in `server/src/ai/chat.ts`), so a message whose words do not say that it is about code ("the
  prices are off by a cent again") costs one more round, not the work. Without a linked account only a clear request for
  something on GitHub gets them, and they answer with the card that links GitHub. Of a long message, and of every
  earlier one, only the start and the end are read for this.
- **Reference servers get nothing of it.** The library-documentation servers (Context7, DeepWiki) are third parties, and
  the model writes what they are asked. They are not offered on `work` and `maybe` turns, nor in a conversation that
  already holds content of a repository. On other turns DreamStream makes the calls to them itself, and refuses them from
  the moment a GitHub tool has answered in that turn (`keepFromReferenceServers` in `server/src/routes/chat.ts`). They
  are known by their address, so the same holds when the person switched one on in the composer or saved it from a
  preset. A server of the person's own at any other address is theirs to use and stays open.
- **Several GitHub accounts.** A working one is used, and of those the one linked last. The card that asks for a yes names it.
- **Their content is connected-account content.** The rules of
  [`DATA_CONNECTORS.md`](../DATA_CONNECTORS.md#connected-account-privacy-and-model-routing-google-limited-use) apply:
  never on a free model, and marked in the reply.
- **They are not in the outbound MCP list** (`routes/mcp.ts`), which has no signed-in person behind it, and not among
  the tools a widget may refresh.
- **A new project** also gets `.devcontainer/devcontainer.json`, a README that says how to run it and at least one test,
  so it opens in Codespaces ready to run.

### A longer turn

Looking, changing, running and fixing takes more steps than answering a question. A `work` turn with a linked account
gets (`server/src/ai/longTurn.ts`):

- up to 24 tool rounds instead of 9, and no new round after 10 minutes;
- old tool results shortened when they pass 120,000 characters together, so each round stays small;
- a larger usage hold. If too little usage is left for it, the turn runs as an ordinary one;
- a last answer that says what is done, what was run and what is left. "Carry on" picks up from the branch.

A `maybe` turn, and one that got the tools on the way, starts as an ordinary one, with the ordinary hold. The first time it calls `repo_create`, `repo_write`,
`repo_run` or `repo_ship` it takes the rest of the larger hold and goes on as a longer turn, on the clock that began with
the turn. If too little usage is left for the rest, it keeps its 9 rounds. A turn that only looks around never grows, and
never takes the larger hold.

**When the person presses Stop, closes the page or loses the connection**, the runs this turn started and that are not
finished are cancelled on GitHub. A turn that only runs out of time leaves its run going, and its answer says where the
work stands. After a turn that was cut off the next message brings the agent one line about the work so far: the
repository, the branch, the last commit, the pull request and the run (`repoWorkSoFar` in
`components/chat/AIChatPlatform.tsx`). A turn that worked in two repositories says it for each of them. A page that is
closed in the middle of an answer may not have saved its cards; the branch and its commits are on GitHub all the same.

**Retry on a turn that was cut off** sends that line too and asks the agent to go on, so the work stays on its branch.
The cards of the branch and its runs stay on screen. When that Retry is refused (usage used up, or a free model), the
work still counts as part of the conversation, so "continue" picks it up later. Retry on a finished answer asks the
question again.

## How a run works

`runs.ts`, `workflowFile.ts` and `log.ts` in `server/src/connectors/github/`.

1. **A branch of its own.** The engine makes `dreamstream-run/<id>` from the branch to test (any branch except another
   run's), with one extra commit. That commit adds `.github/workflows/dreamstream-run.yml` and the script
   `.dreamstream/run.sh` (with a `.gitattributes` beside it), and takes the repository's own workflows out, so none of
   them starts as well. The person's branches are not touched. Other services connected to the repository may still
   react to a new branch; the Allow card says so.
2. **The push starts it.** The workflow runs on `ubuntu-latest`, only for that branch, with read access to the
   repository's contents and nothing else. It uses GitHub's own setup actions, each pinned to a commit, with caches off.
   If GitHub does not answer the push, the engine looks for the branch once: the run goes on when it is there, and is
   cancelled when it is not seen.
3. **The commands** are in the script, never in the workflow file. They run in order in one shell, so `cd` and `export`
   carry over, until one fails.
4. **Languages and databases** on request: Node, Python, Go, Java; PostgreSQL 17, Redis 7, MySQL 8.4. Their addresses
   are in the environment as `POSTGRES_URL`, `REDIS_URL` and `MYSQL_URL`. `DATABASE_URL` is PostgreSQL's, or MySQL's
   without PostgreSQL.
5. **Waiting.** The card shows as soon as the run exists. `repo_run` waits up to 150 seconds. A longer run is left going
   and can be looked at again by its id, by the agent or with **Check again** on the card. Nothing polls in the
   background.
6. **Passed means every command ran.** The script's last line leaves a mark, and only a run with that mark can pass. A
   command that ends the shell early (`exit`, `exec`, a trap) makes the run fail, and the output says so.
7. **The end.** Reading a finished run returns the last 200 lines of its output (12,000 characters at most) and deletes
   the branch. The run itself stays in the repository's Actions tab. A run branch left behind for more than 6 hours is
   removed at the next run.

**Cancelling** (`cancelRun`) stops the run and deletes its branch. It is best effort and takes 8 seconds at most, so a
run can still finish. The card shows what GitHub says the next time it is checked.

**When a run does not start**, the card says so, with GitHub's own reason when it gives one. Usually Actions is turned
off for the repository, or the account's included usage is spent. A run that GitHub never picked up counts as not
started after 75 seconds, or after 10 when its branch is gone. A run that waits for a machine stays "Waiting".

**Who pays.** A run uses the Actions allowance of the repository's owner. Standard machines are free in public
repositories; private ones draw on the amount the owner's GitHub plan includes
([GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).

## Limits

| What | Limit |
|---|---|
| Files in one commit | 100, each up to 1 MB, 4 MB together |
| Commit message | 4,000 characters |
| Workflow change shown on a card | 200,000 characters together |
| Commands in one run | 20, each up to 4,000 characters, 16,000 together |
| Time for one run | 1 to 20 minutes, 10 unless asked otherwise |
| Output of a run | The last 200 lines, 12,000 characters |
| Files listed for a repository | 5,000 |
| Files under `.github/workflows/`, to run code | As many as GitHub lists at once: 100,000, or 7 MB. The rest of the repository can be larger |
| Files read at once | 20, each up to 1 MB |
| Pull request diff | 300,000 bytes |
| Pull request files checked for workflow files | 1,000 |
| Code search | The default branch only, and most forks are left out (GitHub's own limits) |
| GitHub requests | The person's own limit, 5,000 an hour |

An edit must match text that occurs exactly once in the file. When someone else pushes at the same moment, the commit is
built again on top of theirs, up to four times. Submodules and symbolic links are left alone. Where the plan has no
draft pull requests (private repositories on GitHub's free plan), an ordinary one is opened. When the files that differ
in `.github/` are links, not text, or too large for a card, the branch has to start from the default branch.

## The cards

All three are in the Gallery (`components/chat/gallery/githubDemos.ts`).

| Card | Component | Notes |
|---|---|---|
| `github_action` | `GithubActionCard.tsx` | Says exactly what its button will do. Used once: the outcome is kept on the chat turn, so a reload or another device never offers it again. If no answer came back it says the thing may already have happened. When GitHub is not linked it links it first, and then still asks. The same request shows once in an answer. A merge names the workflow files it brings. |
| `github_workspace` | `GithubWorkspaceCard.tsx` | Repository, branch, last commit, changed files, pull request, and the three links. Several commits to one branch in one answer show as one card (`githubCards.ts`). |
| `github_run` | `GithubRunCard.tsx` | Status, commands, steps, output, **Check again**, and the link to the run on GitHub. |

Text the person agrees to is shown in full. A character that does not show, or that changes the order the text reads in,
is written out by name, such as `U+202E`.

Linking is one flow for every place: `components/connectors/useGithubConnect.ts` with `GithubConnectPanel.tsx`. The list
of allowed repositories is `GithubRepositories.tsx`, on the Connectors page and on the account page
(`components/account/GithubAccountCard.tsx`). The browser talks to the server through `services/githubApi.ts`.

A `github_action` card counts as "waiting for you" in the alerts ([`alerts.md`](alerts.md)).

## What is kept, and for how long

- **The sign-in or token**, encrypted, until the person disconnects or deletes the account.
- **The GitHub login, the display name, when it was linked and the allowed repositories**, with the connection. Also the
  branch that work started from, when that is not the default branch.
- **A sign-in under way**, encrypted: 10 minutes to approve it at GitHub, 5 to finish it here.
- **What the cards and replies show** (names, file paths, commands, the end of a run's output), in the chat.
- **No copy of the repository.** Files are read when they are needed.

Disconnecting takes an app sign-in back at GitHub too, and so does replacing it with a pasted token. A pasted token is
only forgotten here: the person made it, and deletes it on GitHub.

## When something goes wrong

Every refusal has a plain sentence and a code (`httpErrors.ts`; the sign-in's are in `routes/connectors.ts` and in the
[setup guide](../connectors/github-setup.md#if-something-is-wrong)).

| Status | Code | Meaning |
|---|---|---|
| 401 | from the connector | GitHub no longer accepts the sign-in. The connection is marked expired, and the page or a card in the chat asks to connect again. The allowed repositories stay. |
| 403 | `forbidden` | The account may not do this. |
| 404 | `not_found` | No such repository, branch or file, or this account cannot see it. |
| 409 | `needs_approval`, `conflict`, `archived`, `empty_repo`, `actions_disabled` | Something has to happen first. |
| 422 | `invalid` | The request itself is not right. |
| 429 | `rate_limited` | GitHub asks to wait; `Retry-After` says how long. |
| 502 | `unavailable` | GitHub did not answer. |

## Tests

No test calls GitHub. `server/src/connectors/github/github.fake.ts` is an in-memory GitHub that the engine runs against.

```bash
npx vitest run server/src/connectors server/src/routes/connectorsGithub.test.ts server/src/routes/chat.repoWork.test.ts \
  server/src/ai/tools/github.test.ts server/src/ai/tools/github.engine.test.ts server/src/ai/chatIntent.repo.test.ts \
  server/src/ai/chatIntent.repoTable.test.ts server/src/ai/chatIntent.test.ts server/src/ai/longTurn.test.ts \
  server/src/ai/chat.longTurn.test.ts server/src/routes/connectorsSignIn.test.ts shared/github.test.ts
npx vitest run components/chat/artifacts/GithubActionCard.test.tsx components/chat/artifacts/GithubWorkCards.test.tsx \
  components/chat/artifacts/githubCards.test.ts components/connectors components/account/GithubAccountCard.test.tsx \
  components/chat/AIChatPlatform.repoWork.test.ts services/githubApi.test.ts services/connectorSignIn.test.ts \
  App.signInReturn.test.tsx
```

What they hold, among other things: the rules table above, the sign-in and both kinds of token, one refresh at a time,
each step of a run including the ones that fail, the cards' once-only rule, and that no free turn gets the tools.
