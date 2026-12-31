// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ id: 'Iv1.test', secret: 'app-secret' }));
vi.mock('../../config.js', async (original) => {
  const real = await original<Record<string, unknown>>();
  return Object.defineProperties({ ...real }, {
    GITHUB_OAUTH_CLIENT_ID: { get: () => app.id, enumerable: true },
    GITHUB_OAUTH_CLIENT_SECRET: { get: () => app.secret, enumerable: true }
  });
});
const rows = vi.hoisted(() => new Map<string, any>());
vi.mock('../store.js', () => ({
  getConnection: vi.fn(async (id: string) => structuredClone(rows.get(id) ?? null)),
  changeConnectionMetadata: vi.fn(async (id: string, change: (current: any) => unknown) => {
    if (rows.has(id)) rows.get(id).metadata = structuredClone(change(structuredClone(rows.get(id).metadata)));
  })
}));

import { googleRedirectUri } from '../oauth.js';
import { GithubError } from '../github/contract.js';
import { FakeGithub, reply } from '../github/github.fake.js';
import { ConnectorAuthError } from '../types.js';
import { GithubConnector } from './github.js';

const SIGNED_IN = 'gho_signedin000000000000000000000000';
const CLASSIC = 'ghp_classic0000000000000000000000000';
const FINE = 'github_pat_fine0000000000000000000000';

const connector = new GithubConnector();
let github: FakeGithub;
/** What GitHub's token address and grant address were sent, and what they answer next. */
let sent: { url: string; init: any }[];
let answers: (Response | Error)[];

beforeEach(() => {
  Object.assign(app, { id: 'Iv1.test', secret: 'app-secret' });
  rows.clear();
  sent = [];
  answers = [];
  github = new FakeGithub({ token: SIGNED_IN, scopes: 'repo, workflow, read:user' });
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    if (String(url).startsWith('https://github.com/') || String(url).includes('/applications/')) {
      sent.push({ url: String(url), init });
      const answer = answers.shift();
      if (!answer) throw new Error('unexpected request');
      if (answer instanceof Error) throw answer;
      return answer;
    }
    return github.fetch(url, init);
  });
});
afterEach(() => vi.unstubAllGlobals());

const refusalOf = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a refusal');
};
const connect = (apiKey?: string) => connector.initiate({ userId: 'u1', redirectUri: googleRedirectUri(), apiKey, scopes: connector.metadata.requiredScopes });
const formOf = (request: { init: any }): Record<string, string> => Object.fromEntries(new URLSearchParams(request.init.body));

