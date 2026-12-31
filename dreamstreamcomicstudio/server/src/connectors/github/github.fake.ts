// An in-memory GitHub for tests: real git objects (blob, tree and commit names are git's own SHA-1s), refs that only
// move forward, pull requests, Actions runs and their logs. It answers through `fetch`, so the engine under test sends
// real requests, and it keeps every one of them for a test to look at.

import { createHash } from 'node:crypto';

export interface SeenRequest {
  method: string;
  url: string;
  /** Decoded path without the query, e.g. `/repos/octo/app/git/refs/heads/dreamstream/work`. */
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: any;
}

type Entry = { mode: string; sha: string };
/** A commit's files as a flat map; folders are worked out when a tree is asked for. */
type Files = Map<string, Entry>;
type Commit = { sha: string; tree: string; parents: string[]; message: string };

/** Where GitHub ends a recursive listing: this many entries, or this many bytes of git's own `ls-tree` lines. */
const TREE_ENTRIES = 100_000;
const TREE_BYTES = 7_000_000;

const sha1 = (kind: string, body: Buffer): string => createHash('sha1').update(`${kind} ${body.length}\0`).update(body).digest('hex');

export interface FakePull {
  number: number;
  node_id: string;
  title: string;
  body: string;
  draft: boolean;
  state: 'open' | 'closed';
  merged: boolean;
  merge_commit_sha: string | null;
  head: string;
  base: string;
}

export class FakeRepo {
  blobs = new Map<string, Buffer>();
  trees = new Map<string, Files>();
  commits = new Map<string, Commit>();
  refs = new Map<string, string>();
  pulls: FakePull[] = [];
  issues: { number: number; title: string; body: string }[] = [];
  runs: any[] = [];
  jobs = new Map<number, any[]>();
  logs = new Map<number, string>();
  annotations = new Map<number, { message: string }[]>();
  actionsEnabled = true;
  /** GitHub starts a run on a push to a run branch, as it would. */
  startsRuns = true;
  draftsSupported = true;
  archived = false;
  isPrivate = true;
  push = true;
  allowMergeCommit = true;
  /** A rule on the target branch: no merge commits, whatever the repository itself allows. */
  linearHistory = false;
  /** Recursive trees say they left something out. */
  treesTruncated = false;
  fork = false;
  /** GitHub's code search knows a fork only once it has more stars than the repository it came from. */
  moreStarsThanParent = false;
  /** So many looks at the repository still find no commit: GitHub makes the first one a while after a new repository. */
  looksBeforeFirstCommit = 0;
  /** So many looks at the runs do not show a new one yet. */
  looksBeforeRunShows = 0;

  constructor(readonly id: number, public owner: string, public name: string, public defaultBranch = 'main') {}

  get full(): string {
    return `${this.owner}/${this.name}`;
  }

  addBlob(content: Buffer | string): string {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const sha = sha1('blob', bytes);
    this.blobs.set(sha, bytes);
    return sha;
  }

  /** Stores the tree object for a folder and everything below it. */
  addTree(files: Files): string {
    const children = new Map<string, Entry>();
    const folders = new Map<string, Files>();
    for (const [path, entry] of files) {
      const [first, ...rest] = path.split('/');
      if (!rest.length) children.set(first, entry);
      else folders.set(first, (folders.get(first) ?? new Map()).set(rest.join('/'), entry));
    }
    for (const [name, below] of folders) children.set(name, { mode: '40000', sha: this.addTree(below) });
    // Git sorts a folder as if its name ended with a slash.
    const sorted = [...children].map(([name, e]) => ({ name, e, key: e.mode === '40000' ? `${name}/` : name })).sort((a, b) => (a.key < b.key ? -1 : 1));
    const body = Buffer.concat(sorted.flatMap(({ name, e }) => [Buffer.from(`${e.mode} ${name}\0`), Buffer.from(e.sha, 'hex')]));
    const sha = sha1('tree', body);
    this.trees.set(sha, files);
    return sha;
  }

  addCommit(tree: string, parents: string[], message: string): string {
    const body = [`tree ${tree}`, ...parents.map((p) => `parent ${p}`), 'author A <a@example.com> 0 +0000', '', message].join('\n');
    const sha = sha1('commit', Buffer.from(body));
    this.commits.set(sha, { sha, tree, parents, message });
    return sha;
  }

