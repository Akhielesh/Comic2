// Runs of the person's code on their own GitHub Actions.
//
// A run is one commit on a branch of its own (dreamstream-run/<id>): the code as it is on the work branch, with the
// repository's own workflows taken out and one generated workflow put in. GitHub starts it because the branch was
// pushed. Reading the finished run deletes the branch; whatever is left over is swept when the next run starts.

import {
  RUN_BRANCH_PREFIX,
  isRunFinished,
  type GithubRunArtifact,
  type GithubRunStatus,
  type GithubRunStep
} from '../../../../shared/github.js';
import { logger } from '../../lib/logger.js';
import { ConnectorAuthError } from '../types.js';
import { route, shortWords, type GithubClient, type Sleep } from './client.js';
import { GithubError } from './contract.js';
import type { GitRepo, NewTreeEntry } from './git.js';
import { readLogTail } from './log.js';
import {
  RUN_WORKFLOW_PATH,
  isRunId,
  newRunId,
  noteInMessage,
  runBranchFor,
  runFiles,
  runIdOfBranch,
  runMessage,
  runStartedMs,
  type RunNote,
  type RunPlan
} from './workflowFile.js';

/** GitHub starts a run within seconds of the push. After this long it has not taken it at all. */
const START_WAIT_MS = 75_000;
const LOG_TIMEOUT_MS = 45_000;
/** Without its branch nothing will start it any more; a branch made a moment ago may just not show yet. */
const GONE_AFTER_MS = 10_000;
const SWEEP_AFTER_MS = 6 * 60 * 60_000;
const SWEEP_AT_MOST = 10;

const OFF = 'GitHub Actions is turned off for this repository. Turn it on in the repository’s settings on GitHub, under Actions.';
const NOT_TAKEN =
  'GitHub did not start this run. Actions may be turned off for the repository, or the account’s Actions allowance may be used up.';

export interface RunContext {
  client: GithubClient;
  git: GitRepo;
  owner: string;
  name: string;
  connectionId: string;
  now: () => number;
  sleep: Sleep;
  signal?: AbortSignal;
}

const repoPath = (ctx: RunContext): string => route`/repos/${ctx.owner}/${ctx.name}`;

const shownRun = (ctx: RunContext, runId: string, note: RunNote | null): GithubRunArtifact => ({
  connectionId: ctx.connectionId,
  repo: ctx.git.full,
  runId,
  branch: note?.branch ?? runBranchFor(runId),
  ...(note ? { commitSha: note.sha } : {}),
  status: 'queued',
  commands: note?.commands ?? [],
  ...(note?.environment ? { environment: note.environment } : {}),
  steps: []
});

// --- Starting -----------------------------------------------------------------------------------------------------

/** Whether the repository has Actions turned off. Unknown (a token without that permission) counts as on. */
const actionsAreOff = async (ctx: RunContext): Promise<boolean> => {
  try {
    const state = await ctx.client.json<{ enabled?: boolean }>('GET', `${repoPath(ctx)}/actions/permissions`);
    return state?.enabled === false;
  } catch (err) {
    if (err instanceof GithubError && err.problem !== 'rate_limited') return false;
    throw err;
  }
};

/** Takes away run branches nobody came back for. Only names that are exactly ours, and never at the run's expense. */
export const sweepRunBranches = async (ctx: RunContext): Promise<void> => {
  try {
    const old = (await ctx.git.branchesStarting(RUN_BRANCH_PREFIX))
      .filter((branch) => {
        const id = runIdOfBranch(branch);
        return id !== null && ctx.now() - runStartedMs(id) > SWEEP_AFTER_MS;
      })
      .slice(0, SWEEP_AT_MOST);
    await Promise.allSettled(old.map((branch) => ctx.git.deleteBranch(branch)));
  } catch (err) {
    logger.info('github_run_sweep_skipped', { message: (err as Error)?.message });
  }
};

/**
 * Pushes the run's branch, which is what starts it. When the answer does not come back GitHub may have done it all the
 * same: a run that is there is gone on with, and one that nobody would hear of is stopped with `abandon`.
 */
