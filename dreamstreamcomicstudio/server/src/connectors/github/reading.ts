// Looking around on GitHub: repositories, files, code search and what is going on. Nothing here writes.

import { cleanRepoPath, parseRepoName, RUN_BRANCH_PREFIX } from '../../../../shared/github.js';
import { GithubHttpError, route, shortWords, type GithubClient } from './client.js';
import {
  GithubError,
  type GithubActivity,
  type GithubCodeMatch,
  type GithubFileRead,
  type GithubRepo,
  type GithubTree
} from './contract.js';
import { isSha, MAX_FILE_BYTES, textOf, type GitRepo, type TreeEntry } from './git.js';

const MAX_TREE_FILES = 5_000;
const MAX_READ_FILES = 40;
const REPO_PAGES = 5;
const SEARCH_FRAGMENT_CHARS = 500;

const invalid = (message: string): never => {
  throw new GithubError('invalid', message);
};

const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

// --- Repositories -------------------------------------------------------------------------------------------------

/** A repository as GitHub describes it, with the few fields only approvals need. */
export interface RepoDetails extends GithubRepo {
  owner: string;
  name: string;
  ownerType: string;
  mergeMethods: ('merge' | 'squash' | 'rebase')[];
}

export const toRepo = (raw: any): RepoDetails => {
  const parsed = parseRepoName(raw?.full_name);
  if (!parsed || !Number.isSafeInteger(raw.id)) throw new GithubError('unavailable', 'GitHub described this repository in a way DreamStream could not read.');
  return {
    id: raw.id,
    repo: parsed.full,
    owner: parsed.owner,
    name: parsed.name,
    ownerType: String(raw.owner?.type || ''),
    description: textOrNull(raw.description),
    private: raw.private === true,
    defaultBranch: textOrNull(raw.default_branch) ?? 'main',
    language: textOrNull(raw.language),
    updatedAt: textOrNull(raw.pushed_at) ?? textOrNull(raw.updated_at),
    archived: raw.archived === true || raw.disabled === true,
    canPush: raw.permissions?.push === true || raw.permissions?.admin === true || raw.permissions?.maintain === true,
    fork: raw.fork === true,
    // Shown only to people who can push; unknown means GitHub decides.
    mergeMethods: (['merge', 'squash', 'rebase'] as const).filter((m) => raw[m === 'merge' ? 'allow_merge_commit' : `allow_${m}_merge`] !== false)
  };
};

/** Only the contract's fields: the rest is the engine's own. */
export const publicRepo = ({ id, repo, description, private: isPrivate, defaultBranch, language, updatedAt, archived, canPush, fork }: RepoDetails): GithubRepo => ({
  id,
  repo,
  description,
  private: isPrivate,
  defaultBranch,
  language,
  updatedAt,
  archived,
  canPush,
  fork
});

export const repoNameOf = (value: unknown): { owner: string; name: string; full: string } => {
  const parsed = parseRepoName(value);
  return parsed ?? invalid('Write the repository as owner/name.');
};

export const readRepo = async (client: GithubClient, value: unknown): Promise<RepoDetails> => {
  const { owner, name, full } = repoNameOf(value);
  return toRepo(await client.json('GET', route`/repos/${owner}/${name}`, { what: `the repository ${full}` }));
};

/** For a list: one repository that cannot be read leaves only itself out. */
const repoOrNull = (raw: unknown): RepoDetails | null => {
  try {
    return toRepo(raw);
  } catch {
    return null;
  }
};

export const listRepos = async (client: GithubClient, input: { query?: string; limit?: number }): Promise<RepoDetails[]> => {
  const max = Math.min(100, Math.max(1, Math.trunc(Number(input.limit) || 30)));
  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 200) : '';
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const out: RepoDetails[] = [];
  for (let page = 1; page <= REPO_PAGES; page++) {
    const rows = await client.json<unknown[]>('GET', '/user/repos', { query: { sort: 'pushed', per_page: 100, page }, what: 'your repositories' });
    for (const row of rows || []) {
      const repo = repoOrNull(row);
      if (!repo) continue;
      const about = `${repo.repo} ${repo.description || ''} ${repo.language || ''}`.toLowerCase();
      if (words.every((word) => about.includes(word))) out.push(repo);
    }
    if ((rows || []).length < 100 || out.length >= max) break;
  }
  // A full name is also an answer when the repository is somebody else's public one.
  if (!out.length && query.includes('/') && parseRepoName(query)) {
    try {
      out.push(await readRepo(client, query));
    } catch (err) {
      if (!(err instanceof GithubError) || err.problem !== 'not_found') throw err;
    }
  }
  return out.slice(0, max);
};

