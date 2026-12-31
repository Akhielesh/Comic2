// The GitHub engine: one connected account, and everything the chat tools, the cards and the connector do with it.
// The rules it holds are listed in contract.ts; each is checked here, for every caller.

import {
  isGithubLink,
  newRepoName,
  parseRepoName,
  RUN_BRANCH_PREFIX,
  workBranchFor,
  type GithubActionRequest,
  type GithubActionResult,
  type GithubReviewedFile,
  type GithubRunArtifact,
  type GithubWorkspaceGrant
} from '../../../../shared/github.js';
import { logger } from '../../lib/logger.js';
import type { ConnectionRef } from '../types.js';
import { abortableSleep, createGithubClient, GithubHttpError, route, shortWords, type Sleep } from './client.js';
import {
  GithubError,
  GithubNeedsApprovalError,
  type GithubCommitInput,
  type GithubCommitResult,
  type GithubEngine,
  type GithubRunInput
} from './contract.js';
import { checkedFiles, checkedMessage, commitFiles, gitRepo, isSha, type CommitDone, type CommitPlan, type GitRepo } from './git.js';
import { createGrantBook, inTurn, type AllowedRepo } from './grants.js';
import { checkedBody, checkedNumber, checkedTitle, mergePull, openDraft, readPullDetail, readPullDiff } from './pulls.js';
import { listRepos, publicRepo, readActivity, readFiles, readRepo, readTree, repoNameOf, searchCode, toRepo, type RepoDetails } from './reading.js';
import { cancelRun, readRun, startRun, waitForRun, type RunContext } from './runs.js';
import { checkedRunPlan, isRunId, runBranchFor } from './workflowFile.js';

type ApprovedRequest = Exclude<GithubActionRequest, { kind: 'connect' }>;

/** A repository's description rarely changes between two steps of one turn. */
const REPO_REUSE_MS = 30_000;
/** All of an automation change is on the card, so it has to be short enough to read there. */
const MAX_REVIEW_CHARS = 200_000;
const MAX_WAIT_MS = 15 * 60_000;
/** Stopping a run is a few short requests, and nobody is waiting for them any more. */
const CANCEL_MS = 8_000;
/** How long after a repository was made its first commit may still be on its way. */
const NEW_REPO_MS = 10 * 60_000;

const invalid = (message: string): never => {
  throw new GithubError('invalid', message);
};

