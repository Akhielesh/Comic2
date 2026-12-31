// Git objects over GitHub's API: branches, trees, files and commits, and the one way the agent changes files.
//
// A commit is built beside the branch and the branch is moved to it at the end, without force. When someone else
// pushed in the meantime GitHub refuses that last step, and the change is made again on top of their commit.

import { createHash } from 'node:crypto';
import { cleanRepoPath, isAutomationPath, type GithubFileChange, type GithubReviewedFile } from '../../../../shared/github.js';
import { GithubHttpError, route, type GithubClient, type Sleep } from './client.js';
import { GithubError, type GithubFileEdit } from './contract.js';

export const MAX_COMMIT_FILES = 100;
export const MAX_FILE_BYTES = 1_000_000;
const MAX_COMMIT_BYTES = 4_000_000;
const MAX_MESSAGE_CHARS = 4_000;
/**
 * GitHub ends a recursive listing at 100,000 entries or 7 MB, counted the way git writes them. As JSON, with a web
 * address on every entry, that is up to about 37 MB.
 */
const MAX_TREE_BYTES = 40_000_000;
/** How often a change is made again when someone keeps pushing to the same branch. */
const MAX_TRIES = 4;

const invalid = (message: string): never => {
  throw new GithubError('invalid', message);
};

export const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

// --- Objects ------------------------------------------------------------------------------------------------------