describe('signing in with GitHub', () => {
  it('opens GitHub’s window with a state and a PKCE challenge, and never the secret', async () => {
    const started = await connect();
    expect(started.mode).toBe('redirect');
    const url = new URL(started.authorizationUrl as string);
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'Iv1.test',
      redirect_uri: googleRedirectUri(),
      scope: 'repo workflow read:user',
      state: started.state,
      code_challenge: createHash('sha256').update(started.codeVerifier as string).digest('base64url'),
      code_challenge_method: 'S256'
    });
    expect(started.authorizationUrl).not.toContain('app-secret');
    expect(started.authorizationUrl).not.toContain(started.codeVerifier);
  });

  it('says to paste a token while the sign-in is not set up, and that still works', async () => {
    Object.assign(app, { id: '', secret: '' });
    expect(connector.oauthReady()).toBe(false);
    expect(await refusalOf(connect())).toMatchObject({ code: 'no_credentials', message: expect.stringContaining('Paste a token') });
    github.tokens.add(FINE);
    github.scopes = undefined;
    expect((await connect(FINE)).mode).toBe('completed');
  });

  it('refuses to send the person back to an address that is not ours', async () => {
    expect(await refusalOf(connector.initiate({ userId: 'u1', redirectUri: 'https://evil.example/cb' }))).toBeInstanceOf(ConnectorAuthError);
  });

  const back = () => connector.handleCallback({ code: 'code1', codeVerifier: 'verifier1', redirectUri: 'https://x.example/cb', userId: 'u1', scopes: [] });

  it('exchanges the code for tokens that run out, and says whose they are', async () => {
    answers = [reply(200, { access_token: SIGNED_IN, expires_in: 28800, refresh_token: 'ghr_one', scope: 'repo,workflow,read:user', token_type: 'bearer' })];
    const before = Date.now();
    const done = await back();
    expect(sent[0].url).toBe('https://github.com/login/oauth/access_token');
    expect(sent[0].init.headers.Accept).toBe('application/json');
    expect(formOf(sent[0])).toEqual({ client_id: 'Iv1.test', client_secret: 'app-secret', code: 'code1', code_verifier: 'verifier1', redirect_uri: 'https://x.example/cb' });
    expect(done).toMatchObject({
      accountIdentifier: 'octo',
      accountLabel: 'Octo Cat',
      grantedScopes: ['repo', 'workflow', 'read:user'],
      tokens: { accessToken: SIGNED_IN, refreshToken: 'ghr_one' }
    });
    expect(Date.parse(done.tokens.expiresAt as string)).toBeGreaterThanOrEqual(before + 28_800_000);
    expect(connector.scopesSuffice(done.grantedScopes)).toBe(true);
  });

  it('takes a token that never runs out as it is', async () => {
    answers = [reply(200, { access_token: SIGNED_IN, scope: 'repo,workflow,read:user', token_type: 'bearer' })];
    expect((await back()).tokens).toMatchObject({ refreshToken: null, expiresAt: null });
    expect(connector.tokensMayNotExpire).toBe(true);
  });

  it('reads a refusal that arrives with status 200', async () => {
    answers = [reply(200, { error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' })];
    expect(await refusalOf(back())).toMatchObject({ name: 'ConnectorAuthError', code: 'unauthorized', message: 'The code passed is incorrect or expired.' });
  });

  it('refuses a sign-in where the person took a permission away, and takes a wider one', () => {
    expect(connector.scopesSuffice(['repo', 'read:user'])).toBe(false);
    expect(connector.scopesSuffice(['repo', 'workflow', 'user'])).toBe(true);
    expect(connector.scopesSuffice(['public_repo', 'workflow', 'read:user'])).toBe(false);
  });
});

describe('refreshing and taking back', () => {
  it('swaps the refresh token for a new pair', async () => {
    answers = [reply(200, { access_token: 'gho_two', expires_in: 28800, refresh_token: 'ghr_two', scope: '', token_type: 'bearer' })];
    expect(await connector.refresh('ghr_one')).toMatchObject({ accessToken: 'gho_two', refreshToken: 'ghr_two', scope: null });
    expect(formOf(sent[0])).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'ghr_one' });
  });

  it('knows a used refresh token from GitHub being down', async () => {
    answers = [reply(200, { error: 'bad_refresh_token' })];
    expect(await refusalOf(connector.refresh('ghr_one'))).toMatchObject({ name: 'ConnectorAuthError', code: 'invalid_grant' });
    for (const answer of [reply(503, {}), new Response('<html>'), new TypeError('fetch failed app-secret'), reply(200, { error: 'incorrect_client_credentials' })]) {
      answers = [answer];
      const err = await refusalOf(connector.refresh('ghr_one'));
      expect(err).toBeInstanceOf(GithubError);
      expect(err.problem).toBe('unavailable');
      expect(err.message).not.toMatch(/app-secret|ghr_one/);
    }
  });

  it('takes the whole authorisation back, with the app’s own credentials', async () => {
    answers = [new Response(null, { status: 204 })];
    await connector.revoke({ accessToken: SIGNED_IN, refreshToken: 'ghr_one' });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.github.com/applications/Iv1.test/grant');
    expect(sent[0].init).toMatchObject({ method: 'DELETE', body: JSON.stringify({ access_token: SIGNED_IN }) });
    expect(sent[0].init.headers.Authorization).toBe(`Basic ${Buffer.from('Iv1.test:app-secret').toString('base64')}`);
  });

  it('gets a working token first when the stored one has run out', async () => {
    answers = [reply(404, {}), reply(200, { access_token: 'gho_two', refresh_token: 'ghr_two', expires_in: 10 }), new Response(null, { status: 204 })];
    await connector.revoke({ accessToken: 'gho_old', refreshToken: 'ghr_one' });
    expect(JSON.parse(sent[2].init.body)).toEqual({ access_token: 'gho_two' });
  });
});

