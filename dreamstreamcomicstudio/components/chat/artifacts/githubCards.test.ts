import { describe, expect, it } from 'vitest';
import type { ChatArtifact, GithubActionArtifact, GithubRunArtifact, GithubWorkspaceArtifact } from '../../../apiTypes';
import type { GithubActionRequest, GithubFileChange } from '../../../shared/github';
import { githubCardTitle, hasHiddenCharacters, joinFileChanges, mergeFileChanges, requestLink, requestRepo, shownGithubCards, textPieces } from './githubCards';

const work = (over: Partial<GithubWorkspaceArtifact> = {}): ChatArtifact => ({
  type: 'github_workspace',
  data: { repo: 'octocat/app', branch: 'dreamstream/x', baseBranch: 'main', changes: [], ...over } satisfies GithubWorkspaceArtifact
});
const run = (over: Partial<GithubRunArtifact> = {}): ChatArtifact => ({
  type: 'github_run',
  data: { repo: 'octocat/app', runId: 'r1', branch: 'dreamstream/x', status: 'failed', commands: [], steps: [], ...over } satisfies GithubRunArtifact
});
const change = (path: string, status: GithubFileChange['status'], additions?: number, deletions?: number): GithubFileChange => ({ path, status, additions, deletions });
const data = (a: ChatArtifact | null) => a?.data as GithubWorkspaceArtifact;

describe('shownGithubCards', () => {
  it('shows one card per repository and branch: the last, with the files of all, and keeps every index', () => {
    const cards = [
      { type: 'weather', data: {} } as ChatArtifact,
      work({ commit: { sha: 'aaaaaaa1', message: 'one' }, private: true, changes: [change('a.ts', 'added', 10, 0), change('b.ts', 'modified', 1, 1)] }),
      run(),
      work({ repo: 'Octocat/App', commit: { sha: 'bbbbbbb2', message: 'two' }, changes: [change('a.ts', 'modified', 4, 2)] }),
      run({ runId: 'r2', status: 'passed' }),
      work({ pull: { number: 3, title: 'T', draft: true, state: 'open' } })
    ];
    const shown = shownGithubCards(cards);
    // Where the branch started is said once, by the commit that made it.
    const [started] = shownGithubCards([work({ baseBranch: 'develop' }), work({ baseBranch: undefined, commit: { sha: 'ccccccc3', message: 'three' } })]).filter(Boolean);
    expect(data(started)).toMatchObject({ baseBranch: 'develop', commit: { message: 'three' } });
    expect(shown).toHaveLength(cards.length);
    expect(shown.map((a) => !!a)).toEqual([true, false, false, false, true, true]);
    expect(shown[0]).toBe(cards[0]);
    expect(shown[4]).toBe(cards[4]); // a run stands as it came
    // The pull request card said nothing of the files, the commit or who can see the repository: they still stand.
    expect(data(shown[5])).toMatchObject({ private: true, commit: { message: 'two' }, pull: { number: 3 } });
    expect(data(shown[5]).changes).toEqual([{ path: 'a.ts', status: 'added', additions: 12, deletions: 0 }, change('b.ts', 'modified', 1, 1)]);
    // The stored cards are not changed.
    expect((cards[5].data as GithubWorkspaceArtifact).changes).toEqual([]);
  });

  it('keeps another branch, another repository and other card types apart', () => {
    const cards = [work(), work({ branch: 'dreamstream/y' }), work({ repo: 'octocat/other' }), run(), run({ branch: 'main' })];
    expect(shownGithubCards(cards)).toEqual(cards);
    expect(shownGithubCards(cards)[0]).toBe(cards[0]);
  });

  it('leaves alone what it cannot read', () => {
    const broken = [{ type: 'github_workspace', data: null }, { type: 'github_workspace', data: { repo: 'a/b' } }, { type: 'github_run', data: undefined }] as unknown as ChatArtifact[];
    expect(shownGithubCards(broken)).toEqual(broken);
    const noFiles = [work({ changes: undefined }), work({ changes: [change('a.ts', 'added', 1, 0)] })];
    expect(data(shownGithubCards(noFiles)[1]).changes).toHaveLength(1);
  });
});