export interface TreeEntry {
  path: string;
  /** 100644 file, 100755 executable, 120000 symlink, 040000 folder, 160000 submodule. */
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

export interface RepoFiles {
  sha: string;
  entries: Map<string, TreeEntry>;
  /** GitHub left entries out of its answer; `find` and `under` ask folder by folder then. */
  truncated: boolean;
  find(path: string): Promise<TreeEntry | null>;
  /** Everything below a folder, with full paths. */
  under(folder: string): Promise<{ entries: TreeEntry[]; truncated: boolean }>;
}

export interface NewTreeEntry {
  path: string;
  mode: string;
  type: 'blob';
  sha?: string | null;
  content?: string;
}

export interface GitRepo {
  readonly full: string;
  /** The commit a branch points to, or null when there is no such branch. */
  head(branch: string): Promise<string | null>;
  commit(sha: string): Promise<{ sha: string; treeSha: string; message: string }>;
  /** One folder, or everything below it with paths from there. */
  tree(sha: string, recursive: boolean): Promise<{ entries: TreeEntry[]; truncated: boolean }>;
  files(treeSha: string): Promise<RepoFiles>;
  blob(sha: string): Promise<Buffer>;
  writeBlob(content: string): Promise<string>;
  writeTree(baseTree: string, entries: NewTreeEntry[]): Promise<string>;
  writeCommit(message: string, treeSha: string, parent: string): Promise<string>;
  createBranch(branch: string, sha: string): Promise<void>;
  moveBranch(branch: string, sha: string): Promise<void>;
  deleteBranch(branch: string): Promise<void>;
  branchesStarting(prefix: string): Promise<string[]>;
}

export const gitRepo = (client: GithubClient, owner: string, name: string): GitRepo => {
  const what = `the repository ${owner}/${name}`;
  const at = route`/repos/${owner}/${name}/git`;

  const readTree = async (sha: string, recursive: boolean): Promise<{ entries: TreeEntry[]; truncated: boolean }> => {
    const tree = await client.json<{ tree?: TreeEntry[]; truncated?: boolean }>('GET', `${at}${route`/trees/${sha}`}`, {
      query: { recursive: recursive ? 1 : undefined },
      maxBytes: MAX_TREE_BYTES,
      what
    });
    // Only what is used here: the web addresses are most of a large answer.
    const entries = (tree?.tree || []).map(({ path, mode, type, sha: id, size }) => ({ path, mode, type, sha: id, size }));
    return { entries, truncated: tree?.truncated === true };
  };

  return {
    full: `${owner}/${name}`,

    async head(branch) {
      try {
        const ref = await client.json<{ ref?: string; object?: { sha?: string } }>('GET', `${at}${route`/ref/${`heads/${branch}`}`}`, { what: `the branch ${branch}` });
        return ref?.ref === `refs/heads/${branch}` && isSha(ref.object?.sha) ? ref.object.sha : null;
      } catch (err) {
        if (err instanceof GithubHttpError && err.problem === 'not_found') return null;
        throw err;
      }
    },

    async commit(sha) {
      const commit = await client.json<{ sha: string; message?: string; tree: { sha: string } }>('GET', `${at}${route`/commits/${sha}`}`, { what: 'that commit' });
      return { sha: commit.sha, treeSha: commit.tree.sha, message: commit.message || '' };
    },

    tree: readTree,

    async files(treeSha) {
      const { entries, truncated } = await readTree(treeSha, true);
      const map = new Map(entries.map((entry) => [entry.path, entry]));
      const folders = new Map<string, Promise<TreeEntry[]>>();
      const folder = (sha: string): Promise<TreeEntry[]> => {
        const held = folders.get(sha) ?? readTree(sha, false).then((t) => t.entries);
        folders.set(sha, held);
        return held;
      };
      const find = async (path: string): Promise<TreeEntry | null> => {
        const known = map.get(path);
        if (known || !truncated) return known ?? null;
        let sha = treeSha;
        const parts = path.split('/');
        for (let i = 0; i < parts.length; i++) {
          const entry = (await folder(sha)).find((e) => e.path === parts[i]);
          if (!entry) return null;
          if (i === parts.length - 1) return { ...entry, path };
          if (entry.type !== 'tree') return null;
          sha = entry.sha;
        }
        return null;
      };
      return {
        sha: treeSha,
        entries: map,
        truncated,
        find,
        async under(path) {
          if (!truncated) return { entries: entries.filter((e) => e.path.startsWith(`${path}/`)), truncated: false };
          const top = await find(path);
          if (top?.type !== 'tree') return { entries: [], truncated: false };
          const below = await readTree(top.sha, true);
          return { entries: below.entries.map((e) => ({ ...e, path: `${path}/${e.path}` })), truncated: below.truncated };
        }
      };
    },

    async blob(sha) {
      const blob = await client.json<{ content?: string; encoding?: string }>('GET', `${at}${route`/blobs/${sha}`}`, { what: 'that file' });
      return Buffer.from(blob?.content || '', blob?.encoding === 'utf-8' ? 'utf8' : 'base64');
    },

    async writeBlob(content) {
      return (await client.json<{ sha: string }>('POST', `${at}/blobs`, { body: { content, encoding: 'utf-8' }, what })).sha;
    },

    async writeTree(baseTree, entries) {
      return (await client.json<{ sha: string }>('POST', `${at}/trees`, { body: { base_tree: baseTree, tree: entries }, what })).sha;
    },

    async writeCommit(message, treeSha, parent) {
      return (await client.json<{ sha: string }>('POST', `${at}/commits`, { body: { message, tree: treeSha, parents: [parent] }, what })).sha;
    },

    async createBranch(branch, sha) {
      await client.json('POST', `${at}/refs`, { body: { ref: `refs/heads/${branch}`, sha }, what: `the branch ${branch}` });
    },

    async moveBranch(branch, sha) {
      // Never true, for any branch: a push that is not a step forward is someone else's work about to be lost.
      await client.json('PATCH', `${at}${route`/refs/${`heads/${branch}`}`}`, { body: { sha, force: false }, what: `the branch ${branch}` });
    },

    async deleteBranch(branch) {
      await client.json('DELETE', `${at}${route`/refs/${`heads/${branch}`}`}`, { what: `the branch ${branch}` });
    },

    async branchesStarting(prefix) {
      const refs = await client.json<{ ref?: string }[]>('GET', `${at}${route`/matching-refs/${`heads/${prefix}`}`}`, { what });
      return (refs || []).map((r) => String(r.ref || '')).filter((r) => r.startsWith('refs/heads/')).map((r) => r.slice('refs/heads/'.length));
    }
  };
};

// --- Text ---------------------------------------------------------------------------------------------------------

/** The text of a file, or null for a binary one. The byte order mark stays, or an edit would drop it. */
export const textOf = (bytes: Buffer): string | null => {
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
};

/** Git's own name for a file's content, so an unchanged file is known without fetching it. */
const blobSha = (bytes: Buffer): string => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

const countOf = (text: string, find: string): number => {
  let count = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + 1)) count++;
  return count;
};

