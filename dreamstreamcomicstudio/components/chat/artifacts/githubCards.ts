// What the GitHub cards share, without React: one card per branch and per request in an answer, the marks for characters
// that do not show, and the words for what happened.
//
// An answer that writes code sends a card with every commit, and one with every look at a run. For the reader that is
// one piece of work, so only the last card of a repository and branch is shown, with the files of all of them. A request
// that waits for the person can be made more than once too: it is asked once, by its first card. The others render
// nothing but keep their index: a card's saved outcome is found by its place in the answer (cardOutcomes.ts), so nothing
// may be taken out of the list.

import type { ChatArtifact, GithubActionArtifact, GithubRunArtifact, GithubWorkspaceArtifact } from '../../../apiTypes';
import { githubLinks, isGithubLink, type GithubActionRequest, type GithubFileChange, type GithubRunStatus } from '../../../shared/github';
import { cardIdentity } from './cardOutcomes';

export const GITHUB_ACTION = 'github_action';
export const GITHUB_WORKSPACE = 'github_workspace';
export const GITHUB_RUN = 'github_run';

// A card's data was written by a tool and has been through storage: a field that is not what its type says must not
// take the answer down.
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = <T,>(v: readonly T[] | undefined): readonly T[] => (Array.isArray(v) ? v : []);
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

const lines = (additions?: number, deletions?: number): Pick<GithubFileChange, 'additions' | 'deletions'> => ({
  ...(additions === undefined ? {} : { additions: Math.max(0, additions) }),
  ...(deletions === undefined ? {} : { deletions: Math.max(0, deletions) })
});

/** Two changes to one file, one after the other, as one. Null: it was added and deleted again, so nothing is left. */
export const joinFileChanges = (first: GithubFileChange, then: GithubFileChange): GithubFileChange | null => {
  const [a1, d1, a2, d2] = [count(first.additions), count(first.deletions), count(then.additions), count(then.deletions)];
  const known = a1 !== undefined && d1 !== undefined && a2 !== undefined && d2 !== undefined;
  const { path } = first;
  if (first.status === 'added') {
    if (then.status === 'deleted') return null;
    // Still a new file: it is as long as what was added, less what was taken out again.
    return { path, status: 'added', ...(known ? lines(a1 + a2 - d1 - d2, 0) : {}) };
  }
  if (then.status === 'deleted') return { path, status: 'deleted', ...(known ? lines(0, d2 + d1 - a1) : {}) };
  return { path, status: 'modified', ...(known ? lines(a1 + a2, d1 + d2) : {}) };
};

export const mergeFileChanges = (groups: readonly (readonly GithubFileChange[] | undefined)[]): GithubFileChange[] => {
  const byPath = new Map<string, GithubFileChange>();
  for (const group of groups) {
    for (const change of list(group)) {
      if (!text(change?.path)) continue;
      const before = byPath.get(change.path);
      const now = before ? joinFileChanges(before, change) : change;
      if (now) byPath.set(change.path, now);
      else byPath.delete(change.path);
    }
  }
  return [...byPath.values()];
};

/** Later cards say what is new; a commit or a pull request they leave out is still there. */
const mergeWorkspaces = (cards: readonly GithubWorkspaceArtifact[]): GithubWorkspaceArtifact => {
  const last = cards[cards.length - 1];
  const newest = <K extends keyof GithubWorkspaceArtifact>(key: K): GithubWorkspaceArtifact[K] | undefined => {
    for (let i = cards.length - 1; i >= 0; i -= 1) if (cards[i][key] !== undefined) return cards[i][key];
    return undefined;
  };
  const kept: Partial<GithubWorkspaceArtifact> = {};
  for (const key of ['connectionId', 'account', 'private', 'baseBranch', 'commit', 'pull'] as const) {
    const value = newest(key);
    if (value !== undefined) Object.assign(kept, { [key]: value });
  }
  return { ...last, ...kept, changes: mergeFileChanges(cards.map((c) => c.changes)) };
};

const groupOf = (artifact: ChatArtifact): string | null => {
  // Two cards that would do the same thing share one saved outcome, so one of them is enough.
  if (artifact.type === GITHUB_ACTION) return cardIdentity(artifact) ?? null;
  if (artifact.type !== GITHUB_WORKSPACE && artifact.type !== GITHUB_RUN) return null;
  const { repo, branch } = (artifact.data ?? {}) as { repo?: unknown; branch?: unknown };
  // GitHub's repository names do not tell capitals apart; its branch names do.
  return text(repo) && text(branch) ? `${artifact.type}|${text(repo).toLowerCase()}|${text(branch)}` : null;
};

/** A card that only links the account, and one that has to link it before it can do what it asks. */
const onlyConnects = ({ type, data }: ChatArtifact): boolean => type === GITHUB_ACTION && (data as GithubActionArtifact | null)?.request?.kind === 'connect';
const connectsFirst = (artifact: ChatArtifact): boolean => {
  const data = artifact.data as GithubActionArtifact | null;
  return artifact.type === GITHUB_ACTION && !!data?.request && !data.connectionId && !onlyConnects(artifact);
};

/**
 * The cards of one answer as they are shown, index for index: null where another card stands in for this one. A card that
 * stands alone is returned as it came, the same object. `inUse`: the card whose button is at work, if one is.
 */
