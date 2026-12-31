// ============================================================================
// /api/connectors — account connector control plane
// ============================================================================
//
// Two routers:
//   * connectorsPublicRouter  — the OAuth callback only. A browser redirect from
//     Google or GitHub carries no app session, so it mounts BEFORE the global requireAuth and
//     only knows the one-time, server-stored PKCE `state` row. It links nothing: it parks the
//     provider's code and hands the page that started the sign-in a grant for it.
//   * connectorsRouter        — everything else, behind requireAuth (per-user). A sign-in is
//     finished here (POST /oauth/complete), by the person and the browser that started it.
//
// The Chat Studio retrieval/query + dashboard endpoints live here too, always scoped
// to req.user.id so a user can only read connections they own + authorized.
// ============================================================================

import { finishGoogleAuthorization } from './googleLogin.js';
import { randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  CONNECTORS_APP_RETURN_URL,
  CONNECTORS_ENABLED,
  CONNECTORS_OAUTH_STATE_TTL_MS,
  CORS_ORIGINS
} from '../config.js';
import { STREAM_ORIGIN } from '../../../shared/streamHost.js';
import { connectorRegistry } from '../connectors/index.js';
import { disconnectAccountConnector, revokeSignIn } from '../connectors/disconnect.js';
import { GoogleCalendarConnector } from '../connectors/connectors/googleCalendar.js';
import { buildClientCatalog } from '../connectors/catalog.js';
import {
  buildGoogleAuthUrl,
  generatePkce,
  generateState,
  googleRedirectUri,
  isGoogleOAuthConfigured
} from '../connectors/oauth.js';
import { getValidAccessToken, replaceCredentials } from '../connectors/credentials.js';
import { githubHttpAnswer } from '../connectors/github/httpErrors.js';
import { triggerSync } from '../connectors/sync/trigger.js';
import { connectorDashboardData, retrieveItems } from '../connectors/retrieval.js';
import { ConnectorAuthError, type AccountConnector, type NormalizedKind } from '../connectors/types.js';
import {
  changeConnectionMetadata,
  consumeOAuthGrant,
  consumeOAuthState,
  getOwnedConnection,
  getSyncState,
  isHandshakeToken,
  listConnections,
  saveOAuthGrant,
  saveOAuthState,
  setConnectionStatus,
  upsertConnection,
  type ConnectionRow,
  type OAuthAttempt,
  type SyncStateRow
} from '../connectors/store.js';
import { LINK_ORIGIN_ALLOWLIST } from '../services/authEmailLinks.js';
import { logger } from '../lib/logger.js';
import { driveSaveRouter } from './connectorsDrive.js';

// ---- response shaping --------------------------------------------------------

/** When the account was last linked, for a connector that notes it (GitHub, `linkedMetadata`). */
const linkedAtOf = (metadata: Record<string, unknown> | null): string | null => {
  const at = (metadata?.github as { linkedAt?: unknown } | undefined)?.linkedAt;
  return typeof at === 'string' ? at : null;
};

const summarize = (row: ConnectionRow, sync?: SyncStateRow | null) => ({
  id: row.id,
  connectorId: row.connector_id,
  status: row.status,
  authType: row.auth_type,
  accountIdentifier: row.account_identifier,
  accountLabel: row.account_label,
  grantedScopes: row.granted_scopes,
  lastError: row.last_error,
  lastSyncAt: row.last_sync_at,
  linkedAt: linkedAtOf(row.metadata),
  sync: sync
    ? { status: sync.status, itemsSynced: sync.items_synced, lastError: sync.last_error, lastSyncAt: sync.last_sync_at }
    : null
});

/** The addresses a sign-in may start on and be answered at: the app's own, each by name. A Studio preview is not one. */
const SIGN_IN_ORIGINS: ReadonlySet<string> = new Set([...LINK_ORIGIN_ALLOWLIST, ...CORS_ORIGINS, STREAM_ORIGIN]);

