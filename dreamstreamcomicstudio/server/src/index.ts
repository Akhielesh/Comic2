import 'dotenv/config'; // Load env vars before anything else
import './services/sharpGuard.js'; // process-wide sharp.block on risky libvips loaders, before any module can decode
import express from 'express';
import { BUILD_INFO } from './buildInfo.js';
import cors from 'cors';
import compression from 'compression';

import {
  EMAIL_HMAC_SECRET,
  EMAIL_WORKER_URL,
  isAllowedOrigin,
  MAX_BODY_SIZE,
  PORT,
  RATE_LIMIT_IMAGE_MAX_REQUESTS,
  RATE_LIMIT_SYSTEM_MAX_REQUESTS,
  RATE_LIMIT_TEXT_MAX_REQUESTS,
  RATE_LIMIT_VISION_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  TRUST_PROXY,
  validateRuntimeConfig
} from './config.js';
import { applyDefaultImageModel } from './comic/defaultModel.js';
import { attachKeys } from './middleware/keys.js';
import { attachAccountKeys } from './middleware/accountKeys.js';
import { attachFreeOnly } from './middleware/freeOnly.js';
import { errorHandler } from './middleware/errors.js';
import { optionalAuth, requireAuth } from './middleware/auth.js';
import { assistantLimits } from './middleware/assistantLimits.js';
import { createRateLimit, limitByPath } from './middleware/rateLimit.js';
import { attachRequestContext, requestLogger } from './middleware/requestContext.js';
import { applySecurityHeaders } from './middleware/security.js';
import { assistantRouter } from './routes/assistant.js';
import { chatPublicRouter, chatRouter } from './routes/chat.js';
import { boardExtractRouter } from './routes/boardExtract.js';
import { chatCompactRouter } from './routes/chatCompact.js';
import { tripWaysRouter } from './routes/tripWays.js';
import { textRouter } from './routes/text.js';
import bytes from 'bytes';
import { imageBodyBudget } from './middleware/imageBodyBudget.js';
import { REF_LIMITS } from '../../shared/comic/refs.js';
import { imageRouter } from './routes/image.js';
import { visionRouter } from './routes/vision.js';
import { systemRouter } from './routes/system.js';
import { usageRouter } from './routes/usage.js';
import { attachAccountContext } from './lib/accountContext.js';
import { refuseCrowdedBody } from './lib/jsonParts.js';
import { requireStudioProduct } from './middleware/studioProduct.js';
import { flushUsageDeltas, restoreProviderTotals, setUsageCloudSink } from './lib/providerUsage.js';
import { loadProviderTotals } from './services/providerUsageTotals.js';
import { getSupabaseAdmin } from './services/supabase.js';
import webhookRouter from './routes/webhook.js';
import { billingRouter } from './routes/billing.js';
import { adminRouter } from './routes/admin.js';
import { verificationRouter } from './routes/verification.js';
import { moderationRouter } from './routes/moderation.js';
import { sharingRouter } from './routes/sharing.js';
import { agentsRouter } from './routes/agents.js';
import { recipesRouter } from './routes/recipes.js';
import { mcpRouter, mcpOutboundRouter } from './routes/mcp.js';
import { modelsRouter } from './routes/models.js';
import { originalsPublisherBusy, originalsPublisherRouter } from './routes/originalsPublisher.js';
import { catalogMaintenanceRouter } from './routes/catalogMaintenance.js';
import { modelShowcaseRouter } from './routes/modelShowcase.js';
import { telemetryRouter } from './routes/telemetry.js';
import { lifecycleEmailOnRequest, startLifecycleEmail } from './services/lifecycleEmail.js';
import { accountPurgeOnRequest, startAccountPurge } from './services/accountDeletion.js';
import { startReseal } from './services/resealStoredSecrets.js';
import { newsletterRouter } from './routes/newsletter.js';
import { usernameRouter } from './routes/username.js';
import { googleLoginRouter } from './routes/googleLogin.js';
import { appleLoginRouter, finishAppleAuthorization } from './routes/appleLogin.js';
import { authEmailRouter } from './routes/authEmail.js';
import { authHandoffRouter } from './routes/authHandoff.js';
import { emailRouter } from './routes/email.js';
import { adminEmailRouter } from './routes/adminEmail.js';
import { adminCostsRouter } from './routes/adminCosts.js';
import { modelBenchRouter } from './routes/modelBench.js';
import { requireAdmin, requireModerator, requireResearcher } from './middleware/requireAdmin.js';
import { memberReferralsRouter } from './routes/memberReferrals.js';
import { invitesRouter } from './routes/invites.js';
import { accountRouter } from './routes/account.js';
import { accountDeletionRouter } from './routes/accountDeletion.js';
import { spaceDocsRouter } from './routes/spaceDocs.js';
import { libraryRouter } from './routes/library.js';
import { filesRouter } from './routes/files.js';
import { accountStudiosRouter } from './routes/accountStudios.js';
import { contactRouter } from './routes/contact.js';
import { learnRouter } from './routes/learn.js';
import { prewarmCatalog, startCatalogRefreshLoop } from './services/modelCatalog.js';
import { keysRouter } from './routes/keys.js';
import { venturesRouter } from './routes/ventures.js';
import { startInlineVenturesRunner } from './ventures/inlineRunner.js';
import { connectorsPublicRouter, connectorsRouter } from './routes/connectors.js';
import { comicPublicRouter, comicRouter } from './routes/comic.js';
import { mountComicOwnerRoutes, mountComicPublicRoutes, type ComicRateLimits } from './routes/comicMounts.js';
import { drainStudioSessions, studioSessionsReadyForRelease } from './comic/session.js';
import { drainTurns } from './ai/turnLog.js';
import { comicImageCapacity, comicTextCapacity } from './comic/generationCapacity.js';
import { connectorsWebhookRouter } from './connectors/sync/webhooks.js';
import { seedConnectorCatalog } from './connectors/index.js';
import { installProcessGuards, runtimeVersionsLine } from './lib/processGuards.js';