const applyEdits = (path: string, before: string, edits: { find: string; replace: string }[]): string => {
  let text = before;
  edits.forEach((edit, i) => {
    let { find, replace } = edit;
    let count = countOf(text, find);
    if (count === 0 && text.includes('\r\n') && find.includes('\n') && !find.includes('\r')) {
      // A file with Windows line ends, quoted with plain ones: the same lines, so match and keep the file's own.
      find = find.replace(/\n/g, '\r\n');
      replace = replace.replace(/\r?\n/g, '\r\n');
      count = countOf(text, find);
    }
    if (count !== 1) {
      const which = edits.length > 1 ? `Edit ${i + 1} of ${path}` : `The edit of ${path}`;
      invalid(
        count === 0
          ? `${which} names text that is not in the file (found 0 times). Read the file again and quote it exactly.`
          : `${which} names text that is in the file ${count} times. Quote more of the lines around it so that it fits one place.`
      );
    }
    const start = text.indexOf(find);
    text = text.slice(0, start) + replace + text.slice(start + find.length);
  });
  return text;
};

// --- A commit -----------------------------------------------------------------------------------------------------

/** The files of a commit as they were asked for, with every path and size checked. */
export const checkedFiles = (value: unknown): GithubFileEdit[] => {
  if (!Array.isArray(value) || !value.length) return invalid('A commit needs at least one file.');
  if (value.length > MAX_COMMIT_FILES) return invalid(`A commit takes at most ${MAX_COMMIT_FILES} files. Split it into smaller ones.`);
  let bytes = 0;
  const seen = new Set<string>();
  const sized = (path: string, text: unknown): string => {
    if (typeof text !== 'string') return invalid(`${path} has no text.`);
    const size = Buffer.byteLength(text, 'utf8');
    if (size > MAX_FILE_BYTES) return invalid(`${path} is larger than 1 MB, which is more than a commit from here takes.`);
    bytes += size;
    if (bytes > MAX_COMMIT_BYTES) return invalid('This commit is larger than 4 MB. Split it into smaller ones.');
    return text;
  };
  return value.map((item): GithubFileEdit => {
    const file = (item || {}) as { path?: unknown; action?: unknown; content?: unknown; edits?: unknown };
    const path = cleanRepoPath(file.path);
    if (!path) return invalid(`"${String(file.path ?? '').slice(0, 80)}" is not a path inside a repository.`);
    if (seen.has(path)) return invalid(`${path} is in this commit twice. Put its changes together.`);
    seen.add(path);
    if (file.action === 'delete') return { path, action: 'delete' };
    if (file.action === 'write') return { path, action: 'write', content: sized(path, file.content) };
    if (file.action !== 'edit') return invalid(`${path} needs one of write, edit or delete.`);
    if (!Array.isArray(file.edits) || !file.edits.length) return invalid(`The edit of ${path} names no text to replace.`);
    return {
      path,
      action: 'edit',
      edits: file.edits.map((edit: { find?: unknown; replace?: unknown }) => {
        const find = sized(path, edit?.find);
        if (!find) return invalid(`The edit of ${path} names no text to replace.`);
        return { find, replace: sized(path, edit?.replace) };
      })
    };
  });
};

export const checkedMessage = (value: unknown): string => {
  // eslint-disable-next-line no-control-regex
  const message = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : '';
  if (!message) return invalid('A commit needs a message that says what changed.');
  return message.length > MAX_MESSAGE_CHARS ? invalid('This commit message is too long.') : message;
};

interface ChangedFile extends GithubReviewedFile {
  mode: string;
  status: GithubFileChange['status'];
}

/**
 * What the asked-for files come to on top of `files`: only those that really change, each with its whole new text.
 * `reviewed`: they are the ones on a card, so a file it takes away may already be gone.
 */
