// The GitHub approval card: it says what will happen, acts once, and links the account first when it has to.
// The harness stands in for the chat like the one in CalendarEventDraft.persist.test.tsx: it keeps the turn, applies
// `settle`, and remounts the card from what was recorded.
import React, { useEffect, useReducer } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ChatArtifact, GithubActionArtifact } from '../../../apiTypes';
import type { ChatArtifactState } from '../../../services/chatStorage';
import type { CatalogEntry, ConnectionSummary } from '../../../services/connectorsApi';

const engine = vi.hoisted(() => ({ approveGithubAction: vi.fn() }));
vi.mock('../../../services/githubApi', async (original) => ({ ...(await original<typeof import('../../../services/githubApi')>()), ...engine }));
const connectors = vi.hoisted(() => ({ fetchCatalog: vi.fn(), fetchConnections: vi.fn(), connectConnector: vi.fn(), disconnectConnection: vi.fn() }));
vi.mock('../../../services/connectorsApi', () => connectors);

import { __resetChatStreamsForTests } from '../../../services/chatStreams';
import { GITHUB_TOKEN_FORM_URL } from '../../../shared/github';
import { ArtifactTurnsContext, ChatArtifacts, type ArtifactTurnsValue } from './ChatArtifacts';
import { GithubActionCard } from './GithubActionCard';
import { DensityProvider } from './kit';
import { githubAllowDemo, githubAutomationDemo, githubConnectDemo, githubCreateDemo, githubIssueDemo, githubMergeDemo } from '../gallery/githubDemos';

type Stored = { artifacts: ChatArtifact[]; artifactState?: Record<string, ChatArtifactState>; passed: boolean };
type Store = { turn: Stored; listeners: Set<() => void>; log: (string | null)[] };

const ChatHarness: React.FC<{ store: Store }> = ({ store }) => {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    store.listeners.add(rerender);
    return () => {
      store.listeners.delete(rerender);
    };
  }, [store]);
  const turn = store.turn;
  const value: ArtifactTurnsValue = {
    turnFor: (artifacts) =>
      artifacts === turn.artifacts
        ? {
            sessionId: 's1',
            turnId: 't1',
            passed: turn.passed,
            busy: false,
            variant: 0,
            artifactState: turn.artifactState,
            settle: (key, state) => {
              const next = { ...(store.turn.artifactState || {}) };
              if (state) next[key] = state;
              else delete next[key];
              store.turn = { ...store.turn, artifactState: next };
              store.log.push(state?.status ?? null);
              for (const fn of Array.from(store.listeners)) fn();
            }
          }
        : null
  };
  return (
    <ArtifactTurnsContext.Provider value={value}>
      <ChatArtifacts artifacts={turn.artifacts} />
    </ArtifactTurnsContext.Provider>
  );
};
const storeOf = (data: GithubActionArtifact, over: Partial<Stored> = {}): Store => ({
  turn: { artifacts: [{ type: 'github_action', data }], passed: false, ...over },
  listeners: new Set(),
  log: []
});
const mount = (store: Store) => render(<ChatHarness store={store} />);
const reload = (store: Store) => {
  cleanup();
  store.turn = JSON.parse(JSON.stringify(store.turn)) as Stored;
  return mount(store);
};
const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); });
};
const settled = () => document.querySelector('[data-settled="github_action"]')?.textContent ?? '';
const status = (code: number, message = 'x') => Object.assign(new Error(message), { status: code });

const entry: CatalogEntry = {
  id: 'github', displayName: 'GitHub', description: '', icon: 'Github', category: 'developer', authType: 'user_oauth', requiredScopes: [],
  capabilities: { searchable: false, syncable: false, realtime: false, apiKeyBased: false }, userProvidesKey: true, configured: true, oauthReady: true
};
const linked: ConnectionSummary = {
  id: 'conn-new', connectorId: 'github', status: 'connected', authType: 'user_oauth', accountIdentifier: 'octocat', accountLabel: 'Mona Lisa', grantedScopes: [], lastError: null, lastSyncAt: null, sync: null
};