const pushRun = async (ctx: RunContext, runId: string, commit: string, abandon: (runId: string) => Promise<void>): Promise<void> => {
  const branch = runBranchFor(runId);
  try {
    await ctx.git.createBranch(branch, commit);
  } catch (err) {
    const lost = err instanceof GithubError && err.problem === 'unavailable';
    if (lost && (await ctx.git.head(branch).catch(() => null)) === commit) return;
    const stopped = ctx.signal?.aborted === true;
    if (lost || stopped) await abandon(runId);
    throw stopped ? new DOMException('Aborted', 'AbortError') : err;
  }
};

/** `abandon` cancels a run and takes its branch away, by a time limit of its own. It never throws. */
export const startRun = async (
  ctx: RunContext,
  plan: RunPlan,
  from: { branch: string; sha: string },
  abandon: (runId: string) => Promise<void>
): Promise<GithubRunArtifact> => {
  const { treeSha } = await ctx.git.commit(from.sha);
  const files = await ctx.git.files(treeSha);
  if (plan.directory && (await files.find(plan.directory))?.type !== 'tree') {
    throw new GithubError('invalid', `There is no folder ${plan.directory} on ${from.branch}.`);
  }
  if (await actionsAreOff(ctx)) throw new GithubError('actions_disabled', OFF);

  const runId = newRunId(ctx.now());
  // The repository's own workflows would start on this push as well, with its secrets.
  const own = await files.under('.github/workflows');
  if (own.truncated) throw new GithubError('invalid', `${ctx.git.full} has more files under .github/workflows than GitHub lists at once, so they cannot be left out of a run.`);
  const added = runFiles(runId, plan);
  const entries: NewTreeEntry[] = [
    ...own.entries
      .filter((e) => e.type !== 'tree' && !added.some((f) => f.path === e.path))
      .map((e): NewTreeEntry => ({ path: e.path, mode: '100644', type: 'blob', sha: null })),
    ...added.map((f): NewTreeEntry => ({ path: f.path, mode: '100644', type: 'blob', content: f.content }))
  ];
  const note: RunNote = { ...plan, branch: from.branch, sha: from.sha };
  const commit = await ctx.git.writeCommit(runMessage(runId, note), await ctx.git.writeTree(treeSha, entries), from.sha);
  await pushRun(ctx, runId, commit, abandon);
  await sweepRunBranches(ctx);
  return { ...shownRun(ctx, runId, note), startedAt: new Date(runStartedMs(runId)).toISOString() };
};

// --- Reading ------------------------------------------------------------------------------------------------------

interface ActionsRun {
  id: number;
  path?: string;
  status?: string | null;
  conclusion?: string | null;
  head_sha?: string;
  html_url?: string;
  created_at?: string;
  run_started_at?: string;
  updated_at?: string;
  head_commit?: { message?: string } | null;
}

interface ActionsStep {
  name?: string;
  status?: string;
  conclusion?: string | null;
}

interface ActionsJob {
  id: number;
  status?: string;
  conclusion?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  steps?: ActionsStep[];
}

/** Actions' own steps around ours. */
const HOUSEKEEPING_RE = /^(?:Set up job|Complete job|Stop containers|Pre |Post )/i;

export const plainSteps = (steps: ActionsStep[] | undefined): GithubRunStep[] =>
  (steps || [])
    .filter((step) => step.name && !HOUSEKEEPING_RE.test(step.name))
    .map((step) => ({
      name: /^Initialize containers$/i.test(step.name as string) ? 'Start the services' : shortWords(step.name, 80),
      status:
        step.status === 'in_progress'
          ? 'running'
          : step.status !== 'completed'
            ? 'waiting'
            : step.conclusion === 'success' || step.conclusion === 'neutral'
              ? 'passed'
              : step.conclusion === 'skipped'
                ? 'skipped'
                : 'failed'
    }));

const msOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN);