/** What the page that opens a sign-in must send with it, or null after the refusal has been answered. */
const readSignInStart = (req: Request, res: Response): Pick<OAuthAttempt, 'browserChallenge' | 'origin' | 'wholePage'> | null => {
  const browserChallenge: unknown = req.body?.browserChallenge;
  if (!isHandshakeToken(browserChallenge)) {
    res.status(400).json({ error: { message: 'This page is from an older version. Reload it, then connect again.', code: 'reload_page' } });
    return null;
  }
  const origin = req.get('origin') || '';
  if (!SIGN_IN_ORIGINS.has(origin)) {
    res.status(400).json({ error: { message: 'Accounts cannot be connected from this address. Open DreamStream at its usual address and connect there.', code: 'wrong_address' } });
    return null;
  }
  return { browserChallenge, origin, wholePage: req.body.wholePage === true };
};

type CallbackAnswer = { connector_grant: string } | { connector_error: string };

/**
 * Where the window goes when no page took its answer: the site the sign-in was started on, whose tab holds the secret (Stream
 * Studio's own host is the exception, and goes to the app). The answer is in the fragment, which no server and no Referer
 * sees. `connector_attempt` names the attempt, so that a tab knows its own.
 */
const appReturnUrl = (answer: CallbackAnswer, attempt: OAuthAttempt | null): string => {
  const [address] = CONNECTORS_APP_RETURN_URL.split('#');
  const fragment = new URLSearchParams({ ...answer, ...(attempt ? { connector_attempt: attempt.browserChallenge } : {}) }).toString();
  try {
    const home = new URL(address);
    const page = attempt && attempt.origin !== STREAM_ORIGIN ? new URL(home.pathname + home.search, attempt.origin) : home;
    return `${page.href}#${fragment}`;
  } catch {
    return `${address}#${fragment}`;
  }
};

/** JSON for the inside of a <script>: the provider's `?error=` is anybody's text, and JSON alone leaves "</script>" whole. */
const scriptJson = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');

/** How long the page that opened the window has to take the answer. It closes the window when it does. */
const OPENER_MS = 1000;

// The OAuth popup lands here after Google or GitHub. Rather than redirect into the full SPA
// (which flashes the raw hosting URL in the popup), render a tiny page that hands the answer to
// the opener, which closes it and finishes the sign-in. A window nobody closes goes to the app, which
// finds the tab that waits for the answer (services/signInSecret.ts): the opener was reloaded, or the
// provider's page cut the link to it. A page that came here itself goes back to the app at once: whoever
// opened that tab has nothing to do with the sign-in.
const renderCallbackClose = (res: Response, answer: CallbackAnswer, attempt: OAuthAttempt | null) => {
  const ok = 'connector_grant' in answer;
  const payload = scriptJson({
    type: 'connector-oauth-result',
    ...(ok ? { grant: answer.connector_grant } : { error: answer.connector_error }),
    ...(attempt ? { attempt: attempt.browserChallenge } : {})
  });
  // An answer to a sign-in is handed to the page that started it and to no other opener. Without a sign-in there is
  // only a refusal, which says nothing about anyone.
  const target = scriptJson(attempt ? attempt.origin : '*');
  const safeReturn = scriptJson(appReturnUrl(answer, attempt));
  const script = attempt?.wholePage
    ? `location.replace(${safeReturn});`
    : `(function(){
  if(!window.opener) return location.replace(${safeReturn});
  try{ window.opener.postMessage(${payload}, ${target}); }catch(e){}
  setTimeout(function(){ location.replace(${safeReturn}); }, ${OPENER_MS});
})();`;
  const next = attempt?.wholePage ? 'Taking you back to DreamStream…' : `${ok ? 'DreamStream finishes connecting. ' : ''}This window will close automatically…`;
  // Per-request nonce so the inline script runs under a strict CSP. The
  // global API CSP is `default-src 'none'` (right for JSON endpoints) — but this is the
  // ONE HTML page the API serves, and that policy would otherwise BLOCK this script,
  // leaving the popup stuck open (which in turn makes the opener's close-detection spin).
  const nonce = randomBytes(16).toString('hex');
  res
    .set('Content-Type', 'text/html; charset=utf-8')
    .set('Cache-Control', 'no-store')
    // Keep window.opener, or the opener never hears the answer. The browser cuts the link when this
    // page and the provider's do not have the same opener policy, so it has none, like most providers'
    // pages (`same-origin-allow-popups` keeps the windows a page opens, not the one that opened it).
    .set('Cross-Origin-Opener-Policy', 'unsafe-none')
    .set(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`
    )
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${ok ? 'Almost there' : 'Connection failed'}</title></head>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;color:#1a1915;background:#FAF9F5">
<div style="text-align:center;max-width:22rem;padding:1.5rem">
<p style="font-weight:600;margin:.2rem 0">${ok ? 'Almost there' : 'Could not connect'}</p>
<p style="color:#6e6a60;margin:.2rem 0">${next}</p>
<p style="margin-top:1rem"><a href=${safeReturn} style="color:#c2643f;text-decoration:none">Return to the app</a></p>
</div>
<script nonce="${nonce}">${script}</script>
</body></html>`);
};

