import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => new Map<string, any>());
vi.mock('../connectors/store.js', async (original) => ({
  ...(await original<typeof import('../connectors/store.js')>()),
  consumeOAuthGrant: vi.fn(),
  upsertConnection: vi.fn(async (input: any) => {
    const row = {
      id: 'c1',
      user_id: input.userId,
      connector_id: input.connectorId,
      auth_type: input.authType,
      account_identifier: input.accountIdentifier,
      account_label: input.accountLabel,
      granted_scopes: input.grantedScopes,
      status: input.status,
      metadata: input.keepMetadata ? (rows.get('c1')?.metadata ?? {}) : (input.metadata ?? {}),
      credentials: rows.get('c1')?.credentials
    };
    rows.set('c1', row);
    return row;
  }),
  getConnection: vi.fn(async (id: string) => structuredClone(rows.get(id) ?? null)),
  getOwnedConnection: vi.fn(async (user: string, id: string) => (rows.get(id)?.user_id === user ? rows.get(id) : null)),
  updateConnectionMetadata: vi.fn(async (id: string, metadata: unknown) => {
    rows.get(id).metadata = metadata;
  }),
  changeConnectionMetadata: vi.fn(async (id: string, change: (current: any) => unknown) => {
    rows.get(id).metadata = change(rows.get(id).metadata);
  }),
  setConnectionStatus: vi.fn(async (id: string, status: string) => {
    if (rows.has(id)) rows.get(id).status = status;
  }),
  saveCredentials: vi.fn(async (id: string, _user: string, tokenType: string, tokens: any) => {
    rows.get(id).credentials = { tokenType, refreshToken: null, expiresAt: null, scope: null, ...tokens };
  }),
  loadCredentials: vi.fn(async (id: string) => rows.get(id)?.credentials ?? null)
}));
vi.mock('../connectors/sync/trigger.js', () => ({ triggerSync: vi.fn() }));

import { connectorRegistry } from '../connectors/index.js';
import { GithubError, GithubNeedsApprovalError } from '../connectors/github/contract.js';
import { FakeGithub, reply } from '../connectors/github/github.fake.js';
import { changeConnectionMetadata, consumeOAuthGrant, setConnectionStatus } from '../connectors/store.js';
import { ConnectorAuthError, type TokenSet } from '../connectors/types.js';
import { connectorsRouter } from './connectors.js';

const TOKEN = 'ghp_classic0000000000000000000000000';
const github = connectorRegistry.get('github')!;
let fake: FakeGithub;

const handlerOf = (router: any, path: string, method: string) =>
  router.stack.find((l: any) => l.route?.path === path && l.route.methods[method]).route.stack.at(-1).handle as (req: any, res: any, next: any) => Promise<void>;

const mockRes = () => {
  const res: any = { code: 200, headers: {} as Record<string, string>, body: undefined };
  res.status = (code: number) => ((res.code = code), res);
  res.set = (name: string, value: string) => ((res.headers[name] = value), res);
  res.json = (body: unknown) => ((res.body = body), res);
  res.send = res.json;
  return res;
};

const post = async (path: string, params: Record<string, string>, body: unknown, userId = 'u1') => {
  const res = mockRes();
  const next = vi.fn();
  await handlerOf(connectorsRouter, path, 'post')({ user: { id: userId }, params, body, query: {} }, res, next);
  return { res, next };
};
const mutate = (body: unknown, userId?: string) => post('/connections/:connectionId/mutate', { connectionId: 'c1' }, body, userId);
const read = (body: unknown, userId?: string) => post('/connections/:connectionId/fetch', { connectionId: 'c1' }, body, userId);
const connect = (apiKey?: string) => post('/:connectorId/connect', { connectorId: 'github' }, { apiKey });
/** Finish a sign-in with GitHub that ended in these tokens. */
const signIn = async (tokens: TokenSet, grantedScopes = ['repo', 'workflow', 'read:user']) => {
  vi.mocked(consumeOAuthGrant).mockResolvedValue({ userId: 'u1', connectorIds: ['github'], code: 'c', codeVerifier: 'v', redirectUri: 'https://x.example', scopes: [], browserChallenge: 'b', origin: 'https://x.example' });
  vi.spyOn(github, 'handleCallback').mockResolvedValue({ accountIdentifier: 'octo', grantedScopes, tokens });
  return (await post('/oauth/complete', {}, { grant: 'g', secret: 's' })).res;
};