// A rejected promise nobody handles is logged (name and message only) and the server keeps running.
installProcessGuards();

validateRuntimeConfig();
// Which everyday image model new comics and new images start on (env COMIC_DEFAULT_IMAGE_MODEL).
applyDefaultImageModel();

const app = express();

app.disable('x-powered-by');
if (TRUST_PROXY !== false) {
  app.set('trust proxy', TRUST_PROXY);
}

app.use(attachRequestContext);
app.use(requestLogger);
app.use(applySecurityHeaders);
// Lifecycle email drains on real traffic (at most one queue pass a minute, after the request is handed on), never on
// a timer, so an idle container sleeps (services/lifecycleEmail.ts).
app.use(lifecycleEmailOnRequest);
// Due account deletions (30 days after Delete my account) are purged the same way: on real traffic, at most one pass
// an hour, after the request is handed on, never on a timer (services/accountDeletion.ts).
app.use(accountPurgeOnRequest);
// Gzip responses — the model catalog is a large JSON payload (~440KB uncompressed); compressing it
// to a fraction of that prevents slow transfers and the intermittent HTTP/2 stream resets they cause.
// Explicitly skip Server-Sent Event streams (chat/generation), where buffering would stall delivery.
app.use(
  compression({
    filter: (req, res) => {
      if (res.getHeader('Content-Type')?.toString().includes('text/event-stream')) return false;
      return compression.filter(req, res);
    }
  })
);
// Sign in with Apple's return URL. Apple's page POSTs it (form_post) from https://appleid.apple.com, an origin the
// CORS check below refuses, so it mounts first with its own small form parser and Google's sign-in rate limit. It
// carries no session: the one-time state row it names is its only credential (routes/appleLogin.ts).
const appleLoginRateLimit = createRateLimit({ scope: 'apple-login', windowMs: 600_000, maxRequests: 60 });
app.post('/api/auth/apple/callback', appleLoginRateLimit, express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 10 }), finishAppleAuthorization);
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      const corsError = new Error(`CORS blocked for origin: ${origin}`) as Error & {
        status?: number;
        publicCode?: string;
      };
      corsError.status = 403;
      corsError.publicCode = 'FORBIDDEN';
      callback(corsError);
    },
    credentials: true
  })
);

// Webhook must be before express.json() to get raw body
app.use('/api/webhook', express.raw({ type: 'application/json' }), webhookRouter);

// Reserve the largest possible body BEFORE JSON inflation, raw ref buffering or a Sharp decode.
const imageUploads = imageBodyBudget(Math.max(bytes.parse(MAX_BODY_SIZE), REF_LIMITS.maxUploadBytes));
app.use(['/api/image', '/api/comic/projects/:id/refs', '/api/comic/projects/:id/stream', '/api/telemetry/reports'], imageUploads);
app.use(express.json({ limit: MAX_BODY_SIZE, verify: refuseCrowdedBody }));
app.use('/api/internal/catalog', catalogMaintenanceRouter);
app.use('/api/internal/originals', originalsPublisherRouter);
app.use(attachKeys);
app.use(attachFreeOnly);