// ============================================================================
// PUBLIC: OAuth callback
// ============================================================================

export const connectorsPublicRouter = Router();

connectorsPublicRouter.get('/oauth/callback', async (req, res) => {
  const stateParam = String(req.query.state || '');
  if (stateParam.startsWith('login.')) return finishGoogleAuthorization(req, res);
  const code = String(req.query.code || '');
  const oauthError = String(req.query.error || '');

  let attempt: OAuthAttempt | null = null;
  // Answer with the page of the sign-in window rather than a bare JSON error.
  const fail = (reason: string) => renderCallbackClose(res, { connector_error: reason }, attempt);

  try {
    // A refusal ends the attempt too.
    if (stateParam) attempt = await consumeOAuthState(stateParam);
    if (oauthError) return fail(oauthError);
    if (!stateParam || !code) return fail('missing_code_or_state');
    // Unknown/expired/replayed state → CSRF guard trips here.
    if (!attempt) return fail('invalid_or_expired_state');
    if (code.length > 4096) return fail('callback_failed');
    // Only the person who started the sign-in finishes it (POST /oauth/complete), so nothing is exchanged or linked here.
    return renderCallbackClose(res, { connector_grant: await saveOAuthGrant(attempt, code) }, attempt);
  } catch (err) {
    logger.warn('connector_oauth_state_error', { message: (err as Error)?.message });
    return fail('storage_unavailable');
  }
});

function googleServiceScopeGranted(connectorId: string, required: string[], granted: string[]): boolean {
  return required.every((scope) => scope.includes('/userinfo.') || granted.includes(scope) ||
    // Google's full Drive scope is a valid grant for both reading files and saving recordings.
    ((connectorId === 'google_drive' || connectorId === 'google_drive_save') && granted.includes('https://www.googleapis.com/auth/drive'))
  );
}

// ============================================================================
// AUTHENTICATED: catalog, connections, connect, sync, disconnect, query
// ============================================================================

export const connectorsRouter = Router();

// Short-circuit the whole surface if the feature is disabled by config.
connectorsRouter.use((_req, res, next) => {
  if (!CONNECTORS_ENABLED) return res.status(404).json({ error: { message: 'Connectors are disabled' } });
  next();
});

// Stream Studio "save recordings to Google Drive" (status / upload-session / disconnect).
// Static '/drive/*' paths — mounted before the param routes below so nothing shadows them.
connectorsRouter.use('/drive', driveSaveRouter);

/** Answers a refusal from the GitHub engine in its own words. False for any other error. */
const answerGithubRefusal = (res: Response, err: unknown): boolean => {
  const answer = githubHttpAnswer(err);
  if (!answer) return false;
  if (answer.retryAfterSeconds) res.set('Retry-After', String(answer.retryAfterSeconds));
  res.status(answer.status).json({ error: answer.error });
  return true;
};

