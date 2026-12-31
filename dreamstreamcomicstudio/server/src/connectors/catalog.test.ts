import { beforeEach, describe, expect, it, vi } from 'vitest';

const ready = vi.hoisted(() => ({ google: false, github: false }));
vi.mock('./store.js', async (original) => ({
  ...(await original<typeof import('./store.js')>()),
  getCatalogState: vi.fn(async () => new Map())
}));
vi.mock('./oauth.js', async (original) => ({
  ...(await original<typeof import('./oauth.js')>()),
  isGoogleOAuthConfigured: () => ready.google
}));
vi.mock('./github/oauth.js', async (original) => ({
  ...(await original<typeof import('./github/oauth.js')>()),
  isGithubOAuthConfigured: () => ready.github
}));

import './index.js';
import { buildClientCatalog } from './catalog.js';

const entry = async (id: string) => (await buildClientCatalog()).find((c) => c.id === id);

beforeEach(() => Object.assign(ready, { google: false, github: false }));

describe('what the catalog says can be connected', () => {
  it('offers GitHub with a token before its sign-in is set up, and says which it is', async () => {
    expect(await entry('github')).toMatchObject({ configured: true, oauthReady: false, userProvidesKey: true, authType: 'user_oauth', icon: 'Github' });
    ready.github = true;
    expect(await entry('github')).toMatchObject({ configured: true, oauthReady: true });
  });

  it('keeps each provider’s sign-in apart', async () => {
    ready.github = true;
    expect(await entry('gmail')).toMatchObject({ configured: false, oauthReady: false });
    Object.assign(ready, { google: true, github: false });
    expect(await entry('gmail')).toMatchObject({ configured: true, oauthReady: true });
    expect(await entry('github')).toMatchObject({ oauthReady: false });
  });

  it('never opens a sign-in window for a connector that takes a key', async () => {
    Object.assign(ready, { google: true, github: true });
    expect(await entry('google_maps')).toMatchObject({ oauthReady: false });
  });
});