const systemRateLimit = createRateLimit({
  scope: 'system',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: RATE_LIMIT_SYSTEM_MAX_REQUESTS
});
const textRateLimit = createRateLimit({
  scope: 'text',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: RATE_LIMIT_TEXT_MAX_REQUESTS
});
// What the chat asks for by itself around an answer: a limit of its own, so one question counts as one request.
const chatHelperRateLimit = createRateLimit({
  scope: 'chat-helper',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: RATE_LIMIT_TEXT_MAX_REQUESTS
});
const chatRateLimit = limitByPath(['/title', '/followups', '/memory'], chatHelperRateLimit, textRateLimit);
const imageRateLimit = createRateLimit({
  scope: 'image',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: RATE_LIMIT_IMAGE_MAX_REQUESTS
});
const visionRateLimit = createRateLimit({
  scope: 'vision',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: RATE_LIMIT_VISION_MAX_REQUESTS
});
const adminRateLimit = createRateLimit({
  scope: 'admin',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: Math.max(30, Math.floor(RATE_LIMIT_SYSTEM_MAX_REQUESTS / 2))
});
const moderationRateLimit = createRateLimit({
  scope: 'moderation',
  windowMs: RATE_LIMIT_WINDOW_MS,
  maxRequests: Math.max(30, Math.floor(RATE_LIMIT_SYSTEM_MAX_REQUESTS / 2))
});
// Auth emails (sign-up confirm / resend / reset / magic link): 10 per 10 minutes per IP. Runs
// BEFORE optionalAuth so it always keys by IP; the route adds a durable per-recipient throttle.
const authEmailRateLimit = createRateLimit({ scope: 'auth-email', windowMs: 600_000, maxRequests: 10 });

// Comic Studio v5 per-route limits (contract §14.3). Scoped by user when signed in, else IP.
// Mounted on their exact paths by routes/comicMounts.ts (never on the whole /api/comic prefix).
const comicUploadRateLimit = [
  createRateLimit({ scope: 'comic_upload', windowMs: 60_000, maxRequests: 30 }),
  createRateLimit({ scope: 'comic_upload_hour', windowMs: 60 * 60_000, maxRequests: 300 })
];
const comicPublishRateLimit = [
  createRateLimit({ scope: 'comic_publish', windowMs: 60_000, maxRequests: 10 }),
  createRateLimit({ scope: 'comic_publish_day', windowMs: 24 * 60 * 60_000, maxRequests: 60 })
];
// PUB-3: set edits (add, remove, reorder, leave, make a collection) are free and counted apart from publishing: a
// 12-story magazine arranged by hand stays well inside it, a runaway client does not.
const comicSetEditRateLimit = [
  createRateLimit({ scope: 'comic_set_edit', windowMs: 60_000, maxRequests: 40 }),
  createRateLimit({ scope: 'comic_set_edit_day', windowMs: 24 * 60 * 60_000, maxRequests: 600 })
];
const comicReportRateLimit = [createRateLimit({ scope: 'comic_report', windowMs: 60 * 60_000, maxRequests: 5 })];
const comicTranslateQuoteRateLimit = [createRateLimit({ scope: 'comic_translate_quote', windowMs: 60_000, maxRequests: 30 })];
const comicRateLimits: ComicRateLimits = {
  upload: comicUploadRateLimit,
  publish: comicPublishRateLimit,
  report: comicReportRateLimit,
  translateQuote: comicTranslateQuoteRateLimit,
  setEdit: comicSetEditRateLimit
};