describe('requests that wait for the person', () => {
  const ask = (request: GithubActionRequest, connectionId?: string): ChatArtifact => ({ type: 'github_action', data: { connectionId, request } satisfies GithubActionArtifact });
  const allow = (repo = 'octocat/app') => ask({ kind: 'allow_repo', repo }, 'c1');
  const merge = (over: object = {}) => ask({ kind: 'merge_pull', repo: 'octocat/app', number: 3, title: 'T', headSha: 'a', baseBranch: 'main', ...over }, 'c1');
  const kept = (cards: ChatArtifact[], inUse?: number) => shownGithubCards(cards, inUse).map((a, i) => (a ? i : null)).filter((i) => i !== null);

  it('keeps the first of the same request, as it came', () => {
    const cards = [allow(), run(), allow('Octocat/App'), merge(), allow(), merge({ title: 'Another title' })];
    expect(kept(cards)).toEqual([0, 1, 3]);
    expect(shownGithubCards(cards)[0]).toBe(cards[0]);
  });

  it('keeps requests that would do something else apart', () => {
    expect(kept([allow(), allow('octocat/other'), merge(), merge({ number: 4 }), merge({ headSha: 'b' }), merge({ baseBranch: 'next' })])).toEqual([0, 1, 2, 3, 4, 5]);
    const change = (over: object) => ask({ kind: 'commit_automation', repo: 'octocat/app', branch: 'dreamstream/ci', message: 'CI', files: [{ path: 'a', content: 'x' }], ...over }, 'c1');
    expect(kept([change({}), change({ files: [{ path: 'a', content: 'y' }] }), change({ baseBranch: 'next' }), change({ message: 'Other words' })])).toEqual([0, 1, 2]);
  });

  it('leaves out a card that only connects when another one does it too, but never the one in use', () => {
    const connect = ask({ kind: 'connect' });
    const create = ask({ kind: 'create_repo', name: 'app', private: true });
    expect(kept([connect])).toEqual([0]);
    expect(kept([connect, run(), create])).toEqual([1, 2]);
    expect(kept([create, connect])).toEqual([0]);
    expect(kept([connect, run(), create], 0)).toEqual([0, 1]);
    expect(kept([connect, run(), create], 2)).toEqual([1, 2]);
    // A request whose account is linked has nothing to connect.
    expect(kept([connect, allow()])).toEqual([0, 1]);
  });
});

describe('characters that do not show', () => {
  const char = (code: number) => String.fromCodePoint(code);

  it.each([
    ['right to left', 0x202e, 'U+202E'],
    ['an isolate', 0x2066, 'U+2066'],
    ['an Arabic letter mark', 0x061c, 'U+061C'],
    ['a zero width space', 0x200b, 'U+200B'],
    ['a joiner between Latin letters', 0x200d, 'U+200D'],
    ['a soft hyphen', 0x00ad, 'U+00AD'],
    ['a byte order mark', 0xfeff, 'U+FEFF'],
    ['a blank letter', 0x3164, 'U+3164'],
    ['a blank jamo', 0x115f, 'U+115F'],
    ['a half width blank', 0xffa0, 'U+FFA0'],
    ['blank braille', 0x2800, 'U+2800'],
    ['a tag', 0xe0041, 'U+E0041'],
    ['a variation selector', 0xe0100, 'U+E0100'],
    ['a line separator', 0x2028, 'U+2028'],
    ['an escape', 0x1b, 'U+001B'],
    ['a carriage return inside a line', 0x0d, 'U+000D']
  ])('names %s where it stands', (_, code, name) => {
    expect(textPieces(`a${char(code)}b`)).toEqual(['a', { hidden: name }, 'b']);
    expect(hasHiddenCharacters(`a${char(code)}b`)).toBe(true);
  });

  it.each([
    ['plain text', 'on: push\n\trun: a  b\n'],
    ['Windows line ends', 'on: push\r\njobs:\r\n'],
    ['emoji', '⚠️ 1️⃣ 👩‍💻 👍🏽 🏳️‍🌈 ✅'],
    ['other scripts', '日本語 Привет हिन्दी עברית'],
    ['a joiner inside a Persian word', `می${char(0x200c)}شود`],
    ['nothing', '']
  ])('leaves %s as it is', (_, value) => {
    expect(textPieces(value).join('')).toBe(value);
    expect(hasHiddenCharacters(value)).toBe(false);
  });

  it('counts a long run instead of naming all of it, and keeps the rest of the text', () => {
    const run = [...'hidden'].map((c) => char(0xe0000 + (c.codePointAt(0) ?? 0))).join('');
    expect(textPieces(`🙂${run}\nnext`)).toEqual(['🙂', { hidden: 'U+E0068 U+E0069 U+E0064 and 3 more' }, '\nnext']);
    expect(hasHiddenCharacters(null)).toBe(false);
  });
});