const requireUser = (req: any, res: any): string | null => {
  const id = req.user?.id;
  if (!id) {
    res.status(401).json({ error: { message: 'User not authenticated' } });
    return null;
  }
  return id;
};

// GET /catalog — available connectors + configured status.
connectorsRouter.get('/catalog', async (req, res, next) => {
  try {
    if (!requireUser(req, res)) return;
    const catalog = await buildClientCatalog();
    res.json({ ok: true, connectors: catalog });
  } catch (err) {
    next(err);
  }
});

// GET /connections — the user's connections + sync summaries.
connectorsRouter.get('/connections', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const rows = await listConnections(userId);
    const out = await Promise.all(
      rows.map(async (row) => summarize(row, await getSyncState(row.id).catch(() => null)))
    );
    res.json({ ok: true, connections: out });
  } catch (err) {
    next(err);
  }
});

/** A connect that went through is noted by the connector that asks for it. The connection works without the note. */
const noteLinked = async (connector: AccountConnector, connectionId: string): Promise<void> => {
  if (!connector.linkedMetadata) return;
  await changeConnectionMetadata(connectionId, (current) => connector.linkedMetadata!(current)).catch((err) => {
    logger.warn('connector_linked_note_failed', { connector: connector.metadata.id, message: (err as Error)?.message });
  });
};

interface SignInOutcome {
  ok: boolean;
  connected: string[];
  error?: string;
}

/**
 * Exchange the parked code and link every service of its consent. The code is single-use, so it is exchanged ONCE (via
 * the primary connector) and the token serves each service (GitHub is always just itself).
 */
const finishSignIn = async (attempt: OAuthAttempt & { code: string }): Promise<SignInOutcome> => {
  const { userId, connectorIds, code, codeVerifier, redirectUri, scopes } = attempt;
  const connected: string[] = [];
  const outcome = (error?: string): SignInOutcome => ({ ok: connected.length > 0, connected, ...(error ? { error } : {}) });
  const primary = connectorRegistry.get(connectorIds[0]);
  if (!primary) return outcome('unknown_connector');

  try {
    const result = await primary.handleCallback({ code, codeVerifier, redirectUri, userId, scopes });
    for (const id of connectorIds) {
      const connector = connectorRegistry.get(id);
      if (!connector) continue;
      const enough = connector.scopesSuffice
        ? connector.scopesSuffice(result.grantedScopes)
        : googleServiceScopeGranted(connector.metadata.id, connector.metadata.requiredScopes, result.grantedScopes);
      if (!enough) continue;
      const connection = await upsertConnection({
        userId,
        connectorId: id,
        authType: 'user_oauth',
        accountIdentifier: result.accountIdentifier,
        accountLabel: result.accountLabel ?? null,
        grantedScopes: result.grantedScopes,
        status: 'connected',
        keepMetadata: connector.keepsMetadata
      });
      await replaceCredentials(connection, userId, 'oauth2', result.tokens);
      await noteLinked(connector, connection.id);
      if (connector.metadata.capabilities.syncable) {
        await triggerSync(userId, connection.id, 'full').catch((err) => {
          logger.warn('connector_initial_sync_failed', { connector: id, message: (err as Error)?.message });
        });
      }
      connected.push(id);
    }
    return outcome(connected.length < connectorIds.length ? 'missing_permissions' : undefined);
  } catch (err) {
    logger.warn('connector_oauth_complete_failed', { connector: connectorIds.join(','), message: (err as Error)?.message });
    return outcome(err instanceof ConnectorAuthError ? err.code : 'callback_failed');
  }
};

