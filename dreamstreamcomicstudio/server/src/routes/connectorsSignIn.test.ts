// A sign-in to a connected account, from the click to the stored tokens, on the real routes and the real store over a
// table in memory: the provider's return links nothing, and only the person and the browser that started it finish it.
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tables = vi.hoisted(() => {
  Object.assign(process.env, {
    GITHUB_OAUTH_CLIENT_ID: 'test-client',
    GITHUB_OAUTH_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_OAUTH_CLIENT_ID: 'test-client',
    GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    CONNECTORS_APP_RETURN_URL: 'https://dreamstreamstudio.ai/?view=chat',
    CORS_ORIGIN: 'https://dreamstreamstudio.ai,http://localhost:5173'
  });
  return {} as Record<string, any[]>;
});

/** The part of a Supabase query the connectors use. */
vi.mock('../services/supabase.js', async (original) => {
  let made = 0;
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: ((row: any) => boolean)[] = [];
    const found = () => rows.filter((row) => tests.every((test) => test(row)));
    const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++made).toISOString();
    const where = (test: (value: any, to: any) => boolean) => (column: string, to: any) => (tests.push((row) => test(row[column], to)), query);
    let work = (): any[] => found();
    const answer = async () => structuredClone(work());
    const query: any = {
      select: () => query,
      order: () => query,
      limit: () => query,
      eq: where((value, to) => value === to),
      neq: where((value, to) => value !== to),
      lt: where((value, to) => value < to),
      insert: (row: any) => ((work = () => (rows.push({ created_at: stamp(), ...row }), [row])), query),
      update: (patch: any) => ((work = () => found().map((row) => Object.assign(row, patch, { updated_at: stamp() }))), query),
      delete: () => ((work = () => found().map((row) => rows.splice(rows.indexOf(row), 1)[0])), query),
      upsert: (row: any, { onConflict }: { onConflict: string }) => {
        work = () => {
          const old = rows.find((other) => onConflict.split(',').every((column) => other[column] === row[column]));
          if (old) return [Object.assign(old, row, { updated_at: stamp() })];
          const id = `00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`;
          return [rows[rows.push({ id, metadata: {}, created_at: stamp(), updated_at: stamp(), ...row }) - 1]];
        };
        return query;
      },
      single: async () => ({ data: (await answer())[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: (await answer())[0] ?? null, error: null }),
      then: (done: any, failed: any) => answer().then((data) => ({ data, error: null })).then(done, failed)
    };
    return query;
  };
  return { ...(await original<typeof import('../services/supabase.js')>()), getSupabaseAdmin: () => ({ from }) };
});
vi.mock('../connectors/sync/trigger.js', () => ({ triggerSync: vi.fn() }));

import { connectorRegistry } from '../connectors/index.js';
import { loadCredentials, saveOAuthState } from '../connectors/store.js';
import { triggerSync } from '../connectors/sync/trigger.js';
import { encryptSecret } from '../lib/secureStore.js';
import { STREAM_ORIGIN } from '../../../shared/streamHost.js';
import { connectorsPublicRouter, connectorsRouter } from './connectors.js';

const HOME = 'https://dreamstreamstudio.ai';
const TOKEN = 'gho_sample00000000000000000000000000';
const connections = () => tables.user_connections ?? [];
const waiting = () => tables.connector_oauth_state ?? [];
const newToken = () => randomBytes(32).toString('base64url');
const challengeOf = (secret: string) => createHash('sha256').update(secret).digest('base64url');

const run = async (router: any, method: 'get' | 'post', path: string, req: Record<string, unknown>) => {
  const res: any = { code: 200, headers: {} as Record<string, string> };
  res.status = (code: number) => ((res.code = code), res);
  res.set = (name: string, value: string) => ((res.headers[name] = value), res);
  res.json = res.send = (body: unknown) => ((res.body = body), res);
  const next = vi.fn();
  await router.stack.find((l: any) => l.route?.path === path && l.route.methods[method]).route.stack.at(-1).handle({ params: {}, query: {}, body: {}, ...req }, res, next);
  expect(next).not.toHaveBeenCalled();
  return res;
};
const start = (body: unknown, origin: string | undefined = HOME, user = 'u1') =>
  run(connectorsRouter, 'post', '/:connectorId/connect', { user: { id: user }, params: { connectorId: 'github' }, body, get: (name: string) => (name === 'origin' ? origin : undefined) });
