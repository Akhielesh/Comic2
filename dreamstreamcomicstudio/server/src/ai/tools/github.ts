// The six repository tools: how the chat reads, writes, runs and ships code in the person's own GitHub account.
//
// They only talk to GitHub through the engine (connectors/github/contract.ts), which holds the rules: where the agent
// may write, and what always waits for the person. What a tool may not do alone it returns as a `github_action` card,
// and the card's button is the only thing that approves it. Nothing here calls the engine's `approve`.
//
// The names start with `repo_`, never `github_`: ai/tools/dev.ts has a public `github_repo` search, and what these
// return is the person's own data (ai/privacy/connectorData.ts).

import type { ChatArtifact } from '../../../../apiTypes.js';
import {
  GITHUB_CONNECTOR_ID,
  RUN_BRANCH_PREFIX,
  RUN_LANGUAGES,
  RUN_SERVICES,
  cleanRepoPath,
  isRunFinished,
  newRepoName,
  parseRepoName,
  type GithubActionArtifact,
  type GithubActionRequest,
  type GithubFileChange,
  type GithubRunArtifact,
  type GithubRunEnvironment,
  type GithubRunStatus,
  type GithubWorkspaceArtifact
} from '../../../../shared/github.js';
import { getValidAccessToken, markReconnectIfAuth } from '../../connectors/credentials.js';
import {
  GithubError,
  GithubNeedsApprovalError,
  type GithubActivity,
  type GithubCodeMatch,
  type GithubEngine,
  type GithubFileEdit,
  type GithubFileRead,
  type GithubProblem,
  type GithubRepo,
  type GithubTree
} from '../../connectors/github/contract.js';
import { createGithubEngine } from '../../connectors/github/engine.js';
import { grantsIn } from '../../connectors/github/grants.js';
import { toConnectionRef } from '../../connectors/store.js';
import { ConnectorAuthError } from '../../connectors/types.js';
import { credentialKindsIn } from '../guardrails.js';
import { CHAT_TOOL_OUTPUT_MAX } from './capToolOutput.js';
import { needsAuth, obj, resolveConnection } from './connectorAccess.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

/** How long repo_run waits for a run before it says "still running" (tools/toolDeadline.ts leaves room around it). */
export const REPO_RUN_WAIT_MS = 150_000;
/** What one result may hold: under the cap the engine cuts at, so nothing is ever cut in the middle. */
const OUTPUT_CHARS = CHAT_TOOL_OUTPUT_MAX - 1_000;
const MAX_READ_FILES = 20;
const MAX_WRITE_FILES = 100;
const MAX_COMMANDS = 20;
const LINE_CHARS = 2_000;
const LOG_CHARS = 14_000;

const WAIT_FOR_THE_PERSON =
  'A card with a button is on screen. Stop here: say in one line what it asks for, call no more tools and end your turn. The person writes back once they have pressed it.';

// --- Small helpers ------------------------------------------------------------------------------------------------

