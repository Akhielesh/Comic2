import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./store.js', () => ({ deleteConnection: vi.fn(), loadCredentials: vi.fn() }));

import { disconnectAccountConnector } from './disconnect.js';
import { connectorRegistry } from './registry.js';
import { deleteConnection, loadCredentials } from './store.js';
import { GithubConnector } from './connectors/github.js';

const github = new GithubConnector();
connectorRegistry.registerAll([github]);
const revoke = vi.spyOn(github, 'revoke');

const row = (auth_type: string) => ({ id: 'c1', user_id: 'u1', connector_id: 'github', auth_type, account_identifier: 'octo', status: 'connected' }) as any;
const stored = (tokenType: 'oauth2' | 'api_key') => ({ tokenType, accessToken: 'AT', refreshToken: 'RT', expiresAt: null, scope: null });

beforeEach(() => {
  vi.clearAllMocks();
  revoke.mockResolvedValue();
});

describe('disconnecting GitHub', () => {
  it('takes a sign-in back at GitHub, after deleting it here', async () => {
    vi.mocked(loadCredentials).mockResolvedValue(stored('oauth2'));
    expect(await disconnectAccountConnector(row('user_oauth'), [row('user_oauth')])).toBe(true);
    expect(deleteConnection).toHaveBeenCalledWith('c1');
    expect(revoke).toHaveBeenCalledWith({ accessToken: 'AT', refreshToken: 'RT' });
  });

  it('leaves a token the person made themselves to them', async () => {
    vi.mocked(loadCredentials).mockResolvedValue(stored('api_key'));
    for (const authType of ['api_key', 'user_oauth']) expect(await disconnectAccountConnector(row(authType), [])).toBe(false);
    expect(deleteConnection).toHaveBeenCalledTimes(2);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('is gone here even when GitHub does not answer', async () => {
    vi.mocked(loadCredentials).mockResolvedValue(stored('oauth2'));
    revoke.mockRejectedValue(new Error('unreachable'));
    expect(await disconnectAccountConnector(row('user_oauth'), [])).toBe(false);
    expect(deleteConnection).toHaveBeenCalledOnce();
  });
});