beforeEach(() => {
  vi.clearAllMocks();
  rows.clear();
  fake = new FakeGithub({ token: TOKEN, scopes: 'repo, workflow' });
  vi.stubGlobal('fetch', fake.fetch);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('connecting GitHub', () => {
  it('stores a pasted token as one, with its scopes, and never returns it', async () => {
    const { res } = await connect(TOKEN);
    expect(res.body).toMatchObject({ ok: true, mode: 'completed' });
    expect(rows.get('c1')).toMatchObject({ auth_type: 'api_key', account_identifier: 'octo', granted_scopes: ['repo', 'workflow'], credentials: { tokenType: 'api_key', accessToken: TOKEN } });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });

  it('answers 400 for a token GitHub refuses, and 502 when GitHub is down', async () => {
    fake.tokens.clear();
    expect((await connect(TOKEN)).res).toMatchObject({ code: 400, body: { error: { code: 'unauthorized' } } });
    fake.onRequest = () => reply(503, {});
    expect((await connect(TOKEN)).res).toMatchObject({ code: 502, body: { error: { code: 'unavailable' } } });
    expect(rows.size).toBe(0);
  });

  it('keeps the allowed repositories and changes both kinds together when the same account signs in instead', async () => {
    await connect(TOKEN);
    fake.addRepo('app');
    await mutate({ action: 'approve', params: { request: { kind: 'allow_repo', repo: 'octo/app' } } });
    expect((await signIn({ accessToken: 'gho_new', refreshToken: 'ghr_new', expiresAt: null })).body).toEqual({ ok: true, connected: ['github'] });
    expect(rows.get('c1')).toMatchObject({ auth_type: 'user_oauth', credentials: { tokenType: 'oauth2', accessToken: 'gho_new' }, metadata: { github: { workspaces: [{ repo: 'octo/app' }] } } });

    await connect(TOKEN);
    expect(rows.get('c1')).toMatchObject({ auth_type: 'api_key', credentials: { tokenType: 'api_key', refreshToken: null }, metadata: { github: { workspaces: [{ repo: 'octo/app' }] } } });

    expect((await signIn({ accessToken: 'gho_less' }, ['read:user'])).body).toEqual({ ok: false, connected: [], error: 'missing_permissions' });
    expect(rows.get('c1').auth_type).toBe('api_key');
  });

  it('takes a sign-in back at GitHub once a pasted token has replaced it', async () => {
    const stored: string[] = [];
    const revoke = vi.spyOn(github, 'revoke').mockImplementation(async () => void stored.push(rows.get('c1').credentials.accessToken));
    await signIn({ accessToken: 'gho_old', refreshToken: 'ghr_old' });
    await signIn({ accessToken: 'gho_again', refreshToken: 'ghr_again' }); // GitHub would end the new sign-in with the old one
    expect(revoke).not.toHaveBeenCalled();
    expect((await connect(TOKEN)).res.body).toMatchObject({ ok: true, mode: 'completed' });
    expect(revoke.mock.calls).toEqual([[{ accessToken: 'gho_again', refreshToken: 'ghr_again' }]]);
    expect(stored).toEqual([TOKEN]);
    // A token the person made is theirs, also when another one replaces it.
    fake.tokens.add('ghp_second000000000000000000000000000');
    await connect('ghp_second000000000000000000000000000');
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('connects with the token whatever GitHub answers to taking the old sign-in back', async () => {
    vi.spyOn(github, 'revoke').mockRejectedValue(new Error('unreachable'));
    await signIn({ accessToken: 'gho_old' });
    const { res, next } = await connect(TOKEN);
    expect(res.body).toMatchObject({ ok: true, mode: 'completed' });
    expect(next).not.toHaveBeenCalled();
    expect(rows.get('c1').credentials.accessToken).toBe(TOKEN);
  });

  it('is linked even when the time of it could not be noted', async () => {
    vi.mocked(changeConnectionMetadata).mockRejectedValueOnce(new Error('storage'));
    expect((await signIn({ accessToken: 'gho_new' })).body).toEqual({ ok: true, connected: ['github'] });
  });
});

describe('what a refusal from GitHub becomes', () => {
  beforeEach(() => connect(TOKEN));

  it.each([
    [new GithubError('not_found', 'No such thing.'), 404, 'not_found'],
    [new GithubError('forbidden', 'Not allowed.'), 403, 'forbidden'],
    [new GithubError('conflict', 'Changed.'), 409, 'conflict'],
    [new GithubError('archived', 'Archived.'), 409, 'archived'],
    [new GithubError('empty_repo', 'Empty.'), 409, 'empty_repo'],
    [new GithubError('actions_disabled', 'Off.'), 409, 'actions_disabled'],
    [new GithubError('invalid', 'No.'), 422, 'invalid'],
    [new GithubError('unavailable', 'Down.'), 502, 'unavailable'],
    [new GithubNeedsApprovalError({ kind: 'allow_repo', repo: 'octo/app' }, 'Allow it first.'), 409, 'needs_approval']
  ])('%s', async (err, status, code) => {
    vi.spyOn(github, 'fetch').mockRejectedValue(err);
    vi.spyOn(github as Required<typeof github>, 'mutate').mockRejectedValue(err);
    for (const { res, next } of [await read({ resource: 'repos' }), await mutate({ action: 'approve' })]) {
      expect(res).toMatchObject({ code: status, body: { error: { message: err.message, code } } });
      expect(next).not.toHaveBeenCalled();
    }
    expect(setConnectionStatus).not.toHaveBeenCalled();
  });

  it('says when to come back after a rate limit', async () => {
    fake.onRequest = () => reply(429, { message: 'slow down' }, { 'retry-after': '42' });
    expect((await read({ resource: 'repos' })).res).toMatchObject({ code: 429, headers: { 'Retry-After': '42' }, body: { error: { code: 'rate_limited' } } });
  });

  it('asks to reconnect when GitHub no longer takes the token', async () => {
    fake.tokens.clear();
    expect((await read({ resource: 'repos' })).res).toMatchObject({ code: 401, body: { error: { code: 'unauthorized' } } });
    expect(rows.get('c1').status).toBe('expired');
  });

  it('still hands any other fault on', async () => {
    const fault = new Error('a bug');
    vi.spyOn(github, 'fetch').mockRejectedValue(fault);
    const { res, next } = await read({ resource: 'repos' });
    expect(next).toHaveBeenCalledWith(fault);
    expect(res.body).toBeUndefined();
    vi.spyOn(github, 'fetch').mockRejectedValue(new ConnectorAuthError('expired', 'x'));
    expect((await read({ resource: 'repos' })).res.code).toBe(401);
  });

  it('answers only the person whose connection it is', async () => {
    fake.addRepo('app');
    const request = { action: 'approve', params: { request: { kind: 'allow_repo', repo: 'octo/app' } } };
    expect((await mutate(request, 'someone-else')).res.code).toBe(404);
    expect((await read({ resource: 'workspaces' }, 'someone-else')).res.code).toBe(404);
    expect(rows.get('c1').metadata.github).not.toHaveProperty('workspaces');
    expect((await mutate(request)).res.body).toMatchObject({ ok: true, data: { kind: 'allow_repo', repo: 'octo/app', htmlUrl: 'https://github.com/octo/app' } });
  });
});