const changedFiles = async (
  git: GitRepo,
  files: RepoFiles,
  wanted: GithubFileEdit[],
  blobs: Map<string, Buffer>,
  reviewed: boolean
): Promise<ChangedFile[]> => {
  const out: ChangedFile[] = [];
  for (const file of wanted) {
    const { path } = file;
    const entry = await files.find(path);
    if (entry?.type === 'commit') invalid(`${path} is a submodule, which cannot be changed from here.`);
    if (entry?.type === 'tree') invalid(`${path} is a folder, not a file.`);
    if (entry?.mode === '120000') invalid(`${path} is a symbolic link, which cannot be changed from here.`);
    if (!entry && file.action === 'delete' && reviewed) continue;
    if (!entry) {
      if (file.action !== 'write') invalid(`${path} is not in this branch, so it cannot be ${file.action === 'edit' ? 'edited' : 'deleted'}.`);
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join('/');
        const above = await files.find(parent);
        if (!above) break;
        // Writing "below" a link or a file would quietly replace it with a folder.
        if (above.type !== 'tree') invalid(`${path} cannot be made: ${parent} is not a folder.`);
      }
    }

    if (file.action === 'delete') {
      out.push({ path, content: null, mode: '100644', status: 'deleted' });
      continue;
    }

    let content: string;
    if (file.action === 'write') {
      content = file.content;
    } else {
      if ((entry?.size ?? 0) > MAX_FILE_BYTES) invalid(`${path} is larger than 1 MB, so it cannot be edited from here.`);
      const sha = entry?.sha as string;
      const bytes = blobs.get(sha) ?? (await git.blob(sha));
      blobs.set(sha, bytes);
      const before = textOf(bytes);
      content = before === null ? invalid(`${path} is not a text file, so it cannot be edited from here.`) : applyEdits(path, before, file.edits);
    }
    if (entry && blobSha(Buffer.from(content, 'utf8')) === entry.sha) continue;
    out.push({ path, content, mode: entry?.mode ?? '100644', status: entry ? 'modified' : 'added' });
  }

  const paths = new Set(out.filter((f) => f.content !== null).map((f) => f.path));
  for (const path of paths) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/');
      if (paths.has(parent)) invalid(`${parent} cannot be a file and a folder at the same time.`);
    }
  }
  return out;
};

// --- What GitHub runs by itself -----------------------------------------------------------------------------------

const AUTOMATION_FOLDERS = ['.github', '.github/workflows', '.github/actions'];

/** The files GitHub runs by itself in a tree, by path. Read folder by folder, so a very large repository costs no more. */
const automationIn = async (git: GitRepo, treeSha: string): Promise<Map<string, TreeEntry>> => {
  const top = (await git.tree(treeSha, false)).entries.find((e) => e.path === '.github');
  if (!top) return new Map();
  const below = top.type === 'tree' ? await git.tree(top.sha, true) : { entries: [], truncated: false };
  if (below.truncated) return invalid(`${git.full} has too many files under .github to compare its branches from here.`);
  const all = [top, ...below.entries.map((e) => ({ ...e, path: `.github/${e.path}` }))];
  // One of the folders itself counts when it is something else, such as a link to another place.
  return new Map(all.filter((e) => e.type !== 'tree' && (isAutomationPath(e.path) || AUTOMATION_FOLDERS.includes(e.path))).map((e) => [e.path, e]));
};

/** Where a new branch that starts at `treeSha` would differ from the default branch in what GitHub runs by itself. */
const broughtAutomation = async (git: GitRepo, treeSha: string, defaultBranch: string): Promise<{ path: string; entry: TreeEntry | null }[]> => {
  const usual = async (): Promise<Map<string, TreeEntry>> => {
    const head = await git.head(defaultBranch);
    return head ? automationIn(git, (await git.commit(head)).treeSha) : new Map();
  };
  const [here, there] = await Promise.all([automationIn(git, treeSha), usual()]);
  return [...new Set([...here.keys(), ...there.keys()])]
    .map((path) => ({ path, entry: here.get(path) ?? null }))
    .filter(({ path, entry }) => entry?.sha !== there.get(path)?.sha || entry?.mode !== there.get(path)?.mode)
    .filter(({ path, entry }) => entry || isAutomationPath(path));
};

/** Those files as they stand on the branch the new one starts from, for the person to read. */
const shownAutomation = async (git: GitRepo, plan: CommitPlan, brought: { path: string; entry: TreeEntry | null }[], others: number): Promise<GithubReviewedFile[]> => {
  const instead = `Start the branch from ${plan.defaultBranch}.`;
  if (brought.length + others > MAX_COMMIT_FILES || brought.reduce((n, { entry }) => n + (entry?.size ?? 0), 0) > MAX_FILE_BYTES) {
    return invalid(`The files GitHub runs by itself on ${plan.baseBranch} differ from those on ${plan.defaultBranch} in more than one card can show. ${instead}`);
  }
  const out: GithubReviewedFile[] = [];
  for (const { path, entry } of brought) {
    const plain = !entry || (entry.type === 'blob' && entry.mode !== '120000' && cleanRepoPath(path) === path);
    const content = entry && plain ? textOf(await git.blob(entry.sha)) : null;
    if (entry && content === null) return invalid(`${path} on ${plan.baseBranch} is a file GitHub runs by itself, and it cannot be shown as text. ${instead}`);
    out.push({ path, content });
  }
  return out;
};