  filesAt(ref: string): Files {
    const sha = this.refs.get(ref) ?? ref;
    const files = this.trees.get(this.commits.get(sha)?.tree ?? sha);
    if (!files) throw new Error(`fake GitHub: nothing at ${ref}`);
    return files;
  }

  /** The text of a file on a branch, or null when it is not there. */
  text(ref: string, path: string): string | null {
    const entry = this.filesAt(ref).get(path);
    return entry ? (this.blobs.get(entry.sha) as Buffer).toString('utf8') : null;
  }

  /** Somebody pushes to a branch from their own machine. `null` deletes a file. */
  pushFrom(branch: string, changes: Record<string, string | Buffer | null | { mode: string; content?: string; sha?: string }>, message = 'A push'): string {
    const before = this.refs.get(branch);
    const files: Files = new Map(before ? this.filesAt(branch) : []);
    for (const [path, change] of Object.entries(changes)) {
      if (change === null) files.delete(path);
      else if (typeof change === 'object' && !Buffer.isBuffer(change)) {
        files.set(path, { mode: change.mode, sha: change.sha ?? this.addBlob(change.content ?? '') });
      } else files.set(path, { mode: files.get(path)?.mode ?? '100644', sha: this.addBlob(change) });
    }
    const sha = this.addCommit(this.addTree(files), before ? [before] : [], message);
    this.refs.set(branch, sha);
    return sha;
  }

  /** A commit and everything before it, nearest first. */
  history(sha: string): string[] {
    const seen = new Set([sha]);
    for (const at of seen) for (const parent of this.commits.get(at)?.parents ?? []) seen.add(parent);
    return [...seen];
  }

  isAncestor(old: string, next: string): boolean {
    return this.history(next).includes(old);
  }

  /** Files on both sides of a change, as GitHub lists them: a file that moved without a change is one renamed file. */
  changes(before: Files, after: Files): any[] {
    const lines = (entry?: Entry) => (entry ? (this.blobs.get(entry.sha) as Buffer).toString('utf8').split('\n').filter(Boolean) : []);
    const gone = [...before.keys()].filter((path) => !after.has(path));
    const out: any[] = [];
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const [old, now] = [before.get(path), after.get(path)];
      if (old?.sha === now?.sha) continue;
      const from = old ? undefined : gone.find((p) => before.get(p)?.sha === now?.sha);
      if (from !== undefined) {
        gone.splice(gone.indexOf(from), 1);
        out.push({ filename: path, previous_filename: from, status: 'renamed', additions: 0, deletions: 0 });
        continue;
      }
      const [was, is] = [lines(old), lines(now)];
      out.push({
        filename: path,
        status: !old ? 'added' : !now ? 'removed' : 'modified',
        additions: is.filter((l) => !was.includes(l)).length,
        deletions: was.filter((l) => !is.includes(l)).length
      });
    }
    const moved = new Set(out.map((f) => f.previous_filename));
    return out.filter((f) => f.status !== 'removed' || !moved.has(f.filename));
  }

  /** What a pull request changes: its branch against the commit the two branches have in common. */
  pullChanges(pull: FakePull): any[] {
    const [base, head] = [this.refs.get(pull.base) as string, this.refs.get(pull.head) as string];
    const common = this.history(head).find((sha) => this.isAncestor(sha, base));
    return this.changes(common ? this.filesAt(common) : new Map(), this.filesAt(head));
  }

  json(): any {
    return {
      id: this.id,
      full_name: this.full,
      name: this.name,
      owner: { login: this.owner, type: 'User' },
      private: this.isPrivate,
      description: 'A test repository',
      default_branch: this.defaultBranch,
      language: 'TypeScript',
      pushed_at: '2026-12-01T00:00:00Z',
      archived: this.archived,
      fork: this.fork,
      permissions: { pull: true, push: this.push },
      allow_merge_commit: this.allowMergeCommit,
      allow_squash_merge: true,
      allow_rebase_merge: true
    };
  }
}

export interface FakeGithubOptions {
  token?: string;
  login?: string;
  /** The scopes header, for a classic token or a sign-in; undefined for a fine-grained token. */
  scopes?: string;
}