app.get('/api/health', (req, res) => {
  const generationBusy = originalsPublisherBusy() || !studioSessionsReadyForRelease() || comicImageCapacity.busy || comicTextCapacity.busy;
  // The edge strips this header from all public traffic. A direct idle probe has no payload or side effects.
  if (req.method === 'HEAD' && req.get('X-Studio-Idle-Probe') === '1') {
    return void res.set('Cache-Control', 'no-store').status(generationBusy ? 204 : 200).end();
  }
  // email: 'configured' | 'dormant' — mirrors mailerConfigured() so the live process's view of
  // EMAIL_WORKER_URL/EMAIL_HMAC_SECRET is checkable from outside (no admin login, no log access).
  const emailConfigured = Boolean(EMAIL_WORKER_URL && EMAIL_HMAC_SECRET && !EMAIL_WORKER_URL.includes('<'));
  // build: which commit is live (set by deploy-api-proxy.yml; the repo is public), so "is the
  // fix deployed?" is answerable from outside without container logs.
  const build = BUILD_INFO.gitSha === 'unknown' ? undefined : BUILD_INFO.gitSha.slice(0, 12);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok', releaseReadiness: generationBusy ? 'busy' : 'idle',
    email: emailConfigured ? 'configured' : 'dormant', ...(build ? { build, builtAt: BUILD_INFO.buildTimestamp } : {}) });
});

// Public routes
app.use('/api/system', systemRateLimit, systemRouter);
app.use('/api/models/showcase', systemRateLimit, optionalAuth, modelShowcaseRouter);
app.use('/api/models', systemRateLimit, modelsRouter);
// Telemetry + feedback capture. Public + optionalAuth so failures that happen
// while logged-out (or while auth itself is failing) are still recorded; userId
// is attached when a valid session is present.
app.use('/api/telemetry', systemRateLimit, optionalAuth, telemetryRouter);
// Newsletter / waitlist capture with double opt-in (public, logged-out). optionalAuth so a
// signed-in user's id is attached when present; mounted before requireAuth.
app.use('/api/newsletter', systemRateLimit, optionalAuth, newsletterRouter);
// Auth emails sent by the backend instead of Supabase's ~2/hour built-in mailer (public,
// logged-out — sign-up and password reset happen before there is a session).
app.use('/api/auth/username/check', createRateLimit({ scope: 'username-check', windowMs: 60_000, maxRequests: 40 }));
app.use('/api/auth/username/signin', createRateLimit({ scope: 'username-signin', windowMs: 600_000, maxRequests: 25 }));
app.use('/api/auth/username', usernameRouter);
app.use('/api/auth/google', createRateLimit({ scope: 'google-login', windowMs: 600_000, maxRequests: 60 }), googleLoginRouter);
app.use('/api/auth/apple', appleLoginRateLimit, appleLoginRouter);
app.use('/api/auth/email', authEmailRateLimit, optionalAuth, authEmailRouter);
// Email open-tracking pixel (public — fetched by the recipient's mail client, no session).
app.use('/api/email', systemRateLimit, emailRouter);
app.use('/api/assistant', optionalAuth, createRateLimit({ scope: 'assistant', windowMs: 60_000, maxRequests: 20 }), assistantLimits, attachAccountContext, attachAccountKeys, assistantRouter);
app.use('/api/billing', systemRateLimit, optionalAuth, billingRouter);

// Share token validation needs optionalAuth (returns loginRequired hint if not authenticated)
app.use('/api/shares/token', optionalAuth, systemRateLimit, sharingRouter);

// Outbound MCP server (Phase 10): external agents (Claude/Cursor/…) call our tool
// registry as an MCP endpoint. Authenticated by a bearer token (NOT the app session),
// so it must mount BEFORE the global requireAuth. Rate-limited like other public routes.
app.use('/api/connect', systemRateLimit, mcpOutboundRouter);

// Provider usage snapshot (counts only — no keys/queries). Public read like /api/system.
app.use('/api/usage', systemRateLimit, usageRouter);

// Pure data endpoints for live widgets (tool-refresh), reader-mode article
// extraction and link unfurl. optionalAuth BEFORE the global requireAuth: a
// stale/expired session token must degrade a dashboard to anonymous data, not
// kill every tile with a 401. Keyless tools, budget-guarded + rate-limited.
app.use('/api/chat', systemRateLimit, optionalAuth, attachAccountContext, chatPublicRouter);

// Account-connector OAuth callback + provider push webhooks. These are reached by a
// browser redirect / provider POST that carries NO app session, so they mount BEFORE
// the global requireAuth and authenticate via the one-time PKCE `state` row / a shared
// webhook token instead.
app.use('/api/connectors', systemRateLimit, connectorsPublicRouter);
app.use('/api/connectors/webhooks', systemRateLimit, connectorsWebhookRouter);
// Comic Studio public routes: the library index, reader reports and the v4 reader for
// published comics (no session needed; optionalAuth lets an owner preview their own
// unpublished comic). Must mount before the global requireAuth; order in comicMounts.ts.
mountComicPublicRoutes(app, { systemRateLimit, optionalAuth, limits: comicRateLimits, comicPublicRouter });