// --- Files --------------------------------------------------------------------------------------------------------

/** The commit a branch, tag or commit name stands for. */
export const commitOf = async (client: GithubClient, repo: RepoDetails, ref: unknown): Promise<string> => {
  const name = ref === undefined || ref === null || ref === '' ? repo.defaultBranch : String(ref).trim();
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 255 || /[\u0000-\u0020\u007f]/.test(name)) return invalid('That is not the name of a branch, tag or commit.');
  const missing = () => new GithubError('not_found', `There is no branch, tag or commit named ${name} in ${repo.repo}.`);
  try {
    const { text } = await client.text(route`/repos/${repo.owner}/${repo.name}/commits/${name}`, 200, { accept: 'application/vnd.github.sha' });
    const sha = text.trim();
    if (!isSha(sha)) throw missing();
    return sha;
  } catch (err) {
    if (err instanceof GithubHttpError && (err.status === 404 || err.status === 422)) throw missing();
    throw err;
  }
};

export const readTree = async (
  client: GithubClient,
  git: GitRepo,
  repo: RepoDetails,
  input: { ref?: string; path?: string }
): Promise<GithubTree> => {
  const commitSha = await commitOf(client, repo, input.ref);
  const all = await git.files(commitSha);
  const wanted = typeof input.path === 'string' ? input.path.trim().replace(/\/+$/, '') : '';
  let entries: TreeEntry[] = [...all.entries.values()];
  let truncated = all.truncated;
  if (wanted && wanted !== '.' && wanted !== '/') {
    const path = cleanRepoPath(wanted) ?? invalid('That is not a path inside a repository.');
    const top = await all.find(path);
    if (!top) throw new GithubError('not_found', `There is no ${path} in ${repo.repo} at ${input.ref || repo.defaultBranch}.`);
    if (top.type === 'tree') ({ entries, truncated } = await all.under(path));
    else {
      entries = [top];
      truncated = false;
    }
  }
  const files = entries.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, size: e.size ?? 0 }));
  return {
    repo: repo.repo,
    ref: input.ref || repo.defaultBranch,
    commitSha,
    files: files.slice(0, MAX_TREE_FILES),
    truncated: truncated || files.length > MAX_TREE_FILES
  };
};

const lineNumber = (value: unknown): number | null => {
  const n = Math.trunc(Number(value));
  return value !== undefined && value !== null && Number.isFinite(n) && n > 0 ? n : null;
};

const readOne = async (
  git: GitRepo,
  entry: TreeEntry | null,
  asked: { path: string; startLine?: number; endLine?: number }
): Promise<GithubFileRead> => {
  const { path } = asked;
  if (!entry) return { path, ok: false, reason: 'not_found' };
  if (entry.type !== 'blob' || entry.mode === '120000') return { path, ok: false, reason: 'not_a_file' };
  if ((entry.size ?? 0) > MAX_FILE_BYTES) return { path, ok: false, reason: 'too_large' };
  const bytes = await git.blob(entry.sha);
  if (bytes.length > MAX_FILE_BYTES) return { path, ok: false, reason: 'too_large' };
  const text = textOf(bytes);
  if (text === null) return { path, ok: false, reason: 'binary' };
  const lines = text.split('\n');
  // The line break at the end of a file does not start another line.
  const totalLines = text === '' ? 0 : lines.length - (text.endsWith('\n') ? 1 : 0);
  const start = lineNumber(asked.startLine);
  const end = lineNumber(asked.endLine);
  if (start === null && end === null) return { path, ok: true, text, size: bytes.length, startLine: totalLines ? 1 : 0, endLine: totalLines, totalLines };
  const from = Math.min(start ?? 1, Math.max(1, totalLines));
  const to = Math.min(Math.max(end ?? totalLines, from), totalLines);
  return { path, ok: true, text: lines.slice(from - 1, to).join('\n'), size: bytes.length, startLine: totalLines ? from : 0, endLine: to, totalLines };
};