export const LOG_HOST = 'https://logs.blob.example.net';

export class FakeGithub {
  repos: FakeRepo[] = [];
  seen: SeenRequest[] = [];
  /** Every token GitHub accepts right now. */
  tokens: Set<string>;
  login: string;
  scopes?: string;
  /** For repositories made over the API (FakeRepo.looksBeforeFirstCommit). */
  looksBeforeFirstCommit = 0;
  private nextId = 1000;
  /** A tree never changes, so a large one is worked out once. */
  private listings = new WeakMap<Files, any[]>();
  /** Runs before a request is answered: push something, or return a Response to answer instead. Throw for a network fault. */
  onRequest: ((request: SeenRequest) => Response | void) | null = null;

  constructor(options: FakeGithubOptions = {}) {
    this.tokens = new Set([options.token ?? 'gho_test0000000000000000000000000000']);
    this.login = options.login ?? 'octo';
    this.scopes = options.scopes;
  }

  addRepo(name = 'app', files: Record<string, string> = { 'README.md': '# app\n' }, owner = this.login): FakeRepo {
    const repo = new FakeRepo(this.nextId++, owner, name);
    if (Object.keys(files).length) repo.pushFrom(repo.defaultBranch, files, 'Initial commit');
    this.repos.push(repo);
    return repo;
  }

  /** Requests that change something on GitHub. */
  writes(): SeenRequest[] {
    return this.seen.filter((r) => r.method !== 'GET');
  }

  fetch: typeof fetch = async (target, init) => {
    const url = new URL(String(target));
    const request: SeenRequest = {
      method: String(init?.method || 'GET').toUpperCase(),
      url: url.toString(),
      path: decodeURIComponent(url.pathname),
      query: url.searchParams,
      headers: Object.fromEntries(new Headers(init?.headers as Record<string, string>).entries()),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    };
    this.seen.push(request);
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const instead = this.onRequest?.(request);
    if (instead) return instead;
    if (url.origin === LOG_HOST) {
      if (request.headers.authorization) return new Response('InvalidAuthenticationInfo', { status: 400 });
      const id = Number(url.pathname.split('/').pop());
      const text = this.repos.map((r) => r.logs.get(id)).find((t) => t !== undefined);
      return text === undefined ? new Response('gone', { status: 404 }) : new Response(text);
    }
    if (url.origin !== 'https://api.github.com') throw new TypeError('fetch failed');
    if (!this.tokens.has((request.headers.authorization || '').replace(/^Bearer /, ''))) return reply(401, { message: 'Bad credentials' });
    return this.answer(request);
  };

