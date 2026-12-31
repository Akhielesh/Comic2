// ============================================================================
// GitHub connector (sign-in with an OAuth App, or a token the person pastes)
// ============================================================================
//
// Signs in, refreshes and hands every read and write to the engine (connectors/github),
// which holds the rules about what may be written where. Nothing is synced: code is read
// when it is asked for.
// ============================================================================

import { GITHUB_CONNECTOR_ID, GITHUB_OAUTH_SCOPES, type GithubActionResult } from '../../../../shared/github.js';
import { createGithubEngine } from '../github/engine.js';
import { GithubError } from '../github/contract.js';
import { isGithubTokenShape } from '../github/client.js';
import {
  buildGithubAuthUrl,
  exchangeGithubCode,
  isGithubOAuthConfigured,
  missingGithubScopes,
  readGithubIdentity,
  refreshGithubToken,
  revokeGithubGrant,
  type GithubAccount
} from '../github/oauth.js';
import { generatePkce, generateState, isAllowedRedirectUri } from '../oauth.js';
import {
  ConnectorAuthError,
  type AccountConnector,
  type ConnectorMetadata,
  type FetchInput,
  type HandleCallbackInput,
  type HandleCallbackResult,
  type InitiateAuthInput,
  type InitiateAuthResult,
  type MutateInput,
  type NormalizedItem,
  type SyncResult,
  type TokenSet
} from '../types.js';

/** A pasted token has already shown whose it is, so it does not need `read:user`. */
const TOKEN_SCOPES = GITHUB_OAUTH_SCOPES.filter((scope) => scope !== 'read:user');

export class GithubConnector implements AccountConnector {
  readonly metadata: ConnectorMetadata = {
    id: GITHUB_CONNECTOR_ID,
    displayName: 'GitHub',
    description:
      'Create repositories, write code, open pull requests and run it in your own GitHub Actions. You allow each repository once; merging and workflow changes always ask.',
    icon: 'Github',
    category: 'productivity',
    authType: 'user_oauth',
    userProvidesKey: true,
    requiredScopes: [...GITHUB_OAUTH_SCOPES],
    capabilities: { searchable: false, syncable: false, realtime: false, apiKeyBased: false },
    docsUrl: 'https://docs.github.com/en/rest'
  };

  /** An OAuth App without token expiry returns tokens that last until they are revoked. */
  readonly tokensMayNotExpire = true;
  /** The repositories the person has allowed. */
  readonly keepsMetadata = true;

  /** Of several accounts the one linked last is used, and `updated_at` moves for other reasons too. */
  linkedMetadata(current: Record<string, unknown>): Record<string, unknown> {
    const github = current.github && typeof current.github === 'object' ? current.github : {};
    return { ...current, github: { ...github, linkedAt: new Date().toISOString() } };
  }

  oauthReady(): boolean {
    return isGithubOAuthConfigured();
  }

  scopesSuffice(granted: string[]): boolean {
    return missingGithubScopes(GITHUB_OAUTH_SCOPES, granted).length === 0;
  }

  async initiate(input: InitiateAuthInput): Promise<InitiateAuthResult> {
    const token = input.apiKey?.trim();
    if (token) return this.connectWithToken(token);
    if (!isGithubOAuthConfigured()) {
      throw new ConnectorAuthError('no_credentials', 'Signing in with GitHub is not set up here yet. Paste a token from GitHub instead.');
    }
    if (!isAllowedRedirectUri(input.redirectUri)) {
      throw new ConnectorAuthError('unauthorized', 'redirect_uri is not on the allowlist');
    }
    const { codeVerifier, codeChallenge } = generatePkce();
    const state = generateState();
    return {
      mode: 'redirect',
      authorizationUrl: buildGithubAuthUrl({
        scopes: input.scopes?.length ? input.scopes : GITHUB_OAUTH_SCOPES,
        state,
        codeChallenge,
        redirectUri: input.redirectUri
      }),
      codeVerifier,
      state
    };
  }