export interface CommitPlan {
  branch: string;
  /** Where the branch starts when it does not exist yet. */
  baseBranch: string;
  /** What GitHub runs by itself is compared with this branch when a new one starts elsewhere. */
  defaultBranch: string;
  message: string;
  files: GithubFileEdit[];
  /**
   * Called when the commit touches a file GitHub runs by itself, or its new branch starts with other ones than the
   * default branch has (`brought`), with everything the person has to read; throws to stop it. Left out when `files`
   * are what the person has read: they then have to hold every one of those files.
   */
  onAutomation?: (files: GithubReviewedFile[], state: { branchExists: boolean; brought: string[] }) => never;
  /** Called right before the branch is made, when this commit makes it. Answers what takes that back if it is not made after all. */
  onNewBranch?: () => Promise<(() => Promise<void>) | undefined>;
}

export interface CommitDone {
  sha: string;
  branchCreated: boolean;
  changes: GithubFileChange[];
}

/** The branch did not move because it was not where it was a moment ago. */
const movedMeanwhile = (err: unknown): boolean =>
  err instanceof GithubHttpError &&
  (err.status === 409 || (err.status === 422 && /fast.?forward|already exists|does not exist/i.test(err.detail)));

export const commitFiles = async (git: GitRepo, plan: CommitPlan, sleep: Sleep, signal?: AbortSignal): Promise<CommitDone> => {
  const blobs = new Map<string, Buffer>();
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    if (attempt > 1) await sleep(250 * attempt, signal);
    const head = await git.head(plan.branch);
    const parent = head ?? (await git.head(plan.baseBranch));
    if (!parent) throw new GithubError('not_found', `There is no branch ${plan.baseBranch} in ${git.full} to start from.`);
    const { treeSha } = await git.commit(parent);
    const changed = await changedFiles(git, await git.files(treeSha), plan.files, blobs, !plan.onAutomation);
    if (!changed.length) return invalid(`Nothing would change: ${plan.branch} already has these files as they are.`);
    const brought = head || plan.baseBranch === plan.defaultBranch ? [] : await broughtAutomation(git, treeSha, plan.defaultBranch);
    if (plan.onAutomation) {
      const rest = brought.filter(({ path }) => !changed.some((f) => f.path === path));
      if (rest.length || changed.some((f) => isAutomationPath(f.path))) {
        const whole = [...changed.map(({ path, content }) => ({ path, content })), ...(await shownAutomation(git, plan, rest, changed.length))];
        plan.onAutomation(whole, { branchExists: head !== null, brought: rest.map((f) => f.path) });
      }
    } else {
      const unread = brought.filter(({ path }) => !plan.files.some((f) => f.path === path)).map((f) => f.path);
      if (unread.length) {
        throw new GithubError(
          'conflict',
          `The files GitHub runs by itself on ${plan.baseBranch} and ${plan.defaultBranch} are not the ones this card showed any more (${unread.slice(0, 3).join(', ')}). Ask for a new card.`
        );
      }
    }

    const entries: NewTreeEntry[] = [];
    for (const { path, mode, content } of changed) {
      if (content === null) entries.push({ path, mode, type: 'blob', sha: null });
      // An empty text in a tree reads as "no content given"; an empty file has to be a blob of its own.
      else if (content === '') entries.push({ path, mode, type: 'blob', sha: await git.writeBlob('') });
      else entries.push({ path, mode, type: 'blob', content });
    }
    const newTree = await git.writeTree(treeSha, entries);
    if (newTree === treeSha) return invalid(`Nothing would change: ${plan.branch} already has these files as they are.`);
    const sha = await git.writeCommit(plan.message, newTree, parent);
    const takeBack = head ? undefined : await plan.onNewBranch?.();
    try {
      await (head ? git.moveBranch(plan.branch, sha) : git.createBranch(plan.branch, sha));
    } catch (err) {
      // GitHub may have moved the branch and lost only the answer. Asking once saves the change from being made twice.
      const lost = err instanceof GithubError && err.problem === 'unavailable';
      if (!lost) await takeBack?.();
      if (movedMeanwhile(err)) continue;
      if (!lost || (await git.head(plan.branch).catch(() => null)) !== sha) throw err;
    }
    return { sha, branchCreated: !head, changes: changed.map(({ path, status }) => ({ path, status })) };
  }
  throw new GithubError('conflict', `Someone keeps pushing to ${plan.branch}, so this commit could not be added. Try again in a moment.`);
};