  private answer(request: SeenRequest): Response {
    const { method, path, body, query } = request;
    if (path === '/user') {
      const headers: Record<string, string> = this.scopes === undefined ? {} : { 'x-oauth-scopes': this.scopes };
      return reply(200, { login: this.login, id: 1, name: 'Octo Cat', avatar_url: 'https://avatars.githubusercontent.com/u/1' }, headers);
    }
    if (path === '/user/repos' && method === 'GET') return reply(200, query.get('page') === '1' ? this.repos.map((r) => r.json()) : []);
    const create = /^\/(?:user|orgs\/([^/]+))\/repos$/.exec(path);
    if (create && method === 'POST') {
      const owner = create[1] ?? this.login;
      if (this.repos.some((r) => r.owner === owner && r.name === body.name)) {
        return reply(422, { message: 'Repository creation failed.', errors: [{ message: 'name already exists on this account' }] });
      }
      const repo = this.addRepo(body.name, body.auto_init ? { 'README.md': `# ${body.name}\n` } : {}, owner);
      Object.assign(repo, { isPrivate: body.private, looksBeforeFirstCommit: this.looksBeforeFirstCommit });
      return reply(201, repo.json());
    }
    if (path === '/graphql') {
      const pull = this.repos.flatMap((r) => r.pulls).find((p) => p.node_id === body.variables.id);
      if (!pull) return reply(200, { errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }] });
      pull.draft = false;
      return reply(200, { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
    }
    if (path === '/search/code') return reply(200, { items: this.search(query.get('q') || '') });

    const [, , owner, name, ...rest] = path.split('/');
    const repo = path.startsWith('/repos/') ? this.repos.find((r) => r.full.toLowerCase() === `${owner}/${name}`.toLowerCase()) : undefined;
    if (!repo) return reply(404, { message: 'Not Found' });
    if (!rest.length) return reply(200, repo.json());
    if (method !== 'GET' && repo.archived) return reply(403, { message: 'Repository was archived so is read-only.' });
    if (method !== 'GET' && !repo.push) return reply(403, { message: 'Resource not accessible by personal access token' }, { 'x-accepted-github-permissions': 'contents=write' });
    const [area] = rest;
    if (area === 'git') return this.git(repo, method, rest.slice(1), body, query);
    if (area === 'pulls') return this.pull(repo, request, rest.slice(1));
    if (area === 'actions') return this.actions(repo, method, rest.slice(1), query);
    if (area === 'branches') return reply(200, [...repo.refs.keys()].map((branch) => ({ name: branch })));
    if (area === 'contents' && method === 'PUT') return this.putFile(repo, rest.slice(1).join('/'), body);
    if (area === 'check-runs') return reply(200, repo.annotations.get(Number(rest[1])) ?? []);
    if (area === 'issues') {
      if (method === 'GET') return reply(200, repo.issues.map((i) => ({ ...i, user: { login: 'octo' } })));
      const issue = { number: 100 + repo.issues.length, title: body.title, body: body.body };
      repo.issues.push(issue);
      return reply(201, issue);
    }
    if (area === 'commits') {
      const ref = rest.slice(1).join('/');
      if (this.stillEmpty(repo)) return reply(409, { message: 'Git Repository is empty.' });
      const sha = repo.refs.get(ref) ?? (repo.commits.has(ref) ? ref : null);
      if (!sha) return reply(422, { message: `No commit found for SHA: ${ref}` });
      if (request.headers.accept === 'application/vnd.github.sha') return new Response(sha);
      const parent = repo.commits.get(sha)?.parents[0];
      return reply(200, { sha, files: repo.changes(parent ? repo.filesAt(parent) : new Map(), repo.filesAt(sha)) });
    }
    return reply(404, { message: 'Not Found' });
  }

  private stillEmpty(repo: FakeRepo): boolean {
    return repo.looksBeforeFirstCommit-- > 0 || !repo.refs.size;
  }