let sent: string[];
const hear = (e: Event) => sent.push((e as CustomEvent<{ text: string }>).detail.text);
beforeEach(() => {
  __resetChatStreamsForTests();
  engine.approveGithubAction.mockReset().mockImplementation(async (_: string, request: { kind: string; repo?: string }) => ({
    kind: request.kind,
    repo: request.repo ?? 'octocat/habit-tracker',
    htmlUrl: `https://github.com/${request.repo ?? 'octocat/habit-tracker'}`
  }));
  connectors.fetchCatalog.mockReset().mockResolvedValue([entry]);
  connectors.fetchConnections.mockReset().mockResolvedValue([]);
  connectors.connectConnector.mockReset().mockResolvedValue({ mode: 'completed', connection: linked });
  sent = [];
  window.addEventListener('dreamstream:send', hear);
});
afterEach(() => {
  cleanup();
  window.removeEventListener('dreamstream:send', hear);
  vi.restoreAllMocks();
});

describe('what the button does', () => {
  it.each([
    ['Create repository', githubCreateDemo, githubCreateDemo.request, 'I created octocat/habit-tracker on GitHub. Go ahead.', 'Created octocat/habit-tracker'],
    ['Allow', githubAllowDemo, githubAllowDemo.request, 'You can work in octocat/habit-tracker now. Go ahead.', 'You allowed work in octocat/habit-tracker'],
    ['Approve and commit', githubAutomationDemo, githubAutomationDemo.request, 'I approved the workflow change on dreamstream/run-tests-on-push in octocat/habit-tracker. Go ahead.', 'Committed the workflow change to dreamstream/run-tests-on-push'],
    ['Merge', githubMergeDemo, githubMergeDemo.request, null, 'Merged #12 into main'],
    ['Open issue', githubIssueDemo, githubIssueDemo.request, null, 'Opened an issue in octocat/habit-tracker']
  ])('%s: once, recorded before and after, and the chat goes on only where it should', async (button, data, request, text, line) => {
    const store = storeOf(data);
    mount(store);
    const press = screen.getByRole('button', { name: button });
    fireEvent.click(press);
    fireEvent.click(press);
    expect(store.log).toEqual(['pending']);
    await flush();
    expect(engine.approveGithubAction).toHaveBeenCalledTimes(1);
    expect(engine.approveGithubAction).toHaveBeenCalledWith('demo-connection', request);
    expect(store.log).toEqual(['pending', 'done']);
    expect(sent).toEqual(text ? [text] : []);
    expect(settled()).toContain(line);

    const { container } = reload(store);
    expect(settled()).toContain(line);
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByRole('link').getAttribute('href')).toMatch(/^https:\/\/github\.com\/octocat\/habit-tracker/);
    expect(sent).toHaveLength(text ? 1 : 0);
  });

  it('creates it public when the person switched, and says so in words first', async () => {
    mount(storeOf(githubCreateDemo));
    expect(screen.getByText(/Private: only you/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Public' }));
    expect(screen.getByText(/Public: anyone on the internet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
    await flush();
    expect(engine.approveGithubAction.mock.calls[0][1]).toMatchObject({ kind: 'create_repo', private: false });
  });
});

describe('what it says before the button', () => {
  const card = (request: GithubActionArtifact['request']): GithubActionArtifact => ({ connectionId: 'c1', account: 'octocat', request });
  const words = () => document.body.textContent ?? '';
  const covers = [
    'Open pull requests, as drafts where GitHub allows them.',
    'Run its code in GitHub Actions, on its owner’s Actions minutes.',
    'Start the repository’s own workflows with a commit or a pull request. They run that code and can use the repository’s secrets. Other services connected to it may start too.'
  ];

  it.each(['compact', 'detailed'] as const)('lists what a yes to a repository covers, in the %s size too', (density) => {
    render(<DensityProvider value={density}><GithubActionCard data={githubAllowDemo} /></DensityProvider>);
    for (const part of ['Commit to dreamstream/ branches, never to its default branch.', ...covers]) expect(words()).toContain(part);
    expect(words().includes('You can take this back in Settings')).toBe(density === 'detailed');
    // Reading needs no yes for one repository, so it is not on the list of what this button adds.
    expect(words()).not.toMatch(/\bread\b/i);
    cleanup();
    render(<DensityProvider value={density}><GithubActionCard data={githubCreateDemo} /></DensityProvider>);
    for (const part of ['Commit to its default branch and to dreamstream/ branches.', ...covers]) expect(words()).toContain(part);
  });

  it('speaks of Actions minutes only where runs use them, and of a README only where one is added', () => {
    mount(storeOf(card({ kind: 'allow_repo', repo: 'octocat/app', private: false })));
    expect(words()).toContain('Run its code in GitHub Actions.');
    expect(words()).not.toContain('minutes');
    expect(words()).not.toContain('README');
    cleanup();
    mount(storeOf(card({ kind: 'allow_repo', repo: 'octocat/app', private: true, empty: true })));
    expect(words()).toContain('It is empty, so Allow also adds a first README.');
    expect(words()).toContain('Commit to dreamstream/ branches.');
  });

  it.each([
    ['the person’s own account', undefined, 'Private: only you and the people you invite can see it.'],
    ['their own account, named', 'Octocat', 'Private: only you and the people you invite can see it.'],
    ['an organisation', 'acme-org', 'Private: only people acme-org gives access to can see it. In an organisation, that is every member by default.']
  ])('says who can see a private repository of %s', (_, owner, line) => {
    mount(storeOf(card({ kind: 'create_repo', name: 'app', owner, private: true })));
    expect(screen.getByText(/^Private:/).textContent).toBe(line);
  });

  it('names the workflow files a merge brings in, and says when there may be more', () => {
    const merge = (over: object) => {
      cleanup();
      mount(storeOf({ ...githubMergeDemo, request: { ...githubMergeDemo.request, automationPaths: undefined, ...over } as GithubActionArtifact['request'] }));
    };
    const warning = 'GitHub runs workflow files by itself, with the repository’s secrets.';
    merge({});
    expect(words()).not.toContain(warning);
    merge({ automationPaths: ['.github/workflows/a.yml', '.github/actions/setup/action.yml'], filesTruncated: false });
    expect(words()).toContain(warning);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(expect.arrayContaining(['.github/workflows/a.yml', '.github/actions/setup/action.yml']));
    expect(words()).not.toContain('more files than could be checked');
    merge({ automationPaths: ['.github/workflows/a.yml'], filesTruncated: true });
    expect(words()).toContain('There may be more: it changes more files than could be checked here.');
    merge({ automationPaths: [], filesTruncated: true });
    expect(words()).toContain(`${warning} This pull request changes more files than could be checked here, so there may be some among them.`);
  });

  it('a draft is marked ready first; a pull request that is not a draft says nothing of it', () => {
    mount(storeOf(githubMergeDemo));
    expect(screen.getByText(/Marks it ready for review first/)).toBeTruthy();
    cleanup();
    mount(storeOf({ ...githubMergeDemo, request: { ...githubMergeDemo.request, draft: false } as GithubActionArtifact['request'] }));
    expect(screen.queryByText(/ready for review/)).toBeNull();
  });

  it('shows every workflow file whole, a deleted one as deleted, and where a new branch starts', () => {
    const files = [{ path: '.github/workflows/a.yml', content: 'name: A\non: push\n' }, { path: '.github/workflows/c.yml', content: null }];
    mount(storeOf({ connectionId: 'c1', request: { kind: 'commit_automation', repo: 'octocat/app', branch: 'dreamstream/ci', baseBranch: 'develop', message: 'CI', files } }));
    expect(screen.getByRole('region', { name: 'Text of .github/workflows/a.yml' }).textContent).toBe('name: A\non: push\n');
    // Nothing to scroll sideways to: a long line goes on below itself.
    expect(screen.getByRole('region', { name: 'Text of .github/workflows/a.yml' }).className.split(' ')).toEqual(expect.arrayContaining(['whitespace-pre-wrap', '[overflow-wrap:anywhere]', 'overflow-y-auto']));
    expect(screen.getByText('Will be deleted')).toBeTruthy();
    expect(screen.queryByText(/characters that do not show/)).toBeNull();
    expect(screen.getByText('dreamstream/ci (new, starts from develop)')).toBeTruthy();
    expect(screen.getByText(/GitHub runs workflow files by itself, with the repository’s secrets/)).toBeTruthy();
  });

  const turned = `a${String.fromCharCode(0x202e)}b`;
  const workflow = { kind: 'commit_automation' as const, repo: 'octocat/app', branch: 'dreamstream/ci', message: 'CI', files: [{ path: '.github/workflows/a.yml', content: 'on: push\n' }] };
  it.each<[string, GithubActionArtifact['request']]>([
    ['a file', { ...workflow, files: [{ path: 'a.yml', content: turned }] }],
    ['a path', { ...workflow, files: [{ path: turned, content: 'on: push\n' }] }],
    ['the path of a deleted file', { ...workflow, files: [{ path: turned, content: null }] }],
    ['a commit message', { ...workflow, message: turned }],
    ['the branch it starts from', { ...workflow, baseBranch: turned }],
    ['a pull request’s title', { kind: 'merge_pull', repo: 'octocat/app', number: 1, title: turned, headSha: 'a'.repeat(40), baseBranch: 'main' }],
    ['a workflow file it changes', { kind: 'merge_pull', repo: 'octocat/app', number: 1, title: 'T', headSha: 'a'.repeat(40), baseBranch: 'main', automationPaths: [turned] }],
    ['an issue’s title', { kind: 'create_issue', repo: 'octocat/app', title: turned, body: '' }],
    ['an issue’s text', { kind: 'create_issue', repo: 'octocat/app', title: 'T', body: turned }],
    ['a description', { kind: 'create_repo', name: 'app', description: turned, private: true }]
  ])('writes out a character that does not show in %s, and says so once', (_, request) => {
    mount(storeOf(card(request)));
    expect(words()).toContain('aU+202Eb');
    expect(document.body.innerHTML).not.toContain(turned);
    expect(screen.getAllByText(/characters that do not show/)).toHaveLength(1);
  });

  it('shows the issue as text, never as markup', () => {
    mount(storeOf({ connectionId: 'c1', request: { kind: 'create_issue', repo: 'octocat/app', title: '<img src=x>', body: '<script>1</script> **bold**' } }));
    expect(screen.getByRole('region', { name: 'Text of the issue' }).textContent).toBe('<script>1</script> **bold**');
    expect(document.querySelector('img, script')).toBeNull();
  });

  it.each([[{}], [{ request: null }], [null]])('draws nothing for %j', (data) => {
    const { container } = render(<GithubActionCard data={data as unknown as GithubActionArtifact} />);
    expect(container.textContent).toBe('');
  });

  it('a kind it does not know explains itself and does not break the answer', () => {
    render(<GithubActionCard data={{ connectionId: 'c1', request: { kind: 'rename_repo' } } as unknown as GithubActionArtifact} />);
    expect(screen.getByText(/older than this request/)).toBeTruthy();
  });
});

describe('when it does not work', () => {
  it.each([0, 408, 500, 504])('no answer (%i): never offered again, and it says it may be done', async (code) => {
    engine.approveGithubAction.mockRejectedValue(status(code));
    const store = storeOf(githubIssueDemo);
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Open issue' }));
    await flush();
    expect(store.log).toEqual(['pending']);
    expect(settled()).toContain('may already have been opened');
    reload(store);
    expect(screen.queryByRole('button', { name: 'Open issue' })).toBeNull();
    expect(sent).toEqual([]);
  });

  it('refused: says why, and can be tried again', async () => {
    engine.approveGithubAction.mockRejectedValueOnce(status(422, 'A repository with that name already exists.'));
    const store = storeOf(githubCreateDemo);
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
    await flush();
    expect(store.log).toEqual(['pending', null]);
    expect(screen.getByRole('alert').textContent).toBe('A repository with that name already exists.');
    fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
    await flush();
    expect(settled()).toContain('Created octocat/habit-tracker');
  });

  it('offline: sends nothing and records nothing', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const store = storeOf(githubAllowDemo);
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await flush();
    expect(engine.approveGithubAction).not.toHaveBeenCalled();
    expect(store.log).toEqual([]);
    expect(screen.getByRole('alert').textContent).toContain('offline');
  });

  it('GitHub stopped accepting the account: links it again here, and the request still waits for its own button', async () => {
    engine.approveGithubAction.mockRejectedValueOnce(status(401, 'Reconnect'));
    connectors.fetchConnections.mockResolvedValue([{ ...linked, id: 'demo-connection', status: 'expired' }]);
    const store = storeOf(githubAllowDemo);
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await flush();
    expect(screen.getByText(/no longer accepts the saved sign-in/)).toBeTruthy();
    connectors.connectConnector.mockResolvedValue({ mode: 'completed', connection: linked });
    fireEvent.click(await screen.findByRole('button', { name: 'Connect GitHub' }));
    await flush();
    expect(engine.approveGithubAction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await flush();
    expect(engine.approveGithubAction).toHaveBeenLastCalledWith('conn-new', githubAllowDemo.request);
    expect(settled()).toContain('You allowed work in octocat/habit-tracker');
  });

  it('a missing repository is not mistaken for a missing account', async () => {
    engine.approveGithubAction.mockRejectedValueOnce(status(404, 'That repository was not found.'));
    connectors.fetchConnections.mockResolvedValue([{ ...linked, id: 'demo-connection' }]);
    mount(storeOf(githubAllowDemo));
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('That repository was not found.');
    expect(screen.getByRole('button', { name: 'Allow' })).toBeTruthy();
  });

  it('the chat moved on: one line and no button', () => {
    const { container } = mount(storeOf(githubMergeDemo, { passed: true }));
    expect(settled()).toContain('#12 not merged — you moved on');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('GitHub is not linked yet', () => {
  const unlinked: GithubActionArtifact = { request: githubCreateDemo.request };
  const reads = 'The agent can then read every repository this account can see. It asks before it changes or runs anything in one.';

  it('says what linking means wherever it is offered: all of it where linking is the request, else what it adds', async () => {
    mount(storeOf(githubConnectDemo));
    await screen.findByRole('button', { name: 'Connect GitHub' });
    for (const part of [reads, 'It asks every time before it creates a repository, merges, opens an issue or changes a workflow file.', 'It never deletes a repository.']) {
      expect(screen.getAllByText(part)).toHaveLength(1);
    }
    cleanup();
    mount(storeOf(unlinked));
    await screen.findByRole('button', { name: 'Connect GitHub' });
    expect(screen.getAllByText(reads)).toHaveLength(1);
    expect(screen.queryByText('It never deletes a repository.')).toBeNull();
  });

  it('a token links it, is gone from the page, and the same request then waits for its button', async () => {
    const store = storeOf(unlinked);
    mount(store);
    await flush();
    expect(screen.queryByRole('button', { name: 'Create repository' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use a token instead' }));
    expect(screen.getByRole('link', { name: /Create a token/ }).getAttribute('href')).toBe(GITHUB_TOKEN_FORM_URL);
    for (const part of ['All repositories', '90 days', 'also covers deleting them. DreamStream never does that.']) expect(document.body.textContent?.split(part), part).toHaveLength(2);
    const field = screen.getByLabelText('GitHub token') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.autocomplete).toBe('off');
    fireEvent.change(field, { target: { value: ' sample-token ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with this token' }));
    expect(field.value).toBe('');
    await flush();
    expect(connectors.connectConnector).toHaveBeenCalledWith('github', { apiKey: 'sample-token' });
    expect(engine.approveGithubAction).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(JSON.stringify(store.turn)).not.toContain('sample-token');
    expect(screen.getByText('GitHub, as octocat')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
    await flush();
    expect(engine.approveGithubAction).toHaveBeenCalledWith('conn-new', unlinked.request);
    expect(sent).toEqual(['I created octocat/habit-tracker on GitHub. Go ahead.']);
  });

  it('uses an account linked elsewhere without asking for it again', async () => {
    connectors.fetchConnections.mockResolvedValue([linked]);
    mount(storeOf(unlinked));
    expect(await screen.findByRole('button', { name: 'Create repository' })).toBeTruthy();
  });

  it('the connect card goes on once linked, and only once', async () => {
    const store = storeOf(githubConnectDemo);
    mount(store);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect GitHub' }));
    await flush();
    expect(store.log).toEqual(['done']);
    expect(settled()).toContain('GitHub connected');
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://github.com/octocat');
    expect(sent).toEqual(['GitHub is connected. Go ahead.']);
    reload(store);
    await flush();
    expect(sent).toHaveLength(1);
  });

  it('an account that was already linked waits for Continue: nothing is said for the person', async () => {
    connectors.fetchConnections.mockResolvedValue([linked]);
    mount(storeOf(githubConnectDemo));
    const go = await screen.findByRole('button', { name: 'Continue' });
    expect(sent).toEqual([]);
    fireEvent.click(go);
    await flush();
    expect(sent).toEqual(['GitHub is connected. Go ahead.']);
  });

  it('says why a token was not taken, and settles nothing', async () => {
    connectors.connectConnector.mockRejectedValue(status(400, 'GitHub did not accept this token.'));
    connectors.fetchCatalog.mockResolvedValue([{ ...entry, oauthReady: false }]);
    const store = storeOf(githubConnectDemo);
    mount(store);
    const field = await screen.findByLabelText('GitHub token');
    expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull(); // no window to open yet
    fireEvent.change(field, { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with this token' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('GitHub did not accept this token.'));
    expect(store.log).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('several requests in one answer', () => {
  const asks = (...data: GithubActionArtifact[]): ChatArtifact[] => data.map((d) => ({ type: 'github_action', data: d }));

  it('the same request is asked once, and its outcome holds for every copy of it', async () => {
    const again = structuredClone(githubAllowDemo);
    const store = storeOf(githubAllowDemo, { artifacts: asks(githubAllowDemo, again, structuredClone(again)) });
    mount(store);
    expect(screen.getAllByRole('button', { name: 'Allow' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await flush();
    expect(engine.approveGithubAction).toHaveBeenCalledTimes(1);
    expect(Object.keys(store.turn.artifactState ?? {})).toEqual(['0:0']);
    reload(store);
    expect(document.querySelectorAll('[data-settled="github_action"]')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  });

  it('one card offers to link the account', async () => {
    mount(storeOf(githubConnectDemo, { artifacts: asks(githubConnectDemo, { request: githubCreateDemo.request }) }));
    expect(await screen.findAllByRole('button', { name: 'Connect GitHub' })).toHaveLength(1);
    expect(screen.getByText('Create a repository')).toBeTruthy();
  });

  it('a card the person is signing in on stays until that is done, then the request takes its place', async () => {
    let answer = (_: unknown) => {};
    connectors.connectConnector.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const store = storeOf(githubConnectDemo);
    mount(store);
    fireEvent.click(await screen.findByRole('button', { name: 'Use a token instead' }));
    fireEvent.change(screen.getByLabelText('GitHub token'), { target: { value: 'sample-token' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with this token' }));
    await flush();
    const panel = document.querySelector('[data-github-connect]');
    // The answer goes on, and brings the request the account is needed for.
    store.turn = { ...store.turn, artifacts: [...store.turn.artifacts, ...asks({ request: githubCreateDemo.request })] };
    act(() => store.listeners.forEach((fn) => fn()));
    expect(document.querySelector('[data-github-connect]')).toBe(panel);
    expect(screen.queryByText('Create a repository')).toBeNull();
    connectors.fetchConnections.mockResolvedValue([linked]);
    answer({ mode: 'completed', connection: linked });
    await flush();
    expect(screen.getByRole('button', { name: 'Create repository' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
  });
});

describe('outside a chat', () => {
  it.each([['Create repository', githubCreateDemo], ['Allow', githubAllowDemo], ['Connect GitHub', githubConnectDemo]])('%s does nothing and says it is a preview', async (button, data) => {
    const open = vi.spyOn(window, 'open');
    render(<GithubActionCard data={data} />);
    fireEvent.click(screen.getByRole('button', { name: button }));
    await flush();
    expect(screen.getByRole('status').textContent).toContain('This is a preview');
    expect(open).not.toHaveBeenCalled();
    expect(engine.approveGithubAction).not.toHaveBeenCalled();
    expect(connectors.fetchCatalog).not.toHaveBeenCalled();
    expect(connectors.connectConnector).not.toHaveBeenCalled();
  });
});
