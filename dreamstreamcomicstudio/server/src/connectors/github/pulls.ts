// Pull requests: reading one, opening a draft, and the merge a person pressed the button for.

import { isAutomationPath } from '../../../../shared/github.js';
import { GithubHttpError, route, shortWords, type GithubClient, type Sleep } from './client.js';
import { GithubError, type GithubPull, type GithubPullDetail } from './contract.js';
import type { GitRepo } from './git.js';
import type { RepoDetails } from './reading.js';

const MAX_DIFF_BYTES = 300_000;
const MAX_TITLE_CHARS = 256;
/** GitHub's own limit for a description. */
export const MAX_BODY_CHARS = 65_536;
const FILES_PER_PAGE = 100;
/** A pull request with more files than this is looked at on GitHub; the card says that its list is not complete. */
const MAX_FILE_PAGES = 10;

const pullsPath = (repo: RepoDetails): string => route`/repos/${repo.owner}/${repo.name}/pulls`;

const toPull = (raw: any): GithubPull => {
  const fork = raw?.head?.repo?.id !== undefined && raw.head.repo?.id !== raw?.base?.repo?.id;
  return {
    number: Number(raw?.number),
    title: String(raw?.title || ''),
    body: String(raw?.body || ''),
    draft: raw?.draft === true,
    state: raw?.merged === true || raw?.merged_at ? 'merged' : raw?.state === 'open' ? 'open' : 'closed',
    head: String((fork && raw.head.label) || raw?.head?.ref || ''),
    headSha: String(raw?.head?.sha || ''),
    base: String(raw?.base?.ref || ''),
    author: String(raw?.user?.login || ''),
    mergeable: typeof raw?.mergeable === 'boolean' ? raw.mergeable : null
  };
};

export const checkedNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  throw new GithubError('invalid', 'That is not the number of a pull request.');
};

export const checkedTitle = (value: unknown, what: string): string => {
  const title = shortWords(value, 10_000);
  if (!title) throw new GithubError('invalid', `The ${what} needs a title.`);
  if (title.length > MAX_TITLE_CHARS) throw new GithubError('invalid', `This title is longer than ${MAX_TITLE_CHARS} characters.`);
  return title;
};

export const checkedBody = (value: unknown, what: string): string => {
  const body = typeof value === 'string' ? value.replace(/\u0000/g, '') : '';
  if (body.length > MAX_BODY_CHARS) throw new GithubError('invalid', `The ${what} is longer than GitHub takes.`);
  return body;
};

const readRaw = (client: GithubClient, repo: RepoDetails, number: number): Promise<any> =>
  client.json('GET', `${pullsPath(repo)}${route`/${checkedNumber(number)}`}`, { what: `pull request ${number} in ${repo.repo}` });

/** Which of its files GitHub runs by itself. A renamed file counts with both names: it is gone from the first one. */
const automationOf = async (client: GithubClient, repo: RepoDetails, raw: any): Promise<Pick<GithubPullDetail, 'automationPaths' | 'filesTruncated'>> => {
  const found = new Set<string>();
  let listed = 0;
  for (let page = 1; page <= MAX_FILE_PAGES; page++) {
    const files = await client.json<{ filename?: unknown; previous_filename?: unknown }[]>('GET', `${pullsPath(repo)}${route`/${raw.number}`}/files`, {
      query: { per_page: FILES_PER_PAGE, page },
      what: `the files of pull request ${raw.number} in ${repo.repo}`
    });
    for (const file of files || []) {
      if (typeof file?.filename !== 'string') continue;
      listed++;
      for (const path of [file.filename, file.previous_filename]) if (typeof path === 'string' && isAutomationPath(path)) found.add(path);
    }
    if ((files || []).length < FILES_PER_PAGE) break;
  }
  // GitHub's own count, so a list that stops early (its own limit is 3,000 files) is never taken for all of them.
  return { automationPaths: [...found].sort(), filesTruncated: !(listed >= Number(raw.changed_files)) };
};

