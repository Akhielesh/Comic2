// GitHub in DreamStream: what the server and the client both have to agree on. Names, the branches the agent may
// write to, the links a card opens, and the data of the three GitHub cards.
//
// Pure: no I/O, no clock. The rules that protect a repository (which branch, which path) live here so the server that
// enforces them and the card that explains them can never say different things.

export const GITHUB_CONNECTOR_ID = 'github';

/** What the GitHub sign-in asks for: repositories, workflow files, and who the person is. Never `delete_repo`. */
export const GITHUB_OAUTH_SCOPES: readonly string[] = Object.freeze(['repo', 'workflow', 'read:user']);

/** In a repository the agent did not create it commits only to branches under this prefix. */
export const WORK_BRANCH_PREFIX = 'dreamstream/';
/** Short-lived branches that carry one run each; deleted when the run is read. */
export const RUN_BRANCH_PREFIX = 'dreamstream-run/';

/**
 * GitHub's own form for a fine-grained token, filled in with exactly what the tools use. Administration is what lets a
 * token create a repository; the person still picks which repositories it reaches and presses the button there.
 */
export const GITHUB_TOKEN_FORM_URL =
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'DreamStream',
    description: 'Lets DreamStream create repositories, write code, open pull requests and run it in GitHub Actions.',
    expires_in: '90',
    administration: 'write',
    contents: 'write',
    workflows: 'write',
    actions: 'write',
    pull_requests: 'write',
    issues: 'write'
  }).toString();

// --- Names --------------------------------------------------------------------------------------------------------

// The underscore is for accounts a company manages: GitHub names those person_company.
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** `owner/name` from what a person or a model writes: the pair itself, or a github.com link to the repository. */
export const parseRepoName = (value: unknown): { owner: string; name: string; full: string } | null => {
  if (typeof value !== 'string') return null;
  const text = value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/[?#].*$/, '');
  const [owner, rawName] = text.split('/');
  const name = (rawName || '').replace(/\.git$/i, '');
  if (!owner || !OWNER_RE.test(owner) || !REPO_RE.test(name) || name === '.' || name === '..') return null;
  return { owner, name, full: `${owner}/${name}` };
};

/** A name for a new repository: GitHub turns anything else into dashes, so the card shows the name it will really get. */
export const newRepoName = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .trim()
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^[-.]+|[-.]+$/g, '')
        .slice(0, 100)
    : '';

/** Git's own rules for a branch name (git check-ref-format), without the shapes nobody means to write. */
export const isBranchName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 200 &&
  /^[A-Za-z0-9._/#+-]+$/.test(value) &&
  !/^[-/.]|[/.]$|\.\.|\/\/|\/\.|\.lock(?:\/|$)/.test(value);

/** The agent's branch for a piece of work: `dreamstream/<a few words>`. */
export const workBranchFor = (value: unknown): string => {
  const raw = typeof value === 'string' ? value.trim() : '';
  const words = (raw.startsWith(WORK_BRANCH_PREFIX) ? raw.slice(WORK_BRANCH_PREFIX.length) : raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return `${WORK_BRANCH_PREFIX}${words || 'work'}`;
};

/** A path inside a repository, or null: relative, no `..`, nothing inside `.git`, no control characters. */
export const cleanRepoPath = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const path = value.trim().replace(/^\.\//, '').replace(/^\/+/, '');
  // eslint-disable-next-line no-control-regex
  if (!path || path.length > 400 || /[\u0000-\u001f\u007f\\]/.test(path)) return null;
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) return null;
  return path;
};

/**
 * Files GitHub runs by itself, with the repository's own secrets. A change to one always waits for the person, even in
 * a repository the agent may write to.
 */
export const isAutomationPath = (path: string): boolean => /^\.github\/(?:workflows|actions)\//i.test(path);

// --- Links --------------------------------------------------------------------------------------------------------

const pathOf = (branch: string): string => branch.split('/').map(encodeURIComponent).join('/');

export interface GithubLinks {
  /** The branch on github.com. */
  repo: string;
  /** VS Code in the browser (edit only). */
  editor: string;
  /** A cloud machine that runs the code: opens the person's own GitHub Codespaces. */
  codespace: string;
}

export const githubLinks = (repo: string, branch: string): GithubLinks => ({
  repo: `https://github.com/${repo}/tree/${pathOf(branch)}`,
  editor: `https://github.dev/${repo}/tree/${pathOf(branch)}`,
  codespace: `https://codespaces.new/${repo}/tree/${pathOf(branch)}?quickstart=1`
});

/** A link a card may open: GitHub's own pages only, whatever the data says. */
export const isGithubLink = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' && !url.username && !url.password && ['github.com', 'github.dev', 'codespaces.new'].includes(url.hostname)
    );
  } catch {
    return false;
  }
};

