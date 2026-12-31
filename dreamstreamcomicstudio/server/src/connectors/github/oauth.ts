// Signing in with GitHub (OAuth App, web flow with PKCE) and checking a pasted token.
//
// GitHub answers its token address with 200 even when it refuses, so `error` in the body decides. Refresh tokens are
// single-use: every refresh returns a new pair and ends the old one, so the new pair must be stored before anything
// else happens (credentials.ts does, one refresh at a time).

import { GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET } from '../../config.js';
import { ConnectorAuthError, type TokenSet } from '../types.js';
import { createGithubClient, shortWords } from './client.js';
import { GithubError } from './contract.js';

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const TIMEOUT_MS = 15_000;

export const isGithubOAuthConfigured = (): boolean => Boolean(GITHUB_OAUTH_CLIENT_ID && GITHUB_OAUTH_CLIENT_SECRET);

export const buildGithubAuthUrl = (opts: { scopes: readonly string[]; state: string; codeChallenge: string; redirectUri: string }): string =>
  `${AUTHORIZE_URL}?${new URLSearchParams({
    client_id: GITHUB_OAUTH_CLIENT_ID,
    redirect_uri: opts.redirectUri,
    scope: opts.scopes.join(' '),
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: 'S256'
  }).toString()}`;

interface TokenAnswer {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  token_type?: unknown;
  error?: unknown;
  error_description?: unknown;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

const requestTokens = async (form: Record<string, string>): Promise<TokenSet> => {
  // Not a refusal of this person's sign-in, so their connection must not be marked as ended.
  const unreachable = () => new GithubError('unavailable', 'GitHub sign-in is not answering right now. Try again in a minute.');
  let answer: TokenAnswer;
  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'DreamStream' },
      body: new URLSearchParams({ client_id: GITHUB_OAUTH_CLIENT_ID, client_secret: GITHUB_OAUTH_CLIENT_SECRET, ...form }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (res.status === 429 || res.status >= 500) throw unreachable();
    answer = (await res.json()) as TokenAnswer;
  } catch {
    throw unreachable();
  }

  const error = text(answer?.error);
  if (error === 'bad_refresh_token') {
    throw new ConnectorAuthError('invalid_grant', 'The GitHub sign-in has run out. Connect GitHub again.');
  }
  if (error === 'incorrect_client_credentials' || error === 'redirect_uri_mismatch' || error === 'application_suspended') {
    throw new GithubError('unavailable', 'GitHub sign-in is not set up correctly on DreamStream’s side. Connect with a token for now.');
  }
  if (error) throw new ConnectorAuthError('unauthorized', shortWords(answer.error_description) || 'GitHub refused the sign-in.');

  const accessToken = text(answer?.access_token);
  if (!accessToken) throw new ConnectorAuthError('unauthorized', 'GitHub did not return a token.');
  const seconds = Number(answer.expires_in);
  return {
    accessToken,
    refreshToken: text(answer.refresh_token),
    // Absent for an app whose tokens do not run out; the connector accepts those.
    expiresAt: Number.isFinite(seconds) && seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null,
    scope: scopesIn(text(answer.scope)).join(' ') || null,
    tokenType: text(answer.token_type) || 'bearer'
  };
};

export const exchangeGithubCode = (opts: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> =>
  requestTokens({ code: opts.code, code_verifier: opts.codeVerifier, redirect_uri: opts.redirectUri });

export const refreshGithubToken = async (refreshToken: string): Promise<TokenSet> => {
  if (!refreshToken) throw new ConnectorAuthError('no_credentials', 'No refresh token on file');
  return requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken });
};

/** Takes back the person's authorisation of the app, which ends every token it has for them. True once GitHub agreed. */
export const revokeGithubGrant = async (accessToken: string): Promise<boolean> => {
  if (!isGithubOAuthConfigured() || !accessToken) return false;
  const res = await fetch(`https://api.github.com/applications/${encodeURIComponent(GITHUB_OAUTH_CLIENT_ID)}/grant`, {
    method: 'DELETE',
    headers: {
      Authorization: `Basic ${Buffer.from(`${GITHUB_OAUTH_CLIENT_ID}:${GITHUB_OAUTH_CLIENT_SECRET}`).toString('base64')}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'DreamStream',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ access_token: accessToken }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  return res.status === 204;
};

// --- Scopes -------------------------------------------------------------------------------------------------------

/** GitHub lists scopes with commas; a stored list has spaces. */
export const scopesIn = (value: string | null | undefined): string[] => (value || '').split(/[\s,]+/).filter(Boolean);

/** GitHub drops a scope that a wider one already includes, so `user` answers for `read:user`. */
const WIDER: Record<string, string[]> = { 'read:user': ['user'] };

export const missingGithubScopes = (needed: readonly string[], granted: readonly string[]): string[] =>
  needed.filter((scope) => !granted.includes(scope) && !(WIDER[scope] || []).some((wider) => granted.includes(wider)));

// --- Who the token belongs to -------------------------------------------------------------------------------------

export interface GithubAccount {
  login: string;
  name: string | null;
  avatarUrl: string | null;
  htmlUrl: string;
}

export interface GithubIdentity extends GithubAccount {
  /** A classic token's or a sign-in's scopes. Null for a fine-grained token, which has permissions instead. */
  scopes: string[] | null;
}

export const readGithubIdentity = async (opts: {
  getAccessToken: () => Promise<string>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<GithubIdentity> => {
  const { data, headers } = await createGithubClient(opts).answer<{ login?: unknown; name?: unknown; avatar_url?: unknown }>('/user', {
    what: 'your account'
  });
  const login = text(data?.login);
  if (!login) throw new GithubError('unavailable', 'GitHub did not say whose account this is. Try again in a minute.');
  const scopes = headers.get('x-oauth-scopes');
  return {
    login,
    name: text(data.name),
    avatarUrl: text(data.avatar_url),
    htmlUrl: `https://github.com/${encodeURIComponent(login)}`,
    scopes: scopes === null ? null : scopesIn(scopes)
  };
};
