import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./store.js', () => ({
  loadCredentials: vi.fn(),
  saveCredentials: vi.fn(),
  setConnectionStatus: vi.fn()
}));

import { getValidAccessToken, markReconnectIfAuth, replaceCredentials } from './credentials.js';
import * as store from './store.js';
import { ConnectorAuthError } from './types.js';
import { encryptSecret, decryptSecret } from '../lib/secureStore.js';

const fakeConnector = (refreshImpl?: (rt: string) => any) => ({
  metadata: { id: 'gmail' },
  refresh: vi.fn(refreshImpl || (async (rt: string) => ({ accessToken: 'NEW', refreshToken: rt, expiresAt: new Date(Date.now() + 3600_000).toISOString() })))
}) as any;

const conn = (status = 'connected') => ({ id: 'c1', user_id: 'u1', connector_id: 'gmail', status }) as any;

beforeEach(() => vi.resetAllMocks());

describe('token encryption round-trip (AES-256-GCM)', () => {
  it('encrypts and decrypts a token symmetrically with the server key', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
    const enc = encryptSecret('ya29.super-secret-access-token');
    expect(enc).toBeTruthy();
    expect(enc!.ciphertext).not.toContain('super-secret');
    const back = decryptSecret(enc!.ciphertext, enc!.iv);
    expect(back).toBe('ya29.super-secret-access-token');
  });

  it('fails closed when the wrapping key changes (ciphertext is useless without the secret)', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'key-A';
    const enc = encryptSecret('token')!;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'key-B';
    expect(decryptSecret(enc.ciphertext, enc.iv)).toBeNull();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  });
});

describe('getValidAccessToken', () => {
  it('returns an API key unchanged (no refresh)', async () => {
    (store.loadCredentials as any).mockResolvedValue({ tokenType: 'api_key', accessToken: 'KEY', refreshToken: null, expiresAt: null });
    const c = fakeConnector();
    expect(await getValidAccessToken(conn(), c)).toBe('KEY');
    expect(c.refresh).not.toHaveBeenCalled();
  });

  it('returns a comfortably-valid access token without refreshing', async () => {
    (store.loadCredentials as any).mockResolvedValue({
      tokenType: 'oauth2',
      accessToken: 'AT',
      refreshToken: 'RT',
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    });
    const c = fakeConnector();
    expect(await getValidAccessToken(conn(), c)).toBe('AT');
    expect(c.refresh).not.toHaveBeenCalled();
  });

  it('refreshes an expired token, persists it, and clears the error state', async () => {
    (store.loadCredentials as any).mockResolvedValue({
      tokenType: 'oauth2',
      accessToken: 'OLD',
      refreshToken: 'RT',
      expiresAt: new Date(Date.now() - 1000).toISOString()
    });
    const c = fakeConnector();
    const token = await getValidAccessToken(conn('error'), c);
    expect(token).toBe('NEW');
    expect(c.refresh).toHaveBeenCalledWith('RT');
    expect(store.saveCredentials).toHaveBeenCalledWith('c1', 'u1', 'oauth2', expect.objectContaining({ accessToken: 'NEW' }));
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'connected', null);
  });

  it('marks the connection expired (reconnect) when the refresh token is revoked', async () => {
    (store.loadCredentials as any).mockResolvedValue({
      tokenType: 'oauth2',
      accessToken: 'OLD',
      refreshToken: 'RT',
      expiresAt: new Date(Date.now() - 1000).toISOString()
    });
    const c = fakeConnector(async () => {
      throw new ConnectorAuthError('invalid_grant', 'Token has been revoked');
    });
    await expect(getValidAccessToken(conn(), c)).rejects.toBeInstanceOf(ConnectorAuthError);
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'expired', expect.any(String));
  });

  it('marks expired when there are no stored credentials', async () => {
    (store.loadCredentials as any).mockResolvedValue(null);
    await expect(getValidAccessToken(conn(), fakeConnector())).rejects.toMatchObject({ code: 'no_credentials' });
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'expired', expect.any(String));
  });

  it('marks expired when the access token is expired and there is no refresh token', async () => {
    (store.loadCredentials as any).mockResolvedValue({
      tokenType: 'oauth2',
      accessToken: 'OLD',
      refreshToken: null,
      expiresAt: new Date(Date.now() - 1000).toISOString()
    });
    await expect(getValidAccessToken(conn(), fakeConnector())).rejects.toMatchObject({ code: 'expired' });
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'expired', expect.any(String));
  });
});