// --- Runs ---------------------------------------------------------------------------------------------------------

export const RUN_LANGUAGES = ['node', 'python', 'go', 'java'] as const;
export type RunLanguage = (typeof RUN_LANGUAGES)[number];
export const RUN_SERVICES = ['postgres', 'redis', 'mysql'] as const;
export type RunService = (typeof RUN_SERVICES)[number];

/** What a run needs on its machine. The runner itself is a fresh Ubuntu machine from GitHub. */
export interface GithubRunEnvironment {
  /** Language to version, e.g. `{ node: '22' }`. */
  languages?: Partial<Record<RunLanguage, string>>;
  services?: RunService[];
}

export type GithubRunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'cancelled' | 'timed_out' | 'not_started';

export const isRunFinished = (status: GithubRunStatus): boolean => status !== 'queued' && status !== 'running';

export interface GithubRunStep {
  name: string;
  status: 'waiting' | 'running' | 'passed' | 'failed' | 'skipped';
}

/** One run of the code on the person's own GitHub Actions (artifact `github_run`). */
export interface GithubRunArtifact {
  connectionId?: string;
  repo: string;
  /** The run's own id here: its branch is `dreamstream-run/<runId>`. */
  runId: string;
  branch: string;
  commitSha?: string;
  status: GithubRunStatus;
  commands: string[];
  environment?: GithubRunEnvironment;
  steps: GithubRunStep[];
  /** The run's page on GitHub, once GitHub has started it. */
  htmlUrl?: string;
  startedAt?: string;
  finishedAt?: string;
  /** The end of the output, cleaned of time stamps and colour codes. */
  logTail?: string;
  logTruncated?: boolean;
  /** Why it did not start, or could not be read, in plain words. */
  message?: string;
  density?: 'compact' | 'detailed';
}

// --- Cards --------------------------------------------------------------------------------------------------------

export interface GithubFileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  additions?: number;
  deletions?: number;
}

/** A repository the agent is working in, after it committed or opened a pull request (artifact `github_workspace`). */
export interface GithubWorkspaceArtifact {
  connectionId?: string;
  account?: string;
  repo: string;
  private?: boolean;
  branch: string;
  /** Where the branch started, or where its pull request goes. Left out when it is not known. */
  baseBranch?: string;
  commit?: { sha: string; message: string };
  changes: GithubFileChange[];
  pull?: { number: number; title: string; draft: boolean; state: 'open' | 'closed' | 'merged' };
  density?: 'compact' | 'detailed';
}

/** A file whose whole new text the person reads before it is committed. `null` content: the file is deleted. */
export interface GithubReviewedFile {
  path: string;
  content: string | null;
}

/** What a GitHub approval card asks for (artifact `github_action`). Nothing happens until the person presses its button. */
export type GithubActionRequest =
  | { kind: 'connect' }
  | { kind: 'create_repo'; name: string; owner?: string; description?: string; private: boolean }
  // `empty`: it has no commit yet, so allowing it also adds a first README (there is nothing to branch from until then).
  | { kind: 'allow_repo'; repo: string; private?: boolean; empty?: boolean }
  | {
      kind: 'merge_pull';
      repo: string;
      number: number;
      title: string;
      headSha: string;
      baseBranch: string;
      draft?: boolean;
      /** The files among its changes that GitHub runs by itself (isAutomationPath): the card names each one. */
      automationPaths?: string[];
      /** It changes more files than could be listed, so automationPaths may be incomplete: the card says so. */
      filesTruncated?: boolean;
    }
  | { kind: 'create_issue'; repo: string; title: string; body: string }
  // `baseBranch` only when the branch is new and starts somewhere other than the default branch: say so on the card.
  | { kind: 'commit_automation'; repo: string; branch: string; baseBranch?: string; message: string; files: GithubReviewedFile[] };

export interface GithubActionArtifact {
  /** The linked account's connection. Absent: GitHub is not connected yet, and the card connects it first. */
  connectionId?: string;
  account?: string;
  request: GithubActionRequest;
}

/** A repository the person allowed the agent to work in. */
export interface GithubWorkspaceGrant {
  /** GitHub's own number for the repository: a new repository that takes over an old name is not allowed by it. */
  repoId: number;
  repo: string;
  /** Made from here, so the agent may commit to its default branch. */
  createdHere: boolean;
  grantedAt: string;
}

/** What an approved action answers with (`POST /api/connectors/connections/:id/mutate`, `data`). */
export interface GithubActionResult {
  kind: Exclude<GithubActionRequest['kind'], 'connect'>;
  repo: string;
  /** The page to open: the repository, the pull request, the issue or the commit. */
  htmlUrl: string;
  branch?: string;
  number?: number;
  sha?: string;
}