// POST /oauth/complete — finish a sign-in the callback parked. Body: { grant, secret }.
// The grant comes back through the browser; the secret never left the page that started the
// sign-in. One answer for expired, used, unknown, somebody else's and the wrong browser.
connectorsRouter.post('/oauth/complete', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const attempt = await consumeOAuthGrant({ grant: req.body?.grant, secret: req.body?.secret, userId });
    if (!attempt) {
      return res.status(410).json({
        error: { message: 'This sign-in has expired. Connect again from where you started.', code: 'invalid_or_expired_state' }
      });
    }
    res.json(await finishSignIn(attempt));
  } catch (err) {
    next(err);
  }
});

// POST /google/connect — connect MULTIPLE Google services in ONE consent.
// Body: { services: string[], browserChallenge, wholePage? }. Builds a single grant for the union of the
// selected services' scopes; /oauth/complete materializes a connection per service from that one
// token. This is the seamless "pick your Google services" flow.
// IMPORTANT: this MUST be registered BEFORE '/:connectorId/connect' — otherwise Express
// matches '/google/connect' as connectorId="google" (an unknown connector) and 404s.
connectorsRouter.post('/google/connect', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;

    const requested: string[] = Array.isArray(req.body?.services) ? req.body.services.map(String) : [];
    const chosen = requested
      .map((id) => connectorRegistry.get(id))
      .filter((c): c is NonNullable<typeof c> =>
        Boolean(c && c.metadata.authType === 'user_oauth' && c.metadata.providerGroup === 'google')
      );
    if (!chosen.length) {
      return res.status(400).json({ error: { message: 'Select at least one Google service to connect' } });
    }
    if (!isGoogleOAuthConfigured()) {
      return res.status(400).json({ error: { message: 'Google OAuth is not configured on the server', code: 'no_credentials' } });
    }
    const started = readSignInStart(req, res);
    if (!started) return;

    // Union of least-privilege scopes across the selected services (deduped).
    const scopes = [...new Set(chosen.flatMap((c) => c.metadata.requiredScopes))];
    const redirectUri = googleRedirectUri();
    const { codeVerifier, codeChallenge } = generatePkce();
    const state = generateState();
    const authorizationUrl = buildGoogleAuthUrl({ scopes, state, codeChallenge, redirectUri });

    await saveOAuthState({
      ...started,
      state,
      userId,
      connectorIds: chosen.map((c) => c.metadata.id),
      codeVerifier,
      redirectUri,
      scopes,
      expiresAt: new Date(Date.now() + CONNECTORS_OAUTH_STATE_TTL_MS).toISOString()
    });

    res.json({ ok: true, mode: 'redirect', authorizationUrl });
  } catch (err) {
    next(err);
  }
});

// POST /:connectorId/connect — begin connecting.
//   OAuth   → { mode:'redirect', authorizationUrl }  (body: { browserChallenge, wholePage? })
//   api_key → { mode:'completed', connection }  (body: { apiKey })
// A connector may take either (GitHub: sign in, or paste a token). What was used last is what the
// connection says it uses: auth_type and the stored token's type are always written together.
connectorsRouter.post('/:connectorId/connect', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;

    const connector = connectorRegistry.get(String(req.params.connectorId || ''));
    if (!connector) return res.status(404).json({ error: { message: 'Unknown connector' } });

    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : undefined;
    const redirectUri = googleRedirectUri();
    const scopes = connector.metadata.requiredScopes;

    const result = await connector.initiate({ userId, redirectUri, apiKey, scopes });

    if (result.mode === 'redirect') {
      if (!result.authorizationUrl || !result.state || !result.codeVerifier) {
        return res.status(500).json({ error: { message: 'Connector did not return an authorization URL' } });
      }
      const started = readSignInStart(req, res);
      if (!started) return;
      await saveOAuthState({
        ...started,
        state: result.state,
        userId,
        connectorIds: [connector.metadata.id],
        codeVerifier: result.codeVerifier,
        redirectUri,
        scopes,
        expiresAt: new Date(Date.now() + CONNECTORS_OAUTH_STATE_TTL_MS).toISOString()
      });
      return res.json({ ok: true, mode: 'redirect', authorizationUrl: result.authorizationUrl });
    }

    // api_key 'completed' path.
    const connection = await upsertConnection({
      userId,
      connectorId: connector.metadata.id,
      authType: 'api_key',
      accountIdentifier: result.accountIdentifier || connector.metadata.id,
      accountLabel: result.accountLabel ?? null,
      grantedScopes: result.grantedScopes ?? [],
      status: 'connected',
      keepMetadata: connector.keepsMetadata
    });
    if (result.tokens) {
      const replaced = await replaceCredentials(connection, userId, 'api_key', result.tokens);
      // A sign-in that nothing here uses any more is taken back, as a disconnect would do. Nobody waits for it.
      if (replaced && replaced.accessToken !== result.tokens.accessToken) void revokeSignIn(connector, replaced);
    }
    await noteLinked(connector, connection.id);
    res.json({ ok: true, mode: 'completed', connection: summarize(connection) });
  } catch (err) {
    if (err instanceof ConnectorAuthError) {
      return res.status(400).json({ error: { message: err.message, code: err.code } });
    }
    if (answerGithubRefusal(res, err)) return;
    next(err);
  }
});