type Args = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const record = (value: unknown): Args | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Args) : null);
const whole = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
};
const oneLine = (value: string | null | undefined, max: number): string => {
  const line = (value || '').replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
const many = (n: number, one: string, more = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
const shortSha = (sha: string): string => sha.slice(0, 7);
const say = (content: string): ToolExecResult => ({ content });

const actionCard = (engine: GithubEngine | null, request: GithubActionRequest): ChatArtifact => {
  const data: GithubActionArtifact = {
    ...(engine ? { connectionId: engine.connectionId, account: engine.account } : {}),
    request
  };
  return { type: 'github_action', data };
};

// --- What GitHub refused, as something to act on -----------------------------------------------------------------

/** What the model should do about it. The engine's own sentence comes first. */
const NEXT_STEP: Record<GithubProblem, string> = {
  not_found: 'Check the name with repo_browse ("repos" lists repositories, "activity" branches); the connected account may not be able to see it.',
  forbidden: 'The connected account may not do this. Say so in one line; do not try another way around it.',
  rate_limited: 'GitHub is limiting requests. Do not retry in this turn; say what is done and what is left.',
  conflict: 'The branch or file changed since you read it. Read it again with repo_read, then send the change once more.',
  invalid: 'Correct the arguments and try once more.',
  actions_disabled: 'Code cannot run until the person turns Actions on for this repository. Say so; never claim the code was tested.',
  empty_repo: 'Nothing can be read, committed or run here before the first commit. To work in it, call repo_write with only `repo`: the card it shows adds a first README once the person presses it.',
  archived: 'An archived repository is read-only. The person can unarchive it on GitHub, or name another one.',
  unavailable: 'GitHub did not answer. Try once more; if it fails again, say so and stop. Do not guess what it would have said.'
};

/** The problems only the person can solve, with what to press. */
const FIX_ON_GITHUB: Partial<Record<GithubProblem, string>> = {
  forbidden: 'Open Connectors → GitHub and check which repositories the connection may use.',
  actions_disabled: 'On GitHub, open the repository → Settings → Actions → General and allow actions.',
  archived: 'On GitHub, open the repository → Settings and unarchive it.'
};

const refused = (err: GithubError): ToolExecResult => {
  const wait = err.retryAfterSeconds ? ` GitHub asks to wait ${many(Math.ceil(err.retryAfterSeconds / 60), 'minute')}.` : '';
  const fix = FIX_ON_GITHUB[err.problem];
  return {
    content: `${err.message}${wait}\n${NEXT_STEP[err.problem]}`,
    ...(fix || err.problem === 'rate_limited' ? { notice: { level: 'warn' as const, message: `${err.message}${wait}`, ...(fix ? { fix } : {}) } } : {})
  };
};

const NOTHING_DONE: Record<Exclude<GithubActionRequest['kind'], 'connect'>, string> = {
  create_repo: 'The repository does not exist yet.',
  allow_repo: 'Nothing was committed or run: the person has not allowed work in this repository yet.',
  merge_pull: 'Nothing was merged.',
  create_issue: 'The issue is not open yet.',
  commit_automation: 'Nothing was committed: files that GitHub runs by itself (.github/workflows, .github/actions) wait for the person to read them.'
};

const asks = (engine: GithubEngine | null, request: Exclude<GithubActionRequest, { kind: 'connect' }>, lead?: string): ToolExecResult => ({
  content: `${lead || NOTHING_DONE[request.kind]} ${WAIT_FOR_THE_PERSON}`,
  artifacts: [actionCard(engine, request)]
});

/**
 * Run `work` with the person's GitHub. `ask` is what to show when GitHub is not linked: the same request without a
 * connection, so one card connects the account and then does what was asked.
 */
const withGithub = async (
  ctx: ToolContext | undefined,
  signal: AbortSignal | undefined,
  ask: GithubActionRequest,
  work: (engine: GithubEngine) => Promise<ToolExecResult>
): Promise<ToolExecResult> => {
  const found = await resolveConnection(ctx, GITHUB_CONNECTOR_ID, 'GitHub');
  if ('fail' in found) {
    if (found.why !== 'not_connected') return found.fail;
    return { content: `GitHub is not connected, so nothing was read or changed. ${WAIT_FOR_THE_PERSON}`, artifacts: [actionCard(null, ask)] };
  }
  const { connection, connector } = found;
  try {
    const engine = createGithubEngine({
      connection: toConnectionRef(connection),
      getAccessToken: () => getValidAccessToken(connection, connector),
      signal
    });
    try {
      return await work(engine);
    } catch (err) {
      if (err instanceof GithubNeedsApprovalError) return asks(engine, err.request, err.message);
      throw err;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof ConnectorAuthError) {
      // So that Connectors and the account page ask for the new sign-in too. The card asks here either way.
      await markReconnectIfAuth(connection, err).catch(() => undefined);
      // The allowed repositories stay with the connection, so a repository among them needs no second yes.
      const stillAllowed = ask.kind === 'allow_repo' && grantsIn(connection.metadata).some((g) => g.repo.toLowerCase() === ask.repo.toLowerCase());
      return {
        content: `GitHub no longer accepts the saved sign-in, so this did not go through. The person signs in again with the card. ${WAIT_FOR_THE_PERSON}`,
        artifacts: [actionCard(null, stillAllowed ? { kind: 'connect' } : ask)],
        notice: needsAuth('GitHub').notice
      };
    }
    if (err instanceof GithubError) return refused(err);
    // Not one of the engine's own sentences: its words are for a log, not for a person or a model.
    return refused(new GithubError('unavailable', 'The GitHub request failed.'));
  }
};

/** `owner/name` from the arguments; a bare name is looked up among the person's own repositories. */
const repoOf = async (engine: GithubEngine, value: unknown): Promise<{ repo: string } | { fail: ToolExecResult }> => {
  const parsed = parseRepoName(value);
  if (parsed) return { repo: parsed.full };
  const name = text(value);
  if (name && newRepoName(name) === name) {
    const found = (await engine.listRepos({ query: name, limit: 30 })).filter(
      (r) => r.repo.split('/')[1]?.toLowerCase() === name.toLowerCase()
    );
    if (found.length === 1) return { repo: found[0].repo };
    if (found.length > 1) return { fail: say(`Several repositories are called ${name}: ${found.map((r) => r.repo).join(', ')}. Say which one as owner/name.`) };
  }
  return { fail: say(`Which repository? Give it as owner/name${name ? `; "${oneLine(name, 80)}" is not one the connected account has` : ''}. repo_browse with action "repos" lists them.`) };
};

/** The request that stands for "let me work here" when GitHub is not even connected. */
const allowOrConnect = (value: unknown): GithubActionRequest => {
  const parsed = parseRepoName(value);
  return parsed ? { kind: 'allow_repo', repo: parsed.full } : { kind: 'connect' };
};

// --- repo_browse --------------------------------------------------------------------------------------------------

const REPO_LIST = 50;

const listText = (repos: GithubRepo[], allowed: ReadonlySet<number>, account: string, query: string): string => {
  if (!repos.length) {
    return query
      ? `No repository of ${account} matches "${query}". List them all without a query, or ask the person for the name.`
      : `${account} has no repositories yet. Offer to create one with repo_create.`;
  }
  const lines = repos.map((r) => {
    const facts = [
      r.private ? 'private' : 'public',
      r.language,
      `default branch ${r.defaultBranch}`,
      r.updatedAt ? `updated ${r.updatedAt.slice(0, 10)}` : null,
      r.archived ? 'archived, read-only' : null,
      !r.canPush && !r.archived ? 'read-only for this account' : null,
      allowed.has(r.id) ? 'you may write here' : null
    ].filter(Boolean);
    return `- ${r.repo} (${facts.join(', ')})${r.description ? `: ${oneLine(r.description, 120)}` : ''}`;
  });
  const more = repos.length >= REPO_LIST ? '\nThere may be more. Pass a query to narrow them down.' : '';
  return `${many(repos.length, 'repository', 'repositories')} of ${account}${query ? ` matching "${query}"` : ''}, newest first:\n${lines.join('\n')}${more}`;
};

/** Installed or generated folders: counted, never listed. */
const GENERATED_RE = /^(.*?(?:^|\/)(?:node_modules|vendor|dist|build|out|target|coverage|\.next|\.venv|venv|__pycache__|Pods|\.gradle))\//;
const FILES_PER_FOLDER = 60;

const fileName = (path: string, size: number): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return size > 50_000 ? `${name} (${Math.round(size / 1000).toLocaleString('en-US')} KB)` : name;
};

/**
 * A file tree as one line per folder. Whatever does not fit is counted, so the list never looks complete when it is not.
 * `within`: the folder that was asked for, which is listed whatever it is called.
 */
export const formatTree = (tree: GithubTree, max = 16_000, within = ''): string => {
  const generated = new Map<string, number>();
  const folders = new Map<string, string[]>();
  for (const file of tree.files) {
    const from = within && file.path.startsWith(`${within}/`) ? within.length + 1 : 0;
    const skip = GENERATED_RE.exec(file.path.slice(from))?.[1];
    if (skip) {
      const folder = `${file.path.slice(0, from)}${skip}`;
      generated.set(folder, (generated.get(folder) || 0) + 1);
      continue;
    }
    const slash = file.path.lastIndexOf('/');
    const folder = slash < 0 ? '' : file.path.slice(0, slash);
    const names = folders.get(folder) || [];
    names.push(fileName(file.path, file.size));
    folders.set(folder, names);
  }
  const lineOf = ([folder, names]: [string, string[]]): string => {
    const shown = names.slice(0, FILES_PER_FOLDER);
    const rest = names.length - shown.length;
    return `${folder ? `${folder}/` : '(top)'}: ${shown.join(', ')}${rest ? `, and ${rest.toLocaleString('en-US')} more` : ''}`;
  };
  // When not everything fits, the folders nearest the top say most about a project.
  const depth = (folder: string) => (folder ? folder.split('/').length : 0);
  const all = [...folders].sort((a, b) => depth(a[0]) - depth(b[0]) || a[0].localeCompare(b[0]));
  const kept: [string, string[]][] = [];
  let used = 0;
  for (const entry of all) {
    const size = lineOf(entry).length + 1;
    if (used + size > max) break;
    used += size;
    kept.push(entry);
  }
  const left = all.slice(kept.length);
  const lines = kept.sort((a, b) => a[0].localeCompare(b[0])).map(lineOf);
  for (const [folder, count] of [...generated].slice(0, 10)) lines.push(`${folder}/: ${many(count, 'file')}, generated or installed, not listed`);
  if (left.length) {
    const files = left.reduce((sum, [, names]) => sum + names.length, 0);
    const some = left.slice(0, 12).map(([folder]) => folder);
    lines.push(
      `… ${many(files, 'more file')} in ${many(left.length, 'more folder')} (${some.join(', ')}${left.length > some.length ? ', …' : ''}). Pass one of them as path to see it.`
    );
  }
  if (tree.truncated) lines.push('GitHub returned only part of this repository. Pass a folder as path, or use action "search".');
  return lines.join('\n');
};

const writeStanding = (repo: GithubRepo | null, allowed: boolean): string => {
  if (!repo) return '';
  if (repo.archived) return 'It is archived: read-only.';
  if (!repo.canPush) return 'The connected account can read it but not write to it.';
  return allowed
    ? 'You may commit here.'
    : 'You may not write here yet. Before you write any code, call repo_write with only `repo`: it shows the person the card that allows it.';
};

const searchText = (repo: string, query: string, matches: GithubCodeMatch[], fork: boolean): string => {
  if (!matches.length) {
    return fork
      ? `No match for "${query}" in ${repo}, which proves nothing: it is a fork, and GitHub's code search leaves out most forks. List its files (action "files") and read the likely ones with repo_read.`
      : `No match for "${query}" in ${repo}. GitHub's search covers the default branch and skips very large files; try another word, or read the likely files.`;
  }
  const lines = matches.map((m) => `${m.path}\n${m.fragments.slice(0, 3).map((f) => `    ${oneLine(f, 300)}`).join('\n')}`);
  return `${many(matches.length, 'file')} in ${repo} matching "${query}" (default branch):\n${lines.join('\n')}`;
};

const activityText = (repo: string, a: GithubActivity): string => {
  const list = (title: string, rows: string[], max: number): string =>
    `${title}: ${rows.length ? `\n${rows.slice(0, max).map((r) => `- ${r}`).join('\n')}${rows.length > max ? `\n- and ${rows.length - max} more` : ''}` : 'none'}`;
  return [
    `${repo} now:`,
    list('Open pull requests', a.pulls.map((p) => `#${p.number} ${oneLine(p.title, 120)} (${p.head}${p.draft ? ', draft' : ''}, by ${p.author})`), 20),
    list('Open issues', a.issues.map((i) => `#${i.number} ${oneLine(i.title, 120)} (by ${i.author})`), 20),
    list('Latest workflow runs', a.runs.map((r) => `${oneLine(r.name, 80)} on ${r.branch}: ${r.conclusion || r.status}`), 10),
    list('Branches', a.branches, 40)
  ].join('\n');
};

const makeRepoBrowse = (ctx?: ToolContext): ChatTool => ({
  name: 'repo_browse',
  description:
    "Look around the signed-in user's OWN GitHub (their connected account): list their repositories (action \"repos\"), a repository's files (\"files\"), its code (\"search\"), or its open pull requests, issues, workflow runs and branches (\"activity\"). Start here before changing code. For finding public projects on GitHub use github_repo instead.",
  parameters: obj({
    action: { type: 'string', enum: ['repos', 'files', 'search', 'activity'], description: 'What to look at. Default: repos, or files when a repo is given.' },
    repo: { type: 'string', description: 'owner/name, for everything but "repos".' },
    ref: { type: 'string', description: 'files: a branch, tag or commit. Default: the default branch.' },
    path: { type: 'string', description: 'files: only this folder.' },
    query: { type: 'string', description: 'repos: words in the name. search: the text or symbol to find.' }
  }),
  execute: (args, signal) =>
    withGithub(ctx, signal, { kind: 'connect' }, async (engine) => {
      const query = text(args.query);
      const action = text(args.action) || (text(args.repo) ? (query ? 'search' : 'files') : 'repos');
      const allowedRepos = async (): Promise<Set<number>> => new Set((await engine.workspaces().catch(() => [])).map((w) => w.repoId));
      if (action === 'repos') {
        const [repos, allowed] = await Promise.all([engine.listRepos({ ...(query ? { query } : {}), limit: REPO_LIST }), allowedRepos()]);
        return say(listText(repos, allowed, engine.account, query));
      }
      const named = await repoOf(engine, args.repo);
      if ('fail' in named) return named.fail;
      const { repo } = named;
      if (action === 'activity') return say(activityText(repo, await engine.activity({ repo })));
      if (action === 'search') {
        if (!query) return say('What should be found? Pass `query`.');
        const matches = await engine.search({ repo, query, limit: 20 });
        const fork = !matches.length && (await engine.repo(repo).then((r) => r.fork, () => false));
        return say(searchText(repo, query, matches, fork));
      }
      const path = cleanRepoPath(args.path) || undefined;
      const ref = text(args.ref) || undefined;
      const [tree, facts, allowed] = await Promise.all([
        engine.tree({ repo, ...(ref ? { ref } : {}), ...(path ? { path } : {}) }),
        engine.repo(repo).catch(() => null),
        allowedRepos()
      ]);
      const standing = writeStanding(facts, Boolean(facts && allowed.has(facts.id)));
      if (!tree.files.length) return say(`${path ? `${path} in ${repo}` : repo} at ${tree.ref} has no files. ${standing}`);
      const about = facts ? ` (${facts.private ? 'private' : 'public'}${facts.language ? `, ${facts.language}` : ''}, default branch ${facts.defaultBranch})` : '';
      return say(
        `${repo}${about} at ${tree.ref} (${shortSha(tree.commitSha)})${path ? `, folder ${path}` : ''}: ${many(tree.files.length, 'file')}. ${standing}\n${formatTree(tree, undefined, path)}`
      );
    })
});

// --- repo_read ----------------------------------------------------------------------------------------------------

/** Split `total` over several needs: a small one gets all it asks for, the big ones share what is left. */
export const fairShares = (needs: readonly number[], total: number): number[] => {
  const shares = needs.map(() => 0);
  let left = total;
  const order = needs.map((need, i) => ({ need, i })).sort((a, b) => a.need - b.need);
  order.forEach(({ need, i }, at) => {
    const share = Math.min(need, Math.floor(left / (order.length - at)));
    shares[i] = share;
    left -= share;
  });
  return shares;
};

const WHY_UNREADABLE: Record<Extract<GithubFileRead, { ok: false }>['reason'], string> = {
  not_found: 'there is no such file here. Check the path with repo_browse',
  binary: 'it is not a text file',
  too_large: 'it is too large to read here; pass startLine and endLine, or search it with repo_browse',
  not_a_file: 'it is a folder. Pass it as path to repo_browse'
};

/** The lines of a file. The line break that ends the last one does not start another. */
const numbered = (file: Extract<GithubFileRead, { ok: true }>): string[] =>
  file.text
    .split('\n')
    .slice(0, file.totalLines ? file.endLine - file.startLine + 1 : 0)
    .map((line, i) => {
      const cut = line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}… (line cut, ${line.length.toLocaleString('en-US')} characters)` : line;
      return `${file.startLine + i}| ${cut}`;
    });

/** Several files in one result. Each gets a fair part of the room and says what of it is missing. */
export const formatFiles = (files: GithubFileRead[], room: number): string => {
  const lines = files.map((f) => (f.ok ? numbered(f) : []));
  const shares = fairShares(lines.map((l) => l.reduce((sum, line) => sum + line.length + 1, 0)), Math.max(0, room - files.length * 220));
  return files
    .map((file, i) => {
      if (file.ok === false) return `=== ${file.path}: not read, ${WHY_UNREADABLE[file.reason]}.`;
      let used = 0;
      const shown: string[] = [];
      for (const line of lines[i]) {
        if (used + line.length + 1 > shares[i]) break;
        used += line.length + 1;
        shown.push(line);
      }
      const last = file.startLine + shown.length - 1;
      const head = shown.length === file.totalLines ? many(file.totalLines, 'line') : shown.length ? `lines ${file.startLine} to ${last} of ${file.totalLines.toLocaleString('en-US')}` : `${many(file.totalLines, 'line')}, none shown`;
      const rest = shown.length < lines[i].length
        ? `\n… lines ${last + 1} to ${file.endLine} did not fit. Read them with files [{"path":${JSON.stringify(file.path)},"startLine":${last + 1}}].`
        : '';
      return `=== ${file.path} (${head})\n${shown.join('\n')}${rest}`;
    })
    .join('\n\n');
};

const fitLines = (value: string, room: number): { text: string; cut: boolean } => {
  if (value.length <= room) return { text: value, cut: false };
  const part = value.slice(0, room);
  const end = part.lastIndexOf('\n');
  return { text: end > 0 ? part.slice(0, end) : part, cut: true };
};

const readPull = async (engine: GithubEngine, repo: string, number: number): Promise<ToolExecResult> => {
  const [pull, diff] = await Promise.all([engine.pull({ repo, number }), engine.pullDiff({ repo, number })]);
  const body = oneLine(pull.body, 2_000);
  const head =
    `Pull request #${pull.number} of ${repo}: ${oneLine(pull.title, 200)}\n` +
    `${pull.state}${pull.draft ? ', draft' : ''}, ${pull.head} (${shortSha(pull.headSha)}) into ${pull.base}, by ${pull.author}` +
    `${pull.mergeable === false ? `. It conflicts with ${pull.base}` : ''}\n${body ? `Description: ${body}\n` : 'No description.\n'}`;
  const fitted = fitLines(diff.text, OUTPUT_CHARS - head.length - 300);
  const cut = fitted.cut || diff.truncated
    ? `\n… the rest of the diff did not fit. Read single files with repo_read, ref ${JSON.stringify(pull.head)}.`
    : '';
  return say(`${head}\n${fitted.text || '(no changes)'}${cut}`);
};

const makeRepoRead = (ctx?: ToolContext): ChatTool => ({
  name: 'repo_read',
  description:
    "Read files (with line numbers) from one of the signed-in user's own GitHub repositories, or a pull request with its diff. Read what you are about to change first, and read from the branch you are working on. Ask for the files you need in one call.",
  parameters: obj(
    {
      repo: { type: 'string', description: 'owner/name' },
      ref: { type: 'string', description: 'Branch, tag or commit. Default: the default branch. After repo_write, pass the branch it named.' },
      files: {
        type: 'array',
        description: `Up to ${MAX_READ_FILES} files.`,
        items: obj(
          {
            path: { type: 'string' },
            startLine: { type: 'integer', description: 'First line to read. Default 1.' },
            endLine: { type: 'integer', description: 'Last line to read. Default: the end.' }
          },
          ['path']
        )
      },
      pull: { type: 'integer', description: 'A pull request number, instead of files.' }
    },
    ['repo']
  ),
  execute: (args, signal) =>
    withGithub(ctx, signal, { kind: 'connect' }, async (engine) => {
      const named = await repoOf(engine, args.repo);
      if ('fail' in named) return named.fail;
      const { repo } = named;
      const pull = whole(args.pull);
      if (pull) return readPull(engine, repo, pull);
      const asked = (Array.isArray(args.files) ? args.files : args.path ? [args] : []).map((f) => (typeof f === 'string' ? { path: f } : record(f) || {}));
      const files = asked.flatMap((f) => {
        const path = cleanRepoPath(f.path);
        if (!path) return [];
        const startLine = whole(f.startLine);
        const endLine = whole(f.endLine);
        return [{ path, ...(startLine ? { startLine } : {}), ...(endLine ? { endLine } : {}) }];
      });
      if (!files.length) return say('Which files? Pass `files` as [{"path":"src/index.ts"}], or `pull` with a pull request number.');
      const taken = files.slice(0, MAX_READ_FILES);
      const ref = text(args.ref) || undefined;
      const read = await engine.read({ repo, ...(ref ? { ref } : {}), files: taken });
      const good = read.filter((f) => f.ok).length;
      const left = asked.length - taken.length;
      const head =
        `${many(good, 'file')} of ${repo} at ${ref || 'the default branch'}. The number and bar before each line are not part of the file.` +
        `${left > 0 ? ` ${many(left, 'more file was', 'more files were')} not read (at most ${MAX_READ_FILES} at a time, and a path must stay inside the repository).` : ''}`;
      return say(`${head}\n\n${formatFiles(read, OUTPUT_CHARS - head.length - 10)}`);
    })
});

// --- repo_create --------------------------------------------------------------------------------------------------

const makeRepoCreate = (ctx?: ToolContext): ChatTool => ({
  name: 'repo_create',
  description:
    "Propose a NEW repository in the signed-in user's own GitHub account. Shows a card; the repository exists only once they press its button, and then you may write to it. Private unless they asked for a public one. Do not write files in the same turn.",
  parameters: obj(
    {
      name: { type: 'string', description: 'Repository name: letters, digits, dashes.' },
      description: { type: 'string', description: 'One line about the project.' },
      private: { type: 'boolean', description: 'Default true. false only when the user asked for a public repository.' },
      owner: { type: 'string', description: 'An organisation, only when the user named one. Default: their own account.' }
    },
    ['name']
  ),
  execute: async (args, signal) => {
    // "owner/name" in the name says the owner too.
    const [, inName, asked] = /^([^/]*)\/(.*)$/s.exec(text(args.name)) || [undefined, '', text(args.name)];
    const name = newRepoName(asked);
    if (!name) return say('The new repository needs a name of letters, digits and dashes. Choose one that fits the project, or ask.');
    const owner = parseRepoName(`${text(args.owner) || inName}/${name}`)?.owner;
    const description = oneLine(text(args.description), 350);
    const request: Extract<GithubActionRequest, { kind: 'create_repo' }> = {
      kind: 'create_repo',
      name,
      private: args.private !== false,
      ...(description ? { description } : {}),
      ...(owner ? { owner } : {})
    };
    return withGithub(ctx, signal, request, async (engine) => {
      // Their own account needs no owner: that is where a repository goes by default.
      const { owner: org, ...rest } = request;
      return asks(engine, org && org.toLowerCase() !== engine.account.toLowerCase() ? request : rest);
    });
  }
});

// --- repo_write ---------------------------------------------------------------------------------------------------

const SHAPES = 'Each file is {path, content} with its whole text, {path, edits: [{find, replace}]} for a file that exists, or {path, delete: true}.';

/** The files of a commit, or the first thing that is wrong with them. A file that says nothing to do is an error, never skipped. */
const editsFrom = (value: unknown): { files: GithubFileEdit[] } | { problem: string } => {
  const files: GithubFileEdit[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of (Array.isArray(value) ? value : []).entries()) {
    const file = record(raw) || {};
    const path = cleanRepoPath(file.path);
    if (!path) return { problem: `files[${i}] has no usable path (relative to the repository, no "..").` };
    if (seen.has(path)) return { problem: `${path} is there twice. Put every change to one file in one entry.` };
    seen.add(path);
    if (file.delete === true) files.push({ path, action: 'delete' });
    else if (typeof file.content === 'string') files.push({ path, action: 'write', content: file.content });
    else if (Array.isArray(file.edits) && file.edits.length) {
      const edits: { find: string; replace: string }[] = [];
      for (const e of file.edits) {
        const edit = record(e);
        if (!edit || typeof edit.find !== 'string' || !edit.find || typeof edit.replace !== 'string') {
          return { problem: `An edit of ${path} needs \`find\` (text that is in the file exactly once) and \`replace\`.` };
        }
        edits.push({ find: edit.find, replace: edit.replace });
      }
      files.push({ path, action: 'edit', edits });
    } else return { problem: `${path} has no content, edits or delete. ${SHAPES}` };
  }
  return { files };
};

/** Refuse a call that would put a real credential on GitHub, where a later commit does not take it back. */
const holdsCredential = (parts: { where: string; text: string }[]): ToolExecResult | null => {
  const found = parts.map((p) => ({ where: p.where, kinds: credentialKindsIn(p.text) })).find((p) => p.kinds.length);
  if (!found) return null;
  return {
    content: `Nothing was sent to GitHub: ${found.where} holds what looks like a real credential (${found.kinds.join(', ')}). Read it from an environment variable instead, name it in .env.example without a value, and tell the person to add it under the repository's Settings → Secrets.`,
    notice: { level: 'warn', message: `Nothing was sent to GitHub: ${found.where} looks like it holds a real credential.` }
  };
};

/** A repository nobody has committed to. */
const hasNoCommit = (engine: GithubEngine, repo: string): Promise<boolean> =>
  engine.tree({ repo }).then(() => false, (err) => err instanceof GithubError && err.problem === 'empty_repo');

const newTextOf = (file: GithubFileEdit): string =>
  file.action === 'write' ? file.content : file.action === 'edit' ? file.edits.map((e) => e.replace).join('\n') : '';

const changeLine = (c: GithubFileChange): string => {
  const lines = [c.additions ? `+${c.additions}` : '', c.deletions ? `-${c.deletions}` : ''].filter(Boolean).join(' ');
  return `- ${c.status} ${c.path}${lines ? ` (${lines})` : ''}`;
};

const makeRepoWrite = (ctx?: ToolContext): ChatTool => ({
  name: 'repo_write',
  description:
    "Commit files to one of the signed-in user's own GitHub repositories, on a dreamstream/ branch (or the default branch of a repository made from here). One commit can hold many files. In a repository they have not allowed yet, call it with only `repo` first: it shows them the card. Send one commit at a time and at most about 500 lines in it; split bigger work into several commits.",
  parameters: obj(
    {
      repo: { type: 'string', description: 'owner/name' },
      message: { type: 'string', description: 'Commit message: what this change does.' },
      branch: { type: 'string', description: 'A few words for a new branch, or the branch you are already working on.' },
      baseBranch: { type: 'string', description: 'Only for a new branch: where it starts. Default: the default branch. Its pull request goes back there.' },
      files: {
        type: 'array',
        description: SHAPES,
        items: obj(
          {
            path: { type: 'string' },
            content: { type: 'string', description: 'The whole new text. For a new file, or a full rewrite.' },
            edits: {
              type: 'array',
              description: 'Changes to an existing file, in order.',
              items: obj(
                {
                  find: { type: 'string', description: 'Exact text that occurs once in the file, without line numbers.' },
                  replace: { type: 'string' }
                },
                ['find', 'replace']
              )
            },
            delete: { type: 'boolean' }
          },
          ['path']
        )
      }
    },
    ['repo']
  ),
  execute: (args, signal) =>
    withGithub(ctx, signal, allowOrConnect(args.repo), async (engine) => {
      // Arguments that were cut off part-way can still parse as one of the files inside them.
      if (!args.repo && (args.path || args.find)) {
        return say('Nothing was committed: the call was cut off before it was complete. Send fewer or shorter files, and the rest in the next commit.');
      }
      const named = await repoOf(engine, args.repo);
      if ('fail' in named) return named.fail;
      const { repo } = named;
      const wanted = editsFrom(args.files);
      if ('problem' in wanted) return say(`Nothing was committed: ${wanted.problem}`);
      const { files } = wanted;
      if (!files.length) {
        const [facts, grants] = await Promise.all([engine.repo(repo), engine.workspaces()]);
        if (facts.archived || !facts.canPush) return say(`Nothing was committed to ${facts.repo}. ${writeStanding(facts, false)}`);
        const request: Extract<GithubActionRequest, { kind: 'allow_repo' }> = { kind: 'allow_repo', repo: facts.repo, private: facts.private };
        // Allowed before or not: only the card can add the first commit, and nothing can be written before it.
        if (await hasNoCommit(engine, facts.repo)) {
          return asks(engine, { ...request, empty: true }, `Nothing was committed: ${facts.repo} has no commit yet. Allowing work in it also adds a first README, and then you can write here.`);
        }
        if (grants.some((w) => w.repoId === facts.id)) return say(`You may commit to ${facts.repo}. Nothing was committed: no files were given. ${SHAPES}`);
        return asks(engine, request);
      }
      if (files.length > MAX_WRITE_FILES) return say(`Nothing was committed: ${files.length} files are too many for one commit. Send at most ${MAX_WRITE_FILES}.`);
      const message = text(args.message);
      if (!message) return say('Nothing was committed: say what the change does in `message`.');
      const secret = holdsCredential([...files.map((f) => ({ where: f.path, text: newTextOf(f) })), { where: 'the commit message', text: message }]);
      if (secret) return secret;
      const branch = text(args.branch);
      const baseBranch = text(args.baseBranch);
      const done = await engine.commit({ repo, ...(branch ? { branch } : {}), ...(baseBranch ? { baseBranch } : {}), message, files });
      const card: GithubWorkspaceArtifact = {
        connectionId: engine.connectionId,
        account: engine.account,
        repo: done.repo.repo,
        private: done.repo.private,
        branch: done.branch,
        ...(done.baseBranch ? { baseBranch: done.baseBranch } : {}),
        commit: { sha: done.sha, message: done.message },
        changes: done.changes
      };
      const where = done.branch === done.baseBranch ? done.branch : `${done.branch}${done.branchCreated ? ` (new, from ${done.baseBranch})` : ''}`;
      const elsewhere = done.baseBranch && done.branch !== done.baseBranch && done.baseBranch !== done.repo.defaultBranch;
      return {
        content:
          `Committed ${many(done.changes.length, 'file')} to ${where} in ${done.repo.repo} (${shortSha(done.sha)}): ${oneLine(done.message, 200)}\n` +
          `${done.changes.slice(0, 60).map(changeLine).join('\n')}${done.changes.length > 60 ? `\n- and ${done.changes.length - 60} more` : ''}\n` +
          `Not run yet. Check it with repo_run on branch ${JSON.stringify(done.branch)} before you say it works.` +
          `${elsewhere ? `\nThis work belongs to ${done.baseBranch}, not to the default branch: open its pull request with baseBranch ${JSON.stringify(done.baseBranch)}.` : ''}`,
        artifacts: [{ type: 'github_workspace', data: card }]
      };
    })
});

// --- repo_run -----------------------------------------------------------------------------------------------------

const RUN_SAYS: Record<GithubRunStatus, string> = {
  queued: 'waiting for a machine',
  running: 'still running',
  passed: 'passed',
  failed: 'failed',
  cancelled: 'cancelled',
  timed_out: 'ran out of time',
  not_started: 'did not start'
};

const runText = (run: GithubRunArtifact): string => {
  const lines = [`Run ${run.runId} of ${run.repo} on ${run.branch}${run.commitSha ? ` (commit ${shortSha(run.commitSha)})` : ''}: ${RUN_SAYS[run.status]}.${run.message ? ` ${run.message}` : ''}`];
  if (run.status === 'passed') lines.push('Every command ended without an error.');
  else if (!isRunFinished(run.status)) {
    lines.push(
      `It has NOT passed. Look again with repo_run {"repo":${JSON.stringify(run.repo)},"runId":${JSON.stringify(run.runId)}}. If you end your turn before it finishes, say that it is still running and that the person can ask you to check it.`
    );
  } else lines.push('Do not say the code works. Read the output, fix the cause and run it again, or say plainly what failed.');
  lines.push(`Commands:\n${run.commands.map((c) => `$ ${oneLine(c, 300)}`).join('\n')}`);
  if (run.steps.length) lines.push(`Steps:\n${run.steps.map((s) => `- ${oneLine(s.name, 160)}: ${s.status}`).join('\n')}`);
  if (run.logTail) {
    const cut = run.logTail.length > LOG_CHARS;
    lines.push(`${cut || run.logTruncated ? 'The end of the output (the start is on GitHub)' : 'Output'}:\n${cut ? run.logTail.slice(-LOG_CHARS) : run.logTail}`);
  } else if (isRunFinished(run.status)) lines.push('Its output could not be read here.');
  return lines.join('\n');
};

const LOOK_BEFORE_ANOTHER = `Before you start another run, look at the latest workflow runs with repo_browse (action "activity"): if one on a ${RUN_BRANCH_PREFIX} branch is going, look at that one instead; its runId is the last part of the branch.`;

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.*-]{0,19}$/;