describe('two changes to one file', () => {
  it.each([
    ['new, then changed: still new, at its present length', change('f', 'added', 10, 0), change('f', 'modified', 4, 2), { path: 'f', status: 'added', additions: 12, deletions: 0 }],
    ['new, then deleted: nothing is left of it', change('f', 'added', 10, 0), change('f', 'deleted', 0, 10), null],
    ['changed twice: both counts', change('f', 'modified', 3, 1), change('f', 'modified', 2, 5), { path: 'f', status: 'modified', additions: 5, deletions: 6 }],
    ['changed, then deleted: what the file had before', change('f', 'modified', 3, 1), change('f', 'deleted', 0, 12), { path: 'f', status: 'deleted', additions: 0, deletions: 10 }],
    ['deleted, then written again: changed', change('f', 'deleted', 0, 8), change('f', 'added', 9, 0), { path: 'f', status: 'modified', additions: 9, deletions: 8 }],
    ['a count nobody sent is not made up', change('f', 'modified'), change('f', 'modified', 2, 5), { path: 'f', status: 'modified' }]
  ])('%s', (_, first, then, expected) => {
    expect(joinFileChanges(first, then)).toEqual(expected);
  });

  it('a file that came and went is off the list, and comes back as new', () => {
    expect(mergeFileChanges([[change('f', 'added', 1, 0)], [change('f', 'deleted', 0, 1)]])).toEqual([]);
    expect(mergeFileChanges([[change('f', 'added', 1, 0)], [change('f', 'deleted', 0, 1)], [change('f', 'added', 5, 0)]])).toEqual([change('f', 'added', 5, 0)]);
  });
});

describe('names and links', () => {
  it('names a new repository with its owner once that is known', () => {
    expect(requestRepo({ kind: 'create_repo', name: 'app', private: true })).toBe('app');
    expect(requestRepo({ kind: 'create_repo', name: 'app', private: true }, 'octocat')).toBe('octocat/app');
    expect(requestRepo({ kind: 'create_repo', name: 'app', owner: 'team', private: true }, 'octocat')).toBe('team/app');
  });

  it('says GitHub, never "Github action"', () => {
    expect(githubCardTitle({ type: 'github_action', data: { request: { kind: 'allow_repo', repo: 'a/b' } } })).toBe('Allow work in a repository: a/b');
    expect(githubCardTitle({ type: 'github_action', data: {} })).toBe('GitHub');
    expect(githubCardTitle(run())).toBe('Run on GitHub: octocat/app, dreamstream/x');
    expect(githubCardTitle({ type: 'weather', data: {} })).toBeUndefined();
  });

  it('links a request to its own page, and only on GitHub', () => {
    expect(requestLink({ kind: 'merge_pull', repo: 'a/b', number: 4, title: '', headSha: '', baseBranch: 'main' })).toBe('https://github.com/a/b/pull/4');
    expect(requestLink({ kind: 'commit_automation', repo: 'a/b', branch: 'dreamstream/ci', message: '', files: [] })).toBe('https://github.com/a/b/tree/dreamstream/ci');
    expect(requestLink({ kind: 'create_repo', name: 'app', private: true })).toBeUndefined();
  });
});