const statusOf = (run: ActionsRun, job: ActionsJob | undefined, note: RunNote | null): GithubRunStatus => {
  if (run.status !== 'completed') return run.status === 'in_progress' ? 'running' : 'queued';
  if (run.conclusion === 'success') return 'passed';
  if (run.conclusion === 'timed_out') return 'timed_out';
  if (run.conclusion === 'cancelled') {
    // GitHub calls a job it stopped at its time limit "cancelled"; how long it ran tells the two apart.
    const ran = msOf(job?.completed_at) - msOf(job?.started_at);
    return note && ran >= note.timeoutMinutes * 60_000 - 5_000 ? 'timed_out' : 'cancelled';
  }
  // Refused before any step ran: a payment problem, a spending limit, or a rule about which actions are allowed.
  if (!job || !job.steps?.length) return 'not_started';
  return 'failed';
};

/** GitHub's own reason on a job it refused to start, where the token may read it. */
const refusalReason = async (ctx: RunContext, job: ActionsJob | undefined): Promise<string> => {
  if (!job) return `${NOT_TAKEN} The organisation may also not allow the actions this run uses.`;
  try {
    const notes = await ctx.client.json<{ message?: string }[]>('GET', `${repoPath(ctx)}${route`/check-runs/${job.id}/annotations`}`);
    const words = shortWords(notes?.find((n) => n.message)?.message, 300);
    if (words) return `GitHub did not start this run: ${words}`;
  } catch (err) {
    if (!(err instanceof GithubError)) throw err;
  }
  return NOT_TAKEN;
};

const findRun = async (ctx: RunContext, runId: string): Promise<ActionsRun | undefined> => {
  const found = await ctx.client.json<{ workflow_runs?: ActionsRun[] }>('GET', `${repoPath(ctx)}/actions/runs`, {
    query: { branch: runBranchFor(runId), event: 'push', per_page: 10 },
    what: `the runs of ${ctx.git.full}`
  });
  return found?.workflow_runs?.find((run) => !run.path || run.path.split('@')[0] === RUN_WORKFLOW_PATH);
};

const noteOf = async (ctx: RunContext, message: string | undefined, sha: string | null | undefined): Promise<RunNote | null> => {
  const note = noteInMessage(message);
  if (note || !sha) return note;
  try {
    return noteInMessage((await ctx.git.commit(sha)).message);
  } catch (err) {
    if (err instanceof GithubError && err.problem === 'not_found') return null;
    throw err;
  }
};

/** The end of the job's output. GitHub can take a few seconds to hand a log over after the job ended. */
const readOutput = async (ctx: RunContext, job: ActionsJob): Promise<Pick<GithubRunArtifact, 'logTail' | 'logTruncated' | 'message'>> => {
  const path = `${repoPath(ctx)}${route`/actions/jobs/${job.id}/logs`}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const tail = await ctx.client.download(path, LOG_TIMEOUT_MS, (res) => readLogTail(res), 'the output of this run');
      return { logTail: tail.text, logTruncated: tail.truncated };
    } catch (err) {
      if (!(err instanceof GithubError) || err.problem === 'rate_limited') throw err;
      if (attempt >= 3 || err.problem === 'forbidden') return { message: 'The output could not be read from here. Open the run on GitHub to see it.' };
      await ctx.sleep(1_500 * attempt, ctx.signal);
    }
  }
};

export const readRun = async (ctx: RunContext, runId: string, mayTidy: () => Promise<boolean>): Promise<GithubRunArtifact> => {
  if (!isRunId(runId)) throw new GithubError('invalid', 'That is not the id of a run started from here.');
  const tidy = async (): Promise<void> => {
    try {
      if (await mayTidy()) await ctx.git.deleteBranch(runBranchFor(runId));
    } catch {
      // Already gone, or GitHub is busy: the next run's sweep takes it.
    }
  };

  const run = await findRun(ctx, runId);
  if (!run) {
    const head = await ctx.git.head(runBranchFor(runId));
    const seen = { ...shownRun(ctx, runId, await noteOf(ctx, undefined, head)), startedAt: new Date(runStartedMs(runId)).toISOString() };
    if (ctx.now() - runStartedMs(runId) < (head ? START_WAIT_MS : GONE_AFTER_MS)) return seen;
    const message = !head ? 'This run is no longer on GitHub.' : (await actionsAreOff(ctx)) ? OFF : NOT_TAKEN;
    if (head) await tidy();
    return { ...seen, status: 'not_started', message };
  }

  const jobs = await ctx.client.json<{ jobs?: ActionsJob[] }>('GET', `${repoPath(ctx)}${route`/actions/runs/${run.id}/jobs`}`, {
    query: { per_page: 10 },
    what: 'this run'
  });
  const job = jobs?.jobs?.[0];
  const note = await noteOf(ctx, run.head_commit?.message, run.head_sha);
  const status = statusOf(run, job, note);
  const artifact: GithubRunArtifact = {
    ...shownRun(ctx, runId, note),
    status,
    steps: plainSteps(job?.steps),
    htmlUrl: `https://github.com/${ctx.git.full}/actions/runs/${run.id}`,
    startedAt: job?.started_at || run.run_started_at || run.created_at || new Date(runStartedMs(runId)).toISOString()
  };
  if (!isRunFinished(status)) return artifact;

  artifact.finishedAt = job?.completed_at || run.updated_at;
  if (status === 'not_started') artifact.message = await refusalReason(ctx, job);
  else if (job) Object.assign(artifact, await readOutput(ctx, job));
  await tidy();
  return artifact;
};