// POST /connections/:connectionId/sync — force a re-sync.
connectorsRouter.post('/connections/:connectionId/sync', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const conn = await getOwnedConnection(userId, String(req.params.connectionId || ''));
    if (!conn) return res.status(404).json({ error: { message: 'Connection not found' } });

    const connector = connectorRegistry.get(conn.connector_id);
    if (!connector?.metadata.capabilities.syncable) {
      return res.status(400).json({ error: { message: 'This connector does not sync (query-on-demand only)' } });
    }
    const mode = req.body?.full ? 'full' : 'auto';
    const { queued } = await triggerSync(userId, conn.id, mode);
    res.json({ ok: true, queued });
  } catch (err) {
    next(err);
  }
});

// DELETE /connections/:connectionId — revoke + delete (cascades creds/sync/items).
connectorsRouter.delete('/connections/:connectionId', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const conn = await getOwnedConnection(userId, String(req.params.connectionId || ''));
    if (!conn) return res.json({ ok: true }); // already gone — idempotent

    const group = connectorRegistry.get(conn.connector_id)?.metadata.providerGroup;
    const siblings = conn.auth_type === 'user_oauth' && group ? await listConnections(userId) : [];
    await disconnectAccountConnector(conn, siblings);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// GET /connections/:connectionId/items — scoped items for one connection.
connectorsRouter.get('/connections/:connectionId/items', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const conn = await getOwnedConnection(userId, String(req.params.connectionId || ''));
    if (!conn) return res.status(404).json({ error: { message: 'Connection not found' } });

    const items = await retrieveItems({
      userId,
      connectionId: conn.id,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      kind: typeof req.query.kind === 'string' ? (req.query.kind as NormalizedKind) : undefined,
      limit: Math.min(100, Number(req.query.limit) || 25),
      offset: Number(req.query.offset) || 0
    });
    res.json({ ok: true, items });
  } catch (err) {
    next(err);
  }
});

// POST /query — unified retrieval for chat/analysis (scoped to the user).
connectorsRouter.post('/query', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const items = await retrieveItems({
      userId,
      query: typeof body.query === 'string' ? body.query : undefined,
      connectorId: typeof body.connectorId === 'string' ? body.connectorId : undefined,
      connectionId: typeof body.connectionId === 'string' ? body.connectionId : undefined,
      kind: typeof body.kind === 'string' ? (body.kind as NormalizedKind) : undefined,
      since: typeof body.since === 'string' ? body.since : undefined,
      until: typeof body.until === 'string' ? body.until : undefined,
      limit: Math.min(100, Number(body.limit) || 25),
      offset: Number(body.offset) || 0
    });
    res.json({ ok: true, items });
  } catch (err) {
    next(err);
  }
});