export const readPullDetail = async (client: GithubClient, repo: RepoDetails, number: number): Promise<GithubPullDetail> => {
  const raw = await readRaw(client, repo, number);
  const files = await automationOf(client, repo, raw).catch((err) => {
    // GitHub cannot list every very large change. The rest of the pull request still reads, and the card says so.
    if (err instanceof GithubHttpError && (err.status === 422 || err.status >= 500)) return { automationPaths: [], filesTruncated: true };
    throw err;
  });
  return { ...toPull(raw), ...files };
};

export const readPullDiff = async (client: GithubClient, repo: RepoDetails, number: number): Promise<{ text: string; truncated: boolean }> => {
  const path = `${pullsPath(repo)}${route`/${checkedNumber(number)}`}`;
  const what = `pull request ${number} in ${repo.repo}`;
  try {
    return await client.text(path, MAX_DIFF_BYTES, { accept: 'application/vnd.github.diff', what });
  } catch (err) {
    // GitHub refuses a very large diff as one text, but still lists its files with what changed in each.
    if (!(err instanceof GithubHttpError) || err.status !== 406) throw err;
  }
  const files = await client.json<{ filename?: string; status?: string; patch?: string }[]>('GET', `${path}/files`, { query: { per_page: 100 }, what });
  const text = (files || []).map((f) => `--- ${f.filename} (${f.status})\n${f.patch || '(too large to show)'}\n`).join('\n');
  return { text: text.slice(0, MAX_DIFF_BYTES), truncated: true };
};

/** The open pull request of a branch: the one into `baseBranch` when there are several. */
const openPullOf = async (client: GithubClient, repo: RepoDetails, branch: string, baseBranch?: string): Promise<any | null> => {
  const open = await client.json<any[]>('GET', pullsPath(repo), {
    query: { state: 'open', head: `${repo.owner}:${branch}`, per_page: 30 },
    what: `the repository ${repo.repo}`
  });
  const own = (open || []).filter((p) => p?.head?.ref === branch && p?.head?.repo?.id === repo.id);
  return own.find((p) => p?.base?.ref === baseBranch) ?? own[0] ?? null;
};

export const openDraft = async (
  client: GithubClient,
  git: GitRepo,
  repo: RepoDetails,
  /** `baseBranch`: where it was asked to go. `startedFrom`: where its branch started, when that is known. */
  input: { branch: string; baseBranch?: string; startedFrom?: string; title: string; body: string }
): Promise<GithubPull> => {
  const { branch, baseBranch, startedFrom } = input;
  const base = baseBranch ?? startedFrom ?? repo.defaultBranch;
  const title = checkedTitle(input.title, 'pull request');
  const body = checkedBody(input.body, 'description');
  const what = `the repository ${repo.repo}`;
  // One that is open keeps where it goes, unless another branch was named.
  const update = async (existing: any): Promise<GithubPull> =>
    toPull(
      await client.json('PATCH', `${pullsPath(repo)}${route`/${existing.number}`}`, {
        body: { title, body, ...(baseBranch && existing.base?.ref !== baseBranch ? { base: baseBranch } : {}) },
        what
      })
    );
  const create = (draft: boolean): Promise<any> => client.json('POST', pullsPath(repo), { body: { title, body, head: branch, base, draft }, what });

  const existing = await openPullOf(client, repo, branch, baseBranch ?? startedFrom);
  if (existing) return update(existing);
  if (!baseBranch && startedFrom && !(await git.head(startedFrom))) {
    const from = shortWords(startedFrom, 80);
    throw new GithubError(
      'not_found',
      `${branch} started from ${from}, and there is no branch ${from} in ${repo.repo} any more. Name the branch this pull request should go into. Into ${repo.defaultBranch} it also brings the commits of ${from} that ${repo.defaultBranch} does not have.`
    );
  }
  try {
    return toPull(await create(true));
  } catch (err) {
    if (!(err instanceof GithubHttpError) || err.status !== 422) throw err;
    if (/already exists/i.test(err.detail)) {
      const made = await openPullOf(client, repo, branch, base);
      if (made) return update(made);
    }
    if (/no commits between/i.test(err.detail)) {
      throw new GithubError('invalid', `${branch} has nothing that ${base} does not have yet, so there is nothing to propose.`);
    }
    // Private repositories on GitHub's free plan have no drafts. An ordinary pull request still waits for a person.
    if (/draft/i.test(err.detail)) return toPull(await create(false));
    throw err;
  }
};