// --- Stopping -----------------------------------------------------------------------------------------------------

/** GitHub lists a run a few seconds after the push, so one that is not there yet is looked for twice more. */
const LATE_LOOKS_MS = [0, 2_000, 3_000];

/** Cancels a run and takes its branch away. The caller limits the time and decides what a fault means. */
export const cancelRun = async (ctx: RunContext, runId: string): Promise<void> => {
  const stop = async (): Promise<void> => {
    for (const pause of LATE_LOOKS_MS) {
      if (pause) await ctx.sleep(pause, ctx.signal);
      const run = await findRun(ctx, runId).catch(() => undefined);
      if (!run) continue;
      if (run.status !== 'completed') await ctx.client.json('POST', `${repoPath(ctx)}${route`/actions/runs/${run.id}/cancel`}`, { what: 'this run' });
      return;
    }
  };
  const removeBranch = (): Promise<void> => ctx.git.deleteBranch(runBranchFor(runId));
  // Side by side: without its branch a run that has not started yet never will, however long the first part takes.
  const [stopped, first] = await Promise.allSettled([stop(), removeBranch()]);
  // A push whose answer nobody waited for can arrive after the first try.
  const [gone] = first.status === 'rejected' ? await Promise.allSettled([removeBranch()]) : [first];
  const fault = [stopped, gone].find((r) => r.status === 'rejected');
  if (fault) throw (fault as PromiseRejectedResult).reason;
};

// --- Waiting ------------------------------------------------------------------------------------------------------

/** Seconds between looks; the last one repeats. */
const LOOKS = [2, 3, 3, 4, 5, 6, 8, 10];

/**
 * readRun until it finishes or the time is up. Once there is a state to show, a fault that may pass (or the person
 * pressing Stop) ends the wait with that state instead of an error; the card goes on from there.
 */
export const waitForRun = async (
  ctx: Pick<RunContext, 'now' | 'sleep' | 'signal'>,
  maxMs: number,
  read: () => Promise<GithubRunArtifact>,
  unread: GithubRunArtifact
): Promise<GithubRunArtifact> => {
  const until = ctx.now() + Math.max(0, maxMs);
  let last: GithubRunArtifact | null = null;
  for (let look = 0; ; look++) {
    try {
      last = await read();
      if (isRunFinished(last.status)) return last;
    } catch (err) {
      if (err instanceof ConnectorAuthError) throw err;
      if (ctx.signal?.aborted) {
        if (last) return last;
        throw err;
      }
      const passing = err instanceof GithubError && (err.problem === 'unavailable' || err.problem === 'rate_limited');
      if (!passing) {
        if (last) return last;
        throw err;
      }
      // Asking again while GitHub says "wait" only makes the wait longer.
      if ((err as GithubError).problem === 'rate_limited') return last ?? unread;
    }
    const pause = LOOKS[Math.min(look, LOOKS.length - 1)] * 1_000;
    if (ctx.now() + pause > until) return last ?? unread;
    try {
      await ctx.sleep(pause, ctx.signal);
    } catch {
      return last ?? unread;
    }
  }
};