  /** One file as a commit of its own: the only write GitHub takes for a repository without a commit. */
  private putFile(repo: FakeRepo, path: string, body: any): Response {
    const branch = body.branch ?? repo.defaultBranch;
    const now = repo.refs.has(branch) ? repo.filesAt(branch).get(path) : undefined;
    if (now && !body.sha) return reply(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if (now && now.sha !== body.sha) return reply(409, { message: `${path} does not match ${body.sha}` });
    const sha = repo.pushFrom(branch, { [path]: Buffer.from(body.content, 'base64') }, body.message);
    return reply(now ? 200 : 201, { content: { path }, commit: { sha } });
  }

  private git(repo: FakeRepo, method: string, rest: string[], body: any, query: URLSearchParams): Response {
    const [kind, ...more] = rest;
    if (this.stillEmpty(repo)) return reply(409, { message: 'Git Repository is empty.' });
    const branch = more.slice(1).join('/');
    const shown = (name: string) => ({ ref: `refs/heads/${name}`, object: { type: 'commit', sha: repo.refs.get(name) } });

    if (method === 'GET') {
      if (kind === 'ref') return repo.refs.has(branch) ? reply(200, shown(branch)) : reply(404, { message: 'Not Found' });
      if (kind === 'matching-refs') return reply(200, [...repo.refs.keys()].filter((b) => b.startsWith(branch)).map(shown));
      if (kind === 'commits') {
        const commit = repo.commits.get(more[0]);
        return commit ? reply(200, { sha: commit.sha, message: commit.message, tree: { sha: commit.tree } }) : reply(404, { message: 'Not Found' });
      }
      if (kind === 'blobs') {
        const bytes = repo.blobs.get(more[0]);
        return bytes ? reply(200, { sha: more[0], size: bytes.length, encoding: 'base64', content: bytes.toString('base64') }) : reply(404, { message: 'Not Found' });
      }
      if (kind === 'trees') return this.tree(repo, more.join('/'), query.has('recursive'));
    }

    if (kind === 'blobs') return reply(201, { sha: repo.addBlob(body.content) });
    if (kind === 'trees') {
      const files: Files = new Map(repo.trees.get(body.base_tree));
      for (const entry of body.tree) {
        if (entry.sha === null) {
          if (!files.delete(entry.path)) return reply(422, { message: 'GitRPC::BadObjectState' });
        } else if (entry.sha === undefined && !entry.content) {
          return reply(422, { message: 'Must supply either tree.sha or tree.content.' });
        } else files.set(entry.path, { mode: entry.mode, sha: entry.sha ?? repo.addBlob(entry.content) });
      }
      return reply(201, { sha: repo.addTree(files) });
    }
    if (kind === 'commits') return reply(201, { sha: repo.addCommit(body.tree, body.parents, body.message) });
    if (kind === 'refs' && method === 'POST') {
      const name = String(body.ref).replace('refs/heads/', '');
      if (repo.refs.has(name)) return reply(422, { message: 'Reference already exists' });
      if (!repo.commits.has(body.sha)) return reply(422, { message: 'Object does not exist' });
      repo.refs.set(name, body.sha);
      if (name.startsWith('dreamstream-run/') && repo.actionsEnabled && repo.startsRuns) this.startRun(repo, name);
      return reply(201, shown(name));
    }
    if (kind === 'refs' && method === 'PATCH') {
      const now = repo.refs.get(branch);
      if (!now) return reply(422, { message: 'Reference does not exist' });
      if (!body.force && !repo.isAncestor(now, body.sha)) return reply(422, { message: 'Update is not a fast forward' });
      repo.refs.set(branch, body.sha);
      return reply(200, shown(branch));
    }
    if (kind === 'refs' && method === 'DELETE') {
      return repo.refs.delete(branch) ? new Response(null, { status: 204 }) : reply(422, { message: 'Reference does not exist' });
    }
    return reply(404, { message: 'Not Found' });
  }

  private tree(repo: FakeRepo, ref: string, recursive: boolean): Response {
    const sha = repo.refs.get(ref) ?? ref;
    const files = repo.trees.get(repo.commits.get(sha)?.tree ?? sha);
    if (!files) return reply(404, { message: 'Not Found' });
    const all = this.listings.get(files) ?? this.listing(repo, files);
    this.listings.set(files, all);
    if (!recursive) return reply(200, { sha, tree: all.filter((e) => !e.path.includes('/')), truncated: false });
    // A truncated answer keeps the start of the list, as GitHub's does.
    let bytes = 0;
    const past = all.findIndex((e, i) => i >= TREE_ENTRIES || (bytes += e.path.length + 54) > TREE_BYTES);
    const kept = repo.treesTruncated ? 1 : past < 0 ? all.length : past;
    return reply(200, { sha, tree: all.slice(0, kept), truncated: repo.treesTruncated || past >= 0 });
  }

  private listing(repo: FakeRepo, files: Files): any[] {
    const all: any[] = [];
    const url = (kind: string, sha: string) => `https://api.github.com/repos/${repo.full}/git/${kind}/${sha}`;
    const folders = new Set<string>();
    for (const [path, { mode, sha: blob }] of files) {
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) {
        const folder = parts.slice(0, i).join('/');
        if (folders.has(folder)) continue;
        folders.add(folder);
        const below: Files = new Map([...files].filter(([p]) => p.startsWith(`${folder}/`)).map(([p, e]) => [p.slice(folder.length + 1), e]));
        const folderSha = repo.addTree(below);
        all.push({ path: folder, mode: '040000', type: 'tree', sha: folderSha, url: url('trees', folderSha) });
      }
      all.push(
        mode === '160000'
          ? { path, mode, type: 'commit', sha: blob }
          : { path, mode, type: 'blob', sha: blob, size: repo.blobs.get(blob)?.length, url: url('blobs', blob) }
      );
    }
    return all;
  }