const comeBack = (query: Record<string, string>) => run(connectorsPublicRouter, 'get', '/oauth/callback', { query });
const complete = (grant: unknown, secret: unknown, user = 'u1') => run(connectorsRouter, 'post', '/oauth/complete', { user: { id: user }, body: { grant, secret } });

/** What the page of the sign-in window says to its opener, and to whom. */
const said = (html: string) => {
  const [, payload, target] = html.match(/postMessage\((\{.*?\}), (".*?")\)/)!;
  return { ...JSON.parse(payload), to: JSON.parse(target) };
};
const returnTo = (html: string): string => JSON.parse(html.match(/location\.replace\((".*?")\)/)![1]);

/** Start a sign-in and answer it as the provider would. */
const signIn = async (origin = HOME) => {
  const secret = newToken();
  const attempt = challengeOf(secret);
  const { body } = await start({ browserChallenge: attempt }, origin);
  const state = new URL(body.authorizationUrl).searchParams.get('state')!;
  const page = (await comeBack({ state, code: 'the-code' })).body as string;
  return { secret, attempt, state, page, grant: said(page).grant as string };
};

let exchanges: string[];
beforeEach(() => {
  for (const name of Object.keys(tables)) delete tables[name];
  vi.mocked(triggerSync).mockReset().mockResolvedValue({ queued: false } as never);
  exchanges = [];
  vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url) === 'https://github.com/login/oauth/access_token') {
      exchanges.push(new URLSearchParams(String(init?.body)).get('code')!);
      return Response.json({ access_token: TOKEN, token_type: 'bearer', scope: 'repo,workflow,read:user' });
    }
    if (String(url) === 'https://api.github.com/user') return Response.json({ id: 7, login: 'octo' }, { headers: { 'x-oauth-scopes': 'repo, workflow, read:user' } });
    return Response.json({}, { status: 404 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('starting a sign-in', () => {
  it('needs the challenge of the browser it starts in', async () => {
    for (const browserChallenge of [undefined, '', 'short', 7, `${newToken()}=`]) {
      expect(await start({ browserChallenge })).toMatchObject({ code: 400, body: { error: { code: 'reload_page', message: expect.stringContaining('Reload') } } });
    }
    const google = { user: { id: 'u1' }, body: { services: ['gmail'] }, get: () => HOME };
    expect(await run(connectorsRouter, 'post', '/google/connect', google)).toMatchObject({ code: 400, body: { error: { code: 'reload_page' } } });
    expect(waiting()).toEqual([]);
  });

  it('starts only on the addresses the app itself runs on', async () => {
    const browserChallenge = challengeOf(newToken());
    for (const origin of [undefined, 'null', 'https://example.test', 'https://5173-abc-def.dreamstreamstudio.ai']) {
      expect(await start({ browserChallenge }, origin ?? '')).toMatchObject({ code: 400, body: { error: { code: 'wrong_address' } } });
    }
    expect(waiting()).toEqual([]);
    for (const origin of [HOME, 'http://localhost:5173', STREAM_ORIGIN]) expect((await start({ browserChallenge }, origin)).body.mode).toBe('redirect');
  });

  it('clears what earlier attempts left', async () => {
    await start({ browserChallenge: challengeOf(newToken()) });
    waiting()[0].expires_at = new Date(Date.now() - 1000).toISOString();
    await start({ browserChallenge: challengeOf(newToken()) });
    expect(waiting()).toHaveLength(1);
  });
});

describe('coming back from the provider', () => {
  it('links nothing and exchanges nothing: the page that started it gets a grant, in the name of its attempt', async () => {
    const { page, grant, state, attempt } = await signIn();
    expect(said(page)).toEqual({ type: 'connector-oauth-result', grant: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), attempt, to: HOME });
    expect(exchanges).toEqual([]);
    expect(connections()).toEqual([]);
    // The state is used up; the code waits for that person, unreadable, and the grant itself is not kept.
    expect(waiting()).toHaveLength(1);
    expect(waiting()[0]).toMatchObject({ user_id: 'u1', connector_ids: ['github'] });
    const kept = JSON.stringify(waiting());
    for (const secret of [grant, state, 'the-code']) expect(kept).not.toContain(secret);
    expect(new Date(waiting()[0].expires_at).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    expect(said((await comeBack({ state, code: 'the-code' })).body)).toEqual({ type: 'connector-oauth-result', error: 'invalid_or_expired_state', to: '*' });
  });

  it.each([
    [HOME, `${HOME}/?view=chat#connector_grant=`],
    ['http://localhost:5173', 'http://localhost:5173/?view=chat#connector_grant='],
    [STREAM_ORIGIN, `${HOME}/?view=chat#connector_grant=`]
  ])('a window whose opener does not take the answer goes to the app with it, for a sign-in from %s', async (origin, address) => {
    const { page, grant, attempt } = await signIn(origin);
    expect(said(page).to).toBe(origin);
    expect(returnTo(page)).toBe(`${address}${grant}&connector_attempt=${attempt}`);
    // It stays open until then: only the page that took the answer closes it.
    expect(page).not.toContain('window.close');
  });

  it.each([{ code: 'the-code' }, { error: 'access_denied' }])('a tab that went to the provider itself only goes back to the app, whoever opened it (%o)', async (answer) => {
    const secret = newToken();
    const { body } = await start({ browserChallenge: challengeOf(secret), wholePage: true });
    expect(JSON.stringify(waiting())).not.toContain('wholePage');
    const { body: page } = await comeBack({ state: new URL(body.authorizationUrl).searchParams.get('state')!, ...answer });
    const [, script] = page.match(/<script[^>]*>([\s\S]*?)<\/script>/)!;
    expect(script.trim()).toMatch(/^location\.replace\("[^"]*"\);$/);
    const back = new URLSearchParams(new URL(returnTo(page)).hash.slice(1));
    expect(back.get('connector_attempt')).toBe(challengeOf(secret));
    if (answer.error) expect(back.get('connector_error')).toBe('access_denied');
    else expect((await complete(back.get('connector_grant'), secret)).body.connected).toEqual(['github']);
  });

  it('a refusal ends the attempt', async () => {
    const attempt = challengeOf(newToken());
    const { body } = await start({ browserChallenge: attempt });
    const state = new URL(body.authorizationUrl).searchParams.get('state')!;
    const { body: page } = await comeBack({ state, error: 'access_denied' });
    expect(said(page)).toEqual({ type: 'connector-oauth-result', error: 'access_denied', attempt, to: HOME });
    expect(returnTo(page)).toBe(`${HOME}/?view=chat#connector_error=access_denied&connector_attempt=${attempt}`);
    expect(waiting()).toEqual([]);
  });

  it('refuses a state that does not say which browser it belongs to', async () => {
    const state = newToken();
    await saveOAuthState({ state, userId: 'u1', connectorIds: ['github'], codeVerifier: 'v', redirectUri: 'https://x.example', scopes: [], browserChallenge: challengeOf(newToken()), origin: HOME, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const { ciphertext, iv } = encryptSecret('only-a-verifier')!;
    Object.assign(waiting()[0], { encrypted_verifier: ciphertext, verifier_iv: iv });
    expect(said((await comeBack({ state, code: 'the-code' })).body)).toMatchObject({ error: 'invalid_or_expired_state' });
    expect(waiting()).toEqual([]);
  });
});

describe('finishing a sign-in', () => {
  it('links the account for the person who started it, once', async () => {
    const { grant, secret } = await signIn();
    expect(await complete(grant, secret)).toMatchObject({ code: 200, body: { ok: true, connected: ['github'] } });
    expect(exchanges).toEqual(['the-code']);
    expect(connections()).toMatchObject([{ user_id: 'u1', connector_id: 'github', account_identifier: 'octo', auth_type: 'user_oauth' }]);
    expect(await loadCredentials(connections()[0].id)).toMatchObject({ tokenType: 'oauth2', accessToken: TOKEN });
    expect(waiting()).toEqual([]);
    expect((await complete(grant, secret)).code).toBe(410);
    expect(exchanges).toHaveLength(1);
  });

  it('says the same to everybody else, and leaves it to its owner', async () => {
    const { grant, secret, state } = await signIn();
    const other = await signIn();
    const refused = [
      await complete(grant, secret, 'u2'),
      await complete(grant, newToken()),
      await complete(grant, challengeOf(secret)),
      await complete(grant, other.secret),
      await complete(grant, undefined),
      await complete(newToken(), secret),
      await complete(state, secret),
      await complete(['x'], secret)
    ];
    for (const { code, body } of refused) expect({ code, body }).toEqual({ code: 410, body: { error: { code: 'invalid_or_expired_state', message: expect.any(String) } } });
    expect(new Set(refused.map((res) => res.body.error.message)).size).toBe(1);
    expect(exchanges).toEqual([]);
    expect(connections()).toEqual([]);
    expect((await complete(grant, secret)).body.connected).toEqual(['github']);
  });

  it('is too late after a few minutes, in the same words', async () => {
    const { grant, secret } = await signIn();
    const early = await complete(newToken(), secret);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 + 1 });
    expect(await complete(grant, secret)).toMatchObject({ code: 410, body: early.body });
    expect(connections()).toEqual([]);
  });

  it('a grant is not a state', async () => {
    const { grant } = await signIn();
    for (const state of [grant, waiting()[0].state]) expect(said((await comeBack({ state, code: 'another-code' })).body)).toMatchObject({ error: 'invalid_or_expired_state' });
    expect(waiting()).toHaveLength(1);
  });

  it('of two requests at once, one goes through', async () => {
    const { grant, secret } = await signIn();
    const both = await Promise.all([complete(grant, secret), complete(grant, secret)]);
    expect(both.map((res) => res.code).sort()).toEqual([200, 410]);
    expect(exchanges).toHaveLength(1);
  });

  it('says why the provider did not go along', async () => {
    const { grant, secret } = await signIn();
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: 'bad_verification_code' }));
    expect((await complete(grant, secret)).body).toEqual({ ok: false, connected: [], error: 'unauthorized' });
    expect(connections()).toEqual([]);
  });

  it('links the Google services that were allowed and says that others were not', async () => {
    const secret = newToken();
    const { body } = await run(connectorsRouter, 'post', '/google/connect', { user: { id: 'u1' }, body: { services: ['gmail', 'google_drive_save'], browserChallenge: challengeOf(secret) }, get: () => HOME });
    const state = new URL(body.authorizationUrl).searchParams.get('state')!;
    const { grant } = said((await comeBack({ state, code: 'the-code' })).body);
    const gmail = connectorRegistry.get('gmail')!;
    vi.spyOn(gmail, 'handleCallback').mockResolvedValue({ accountIdentifier: 'reader@example.com', grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'], tokens: { accessToken: 'sample-token' } });
    vi.mocked(triggerSync).mockRejectedValue(new Error('sync queue unavailable'));
    expect((await complete(grant, secret)).body).toEqual({ ok: true, connected: ['gmail'], error: 'missing_permissions' });
    expect(connections()).toMatchObject([{ connector_id: 'gmail', account_identifier: 'reader@example.com' }]);
  });
});

describe('when a GitHub account was linked', () => {
  const link = async () => {
    const { grant, secret } = await signIn();
    await complete(grant, secret);
    return connections()[0].metadata.github as { linkedAt: string; workspaces?: unknown };
  };

  it('is noted at every link, beside the allowed repositories, and told to the app', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-01T10:00:00Z') });
    expect((await link()).linkedAt).toBe('2026-03-01T10:00:00.000Z');
    connections()[0].metadata.github.workspaces = [{ repoId: 1, repo: 'octo/app' }];
    vi.setSystemTime(new Date('2026-03-02T10:00:00Z'));
    expect(await link()).toEqual({ linkedAt: '2026-03-02T10:00:00.000Z', workspaces: [{ repoId: 1, repo: 'octo/app' }] });
    vi.setSystemTime(new Date('2026-03-03T10:00:00Z'));
    await start({ apiKey: 'ghp_classic0000000000000000000000000' });
    expect(connections()).toHaveLength(1);
    expect(connections()[0].metadata.github).toEqual({ linkedAt: '2026-03-03T10:00:00.000Z', workspaces: [{ repoId: 1, repo: 'octo/app' }] });
  });
});