// Protect all API routes
app.use('/api', requireAuth);
// Per-request account context (AsyncLocalStorage) so deep tool code — e.g. the
// provider usage meter — can attribute upstream API calls to the signed-in account.
app.use('/api', attachAccountContext);
// Account-level BYOK: fill provider keys from the user's encrypted account store
// wherever the request didn't carry one, so every studio and device shares the
// same keys (header > account > platform env).
app.use('/api', attachAccountKeys);
// BYOK key validation — read-only provider checks of the CALLER's own key (header or account
// key; never the platform env key). Signed-in only: API Configuration lives in Settings, which
// signed-out visitors cannot open. Must stay after attachAccountKeys.
app.use('/api/keys', systemRateLimit, keysRouter);

// Persist account-wise provider usage to Supabase (append-only deltas, ~60s flush).
// Best-effort: without a service-role key this stays in-memory only.
try {
  setUsageCloudSink(async (rows) => {
    const { error } = await getSupabaseAdmin().from('provider_usage_log').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  });
  // What today and this month already used, read back once: nothing waits for it.
  const usageAdmin = getSupabaseAdmin();
  void restoreProviderTotals((monthStart, today) => loadProviderTotals(usageAdmin, monthStart, today));
} catch {
  console.warn('[provider-usage] cloud sink not configured (no Supabase admin) — usage stays in-memory');
}

// Comic Studio authenticated routes: admin/moderation consoles, the feature owner routers
// (publication, refs, translation quotes, safety appeals) and the studio itself. Order and
// per-route limits live in routes/comicMounts.ts (contract §14.1).
mountComicOwnerRoutes(app, {
  textRateLimit,
  adminRateLimit,
  moderationRateLimit,
  requireAdmin,
  requireModerator,
  limits: comicRateLimits,
  comicRouter
});

app.use('/api/admin', adminRateLimit, adminRouter);
app.use('/api/admin/verification', adminRateLimit, verificationRouter);
// Admin Email Console (templates/preview/test/send/invite). Admin-only.
app.use('/api/admin/email', adminRateLimit, requireAdmin, adminEmailRouter);
// Admin cost centre (cost-benefit dashboard). Admin-only. Already rate-limited by the
// '/api/admin' mount above (which runs for every /api/admin/* path), so no second limiter.
app.use('/api/admin/costs', requireAdmin, adminCostsRouter);
// Admin model bench — in-app trigger + results for the all-models live test.
// Benches may be RUN by researchers/analysts as well as admins (requireResearcher
// includes admins); published DRS scores are readable by everyone via /api/models.
app.use('/api/admin/model-bench', adminRateLimit, requireResearcher, modelBenchRouter);
app.use('/api/moderation', moderationRateLimit, moderationRouter);
app.use('/api/text', textRateLimit, textRouter);
app.use('/api/chat/board-extract', textRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), boardExtractRouter);
app.use('/api/chat/compact', chatHelperRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), chatCompactRouter);
// What a map service only lends to a trip board, asked for again when somebody opens it.
app.use('/api/chat/trip-ways', chatHelperRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), tripWaysRouter);
app.use('/api/chat', chatRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), chatRouter);
app.use('/api/image', imageRateLimit, imageRouter);
app.use('/api/vision', visionRateLimit, visionRouter);
app.use('/api/shares', systemRateLimit, sharingRouter);
app.use('/api/agents', systemRateLimit, agentsRouter);
// A recipe run is a chat turn, so it asks for the same access.
app.use('/api/recipes', textRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), recipesRouter);
app.use('/api/mcp', systemRateLimit, mcpRouter);
// Autopilot control plane (Epic A1). Admin-only while VENTURES_ENABLED is off; the build stage
// was retired with Code Studio (ADR 0005), see the ventures router.
app.use('/api/ventures', systemRateLimit, venturesRouter);
// Tester invite redemption (authenticated users).
app.use('/api/referrals', systemRateLimit, memberReferralsRouter);
app.use('/api/invites', systemRateLimit, invitesRouter);
// Account: server-side encrypted BYOK key storage (authenticated).
// Your access to every studio (both apps read the same answer).
app.use('/api/account/studios', systemRateLimit, accountStudiosRouter);
// Sign-in handoff between DreamStream and Stream Studio (stream.dreamstreamstudio.ai): a one-time
// link for the caller's own account. Has its own per-account limiter (10/min).
app.use('/api/auth/handoff', authHandoffRouter);
// Delete my account: status, request, Keep my account (routes/accountDeletion.ts; its own per-account limiter too).
app.use('/api/account/deletion', systemRateLimit, accountDeletionRouter);
// Your boards and saved data sets, encrypted per document, so they follow you between devices (routes/spaceDocs.ts).
app.use('/api/account/space', systemRateLimit, spaceDocsRouter);
// Books and documents kept in Chat's library, with the files in a private bucket (routes/library.ts, docs/features/library.md).
app.use('/api/library', systemRateLimit, requireStudioProduct('chat_studio', 'Chat Studio', 'Chat Studio'), libraryRouter);
// One file from an address a person pressed, handed through to the reader in the app; its own limits (routes/files.ts).
app.use('/api/files', filesRouter);
app.use('/api/account', systemRateLimit, accountRouter);
app.use('/api/contact', systemRateLimit, contactRouter); // Settings › Contact (signed in; 5/hour, 20/day per user in the router)
// Account connectors (authenticated): catalog, connect, sync, disconnect, query, dashboard.
app.use('/api/connectors', systemRateLimit, connectorsRouter);
// Learning execution (sandboxed SQL playground). Auth'd + text-tier rate limited.
app.use('/api/learn', textRateLimit, learnRouter);