  private pull(repo: FakeRepo, request: SeenRequest, rest: string[]): Response {
    const { method, body, query } = request;
    const shown = (p: FakePull) => ({
      ...p,
      html_url: `https://github.com/${repo.full}/pull/${p.number}`,
      user: { login: 'octo' },
      mergeable: true,
      head: { ref: p.head, label: `${repo.owner}:${p.head}`, sha: repo.refs.get(p.head), repo: { id: repo.id } },
      base: { ref: p.base, repo: { id: repo.id } }
    });
    if (!rest.length && method === 'GET') {
      const head = query.get('head')?.split(':')[1];
      return reply(200, repo.pulls.filter((p) => p.state === 'open' && (!head || p.head === head)).map(shown));
    }
    if (!rest.length) {
      if (body.draft && !repo.draftsSupported) {
        return reply(422, { message: 'Draft pull requests are not supported in this repository.' });
      }
      if (!repo.refs.has(body.base)) return reply(422, { message: 'Validation Failed', errors: [{ resource: 'PullRequest', field: 'base', code: 'invalid' }] });
      // One branch may have several, each into another branch.
      if (repo.pulls.some((p) => p.state === 'open' && p.head === body.head && p.base === body.base)) {
        return reply(422, { message: 'Validation Failed', errors: [{ message: `A pull request already exists for ${repo.owner}:${body.head}.` }] });
      }
      if (repo.isAncestor(repo.refs.get(body.head) as string, repo.refs.get(body.base) as string)) {
        return reply(422, { message: 'Validation Failed', errors: [{ message: `No commits between ${body.base} and ${body.head}` }] });
      }
      const number = repo.pulls.length + 1;
      const made: FakePull = {
        number,
        node_id: `PR_${repo.id}_${number}`,
        title: body.title,
        body: body.body,
        draft: Boolean(body.draft),
        state: 'open',
        merged: false,
        merge_commit_sha: null,
        head: body.head,
        base: body.base
      };
      repo.pulls.push(made);
      return reply(201, shown(made));
    }
    const pull = repo.pulls.find((p) => p.number === Number(rest[0]));
    if (!pull) return reply(404, { message: 'Not Found' });
    if (rest[1] === 'merge') {
      if (pull.draft) return reply(405, { message: 'Pull Request is still a draft' });
      if (body.sha !== repo.refs.get(pull.head)) return reply(409, { message: 'Head branch was modified. Review and try the merge again.' });
      if (body.merge_method === 'merge' && !repo.allowMergeCommit) return reply(405, { message: 'Merge commits are not allowed on this repository.' });
      if (body.merge_method === 'merge' && repo.linearHistory) return reply(405, { message: 'This branch must not contain merge commits.' });
      const files: Files = new Map(repo.filesAt(pull.base));
      for (const { filename, previous_filename, status } of repo.pullChanges(pull)) {
        if (previous_filename) files.delete(previous_filename);
        if (status === 'removed') files.delete(filename);
        else files.set(filename, repo.filesAt(pull.head).get(filename) as Entry);
      }
      const base = repo.refs.get(pull.base) as string;
      // Squash and rebase leave the branch's own commits out of the history.
      const sha = repo.addCommit(repo.addTree(files), body.merge_method === 'merge' ? [base, body.sha] : [base], 'Merge');
      repo.refs.set(pull.base, sha);
      Object.assign(pull, { state: 'closed', merged: true, merge_commit_sha: sha });
      return reply(200, { sha, merged: true });
    }
    if (rest[1] === 'files') {
      const [size, page] = [Number(query.get('per_page') ?? 30), Number(query.get('page') ?? 1)];
      return reply(200, repo.pullChanges(pull).slice(0, 3_000).slice((page - 1) * size, page * size));
    }
    if (method === 'PATCH') {
      if (body.base && !repo.refs.has(body.base)) return reply(422, { message: 'Validation Failed', errors: [{ resource: 'PullRequest', field: 'base', code: 'invalid' }] });
      if (body.base && repo.pulls.some((p) => p !== pull && p.state === 'open' && p.head === pull.head && p.base === body.base)) {
        return reply(422, { message: 'Validation Failed', errors: [{ message: `A pull request already exists for base branch '${body.base}' and head branch '${pull.head}'` }] });
      }
      Object.assign(pull, body);
    }
    if (request.headers.accept === 'application/vnd.github.diff') return new Response(`diff --git a/x b/x\n+${pull.title}\n`);
    // Only the pull request itself counts its files; a list of them does not.
    return reply(200, { ...shown(pull), changed_files: repo.refs.has(pull.head) ? repo.pullChanges(pull).length : 0 });
  }