export const readFiles = async (
  client: GithubClient,
  git: GitRepo,
  repo: RepoDetails,
  input: { ref?: string; files: { path: string; startLine?: number; endLine?: number }[] }
): Promise<GithubFileRead[]> => {
  const asked = Array.isArray(input.files) ? input.files : [];
  if (!asked.length) return invalid('Name at least one file to read.');
  if (asked.length > MAX_READ_FILES) return invalid(`At most ${MAX_READ_FILES} files can be read at once.`);
  const all = await git.files(await commitOf(client, repo, input.ref));
  const out: GithubFileRead[] = new Array(asked.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let i = next++; i < asked.length; i = next++) {
      const path = cleanRepoPath(asked[i]?.path);
      out[i] = path
        ? await readOne(git, await all.find(path), { ...asked[i], path })
        : { path: String(asked[i]?.path ?? '').slice(0, 200), ok: false, reason: 'not_found' };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, asked.length) }, worker));
  return out;
};

// --- Search and activity ------------------------------------------------------------------------------------------

export const searchCode = async (client: GithubClient, repo: RepoDetails, input: { query: string; limit?: number }): Promise<GithubCodeMatch[]> => {
  // GitHub takes several `repo:` words as "any of these", so one in the query would widen the search past this repository.
  const query = String(input.query ?? '')
    .replace(/(^|\s)-?(?:repo|org|user|enterprise|fork):\S*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  if (!query) return invalid('Say what to look for in the code.');
  const found = await client.json<{ items?: any[] }>('GET', '/search/code', {
    // GitHub leaves forks out unless they are asked for, and even then finds only one with more stars than its original.
    query: { q: `${query} repo:${repo.repo}${repo.fork ? ' fork:true' : ''}`, per_page: Math.min(50, Math.max(1, Math.trunc(Number(input.limit) || 20))) },
    accept: 'application/vnd.github.text-match+json',
    what: 'that code'
  });
  return (found?.items || [])
    .filter((item) => item?.repository?.id === repo.id && typeof item.path === 'string')
    .map((item) => ({
      path: item.path,
      fragments: (Array.isArray(item.text_matches) ? item.text_matches : [])
        .map((m: { fragment?: unknown }) => String(m?.fragment ?? '').slice(0, SEARCH_FRAGMENT_CHARS))
        .filter(Boolean)
        .slice(0, 3)
    }));
};

export const readActivity = async (client: GithubClient, repo: RepoDetails): Promise<GithubActivity> => {
  const at = route`/repos/${repo.owner}/${repo.name}`;
  const list = (path: string, query: Record<string, string | number>) => client.json<any>('GET', `${at}${path}`, { query, what: `the repository ${repo.repo}` });
  const [branches, pulls, issues, runs] = await Promise.allSettled([
    list('/branches', { per_page: 100 }),
    list('/pulls', { state: 'open', sort: 'updated', direction: 'desc', per_page: 20 }),
    list('/issues', { state: 'open', sort: 'updated', direction: 'desc', per_page: 30 }),
    list('/actions/runs', { per_page: 20 })
  ]);
  // A part this account may not see, or that is turned off (issues, Actions), is an empty part. Anything else is a fault.
  const rows = (result: PromiseSettledResult<any>, key?: string): any[] => {
    if (result.status === 'rejected') {
      const { reason } = result;
      if (reason instanceof GithubError && ['forbidden', 'not_found', 'invalid', 'conflict', 'empty_repo'].includes(reason.problem)) return [];
      throw reason;
    }
    const value = key ? result.value?.[key] : result.value;
    return (Array.isArray(value) ? value : []).filter((row) => row && typeof row === 'object');
  };
  const login = (user: any): string => String(user?.login || '');
  return {
    branches: rows(branches).map((b) => String(b?.name || '')).filter((name) => name && !name.startsWith(RUN_BRANCH_PREFIX)),
    pulls: rows(pulls).map((p) => ({
      number: p.number,
      title: shortWords(p.title, 300),
      draft: p.draft === true,
      head: String(p.head?.ref || ''),
      author: login(p.user)
    })),
    // GitHub lists pull requests as issues too.
    issues: rows(issues)
      .filter((i) => !i.pull_request)
      .map((i) => ({ number: i.number, title: shortWords(i.title, 300), author: login(i.user) })),
    runs: rows(runs, 'workflow_runs')
      .filter((r) => !String(r.head_branch || '').startsWith(RUN_BRANCH_PREFIX))
      .slice(0, 10)
      .map((r) => ({
        name: shortWords(r.name || r.display_title, 200),
        branch: String(r.head_branch || ''),
        status: String(r.status || ''),
        conclusion: textOrNull(r.conclusion),
        htmlUrl: `https://github.com/${repo.repo}/actions/runs/${r.id}`
      }))
  };
};