  private async connectWithToken(token: string): Promise<InitiateAuthResult> {
    if (!isGithubTokenShape(token)) throw new ConnectorAuthError('unauthorized', 'That does not look like a GitHub token. Copy it again from GitHub.');
    let who: Awaited<ReturnType<typeof readGithubIdentity>>;
    try {
      who = await readGithubIdentity({ getAccessToken: async () => token });
    } catch (err) {
      if (err instanceof ConnectorAuthError) {
        throw new ConnectorAuthError('unauthorized', 'GitHub does not accept this token. It may be mistyped, expired or deleted.');
      }
      throw err;
    }
    // Fine-grained tokens have permissions GitHub does not list here; the first action that needs one says which.
    const missing = who.scopes ? missingGithubScopes(TOKEN_SCOPES, who.scopes) : [];
    if (missing.length) {
      throw new ConnectorAuthError(
        'unauthorized',
        `This token is missing ${missing.map((scope) => `"${scope}"`).join(' and ')}. Tick ${missing.length > 1 ? 'both' : 'it'} for the token on GitHub, or make a new token.`
      );
    }
    return {
      mode: 'completed',
      accountIdentifier: who.login,
      accountLabel: who.name || who.login,
      grantedScopes: who.scopes ?? [],
      tokens: { accessToken: token, scope: who.scopes?.join(' ') || null }
    };
  }

  async handleCallback(input: HandleCallbackInput): Promise<HandleCallbackResult> {
    const tokens = await exchangeGithubCode({ code: input.code, codeVerifier: input.codeVerifier, redirectUri: input.redirectUri });
    // Read with the new token every time: the person may be signed in to another GitHub account than last time.
    const who = await readGithubIdentity({ getAccessToken: async () => tokens.accessToken });
    return {
      tokens,
      accountIdentifier: who.login,
      accountLabel: who.name || who.login,
      grantedScopes: tokens.scope ? tokens.scope.split(' ') : (who.scopes ?? [])
    };
  }

  refresh(refreshToken: string): Promise<TokenSet> {
    return refreshGithubToken(refreshToken);
  }

  async revoke(tokens: TokenSet): Promise<void> {
    if (await revokeGithubGrant(tokens.accessToken)) return;
    // GitHub wants a working token to take the authorisation back, and this one may have run out hours ago.
    if (tokens.refreshToken) await revokeGithubGrant((await refreshGithubToken(tokens.refreshToken)).accessToken);
  }

  async syncFull(): Promise<SyncResult> {
    return { items: [], cursor: {}, hasMore: false };
  }

  async syncIncremental(): Promise<SyncResult> {
    return { items: [], cursor: {}, hasMore: false };
  }

  async fetch(input: FetchInput): Promise<unknown> {
    const { connection, getAccessToken, signal, params } = input;
    const engine = createGithubEngine({ connection, getAccessToken, signal });
    switch (input.resource) {
      case 'account': {
        const { login, name, avatarUrl, htmlUrl } = await readGithubIdentity({ getAccessToken, signal });
        return { login, name, avatarUrl, htmlUrl } satisfies GithubAccount;
      }
      case 'repos':
        return { repos: await engine.listRepos({ query: typeof params.query === 'string' ? params.query : undefined, limit: 50 }) };
      case 'workspaces':
        return { workspaces: await engine.workspaces() };
      case 'run':
        return engine.readRun({ repo: String(params.repo ?? ''), runId: String(params.runId ?? '') });
      default:
        throw new GithubError('invalid', 'GitHub has no such thing to read from here.');
    }
  }

  /** Reached only from the signed-in person's own click (routes/connectors.ts); no chat tool calls it. */
  async mutate(input: MutateInput): Promise<GithubActionResult | { workspaces: unknown[] }> {
    const { connection, getAccessToken, signal, params } = input;
    const engine = createGithubEngine({ connection, getAccessToken, signal });
    if (input.action === 'approve') return engine.approve(params.request as Parameters<typeof engine.approve>[0]);
    if (input.action === 'revoke_workspace') return { workspaces: await engine.revokeWorkspace(Number(params.repoId)) };
    throw new GithubError('invalid', 'This is not something GitHub can do from here.');
  }

  normalize(): NormalizedItem[] {
    return [];
  }
}