  // --- Actions ------------------------------------------------------------------------------------------------------

  private startRun(repo: FakeRepo, branch: string): void {
    const sha = repo.refs.get(branch) as string;
    const id = this.nextId++;
    repo.runs.push({
      id,
      head_branch: branch,
      head_sha: sha,
      event: 'push',
      path: '.github/workflows/dreamstream-run.yml',
      status: 'queued',
      conclusion: null,
      created_at: '2026-12-30T10:00:01Z',
      head_commit: { id: sha, message: repo.commits.get(sha)?.message }
    });
    repo.jobs.set(id, []);
  }

  /** The run on a branch reaches a state, with its job's steps and log. */
  setRun(repo: FakeRepo, branch: string, state: { status: string; conclusion?: string; steps?: any[]; log?: string; seconds?: number }): number {
    const run = repo.runs.find((r) => r.head_branch === branch);
    Object.assign(run, { status: state.status, conclusion: state.conclusion ?? null });
    const started = Date.parse('2026-12-30T10:00:05Z');
    const job = {
      id: run.id + 50_000,
      status: state.status,
      conclusion: state.conclusion ?? null,
      started_at: new Date(started).toISOString(),
      completed_at: state.status === 'completed' ? new Date(started + (state.seconds ?? 30) * 1000).toISOString() : null,
      steps: state.steps ?? []
    };
    repo.jobs.set(run.id, [job]);
    if (state.log !== undefined) repo.logs.set(job.id, state.log);
    return job.id;
  }

  private actions(repo: FakeRepo, method: string, rest: string[], query: URLSearchParams): Response {
    if (rest[0] === 'permissions') return reply(200, { enabled: repo.actionsEnabled });
    if (rest[0] === 'runs' && rest.length === 1) {
      const branch = query.get('branch');
      const runs = repo.looksBeforeRunShows-- > 0 ? [] : repo.runs.filter((r) => !branch || r.head_branch === branch);
      return reply(200, { total_count: runs.length, workflow_runs: runs });
    }
    if (rest[0] === 'runs' && rest[2] === 'jobs') return reply(200, { jobs: repo.jobs.get(Number(rest[1])) ?? [] });
    if (rest[0] === 'runs' && rest[2] === 'cancel' && method === 'POST') {
      const run = repo.runs.find((r) => r.id === Number(rest[1]));
      if (!run) return reply(404, { message: 'Not Found' });
      if (run.status === 'completed') return reply(409, { message: 'Cannot cancel a workflow run that is completed.' });
      const ended = { status: 'completed', conclusion: 'cancelled' };
      Object.assign(run, ended);
      for (const job of repo.jobs.get(run.id) ?? []) Object.assign(job, ended, { completed_at: job.started_at });
      return reply(202, {});
    }
    if (rest[0] === 'jobs' && rest[2] === 'logs') {
      if (!repo.logs.has(Number(rest[1]))) return reply(404, { message: 'Not Found' });
      return new Response(null, { status: 302, headers: { location: `${LOG_HOST}/log/${rest[1]}?sig=signed` } });
    }
    return reply(404, { message: 'Not Found' });
  }

  private search(q: string): any[] {
    const words = q.split(/\s+/).filter((w) => !/^\w+:/.test(w));
    const named = q.split(/\s+/).filter((w) => w.startsWith('repo:')).map((w) => w.slice(5));
    const forksToo = /(?:^|\s)fork:(?:true|only)(?:\s|$)/.test(q);
    return this.repos
      .filter((r) => named.includes(r.full) && r.refs.size && (!r.fork || (forksToo && r.moreStarsThanParent)))
      .flatMap((repo) =>
        [...repo.filesAt(repo.defaultBranch)]
          .filter(([, e]) => words.every((w) => (repo.blobs.get(e.sha) as Buffer).includes(w)))
          .map(([path, e]) => ({ path, repository: { id: repo.id }, text_matches: [{ fragment: (repo.blobs.get(e.sha) as Buffer).toString('utf8').slice(0, 80) }] }))
      );
  }
}

export const reply = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