// POST /fetch — on-demand connector fetch (e.g. Maps geocode/places, Gmail search).
connectorsRouter.post('/connections/:connectionId/fetch', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const conn = await getOwnedConnection(userId, String(req.params.connectionId || ''));
    if (!conn) return res.status(404).json({ error: { message: 'Connection not found' } });

    const connector = connectorRegistry.get(conn.connector_id);
    if (!connector) return res.status(404).json({ error: { message: 'Unknown connector' } });

    const resource = String(req.body?.resource || '');
    const params = (req.body?.params || {}) as Record<string, unknown>;
    try {
      const data = await connector.fetch({
        connection: {
          id: conn.id,
          userId,
          connectorId: conn.connector_id,
          accountIdentifier: conn.account_identifier,
          grantedScopes: conn.granted_scopes,
          metadata: conn.metadata
        },
        getAccessToken: () => getValidAccessToken(conn, connector),
        resource,
        params
      });
      res.json({ ok: true, data });
    } catch (err) {
      if (err instanceof ConnectorAuthError) {
        await setConnectionStatus(conn.id, 'expired', 'Authorization is no longer valid — please reconnect.').catch(() => {});
        return res.status(401).json({ error: { message: err.message, code: err.code } });
      }
      if (answerGithubRefusal(res, err)) return;
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// POST /mutate — on-demand connector WRITE (e.g. Calendar create/update/delete/RSVP).
// Always user-confirmed in the UI before it reaches here; we additionally enforce that
// the connector supports writes AND the connection granted a write scope (a read-only
// grant is sent back to reconnect rather than failing deep in the Google API).
connectorsRouter.post('/connections/:connectionId/mutate', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const conn = await getOwnedConnection(userId, String(req.params.connectionId || ''));
    if (!conn) return res.status(404).json({ error: { message: 'Connection not found' } });

    const connector = connectorRegistry.get(conn.connector_id);
    if (!connector) return res.status(404).json({ error: { message: 'Unknown connector' } });
    if (typeof connector.mutate !== 'function') {
      return res.status(400).json({ error: { message: 'This connector does not support writes' } });
    }
    // Calendar writes need a non-readonly scope; a readonly grant must reconnect to consent.
    if (conn.connector_id === 'google_calendar' && !GoogleCalendarConnector.hasWriteScope(conn.granted_scopes)) {
      return res.status(403).json({
        error: {
          message: 'This Google Calendar connection is read-only. Reconnect it in Connectors to grant edit access.',
          code: 'insufficient_scope'
        }
      });
    }

    const action = String(req.body?.action || '');
    const params = (req.body?.params || {}) as Record<string, unknown>;
    try {
      const data = await connector.mutate({
        connection: {
          id: conn.id,
          userId,
          connectorId: conn.connector_id,
          accountIdentifier: conn.account_identifier,
          grantedScopes: conn.granted_scopes,
          metadata: conn.metadata
        },
        getAccessToken: () => getValidAccessToken(conn, connector),
        action,
        params
      });
      // A successful write makes the synced copy stale — refresh it in the background.
      if (connector.metadata.capabilities.syncable) {
        triggerSync(userId, conn.id, 'auto').catch(() => {});
      }
      res.json({ ok: true, data });
    } catch (err) {
      if (err instanceof ConnectorAuthError) {
        await setConnectionStatus(conn.id, 'expired', 'Authorization is no longer valid — please reconnect.').catch(() => {});
        return res.status(401).json({ error: { message: err.message, code: err.code } });
      }
      if (answerGithubRefusal(res, err)) return;
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// GET /dashboard — typed aggregates for dashboard generation (scoped to the user).
connectorsRouter.get('/dashboard', async (req, res, next) => {
  try {
    const userId = requireUser(req, res);
    if (!userId) return;
    const data = await connectorDashboardData(userId);
    res.json({ ok: true, dashboard: data });
  } catch (err) {
    next(err);
  }
});
