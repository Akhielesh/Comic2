// What the GitHub engine offers the rest of the server. ai/tools/github.ts and connectors/connectors/github.ts are
// written against this and never call api.github.com themselves, so the rules below hold for every caller.
//
// THE RULES, enforced inside the engine and not in its callers:
//   - commit / openPull / startRun work only in a repository the person allowed (GithubWorkspaceGrant, kept in
//     user_connections.metadata.github.workspaces and matched by GitHub's repository id, never by name alone).
//   - A grant is written only by `approve`, which is reached only from the signed-in person's own click
//     (POST /api/connectors/connections/:id/mutate). No tool may call `approve`.
//   - In an allowed repository commits go to `dreamstream/*` branches; the default branch is open only when the
//     repository was created from here. Nothing is ever force-pushed.
//   - Files under .github/workflows and .github/actions are refused by `commit` (GithubNeedsApprovalError): they go
//     through `approve({ kind: 'commit_automation' })`. So does a new branch that starts with other such files than the
//     default branch has: the request then holds every one that differs, as it stands where the branch starts.
//   - Nothing starts from, or goes into, the branch of a run (`dreamstream-run/*`).
//   - `approve({ kind: 'merge_pull' })` merges the commit, into the branch, with the files GitHub runs by itself that
//     the card named, or not at all.
//   - What is noted about a work branch (metadata.github.branchStarts: where it started) says where its pull request goes
//     and nothing else. No rule here reads it as a permission.
//   - A repository without a commit gets its first one, a README, only from `approve` with a card that said so (`empty`).
//   - A token never reaches an error message, a log line, a tool result or a host other than api.github.com.

import type {
  GithubActionRequest,
  GithubActionResult,
  GithubFileChange,
  GithubRunArtifact,
  GithubRunEnvironment,
  GithubWorkspaceArtifact,
  GithubWorkspaceGrant
} from '../../../../shared/github.js';

export interface GithubRepo {
  id: number;
  repo: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  language: string | null;
  updatedAt: string | null;
  archived: boolean;
  /** The person can push to it. */
  canPush: boolean;
  /** Made from another repository: GitHub's code search leaves most of these out. */
  fork: boolean;
}

export interface GithubTree {
  repo: string;
  ref: string;
  commitSha: string;
  files: { path: string; size: number }[];
  /** The repository has more files than were returned. */
  truncated: boolean;
}

export type GithubFileRead =
  | { path: string; ok: true; text: string; size: number; startLine: number; endLine: number; totalLines: number }
  | { path: string; ok: false; reason: 'not_found' | 'binary' | 'too_large' | 'not_a_file' };

export interface GithubCodeMatch {
  path: string;
  /** Text around the match, as GitHub returns it. */
  fragments: string[];
}

export interface GithubPull {
  number: number;
  title: string;
  body: string;
  draft: boolean;
  state: 'open' | 'closed' | 'merged';
  head: string;
  headSha: string;
  base: string;
  author: string;
  mergeable: boolean | null;
}

/** What `pull` adds: which of its files GitHub runs by itself, so the merge card can name them. */
export interface GithubPullDetail extends GithubPull {
  automationPaths: string[];
  filesTruncated: boolean;
}

export interface GithubActivity {
  branches: string[];
  pulls: { number: number; title: string; draft: boolean; head: string; author: string }[];
  issues: { number: number; title: string; author: string }[];
  runs: { name: string; branch: string; status: string; conclusion: string | null; htmlUrl: string }[];
}

/** One change to one file. `edits` replace text that must occur exactly once, in order. */
export type GithubFileEdit =
  | { path: string; action: 'write'; content: string }
  | { path: string; action: 'edit'; edits: { find: string; replace: string }[] }
  | { path: string; action: 'delete' };

export interface GithubCommitInput {
  repo: string;
  /** Any words; the engine turns them into a branch the agent may write to. Absent: the grant's usual branch. */
  branch?: string;
  /** Where a new work branch starts. Absent: the default branch. */
  baseBranch?: string;
  message: string;
  files: GithubFileEdit[];
}