app.use(errorHandler);

const httpServer = app.listen(PORT, () => {
  console.log(`DreamStream API listening on :${PORT}`);
  console.log(runtimeVersionsLine());
  // The mailer is dormant-by-design when unconfigured and skips sends WITHOUT logging to
  // email_log, so say so loudly here — otherwise "no emails and no errors" is undebuggable.
  if (EMAIL_WORKER_URL && EMAIL_HMAC_SECRET && !EMAIL_WORKER_URL.includes('<')) {
    console.log(`[email] mailer configured → ${EMAIL_WORKER_URL}`);
  } else {
    const missing = [
      !EMAIL_WORKER_URL || EMAIL_WORKER_URL.includes('<') ? 'EMAIL_WORKER_URL' : '',
      !EMAIL_HMAC_SECRET ? 'EMAIL_HMAC_SECRET' : ''
    ].filter(Boolean);
    console.warn(`[email] mailer DORMANT — all sends are silently skipped. Missing env: ${missing.join(', ')} (see docs/email/SETUP.md)`);
  }
  // Warm the model catalog from the durable index immediately so the first /api/models/catalog
  // request is instant (no slow live fetch on a cold start), then keep it warm in the background.
  void prewarmCatalog();
  startCatalogRefreshLoop();
  // Autopilot pilot loop (in-process). No-op unless VENTURES_ENABLED && VENTURES_PILOT_INLINE.
  startInlineVenturesRunner();
  startLifecycleEmail();
  startAccountPurge();
  // Only while a key change is under way (SECURE_STORE_PREVIOUS_KEY): move what is stored encrypted to the new key.
  startReseal();
  // Persist the code-defined connector catalog (enablement/admin config). Best-effort.
  void seedConnectorCatalog();
});

// Graceful shutdown: on a deploy/scale-down (Cloudflare Containers send SIGTERM), stop
// accepting new requests, then flush the Comic Studio's in-memory sessions so debounced
// commits, pending save retries and in-flight paid renders aren't lost. A chat answer may be
// written with nobody connected (ai/turnLog.ts): it gets most of that time to finish, and is then
// stopped so that what it spent is recorded. Bounded so a hung store can never block exit past the
// drain timeout.
const TURN_SETTLE_MS = 8_000;
let shuttingDown = false;
const shutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} — draining studio sessions and chat turns`);
  const requestsDrained = new Promise<void>((resolve) => httpServer.close(() => resolve()));
  const drainMs = Number(process.env.SHUTDOWN_DRAIN_MS) || 25_000;
  // Persist the current batch promptly. Once outstanding requests and studio jobs
  // finish, drain any deltas they produced during shutdown as well.
  const drain = Promise.all([requestsDrained, drainStudioSessions(drainMs), drainTurns(drainMs - TURN_SETTLE_MS), flushUsageDeltas()])
    .then(() => flushUsageDeltas());
  void Promise.race([drain, new Promise<void>((resolve) => setTimeout(resolve, drainMs).unref())])
    .catch((err) => console.warn('[shutdown] drain error', (err as Error)?.message))
    .finally(() => process.exit(0));
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