/** The machine a run asks for, and what of the request there is no such thing for. */
const environmentFrom = (value: unknown): { environment?: GithubRunEnvironment; unknown: string[] } => {
  const asked = record(value);
  if (!asked) return { unknown: [] };
  const unknown: string[] = [];
  const languages: Record<string, string> = {};
  for (const [name, raw] of Object.entries(record(asked.languages) || {})) {
    const version = typeof raw === 'number' ? String(raw) : text(raw);
    if ((RUN_LANGUAGES as readonly string[]).includes(name) && VERSION_RE.test(version)) languages[name] = version;
    else unknown.push(oneLine(`${name} ${version}`, 40));
  }
  const services = (Array.isArray(asked.services) ? asked.services : []).flatMap((s) => {
    if ((RUN_SERVICES as readonly unknown[]).includes(s)) return [s as (typeof RUN_SERVICES)[number]];
    unknown.push(oneLine(String(s), 40));
    return [];
  });
  const environment: GithubRunEnvironment = {
    ...(Object.keys(languages).length ? { languages } : {}),
    ...(services.length ? { services: Array.from(new Set(services)) } : {})
  };
  return { ...(Object.keys(environment).length ? { environment } : {}), unknown };
};

/** `going`: the runs this turn started and has not seen finish. When the person stops the turn, they are stopped too. */
const makeRepoRun = (ctx?: ToolContext, going = new Set<string>()): ChatTool => ({
  name: 'repo_run',
  description:
    "Run commands (install, build, test, lint, a script) on a branch of the signed-in user's own GitHub repository, on a fresh Ubuntu machine of their GitHub Actions, and read the output. Waits up to about two and a half minutes; for a longer run it returns a runId to look again with. This is the only way to know that repository code works. Never end a command with exit or exec: a run passes only when its script reaches the end. Uses their GitHub Actions minutes, so put the commands that belong together in one run.",
  parameters: obj(
    {
      repo: { type: 'string', description: 'owner/name' },
      commands: { type: 'array', items: { type: 'string' }, description: 'Shell commands, in order; the first one that fails stops the run. E.g. ["npm ci","npm test"].' },
      branch: { type: 'string', description: 'The branch repo_write named. Default: the branch you work on in this repository.' },
      environment: obj({
        languages: {
          type: 'object',
          description: 'Language to version, e.g. {"node":"22"}.',
          properties: Object.fromEntries(RUN_LANGUAGES.map((l) => [l, { type: 'string' }]))
        },
        services: {
          type: 'array',
          items: { type: 'string', enum: [...RUN_SERVICES] },
          description:
            'Databases on the same machine, empty at the start. The commands find their addresses, user and password included, in the environment: POSTGRES_URL, MYSQL_URL and REDIS_URL, and DATABASE_URL for the first of PostgreSQL and MySQL.'
        }
      }),
      directory: { type: 'string', description: 'A folder of the repository to run in.' },
      timeoutMinutes: { type: 'integer', description: '1 to 20. Default 10.' },
      runId: { type: 'string', description: 'Look again at a run that was still going, instead of starting one.' }
    },
    ['repo']
  ),
  execute: (args, signal, turn) =>
    withGithub(ctx, signal, allowOrConnect(args.repo), async (engine) => {
      const named = await repoOf(engine, args.repo);
      if ('fail' in named) return named.fail;
      const { repo } = named;
      const cardOf = (run: GithubRunArtifact): ChatArtifact => ({
        type: 'github_run',
        data: { ...run, connectionId: engine.connectionId } satisfies GithubRunArtifact
      });
      const report = (run: GithubRunArtifact, note = ''): ToolExecResult => {
        if (isRunFinished(run.status)) going.delete(run.runId);
        return { content: `${runText(run)}${note}`, artifacts: [cardOf(run)] };
      };
      const runId = text(args.runId);
      if (runId) return report(await engine.waitForRun({ repo, runId, maxMs: REPO_RUN_WAIT_MS }));

      const given = typeof args.commands === 'string' ? args.commands.split('\n') : Array.isArray(args.commands) ? args.commands : [];
      const commands = given.map(text).filter(Boolean);
      if (!commands.length) return say('What should run? Pass `commands`, e.g. ["npm ci","npm test"], or the `runId` of a run to look at again.');
      if (commands.length > MAX_COMMANDS) return say(`Nothing was run: at most ${MAX_COMMANDS} commands. Put the rest in a script in the repository.`);
      const secret = holdsCredential([{ where: 'a command', text: commands.join('\n') }]);
      if (secret) return secret;
      const { environment, unknown } = environmentFrom(args.environment);
      const directory = cleanRepoPath(args.directory);
      const branch = text(args.branch);
      const minutes = Number(args.timeoutMinutes);
      const started = await engine
        .startRun({
          repo,
          commands,
          ...(branch ? { branch } : {}),
          ...(environment ? { environment } : {}),
          ...(directory ? { directory } : {}),
          ...(Number.isFinite(minutes) && minutes > 0 ? { timeoutMinutes: Math.min(20, Math.max(1, Math.round(minutes))) } : {})
        })
        .catch((err) => {
          if (!(err instanceof GithubError) || err.problem !== 'unavailable') throw err;
          // The engine looked for it and cleaned up, but GitHub may not have answered that either.
          throw new GithubError('unavailable', `${err.message} ${LOOK_BEFORE_ANOTHER}`);
        });
      const note = unknown.length
        ? `\nNot set up, because runs offer only ${RUN_LANGUAGES.join(', ')} and ${RUN_SERVICES.join(', ')}: ${unknown.join(', ')}. Install anything else as a command.`
        : '';
      if (isRunFinished(started.status)) return report(started, note);
      // From here on the run exists, whatever becomes of this turn. Its card is on screen before the wait begins, and a
      // person who stops the turn, now or in a later step of it, stops the run too. Nothing waits for that.
      turn?.announce?.(cardOf(started));
      going.add(started.runId);
      const stop = turn?.stop ?? signal;
      const stopRun = () => {
        if (going.delete(started.runId)) void engine.cancelRun({ repo, runId: started.runId });
      };
      if (stop?.aborted) stopRun();
      else stop?.addEventListener('abort', stopRun, { once: true });
      try {
        const seen = await engine.waitForRun({ repo, runId: started.runId, maxMs: REPO_RUN_WAIT_MS });
        // What was started is known, also when GitHub would not say anything about it yet.
        return report({ ...started, ...seen, branch: started.branch, commands: started.commands }, note);
      } catch (err) {
        // It is running; only the look at it failed. Losing its id here would lose the run.
        if (signal?.aborted || !(err instanceof GithubError || err instanceof ConnectorAuthError)) throw err;
        return report({ ...started, message: `It started, but its state could not be read: ${err.message}` }, note);
      }
    })
});