export const createGithubEngine = (input: {
  connection: ConnectionRef;
  getAccessToken: () => Promise<string>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: Sleep;
}): GithubEngine => {
  const { connection, signal } = input;
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? abortableSleep;
  const client = createGithubClient({ ...input, now, sleep });
  const grants = createGrantBook(connection);

  const known = new Map<string, { repo: RepoDetails; until: number }>();
  const details = async (value: unknown, fresh = false): Promise<RepoDetails> => {
    const key = repoNameOf(value).full.toLowerCase();
    const held = known.get(key);
    if (!fresh && held && held.until > now()) return held.repo;
    const repo = await readRepo(client, value);
    known.set(key, { repo, until: now() + REPO_REUSE_MS });
    return repo;
  };

  const gitOf = (repo: RepoDetails): GitRepo => gitRepo(client, repo.owner, repo.name);

  // --- Repositories without a commit ---------------------------------------------------------------------------------

  /** No commit yet. GitHub also says so for a moment after it made a repository. */
  const isEmpty = async (repo: RepoDetails): Promise<boolean> => {
    try {
      await gitOf(repo).head(repo.defaultBranch);
      return false;
    } catch (err) {
      if (err instanceof GithubError && err.problem === 'empty_repo') return true;
      throw err;
    }
  };

  /** Waits for a first commit that is on its way: usually a second or two, now and then much longer. */
  const firstCommit = async (repo: RepoDetails): Promise<boolean> => {
    for (let attempt = 1; ; attempt++) {
      if (await gitOf(repo).head(repo.defaultBranch).catch(() => null)) return true;
      if (attempt > 8) return false;
      await sleep(Math.min(500 * attempt, 3_000), signal);
    }
  };

  /** What the card that allows a repository asks for, down to the first commit an empty one needs. */
  const allowRequest = async (repo: RepoDetails): Promise<Extract<ApprovedRequest, { kind: 'allow_repo' }>> => {
    const empty = await isEmpty(repo).catch((err) => {
      if (err instanceof GithubError) return false;
      throw err;
    });
    return { kind: 'allow_repo', repo: repo.repo, private: repo.private, ...(empty ? { empty } : {}) };
  };

  /** Runs `work` in an allowed repository. One without a commit has nothing to branch from, and the person adds the first. */
  const withFirstCommit = async <T>(repo: RepoDetails, grant: GithubWorkspaceGrant, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (err) {
      if (!(err instanceof GithubError) || err.problem !== 'empty_repo') throw err;
      if (grant.createdHere && now() - Date.parse(grant.grantedAt) < NEW_REPO_MS && (await firstCommit(repo))) return work();
      throw new GithubNeedsApprovalError(
        { kind: 'allow_repo', repo: repo.repo, private: repo.private, empty: true },
        `${repo.repo} has no commit yet, so there is nothing to start from. The button on the card adds a README as its first commit; nothing has been done until then.`
      );
    }
  };

  /** The one commit that does not go to a work branch: a README with the repository's name, once its card has said so. */
  const addReadme = async (repo: RepoDetails): Promise<void> => {
    if (!(await isEmpty(repo))) return;
    try {
      // The only call GitHub takes for a repository without a commit; without a branch it makes the default one.
      await client.json('PUT', route`/repos/${repo.owner}/${repo.name}/contents/README.md`, {
        body: { message: 'Initial commit', content: Buffer.from(`# ${repo.name}\n`, 'utf8').toString('base64') },
        what: `the repository ${repo.repo}`
      });
    } catch (err) {
      // Somebody's own first commit came first, or only GitHub's answer was lost: it has one now either way.
      if (!(err instanceof GithubError) || (await isEmpty(repo))) throw err;
    }
    await firstCommit(repo);
  };

  // --- What the agent may write to ----------------------------------------------------------------------------------

  /** A repository that can be written to at all, before asking whether the person allowed it. */
  const changeable = (repo: RepoDetails): void => {
    if (repo.archived) throw new GithubError('archived', `${repo.repo} is archived, so nothing in it can change. Its owner can unarchive it on GitHub.`);
    if (!repo.canPush) throw new GithubError('forbidden', `This GitHub account can read ${repo.repo} but not push to it.`);
  };

  const allowed = async (value: unknown): Promise<AllowedRepo & { repo: RepoDetails }> => {
    const repo = await details(value);
    changeable(repo);
    const found = await grants.find(repo.id);
    if (!found) {
      throw new GithubNeedsApprovalError(
        await allowRequest(repo),
        `${repo.repo} has not been allowed yet. The person allows it once, with the button on the card.`
      );
    }
    return { repo, ...found };
  };

  /** A branch somebody named. A run's own branch holds that run's files and is about to go, so nothing starts from it or goes into it. */
  const namedBranch = (asked: unknown): string => {
    const name = typeof asked === 'string' ? asked.trim() : '';
    return name.startsWith(RUN_BRANCH_PREFIX) ? invalid(`${shortWords(name, 80)} is the temporary branch of one run. Name the branch that run was started from.`) : name;
  };

  /** The branch a change goes to, whatever name was asked for. */
  const branchFor = (repo: RepoDetails, grant: GithubWorkspaceGrant, asked: unknown): string => {
    const name = typeof asked === 'string' ? asked.trim() : '';
    if (grant.createdHere && (!name || name === repo.defaultBranch)) return repo.defaultBranch;
    const branch = workBranchFor(name);
    if (branch === repo.defaultBranch && !grant.createdHere) {
      return invalid(`${branch} is the default branch of ${repo.repo}, which only its people change. Use another branch name.`);
    }
    return branch;
  };

  // --- Commits ------------------------------------------------------------------------------------------------------

  /** Additions and deletions per file, from the commit itself. A commit that went through is never lost over them. */
  const withCounts = async (repo: RepoDetails, done: CommitDone): Promise<CommitDone['changes']> => {
    try {
      const commit = await client.json<{ files?: { filename?: string; additions?: number; deletions?: number }[] }>(
        'GET',
        route`/repos/${repo.owner}/${repo.name}/commits/${done.sha}`,
        { query: { per_page: 100 }, what: 'that commit' }
      );
      const byPath = new Map((commit?.files || []).map((f) => [f.filename, f]));
      return done.changes.map((change) => {
        const counted = byPath.get(change.path);
        return counted ? { ...change, additions: Number(counted.additions) || 0, deletions: Number(counted.deletions) || 0 } : change;
      });
    } catch {
      return done.changes;
    }
  };

  /**
   * Keeps where a new work branch starts, so that its pull request goes back there. Written right before the branch is
   * made, so a branch whose answer never came has it too, and answers what puts the note back as it was. When it cannot
   * be written only the note is missing, unless an older branch of this name left another one: then nothing is committed.
   */
  const noteStart = async (repo: RepoDetails, startOf: AllowedRepo['startOf'], plan: Pick<CommitPlan, 'branch' | 'baseBranch'>): Promise<(() => Promise<void>) | undefined> => {
    const from = plan.baseBranch === repo.defaultBranch ? null : plan.baseBranch;
    const before = startOf(plan.branch) ?? null;
    if (from === before) return undefined;
    const failed = (err: unknown) => logger.warn('github_branch_note_failed', { message: (err as Error)?.message });
    try {
      await grants.noteStart(repo.id, plan.branch, from);
    } catch (err) {
      failed(err);
      if (before !== null) throw new GithubError('unavailable', `Where ${plan.branch} starts could not be saved, so nothing was committed. Try again in a moment.`);
      return undefined;
    }
    return () => grants.noteStart(repo.id, plan.branch, before).catch(failed);
  };

  /** One commit at a time for each repository, so that two at once cannot both make the branch. */
  const committing = <T>(repo: unknown, work: () => Promise<T>): Promise<T> => inTurn(`commit ${repoNameOf(repo).full.toLowerCase()}`, work);

  const commitNow = async (asked: GithubCommitInput): Promise<GithubCommitResult> => {
    const files = checkedFiles(asked.files);
    const message = checkedMessage(asked.message);
    const { repo, grant, startOf } = await allowed(asked.repo);
    const branch = branchFor(repo, grant, asked.branch);
    const named = namedBranch(asked.baseBranch);
    const baseBranch = named || repo.defaultBranch;
    const plan: CommitPlan = {
      branch,
      baseBranch,
      defaultBranch: repo.defaultBranch,
      message,
      files,
      onNewBranch: () => noteStart(repo, startOf, { branch, baseBranch }),
      onAutomation: (whole: GithubReviewedFile[], { branchExists, brought }) => {
        const instead = brought.length ? ` To leave them as they are, start the branch from ${repo.defaultBranch}.` : '';
        if (whole.reduce((n, f) => n + (f.content?.length ?? 0), 0) > MAX_REVIEW_CHARS) {
          return invalid(`A change to the files GitHub runs by itself is shown to the person in full first, and this commit is too long for that. Commit the other files on their own.${instead}`);
        }
        throw new GithubNeedsApprovalError(
          {
            kind: 'commit_automation',
            repo: repo.repo,
            branch,
            ...(!branchExists && baseBranch !== repo.defaultBranch ? { baseBranch } : {}),
            message,
            files: whole
          },
          `${
            brought.length
              ? `A branch that starts from ${baseBranch} gets other files that GitHub runs by itself than ${repo.defaultBranch} has (${brought.slice(0, 3).join(', ')}).`
              : 'This changes files that GitHub runs by itself.'
          } The person reads them on the card and presses the button; nothing has been committed.${instead}`
        );
      }
    };
    const done = await withFirstCommit(repo, grant, () => commitFiles(gitOf(repo), plan, sleep, signal));
    // A work branch that was there before started where the note says. Without one it is not known, and not claimed.
    const startedFrom = branch === repo.defaultBranch ? branch : done.branchCreated ? baseBranch : named || startOf(branch);
    return {
      repo: publicRepo(repo),
      branch,
      ...(startedFrom ? { baseBranch: startedFrom } : {}),
      sha: done.sha,
      message,
      changes: await withCounts(repo, done),
      branchCreated: done.branchCreated
    };
  };

  const commit = async (asked: GithubCommitInput): Promise<GithubCommitResult> => committing(asked.repo, () => commitNow(asked));

  // --- Runs ---------------------------------------------------------------------------------------------------------

  const runContext = (repo: RepoDetails): RunContext => ({
    client,
    git: gitOf(repo),
    owner: repo.owner,
    name: repo.name,
    connectionId: connection.id,
    now,
    sleep,
    signal
  });

  const cancel = async (asked: { repo: string; runId: string }): Promise<void> => {
    // The turn's own signal may have fired by now, so these requests go by a short time limit of their own.
    const limit = AbortSignal.timeout(CANCEL_MS);
    try {
      if (!isRunId(asked.runId)) return;
      const own = createGithubClient({ ...input, now, sleep, signal: limit });
      const repo = known.get(repoNameOf(asked.repo).full.toLowerCase())?.repo ?? (await readRepo(own, asked.repo));
      if (!(await grants.find(repo.id))) return;
      await cancelRun({ ...runContext(repo), client: own, git: gitRepo(own, repo.owner, repo.name), signal: limit }, asked.runId);
    } catch (err) {
      logger.info('github_run_cancel_failed', { message: (err as Error)?.message });
    }
  };

  /** Runs started by this engine, so that one GitHub cannot show for a moment still says what it runs. */
  const started = new Map<string, GithubRunArtifact>();

  const start = async (asked: GithubRunInput): Promise<GithubRunArtifact> => {
    const plan = checkedRunPlan(asked);
    const { repo, grant } = await allowed(asked.repo);
    const git = gitOf(repo);
    // Running reads the code, so any branch will do; what is written is only the run's own branch.
    const name = namedBranch(asked.branch);
    const tries = [...new Set([...(name ? [name] : []), branchFor(repo, grant, name), ...(name ? [] : [repo.defaultBranch])])];
    return withFirstCommit(repo, grant, async () => {
      for (const branch of tries) {
        const sha = await git.head(branch);
        if (!sha) continue;
        const run = await startRun(runContext(repo), plan, { branch, sha }, (runId) => cancel({ repo: repo.repo, runId }));
        started.set(run.runId, run);
        return run;
      }
      throw new GithubError('not_found', `There is no branch ${name || repo.defaultBranch} in ${repo.repo}.`);
    });
  };

  const read = async (asked: { repo: string; runId: string }): Promise<GithubRunArtifact> => {
    const repo = await details(asked.repo);
    return readRun(runContext(repo), asked.runId, async () => (await grants.find(repo.id)) !== null);
  };

  // --- What a person pressed the button for --------------------------------------------------------------------------

  const link = (path: string): string => {
    const url = `https://github.com/${path}`;
    return isGithubLink(url) ? url : 'https://github.com';
  };

  const keepGrant = async (repo: RepoDetails, createdHere: boolean): Promise<void> => {
    await grants.add({ repoId: repo.id, repo: repo.repo, createdHere, grantedAt: new Date(now()).toISOString() });
  };

  const createRepo = async (request: Extract<ApprovedRequest, { kind: 'create_repo' }>): Promise<GithubActionResult> => {
    const name = newRepoName(request.name);
    if (!name || name !== request.name) return invalid('A repository name has only letters, digits, dots, dashes and underscores.');
    if (typeof request.private !== 'boolean') return invalid('Say whether the repository is private or public.');
    const owner = typeof request.owner === 'string' ? request.owner.trim() : '';
    if (owner && !parseRepoName(`${owner}/${name}`)) return invalid('That is not the name of a GitHub account or organisation.');
    const own = !owner || owner.toLowerCase() === connection.accountIdentifier.toLowerCase();
    let made: RepoDetails;
    try {
      made = toRepo(
        await client.json('POST', own ? '/user/repos' : route`/orgs/${owner}/repos`, {
          body: { name, description: shortWords(request.description, 350), private: request.private, auto_init: true },
          what: own ? 'your account' : `the organisation ${owner}`
        })
      );
    } catch (err) {
      if (err instanceof GithubHttpError && err.status === 422 && /already exists/i.test(err.detail)) {
        throw new GithubError('conflict', `There already is a repository named ${name} in ${own ? 'this account' : owner}. Choose another name.`);
      }
      throw err;
    }
    try {
      await keepGrant(made, true);
    } catch {
      // The repository exists; only DreamStream's note about it failed. Trying once more beats an error about a thing that worked.
      await sleep(500, signal);
      await keepGrant(made, true);
    }
    // The agent usually writes right away. A commit waits for it once more, so what is still missing then is no fault here.
    await firstCommit(made);
    return { kind: 'create_repo', repo: made.repo, htmlUrl: link(made.repo), branch: made.defaultBranch };
  };

  const approve = async (request: ApprovedRequest): Promise<GithubActionResult> =>
    request?.kind === 'commit_automation' ? committing(request.repo, () => approveNow(request)) : approveNow(request);

  const approveNow = async (request: ApprovedRequest): Promise<GithubActionResult> => {
    // This arrives over HTTP: the types above say what it should be, not what it is.
    switch (request?.kind) {
      case 'create_repo':
        return createRepo(request);

      case 'allow_repo': {
        const repo = await details(request.repo, true);
        changeable(repo);
        // Only when the card said so. Without that the next change asks for it on a card of its own.
        if (request.empty === true) await addReadme(repo);
        await keepGrant(repo, false);
        return { kind: 'allow_repo', repo: repo.repo, htmlUrl: link(repo.repo), branch: repo.defaultBranch };
      }

      case 'merge_pull': {
        const number = checkedNumber(request.number);
        if (!isSha(request.headSha) || typeof request.baseBranch !== 'string' || !request.baseBranch) return invalid('This card does not say which commit to merge, or where.');
        const repo = await details(request.repo, true);
        changeable(repo);
        const { sha } = await mergePull(
          client,
          repo,
          {
            number,
            headSha: request.headSha,
            baseBranch: request.baseBranch,
            automationPaths: Array.isArray(request.automationPaths) ? request.automationPaths : [],
            filesTruncated: request.filesTruncated === true
          },
          sleep,
          signal
        );
        return { kind: 'merge_pull', repo: repo.repo, htmlUrl: link(`${repo.repo}/pull/${number}`), number, branch: request.baseBranch, ...(isSha(sha) ? { sha } : {}) };
      }

      case 'create_issue': {
        const title = checkedTitle(request.title, 'issue');
        const body = checkedBody(request.body, 'issue');
        const repo = await details(request.repo, true);
        const made = await client.json<{ number?: number }>('POST', route`/repos/${repo.owner}/${repo.name}/issues`, {
          body: { title, body },
          what: `the repository ${repo.repo}`
        });
        const number = checkedNumber(made?.number);
        return { kind: 'create_issue', repo: repo.repo, htmlUrl: link(`${repo.repo}/issues/${number}`), number };
      }

      case 'commit_automation': {
        const message = checkedMessage(request.message);
        const reviewed = Array.isArray(request.files) ? request.files : [];
        const files = checkedFiles(
          reviewed.map((f) => (f?.content === null ? { path: f.path, action: 'delete' } : { path: f?.path, action: 'write', content: f?.content }))
        );
        // What lands is what was read on the card, to the letter.
        if (files.some((f, i) => f.path !== reviewed[i].path) || message !== request.message) return invalid('This card’s files are not written the way GitHub keeps them. Ask for a new card.');
        const { repo, grant, startOf } = await allowed(request.repo);
        const branch = branchFor(repo, grant, request.branch);
        if (branch !== request.branch) return invalid(`Commits from here cannot go to ${shortWords(request.branch, 80) || 'that branch'} in ${repo.repo}.`);
        const baseBranch = namedBranch(request.baseBranch) || repo.defaultBranch;
        const plan: CommitPlan = {
          branch,
          baseBranch,
          defaultBranch: repo.defaultBranch,
          message,
          files,
          onNewBranch: () => noteStart(repo, startOf, { branch, baseBranch })
        };
        const { sha } = await commitFiles(gitOf(repo), plan, sleep, signal);
        return { kind: 'commit_automation', repo: repo.repo, htmlUrl: link(`${repo.repo}/commit/${sha}`), branch, sha };
      }

      default:
        return invalid('This is not something a GitHub card can ask for.');
    }
  };

  return {
    account: connection.accountIdentifier,
    connectionId: connection.id,

    listRepos: async (asked = {}) => (await listRepos(client, asked)).map(publicRepo),
    repo: async (value) => publicRepo(await details(value)),
    tree: async (asked) => {
      const repo = await details(asked.repo);
      return readTree(client, gitOf(repo), repo, asked);
    },
    read: async (asked) => {
      const repo = await details(asked.repo);
      return readFiles(client, gitOf(repo), repo, asked);
    },
    search: async (asked) => searchCode(client, await details(asked.repo), asked),
    activity: async (asked) => readActivity(client, await details(asked.repo)),
    pull: async (asked) => readPullDetail(client, await details(asked.repo), asked.number),
    pullDiff: async (asked) => readPullDiff(client, await details(asked.repo), asked.number),

    workspaces: () => grants.list(),
    commit,

    async openPull(asked) {
      const { repo, grant, startOf } = await allowed(asked.repo);
      const branch = branchFor(repo, grant, asked.branch);
      if (branch === repo.defaultBranch) {
        return invalid(`These changes are already on ${branch}, the default branch. Commit to another branch to propose them in a pull request.`);
      }
      const into = namedBranch(asked.baseBranch);
      if (into === branch) return invalid(`${branch} cannot be proposed for itself. Name the branch it should go into.`);
      return withFirstCommit(repo, grant, async () => {
        const git = gitOf(repo);
        if (!(await git.head(branch))) throw new GithubError('not_found', `There is no branch ${branch} in ${repo.repo} yet. Commit to it first.`);
        if (into && !(await git.head(into))) throw new GithubError('not_found', `There is no branch ${shortWords(into, 80)} in ${repo.repo} for this pull request to go into.`);
        return openDraft(client, git, repo, { branch, baseBranch: into || undefined, startedFrom: startOf(branch), title: asked.title, body: asked.body });
      });
    },

    startRun: start,
    readRun: read,
    async waitForRun(asked) {
      if (!isRunId(asked.runId)) return invalid('That is not the id of a run started from here.');
      const unread: GithubRunArtifact = started.get(asked.runId) ?? {
        connectionId: connection.id,
        repo: repoNameOf(asked.repo).full,
        runId: asked.runId,
        branch: runBranchFor(asked.runId),
        status: 'queued',
        commands: [],
        steps: []
      };
      const maxMs = Math.min(MAX_WAIT_MS, Math.max(0, Number(asked.maxMs) || 0));
      return waitForRun({ now, sleep, signal }, maxMs, () => read(asked), unread);
    },

    cancelRun: cancel,
    approve,
    revokeWorkspace: (repoId) => (Number.isSafeInteger(repoId) ? grants.remove(repoId) : grants.list())
  };
};