export const shownGithubCards = (artifacts: readonly ChatArtifact[], inUse = -1): (ChatArtifact | null)[] => {
  const groups = new Map<string, number[]>();
  artifacts.forEach((artifact, i) => {
    const group = groupOf(artifact);
    if (group) groups.set(group, [...(groups.get(group) ?? []), i]);
  });
  const shown: (ChatArtifact | null)[] = [...artifacts];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    if (artifacts[members[0]].type === GITHUB_ACTION) {
      for (const i of members.slice(1)) shown[i] = null;
      continue;
    }
    const last = members[members.length - 1];
    for (const i of members) if (i !== last) shown[i] = null;
    if (artifacts[last].type === GITHUB_WORKSPACE) {
      shown[last] = { ...artifacts[last], data: mergeWorkspaces(members.map((i) => artifacts[i].data as GithubWorkspaceArtifact)) };
    }
  }
  // One card at a time offers to link the account: the one that also asks for something, unless the person is signing in
  // on the other. Taking that one away would close its window.
  if (artifacts.some(connectsFirst)) {
    const spare = artifacts[inUse] && onlyConnects(artifacts[inUse]) ? connectsFirst : onlyConnects;
    artifacts.forEach((artifact, i) => {
      if (spare(artifact)) shown[i] = null;
    });
  }
  return shown;
};

// --- Text the person approves -------------------------------------------------------------------------------------

/**
 * Characters that show nothing, or change the order a line reads in. The branches before the group are what looks like
 * one and is not: an emoji with its joiners, and the joiners inside words of the Arabic and Indic scripts. A carriage
 * return counts unless it ends a line.
 */
const HIDDEN_CHARACTERS =
  // eslint-disable-next-line no-control-regex, no-misleading-character-class
  /[0-9#*]\ufe0f\u20e3|\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*|[\u0620-\u0dff][\u200c\u200d](?=[\u0620-\u0dff])|((?:[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]|\r(?!\n))+)/gu;

/** A mark names this many characters of a run, and counts the rest. */
const NAMED = 3;
const codeName = (character: string): string => `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;

/** A text in pieces: what shows as it is, and the names of what would not show ("U+202E"). */
export const textPieces = (raw: unknown): (string | { hidden: string })[] => {
  const value = text(raw);
  const pieces: (string | { hidden: string })[] = [];
  let from = 0;
  for (const match of value.matchAll(HIDDEN_CHARACTERS)) {
    if (!match[1]) continue;
    if (match.index > from) pieces.push(value.slice(from, match.index));
    const names = [...match[1]].map(codeName);
    pieces.push({ hidden: names.length > NAMED ? `${names.slice(0, NAMED).join(' ')} and ${names.length - NAMED} more` : names.join(' ') });
    from = match.index + match[0].length;
  }
  if (from < value.length) pieces.push(value.slice(from));
  return pieces;
};

export const hasHiddenCharacters = (value: unknown): boolean => textPieces(value).some((piece) => typeof piece !== 'string');

/** The same in one string, for a name that is only read out. */
export const spelledOut = (value: unknown): string => textPieces(value).map((piece) => (typeof piece === 'string' ? piece : piece.hidden)).join('');

// --- Words --------------------------------------------------------------------------------------------------------

/** The repository a request is about. A new one has no owner yet when it goes to the person's own account. */
export const requestRepo = (request: GithubActionRequest, account?: string): string => {
  if (request.kind === 'connect') return '';
  if (request.kind !== 'create_repo') return text(request.repo);
  const owner = text(request.owner) || text(account);
  return owner ? `${owner}/${text(request.name)}` : text(request.name);
};

const ACTION_TITLES: Record<GithubActionRequest['kind'], string> = {
  connect: 'Connect GitHub',
  create_repo: 'Create a repository',
  allow_repo: 'Allow work in a repository',
  merge_pull: 'Merge a pull request',
  create_issue: 'Open an issue',
  commit_automation: 'Change a workflow file'
};
export const actionTitle = (kind: GithubActionRequest['kind']): string => ACTION_TITLES[kind] ?? 'GitHub';

/** The card's name for its frame and for the size it remembers. */
export const githubCardTitle = (artifact: { type: string; data: unknown }): string | undefined => {
  if (artifact.type === GITHUB_ACTION) {
    const data = artifact.data as GithubActionArtifact | null;
    if (!data?.request) return 'GitHub';
    const about = requestRepo(data.request, data.account);
    return about ? `${actionTitle(data.request.kind)}: ${about}` : actionTitle(data.request.kind);
  }
  if (artifact.type !== GITHUB_WORKSPACE && artifact.type !== GITHUB_RUN) return undefined;
  const { repo, branch } = (artifact.data ?? {}) as Partial<GithubRunArtifact>;
  const where = [text(repo), text(branch)].filter(Boolean).join(', ');
  const what = artifact.type === GITHUB_RUN ? 'Run on GitHub' : 'Code on GitHub';
  return where ? `${what}: ${where}` : what;
};

export const RUN_STATUS_WORDS: Record<GithubRunStatus, string> = {
  queued: 'Waiting for a machine',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  timed_out: 'Took too long',
  not_started: 'Did not start'
};

/** GitHub's own page for what a request is about, for a card that is over. */
export const requestLink = (request: GithubActionRequest): string | undefined => {
  const href =
    request.kind === 'allow_repo' || request.kind === 'create_issue'
      ? `https://github.com/${text(request.repo)}`
      : request.kind === 'merge_pull'
        ? `https://github.com/${text(request.repo)}/pull/${request.number}`
        : request.kind === 'commit_automation'
          ? githubLinks(text(request.repo), text(request.branch)).repo
          : undefined;
  return isGithubLink(href) ? href : undefined;
};