// --- repo_ship ----------------------------------------------------------------------------------------------------

const makeRepoShip = (ctx?: ToolContext): ChatTool => ({
  name: 'repo_ship',
  description:
    "Finish work in the signed-in user's own GitHub repository. \"pull_request\" opens a draft pull request for a branch (or updates the one it has). \"merge\" and \"issue\" only show a card: nothing is merged or opened until the user presses its button. Merge only when they asked for it.",
  parameters: obj(
    {
      repo: { type: 'string', description: 'owner/name' },
      action: { type: 'string', enum: ['pull_request', 'merge', 'issue'] },
      branch: { type: 'string', description: 'pull_request: the branch repo_write named.' },
      baseBranch: { type: 'string', description: 'pull_request: the branch it should go into. Default: the one the work started from when that is known, else the default branch.' },
      title: { type: 'string', description: 'pull_request, issue.' },
      body: { type: 'string', description: 'pull_request, issue: Markdown. What changed and why, what was run and its result, what is left.' },
      number: { type: 'integer', description: 'merge: the pull request number.' }
    },
    ['repo', 'action']
  ),
  execute: (args, signal) => {
    const action = text(args.action);
    const title = oneLine(text(args.title), 250);
    const body = typeof args.body === 'string' ? args.body.trim().slice(0, 60_000) : '';
    const secret = holdsCredential([{ where: action === 'issue' ? 'the issue' : 'the pull request', text: `${title}\n${body}` }]);
    if (secret) return Promise.resolve(secret);
    const parsed = parseRepoName(args.repo);
    const unlinked: GithubActionRequest = action === 'issue' && parsed && title ? { kind: 'create_issue', repo: parsed.full, title, body } : { kind: 'connect' };
    return withGithub(ctx, signal, unlinked, async (engine) => {
      const named = await repoOf(engine, args.repo);
      if ('fail' in named) return named.fail;
      const { repo } = named;
      if (action === 'issue') {
        if (!title) return say('The issue needs a title.');
        return asks(engine, { kind: 'create_issue', repo, title, body });
      }
      if (action === 'merge') {
        const number = whole(args.number) || whole(args.pull);
        if (!number) return say('Which pull request? Pass its `number`; repo_browse with action "activity" lists them.');
        const pull = await engine.pull({ repo, number });
        if (pull.state !== 'open') return say(`Pull request #${number} of ${repo} is already ${pull.state}. There is nothing to merge.`);
        if (pull.mergeable === false) {
          return say(`Pull request #${number} of ${repo} conflicts with ${pull.base}, so it cannot be merged yet. No card was shown. Say so, and offer to resolve it: read the files on both branches and commit the merged text to ${pull.head}.`);
        }
        const { automationPaths, filesTruncated } = pull;
        const some = automationPaths.slice(0, 10).join(', ');
        const lead = [
          NOTHING_DONE.merge_pull,
          automationPaths.length
            ? `This pull request changes files that GitHub runs by itself, with the repository's secrets: ${some}${automationPaths.length > 10 ? `, and ${automationPaths.length - 10} more` : ''}. Name them in your line.`
            : '',
          filesTruncated ? 'It changes more files than could be listed, so the card may not name every file like that. Say so.' : ''
        ]
          .filter(Boolean)
          .join(' ');
        return asks(
          engine,
          {
            kind: 'merge_pull',
            repo,
            number,
            title: oneLine(pull.title, 250),
            headSha: pull.headSha,
            baseBranch: pull.base,
            ...(pull.draft ? { draft: true } : {}),
            ...(automationPaths.length ? { automationPaths } : {}),
            ...(filesTruncated ? { filesTruncated } : {})
          },
          lead
        );
      }
      if (action !== 'pull_request') return say('What should happen? `action` is pull_request, merge or issue.');
      const branch = text(args.branch);
      if (!branch) return say('Which branch? Pass the `branch` repo_write named.');
      if (!title) return say('The pull request needs a title that says what it changes.');
      const baseBranch = text(args.baseBranch);
      const pull = await engine.openPull({ repo, branch, ...(baseBranch ? { baseBranch } : {}), title, body });
      const card: GithubWorkspaceArtifact = {
        connectionId: engine.connectionId,
        account: engine.account,
        repo,
        branch: pull.head,
        baseBranch: pull.base,
        changes: [],
        pull: { number: pull.number, title: pull.title, draft: pull.draft, state: pull.state }
      };
      return {
        content: `${pull.draft ? 'Draft pull request' : 'Pull request'} #${pull.number} of ${repo} is open: ${oneLine(pull.title, 200)} (${pull.head} into ${pull.base}). It is not merged; the person reviews it.`,
        artifacts: [{ type: 'github_workspace', data: card }]
      };
    });
  }
});

export const GITHUB_TOOL_FACTORIES: Record<string, (ctx?: ToolContext) => ChatTool> = {
  repo_browse: makeRepoBrowse,
  repo_read: makeRepoRead,
  repo_create: makeRepoCreate,
  repo_write: makeRepoWrite,
  repo_run: makeRepoRun,
  repo_ship: makeRepoShip
};

/** The six repository tools, in the order they are used. */
export const REPO_TOOL_NAMES: readonly string[] = Object.freeze(Object.keys(GITHUB_TOOL_FACTORIES));