const READY = 'mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }';

/** GitHub's reasons that no other way of merging would change. */
const NOT_THE_METHOD_RE = /draft|not mergeable|modified/i;

/** Merges exactly the commit and into exactly the branch the card showed, or not at all. */
export const mergePull = async (
  client: GithubClient,
  repo: RepoDetails,
  request: { number: number; headSha: string; baseBranch: string; automationPaths: string[]; filesTruncated: boolean },
  sleep: Sleep,
  signal?: AbortSignal
): Promise<{ sha?: string }> => {
  const { number, headSha } = request;
  const raw = await readRaw(client, repo, number);
  const pull = toPull(raw);
  const stale = (why: string) => new GithubError('conflict', `Pull request ${number} ${why} since this card was made. Ask for a new card to see it as it is now.`);
  if (pull.headSha !== headSha) throw stale('has new commits');
  if (pull.base !== request.baseBranch) throw stale('goes into another branch');
  // Pressed twice, or merged on GitHub in the meantime: what the person wanted is done.
  if (pull.state === 'merged') return { sha: typeof raw.merge_commit_sha === 'string' ? raw.merge_commit_sha : undefined };
  if (pull.state === 'closed') throw new GithubError('conflict', `Pull request ${number} is closed. Reopen it on GitHub to merge it.`);

  // The person agrees to files GitHub runs by itself only when the card named them, or said that it could not name them all.
  if (!request.filesTruncated) {
    const { automationPaths, filesTruncated } = await automationOf(client, repo, raw);
    const unnamed = automationPaths.filter((path) => !request.automationPaths.includes(path));
    if (unnamed.length || filesTruncated) {
      const which = unnamed.length ? `files that GitHub runs by itself (${unnamed.slice(0, 3).join(', ')})` : 'more files than can be listed';
      throw new GithubError('conflict', `Pull request ${number} changes ${which}, and this card did not say so. Ask for a new card.`);
    }
  }

  const what = `pull request ${number} in ${repo.repo}`;
  if (pull.draft) await client.graphql(READY, { id: raw.node_id }, what);

  const methods = repo.mergeMethods.length ? repo.mergeMethods : (['merge'] as const);
  const reasons = new Set<string>();
  let way = 0;
  for (let attempt = 1; ; attempt++) {
    try {
      const done = await client.json<{ sha?: string }>('PUT', `${pullsPath(repo)}${route`/${number}/merge`}`, {
        body: { sha: headSha, merge_method: methods[way] },
        what
      });
      return { sha: done?.sha };
    } catch (err) {
      if (!(err instanceof GithubHttpError)) throw err;
      if (err.status === 409) throw stale('has new commits');
      // Marked ready a moment ago, and not every part of GitHub knows it yet.
      if (err.status === 405 && /draft/i.test(err.detail) && attempt < 4) {
        await sleep(1_000 * attempt, signal);
        continue;
      }
      if (err.status !== 405) throw err;
      if (err.detail) reasons.add(err.detail);
      // The branch may take fewer ways of merging than the repository does (a linear history, a ruleset).
      if (way + 1 < methods.length && !NOT_THE_METHOD_RE.test(err.detail)) {
        way++;
        continue;
      }
      throw new GithubError('conflict', `GitHub cannot merge this pull request yet.${reasons.size ? ` GitHub says: ${[...reasons].join(' ')}` : ''}`);
    }
  }
};