describe('refresh tokens that work only once', () => {
  const past = () => new Date(Date.now() - 1000).toISOString();
  const later = () => new Date(Date.now() + 3600_000).toISOString();
  /** One stored row, and a provider that ends a refresh token when it is used. */
  const rotating = () => {
    let stored: any = { tokenType: 'oauth2', accessToken: 'A1', refreshToken: 'R1', expiresAt: past() };
    let good = 'R1';
    let count = 1;
    vi.mocked(store.loadCredentials).mockImplementation(async () => stored && { ...stored });
    vi.mocked(store.saveCredentials).mockImplementation(async (_id, _user, tokenType, tokens) => {
      stored = { tokenType, refreshToken: null, expiresAt: null, scope: null, ...tokens };
    });
    const connector = {
      ...fakeConnector(async (token) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (token !== good) throw new ConnectorAuthError('invalid_grant', 'used already');
        good = `R${++count}`;
        return { accessToken: `A${count}`, refreshToken: good, expiresAt: later() };
      }),
      tokensMayNotExpire: true
    } as any;
    return { connector, stored: () => stored, store: (row: any) => (stored = row), rotate: (row: any) => ((stored = row), (good = row.refreshToken)) };
  };

  it('refreshes once for requests that arrive together', async () => {
    const { connector } = rotating();
    const tokens = await Promise.all([1, 2, 3].map(() => getValidAccessToken(conn(), connector)));
    expect(tokens).toEqual(['A2', 'A2', 'A2']);
    expect(connector.refresh).toHaveBeenCalledOnce();
    expect(store.setConnectionStatus).not.toHaveBeenCalled();
  });

  it('uses the pair another process stored when its own refresh token was already used', async () => {
    const world = rotating();
    world.connector.refresh.mockImplementationOnce(async () => {
      world.rotate({ tokenType: 'oauth2', accessToken: 'THEIRS', refreshToken: 'R9', expiresAt: later() });
      throw new ConnectorAuthError('invalid_grant', 'used already');
    });
    expect(await getValidAccessToken(conn(), world.connector)).toBe('THEIRS');
    expect(store.setConnectionStatus).not.toHaveBeenCalled();
  });

  it('looks again only once, then asks to reconnect', async () => {
    const world = rotating();
    world.store({ tokenType: 'oauth2', accessToken: 'X', refreshToken: 'spent', expiresAt: past() });
    await expect(getValidAccessToken(conn(), world.connector)).rejects.toMatchObject({ code: 'invalid_grant' });
    expect(world.connector.refresh).toHaveBeenCalledOnce();
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'expired', expect.any(String));
  });

  it('stores the new pair again when storage has a passing fault, because the old one is spent', async () => {
    const world = rotating();
    vi.mocked(store.saveCredentials).mockRejectedValueOnce(new Error('storage is busy'));
    expect(await getValidAccessToken(conn(), world.connector)).toBe('A2');
    expect(world.stored().refreshToken).toBe('R2');
  });

  it('does not end the connection because the provider was unreachable', async () => {
    const world = rotating();
    world.connector.refresh.mockRejectedValueOnce(new Error('unreachable'));
    await expect(getValidAccessToken(conn(), world.connector)).rejects.toThrow('unreachable');
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'error', expect.any(String));
    expect(await getValidAccessToken(conn('error'), world.connector)).toBe('A2');
    expect(store.setConnectionStatus).toHaveBeenLastCalledWith('c1', 'connected', null);
  });

  it('never lets a refresh that was under way overwrite a token connected meanwhile', async () => {
    const world = rotating();
    const refreshing = getValidAccessToken(conn(), world.connector);
    await replaceCredentials({ id: 'c1' }, 'u1', 'api_key', { accessToken: 'PASTED' });
    await refreshing;
    expect(world.stored()).toMatchObject({ tokenType: 'api_key', accessToken: 'PASTED', refreshToken: null });
    expect(await getValidAccessToken(conn(), world.connector)).toBe('PASTED');
  });

  it('takes a token without an expiry only from a connector that says so', async () => {
    const world = rotating();
    world.store({ tokenType: 'oauth2', accessToken: 'FOREVER', refreshToken: null, expiresAt: null });
    expect(await getValidAccessToken(conn(), world.connector)).toBe('FOREVER');
    await expect(getValidAccessToken(conn(), fakeConnector())).rejects.toMatchObject({ code: 'expired' });
  });
});

describe('markReconnectIfAuth', () => {
  it('maps revoked/expired auth errors to a reconnect status', async () => {
    await markReconnectIfAuth(conn(), new ConnectorAuthError('invalid_grant', 'x'));
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'expired', expect.any(String));
  });

  it('maps a generic failure to an error status', async () => {
    await markReconnectIfAuth(conn(), new Error('network down'));
    expect(store.setConnectionStatus).toHaveBeenCalledWith('c1', 'error', expect.stringContaining('network down'));
  });
});