describe('a pasted token', () => {
  it('takes a classic token with both scopes', async () => {
    github.tokens.add(CLASSIC);
    github.scopes = 'repo, workflow';
    expect(await connect(` ${CLASSIC} `)).toEqual({
      mode: 'completed',
      accountIdentifier: 'octo',
      accountLabel: 'Octo Cat',
      grantedScopes: ['repo', 'workflow'],
      tokens: { accessToken: CLASSIC, scope: 'repo workflow' }
    });
  });

  it.each([
    ['repo', '"workflow"'],
    ['workflow, gist', '"repo"'],
    ['', '"repo" and "workflow"']
  ])('says what a classic token with "%s" is missing', async (scopes, missing) => {
    github.tokens.add(CLASSIC);
    github.scopes = scopes;
    const err = await refusalOf(connect(CLASSIC));
    expect(err).toMatchObject({ code: 'unauthorized', message: expect.stringContaining(`missing ${missing}`) });
    expect(err.message).not.toContain(CLASSIC);
  });

  it('takes a fine-grained token, whose permissions GitHub does not list', async () => {
    github.tokens.add(FINE);
    github.scopes = undefined;
    expect(await connect(FINE)).toMatchObject({ mode: 'completed', grantedScopes: [], tokens: { accessToken: FINE, scope: null } });
  });

  it('refuses a wrong token without repeating it, and one that is no token without sending it', async () => {
    const wrong = await refusalOf(connect('ghp_wrong000000000000000000000000000'));
    expect(wrong).toMatchObject({ code: 'unauthorized', message: expect.stringContaining('does not accept') });
    expect(wrong.message).not.toContain('ghp_wrong');
    const asked = github.seen.length;
    const odd = await refusalOf(connect('my pass\nword'));
    expect(odd).toBeInstanceOf(ConnectorAuthError);
    expect(odd.message).not.toContain('word');
    expect(github.seen).toHaveLength(asked);
  });

  it('does not call a token wrong when GitHub is down', async () => {
    github.onRequest = () => reply(503, {});
    expect(await refusalOf(connect(CLASSIC))).toMatchObject({ problem: 'unavailable' });
  });
});

describe('reading and approving through the connector', () => {
  const connection = { id: 'c1', userId: 'u1', connectorId: 'github', accountIdentifier: 'octo', grantedScopes: [], metadata: {} };
  const getAccessToken = async () => SIGNED_IN;
  const read = (resource: string, params: Record<string, unknown> = {}) => connector.fetch({ connection, getAccessToken, resource, params });
  const act = (action: string, params: Record<string, unknown> = {}) => connector.mutate({ connection, getAccessToken, action, params });

  beforeEach(() => {
    rows.set('c1', { id: 'c1', user_id: 'u1', metadata: {} });
  });

  it('reads the account, the repositories and the allowed ones', async () => {
    const repo = github.addRepo('app');
    expect(await read('account')).toEqual({
      login: 'octo',
      name: 'Octo Cat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      htmlUrl: 'https://github.com/octo'
    });
    expect(await read('repos', { query: 'app' })).toMatchObject({ repos: [{ id: repo.id, repo: 'octo/app' }] });
    expect(await read('workspaces')).toEqual({ workspaces: [] });
  });

  it('allows a repository on the person’s click, runs in it, and takes it back', async () => {
    const repo = github.addRepo('app');
    expect(await act('approve', { request: { kind: 'allow_repo', repo: 'octo/app' } })).toMatchObject({ kind: 'allow_repo', repo: 'octo/app' });
    expect(await read('workspaces')).toMatchObject({ workspaces: [{ repoId: repo.id }] });
    expect(await refusalOf(read('run', { repo: 'octo/app', runId: 'x' }))).toMatchObject({ problem: 'invalid' });
    expect(await act('revoke_workspace', { repoId: repo.id })).toEqual({ workspaces: [] });
  });

  it('refuses what it does not know', async () => {
    expect(await refusalOf(read('tokens'))).toMatchObject({ problem: 'invalid' });
    expect(await refusalOf(act('delete_repo', { repo: 'octo/app' }))).toMatchObject({ problem: 'invalid' });
    expect(await refusalOf(act('approve', {}))).toMatchObject({ problem: 'invalid' });
    expect(github.writes()).toEqual([]);
  });
});