export interface GithubCommitResult {
  repo: GithubRepo;
  branch: string;
  /** Where the branch started, or the base that was named. Left out for a branch that was there before when nothing says where it started. */
  baseBranch?: string;
  sha: string;
  message: string;
  changes: GithubFileChange[];
  branchCreated: boolean;
}

export interface GithubRunInput {
  repo: string;
  branch?: string;
  commands: string[];
  environment?: GithubRunEnvironment;
  /** A folder of the repository to run in. */
  directory?: string;
  /** 1 to 20; default 10. */
  timeoutMinutes?: number;
}

export interface GithubEngine {
  readonly account: string;
  readonly connectionId: string;
  listRepos(input?: { query?: string; limit?: number }): Promise<GithubRepo[]>;
  repo(repo: string): Promise<GithubRepo>;
  tree(input: { repo: string; ref?: string; path?: string }): Promise<GithubTree>;
  read(input: { repo: string; ref?: string; files: { path: string; startLine?: number; endLine?: number }[] }): Promise<GithubFileRead[]>;
  search(input: { repo: string; query: string; limit?: number }): Promise<GithubCodeMatch[]>;
  activity(input: { repo: string }): Promise<GithubActivity>;
  pull(input: { repo: string; number: number }): Promise<GithubPullDetail>;
  pullDiff(input: { repo: string; number: number }): Promise<{ text: string; truncated: boolean }>;
  /** Repositories the person allowed, newest first. */
  workspaces(): Promise<GithubWorkspaceGrant[]>;
  commit(input: GithubCommitInput): Promise<GithubCommitResult>;
  /**
   * A draft pull request, or the open one this branch already has (updated, never a second one). Without `baseBranch` a
   * new one goes where the branch started, as far as that is known, else into the default branch.
   */
  openPull(input: { repo: string; branch: string; baseBranch?: string; title: string; body: string }): Promise<GithubPull>;
  /** When GitHub does not answer the start, the run goes on if it can be seen there, and is cancelled if it cannot. */
  startRun(input: GithubRunInput): Promise<GithubRunArtifact>;
  /** Where the run stands now. Reads the end of its output and removes its branch once it has finished. */
  readRun(input: { repo: string; runId: string }): Promise<GithubRunArtifact>;
  /** readRun until it finishes or `maxMs` has passed (then: its state at that moment, never an error). */
  waitForRun(input: { repo: string; runId: string; maxMs: number }): Promise<GithubRunArtifact>;
  /**
   * The person pressed stop: ask GitHub to cancel the run and remove its branch. Best effort within a few seconds, and
   * it does not follow the engine's own signal (which is already aborted by then). Never throws.
   */
  cancelRun(input: { repo: string; runId: string }): Promise<void>;
  /** The person pressed the button on a card. Never called for a model. */
  approve(request: Exclude<GithubActionRequest, { kind: 'connect' }>): Promise<GithubActionResult>;
  /** The person took a repository back. */
  revokeWorkspace(repoId: number): Promise<GithubWorkspaceGrant[]>;
}

/** The person has to press a button first; `request` is what their card asks. */
export class GithubNeedsApprovalError extends Error {
  constructor(readonly request: Exclude<GithubActionRequest, { kind: 'connect' }>, message: string) {
    super(message);
    this.name = 'GithubNeedsApprovalError';
  }
}

export type GithubProblem =
  | 'not_found'
  | 'forbidden'
  | 'rate_limited'
  | 'conflict'
  | 'invalid'
  | 'actions_disabled'
  | 'empty_repo'
  | 'archived'
  | 'unavailable';

/** Anything GitHub refused, in words a person or a model can act on. Carries no token and no raw response. */
export class GithubError extends Error {
  constructor(readonly problem: GithubProblem, message: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = 'GithubError';
  }
}

export type { GithubWorkspaceArtifact };
