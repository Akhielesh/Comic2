import { ReportError, readFeedbackScreenshot } from '../services/feedbackReports.js';
import { NextFunction, Request, Response, Router } from 'express';
import type { BillingPlanTier } from '../../../shared/types/billing.js';
import { streamAppHref } from '../../../shared/streamHost.js';
import { setUserPlanTier } from '../services/billingLedger.js';
import { getSupabaseAdmin } from '../services/supabase.js';
import { hydrateAccessProfile, requireAdmin, requireModerator } from '../middleware/requireAdmin.js';
import {
  getAnalyticsOverview,
  getSessionTimeline,
  listFeedback,
  listTelemetryEvents
} from '../services/telemetryAnalytics.js';
import { generateInvites, listInvites, revokeInvite } from '../services/invites.js';
import { againAfterDeadlock } from '../lib/deadlock.js';
import { exactLikeLiteral, orFilterLikeLiteral } from '../lib/likePattern.js';
import { getAdminUserUsage } from '../services/usageAnalytics.js';
import {
  defaultBudgetUsd,
  listUsageBudgets,
  MAX_BUDGET_USD,
  startOfCurrentUtcMonthIso,
  upsertUsageBudget,
  validateUsageBudgetPatch,
  type UsageBudgetPatch
} from '../services/platformAllowance.js';
import { isBootstrapAdminEmail, parseAdminEmails } from '../services/rbac.js';
import { recordAudit } from '../observability/auditLog.js';
import { APP_PUBLIC_URL, sendStudioInvite } from '../services/mailer.js';
import { listContactMessages, markContactMessageHandled } from '../services/contactStore.js';

import { canonicalAccountProvider } from '../middleware/accountKeys.js';
import { platformBalanceHistory, platformBalanceKey, refreshProviderBalance } from '../services/accountProviderUsage.js';

const assignablePlanTiers: BillingPlanTier[] = ['free', 'creator', 'studio', 'custom', 'admin'];
const allowedRoles = ['admin', 'moderator'] as const;
type AllowedRole = typeof allowedRoles[number];

const adminRouter = Router();

const parseLimit = (value: unknown, fallback = 50) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(200, Math.floor(parsed)));
};

const parseCursorOffset = (value: unknown) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor(parsed));
};

const maskEmail = (email?: string | null) => {
  const normalized = String(email || '').trim();
  if (!normalized || !normalized.includes('@')) return undefined;
  const [name, domain] = normalized.split('@');
  if (!name || !domain) return undefined;
  const visible = name.length <= 2 ? name[0] : name.slice(0, 2);
  return `${visible}***@${domain}`;
};

const nowIso = () => new Date().toISOString();

const isMissingColumnError = (error: unknown) => {
  const code = String((error as { code?: string })?.code || '').toUpperCase();
  return code === '42703';
};

const notifyModerationEvent = async (input: {
  userId: string;
  actorId: string;
  entityId?: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}) => {
  const admin = getSupabaseAdmin();
  const payload = {
    user_id: input.userId,
    actor_id: input.actorId,
    type: 'system',
    entity_id: input.entityId,
    title: input.title,
    message: input.message,
    metadata: input.metadata || {}
  };

  const { error } = await admin.from('notifications').insert(payload);
  if (!error) return;
  if (!isMissingColumnError(error)) {
    return;
  }
  await admin.from('notifications').insert({
    user_id: input.userId,
    actor_id: input.actorId,
    type: 'system',
    entity_id: input.entityId
  });
};

/** Active admins: user_roles admins plus the bootstrap emails requireAdmin honours. Exported for tests. */
export const resolveActiveAdminCount = async () => {
  const admin = getSupabaseAdmin();
  const [{ data: roleRows }, { data: bootstrapRows }] = await Promise.all([
    admin
      .from('user_roles')
      .select('user_id')
      .eq('role', 'admin')
      .eq('is_active', true),
    admin
      .from('profiles')
      .select('id, email')
  ]);

  const admins = new Set<string>();
  for (const row of (roleRows || []) as Array<Record<string, unknown>>) {
    const userId = typeof row.user_id === 'string' ? row.user_id : '';
    if (userId) admins.add(userId);
  }

  // The same bootstrap list requireAdmin honours (services/rbac.ts: the owner + ADMIN_EMAILS),
  // never a hard-coded test address: a profile that merely signed up with an old test address must not
  // count as an admin, or it could let the last real admin's role be revoked.
  const configuredEmails = parseAdminEmails();

  for (const row of (bootstrapRows || []) as Array<Record<string, unknown>>) {
    const email = String(row.email || '').toLowerCase();
    const userId = typeof row.id === 'string' ? row.id : '';
    if (userId && configuredEmails.includes(email)) {
      admins.add(userId);
    }
  }

  return admins.size;
};

adminRouter.get('/me', async (req, res, next) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated' } });
    }
    const access = await hydrateAccessProfile(req);
    res.json({
      userId: req.user.id,
      isAdmin: access.isAdmin,
      isModerator: access.isModerator,
      bootstrapAdmin: access.bootstrapAdmin,
      roles: access.roles
    });
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/users', requireModerator, async (req, res, next) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated' } });
    }
    const access = await hydrateAccessProfile(req);
    const canSeeEmail = access.isAdmin;
    const limit = parseLimit(req.query.limit, 50);
    const offset = parseCursorOffset(req.query.cursor);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const admin = getSupabaseAdmin();
    let profilesQuery = admin
      .from('profiles')
      .select('id, username, email, created_at, updated_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (q) {
      // The search text matches literally: no wildcards of its own, nothing that reshapes the filter.
      const literal = orFilterLikeLiteral(q);
      if (literal) profilesQuery = profilesQuery.or(`username.ilike.%${literal}%,email.ilike.%${literal}%`);
    }

    const { data: profiles, error: profilesError } = await profilesQuery;
    if (profilesError) throw profilesError;

    const profileRows = (profiles || []) as Array<Record<string, unknown>>;
    const userIds = profileRows
      .map((row) => (typeof row.id === 'string' ? row.id : ''))
      .filter(Boolean);

    const [
      { data: roles },
      { data: moderation },
      { data: accessRows }
    ] = await Promise.all([
      userIds.length
        ? admin
            .from('user_roles')
            .select('user_id, role, is_active')
            .in('user_id', userIds)
            .eq('is_active', true)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      userIds.length
        ? admin
            .from('user_moderation_status')
            .select('user_id, status, reason, updated_at')
            .in('user_id', userIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      userIds.length
        ? admin
            .from('product_access')
            .select('user_id, product, active')
            .in('user_id', userIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> })
    ]);

    const rolesByUser = new Map<string, AllowedRole[]>();
    for (const row of (roles || []) as Array<Record<string, unknown>>) {
      const userId = typeof row.user_id === 'string' ? row.user_id : '';
      const role = String(row.role || '').toLowerCase();
      if (!userId || (role !== 'admin' && role !== 'moderator')) continue;
      const current = rolesByUser.get(userId) || [];
      if (!current.includes(role as AllowedRole)) {
        current.push(role as AllowedRole);
      }
      rolesByUser.set(userId, current);
    }

    const moderationByUser = new Map<string, { status: 'active' | 'restricted' | 'suspended'; reason?: string }>();
    for (const row of (moderation || []) as Array<Record<string, unknown>>) {
      const userId = typeof row.user_id === 'string' ? row.user_id : '';
      if (!userId) continue;
      const statusRaw = String(row.status || 'active').toLowerCase();
      const status = statusRaw === 'restricted' || statusRaw === 'suspended'
        ? statusRaw
        : 'active';
      moderationByUser.set(userId, {
        status,
        reason: typeof row.reason === 'string' ? row.reason : undefined
      });
    }

    // Per-studio grants (product_access). No rows for a user ⇒ unrestricted default
    // access, which the client renders as an "all" chip.
    const accessByUser = new Map<string, Array<{ product: string; active: boolean }>>();
    for (const row of (accessRows || []) as Array<Record<string, unknown>>) {
      const userId = typeof row.user_id === 'string' ? row.user_id : '';
      const product = typeof row.product === 'string' ? row.product : '';
      if (!userId || !product) continue;
      const current = accessByUser.get(userId) || [];
      current.push({ product, active: row.active === true });
      accessByUser.set(userId, current);
    }

    const items = profileRows.map((row) => {
      const userId = typeof row.id === 'string' ? row.id : '';
      const email = typeof row.email === 'string' ? row.email : undefined;
      const moderationStatus = moderationByUser.get(userId);
      return {
        userId,
        username: typeof row.username === 'string' ? row.username : undefined,
        email: canSeeEmail ? email : undefined,
        maskedEmail: canSeeEmail ? undefined : maskEmail(email),
        roles: rolesByUser.get(userId) || [],
        productAccess: accessByUser.get(userId) || [],
        moderationStatus: moderationStatus?.status || 'active',
        moderationReason: moderationStatus?.reason,
        createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined
      };
    });

    const nextCursor = items.length === limit ? String(offset + limit) : undefined;
    res.json({ items, nextCursor });
  } catch (error) {
    next(error);
  }
});

const handleUserPlanUpdate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({ error: { message: 'User not authenticated' } });
    }
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId) {
      return res.status(400).json({ error: { message: 'userId is required' } });
    }

    const removePlanStatus = req.body?.removePlanStatus === true;
    const rawPlanTier = String(req.body?.planTier || '').trim().toLowerCase();
    if (!removePlanStatus && !assignablePlanTiers.includes(rawPlanTier as BillingPlanTier)) {
      return res.status(400).json({
        error: { message: 'Invalid plan tier. Allowed values: free, creator, studio, custom, admin.' }
      });
    }
    const planTier: BillingPlanTier = removePlanStatus
      ? 'free'
      : rawPlanTier as BillingPlanTier;

    const summary = await setUserPlanTier(targetUserId, planTier, {
      source: 'admin_plan_override',
      actorUserId: actorId,
      removePlanStatus
    });

    const admin = getSupabaseAdmin();
    await admin
      .from('user_plan_subscriptions')
      .upsert({
        user_id: targetUserId,
        plan_tier: planTier,
        status: planTier === 'free' ? 'inactive' : 'active',
        updated_at: nowIso(),
        metadata: {
          source: 'admin_plan_override',
          actorUserId: actorId,
          removePlanStatus
        }
      }, { onConflict: 'user_id' });

    console.info('[ADMIN_ACTION] plan_update', {
      actorId,
      targetUserId,
      planTier,
      removePlanStatus
    });

    res.json({
      success: true,
      targetUserId,
      planTier,
      removedPlanStatus: removePlanStatus,
      summary
    });
  } catch (error) {
    next(error);
  }
};

adminRouter.patch('/users/:userId/plan', requireAdmin, handleUserPlanUpdate);
adminRouter.post('/users/:userId/plan', requireAdmin, handleUserPlanUpdate);

const handleUserRoleUpdate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({ error: { message: 'User not authenticated' } });
    }
    const targetUserId = String(req.params.userId || '').trim();
    const role = String(req.body?.role || '').trim().toLowerCase();
    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!targetUserId || (role !== 'admin' && role !== 'moderator') || (action !== 'grant' && action !== 'revoke')) {
      return res.status(400).json({ error: { message: 'role and action are required. role: admin|moderator, action: grant|revoke' } });
    }

    const admin = getSupabaseAdmin();
    if (role === 'admin' && action === 'revoke') {
      const activeAdminCount = await resolveActiveAdminCount();
      if (activeAdminCount <= 1) {
        return res.status(409).json({
          error: { message: 'Cannot remove the last active admin account.' }
        });
      }
    }

    if (action === 'grant') {
      await admin
        .from('user_roles')
        .upsert({
          user_id: targetUserId,
          role,
          is_active: true,
          granted_by: actorId,
          updated_at: nowIso()
        }, { onConflict: 'user_id,role' });
    } else {
      await admin
        .from('user_roles')
        .update({
          is_active: false,
          updated_at: nowIso()
        })
        .eq('user_id', targetUserId)
        .eq('role', role)
        .eq('is_active', true);
    }

    console.info('[ADMIN_ACTION] role_update', {
      actorId,
      targetUserId,
      role,
      action
    });

    res.json({
      success: true,
      targetUserId,
      role,
      action
    });
  } catch (error) {
    next(error);
  }
};

adminRouter.patch('/users/:userId/role', requireAdmin, handleUserRoleUpdate);
adminRouter.post('/users/:userId/role', requireAdmin, handleUserRoleUpdate);

adminRouter.post('/projects/:projectId/force-private', requireModerator, async (req, res, next) => {
  try {
    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({ error: { message: 'User not authenticated' } });
    }
    const projectId = String(req.params.projectId || '').trim();
    const reason = String(req.body?.reason || '').trim();
    if (!projectId || !reason) {
      return res.status(400).json({ error: { message: 'projectId and reason are required.' } });
    }

    const admin = getSupabaseAdmin();
    const { data: project, error: projectError } = await admin
      .from('projects')
      .select('id, user_id, name, is_public')
      .eq('id', projectId)
      .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
      return res.status(404).json({ error: { message: 'Project not found.' } });
    }

    const { error: holdError } = await againAfterDeadlock(() => admin
      .from('projects')
      .update({
        is_public: false,
        is_forced_private: true,
        forced_private_reason: reason,
        forced_private_by: actorId,
        forced_private_at: nowIso(),
        republish_request_status: 'none',
        republish_review_reason: null
      })
      .eq('id', projectId));
    // Not held is never reported as held: the moderator hears it and tries again.
    if (holdError) throw holdError;

    await admin
      .from('project_moderation_actions')
      .insert({
        project_id: projectId,
        owner_user_id: project.user_id,
        action: 'force_private',
        reason,
        acted_by: actorId,
        metadata: {
          source: 'admin_route'
        }
      });

    await notifyModerationEvent({
      userId: String(project.user_id),
      actorId,
      entityId: projectId,
      title: 'Comic made private by moderation',
      message: `A moderator made your comic private. Reason: ${reason}`,
      metadata: {
        reason,
        action: 'force_private'
      }
    });

    console.info('[ADMIN_ACTION] force_private', {
      actorId,
      projectId,
      ownerUserId: project.user_id
    });

    res.json({
      success: true,
      projectId,
      ownerUserId: project.user_id,
      reason
    });
  } catch (error) {
    next(error);
  }
});

// ── Telemetry & feedback analytics (admin-only) ──────────────────────────────
// Read access over everything the capture pipeline collects: failures, the AI
// flow, and dislikes. Admin-gated because it exposes all users' activity.
adminRouter.get('/analytics/overview', requireAdmin, async (req, res, next) => {
  try {
    res.json(await getAnalyticsOverview(req.query.days));
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/analytics/events', requireAdmin, async (req, res, next) => {
  try {
    res.json(await listTelemetryEvents({
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      source: typeof req.query.source === 'string' ? req.query.source : undefined,
      type: typeof req.query.type === 'string' ? req.query.type : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: req.query.limit,
      cursor: req.query.cursor,
      days: req.query.days
    }));
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/analytics/feedback/:id/screenshots/:position', requireAdmin, async (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const image = await readFeedbackScreenshot(String(req.params.id), Number(req.params.position));
    return res.type('image/webp').send(image);
  } catch (error) {
    if (error instanceof ReportError) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
});

adminRouter.get('/analytics/feedback', requireAdmin, async (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    res.json(await listFeedback({
      vote: typeof req.query.vote === 'string' ? req.query.vote : undefined,
      targetType: typeof req.query.targetType === 'string' ? req.query.targetType : undefined,
      sentiment: typeof req.query.sentiment === 'string' ? req.query.sentiment : undefined,
      limit: req.query.limit,
      cursor: req.query.cursor,
      days: req.query.days
    }));
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/analytics/sessions/:sessionId', requireAdmin, async (req, res, next) => {
  try {
    res.json(await getSessionTimeline(String(req.params.sessionId || '').trim()));
  } catch (error) {
    next(error);
  }
});

// ── Settings › Contact messages (CONTACT-1, admin-only) ────────────────────────
// Every user's messages and reply-to addresses, so admin-only (requireAdmin: roles and the bootstrap
// list, never a literal address) and never cached. Newest first, 50 a page; `?cursor=` is the offset
// the previous page returned as nextCursor. Before server/sql/contact_messages.sql is applied (or with
// no service role) the list is empty with storageEnabled: false.
const CONTACT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTACT_READ_FAILED = 'Contact messages could not be read right now. If server/sql/contact_messages.sql has not been applied yet, apply it first.';

adminRouter.get('/contact-messages', requireAdmin, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const result = await listContactMessages({ limit: req.query.limit, cursor: req.query.cursor });
    if (result.ok === false) {
      if (result.reason === 'unavailable') return res.json({ items: [], storageEnabled: false });
      return res.status(503).json({ error: { message: CONTACT_READ_FAILED, code: 'CONTACT_UNAVAILABLE' } });
    }
    res.json({ items: result.items, ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}), storageEnabled: true });
  } catch (error) {
    next(error);
  }
});

// Marks one message handled (idempotent: the first handled time is kept). Audited.
adminRouter.post('/contact-messages/:id/handled', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!CONTACT_ID_RE.test(id)) return res.status(400).json({ error: { message: 'That is not a contact message id.', code: 'INVALID_ID' } });
    const result = await markContactMessageHandled(id);
    if (result.ok === false) {
      if (result.reason === 'not_found') return res.status(404).json({ error: { message: 'No contact message with that id.', code: 'NOT_FOUND' } });
      return res.status(503).json({ error: { message: CONTACT_READ_FAILED, code: 'CONTACT_UNAVAILABLE' } });
    }
    await recordAudit({ actorId: req.user?.id ?? null, action: 'contact_message.handled', targetType: 'contact_message', targetId: id });
    res.json({ ok: true, id, handledAt: result.handledAt });
  } catch (error) {
    next(error);
  }
});

// ── Per-user model spend (admin-only) ─────────────────────────────────────────
// Current-month platform spend + request mix per user, heaviest spenders first.
// This is the ONE place allowance dollars are exposed; users only ever see percent.
adminRouter.get('/provider-balances', requireAdmin, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await platformBalanceHistory());
  } catch (error) { next(error); }
});

adminRouter.post('/provider-balances/:provider', requireAdmin, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const provider = canonicalAccountProvider(String(req.params.provider));
    if (!provider) return res.status(400).json({ error: { message: 'Choose a supported provider.' } });
    const result = await refreshProviderBalance({ ownerId: null, provider, key: platformBalanceKey(provider) });
    return res.json(result);
  } catch (error) { next(error); }
});

adminRouter.get('/usage/users', requireAdmin, async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 50);
    res.json({ month: startOfCurrentUtcMonthIso(), users: await getAdminUserUsage(limit) });
  } catch (error) {
    next(error);
  }
});

// ── Usage budgets (P1-LIMITS, admin-only) ─────────────────────────────────────
// Per-user platform usage budgets: % used AND dollars (admins see dollars; users never do).
// Admins are exempt in code and listed with `admin: true`. Every change is audited.
adminRouter.get('/usage/budgets', requireAdmin, async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 200);
    const rows = await listUsageBudgets(limit);
    const roleAdmins = new Set<string>();
    try {
      const { data } = await getSupabaseAdmin().from('user_roles').select('user_id').eq('role', 'admin').eq('is_active', true);
      for (const row of (data || []) as Array<Record<string, unknown>>) {
        if (typeof row.user_id === 'string') roleAdmins.add(row.user_id);
      }
    } catch {
      /* role hint only */
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      defaultBudgetUsd: defaultBudgetUsd(),
      defaultPeriod: 'lifetime',
      maxBudgetUsd: MAX_BUDGET_USD,
      users: rows.map((row) => ({ ...row, admin: roleAdmins.has(row.userId) || isBootstrapAdminEmail(row.email) }))
    });
  } catch (error) {
    next(error);
  }
});

/**
 * The answer when an email names no account. An address holding `*` gets it without a lookup
 * (exactLikeLiteral): PostgREST cannot match `*` literally, and a lookup by email is exact.
 */
const NO_ACCOUNT_FOR_EMAIL = { error: { message: 'No account with this email yet — they need to sign up first.' } } as const;

const BUDGET_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// :userId is a user id, or an email (resolved through profiles) so an admin can add a tester
// before they have spent anything. Body: { budgetUsd?, exempt?, allowPro?, period?, resetPeriod?, note? }
adminRouter.put('/usage/budgets/:userId', requireAdmin, async (req, res, next) => {
  try {
    const actorId = req.user!.id;
    const target = String(req.params.userId || '').trim();
    let userId = target;
    if (!BUDGET_UUID_RE.test(target)) {
      if (!target.includes('@')) return res.status(400).json({ error: { message: 'Give a user id or an email address.' } });
      const emailMatch = exactLikeLiteral(target.toLowerCase());
      if (emailMatch === null) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
      const { data: profile, error: profileError } = await getSupabaseAdmin()
        .from('profiles')
        .select('id')
        .ilike('email', emailMatch)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.id) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
      userId = String(profile.id);
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: UsageBudgetPatch = {
      ...(body.budgetUsd !== undefined ? { budgetUsd: body.budgetUsd as number } : {}),
      ...(body.exempt !== undefined ? { exempt: body.exempt as boolean } : {}),
      ...(body.allowPro !== undefined ? { allowPro: body.allowPro as boolean } : {}),
      ...(body.period !== undefined ? { period: body.period as UsageBudgetPatch['period'] } : {}),
      ...(body.resetPeriod !== undefined ? { resetPeriod: body.resetPeriod as boolean } : {}),
      ...(body.note !== undefined ? { note: body.note as string | null } : {})
    };
    const invalid = validateUsageBudgetPatch(patch);
    if (invalid) return res.status(400).json({ error: { message: invalid } });
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: { message: 'Nothing to change.' } });

    const { before, after } = await upsertUsageBudget({ userId, actorId, patch });
    await recordAudit({
      actorId,
      action: 'usage_budget.update',
      targetType: 'user',
      targetId: userId,
      detail: { patch, before, after }
    });
    console.info('[ADMIN_ACTION] usage_budget_update', { actorId, userId, fields: Object.keys(patch) });
    res.json({ success: true, userId, budget: after });
  } catch (error) {
    next(error);
  }
});

// ── Tester invites (admin-only generation/management) ────────────────────────
adminRouter.post('/invites', requireAdmin, async (req, res, next) => {
  try {
    const actorId = req.user?.id;
    if (!actorId) return res.status(401).json({ error: { message: 'User not authenticated' } });
    const created = await generateInvites({
      count: req.body?.count,
      label: req.body?.label,
      note: req.body?.note,
      maxUses: req.body?.maxUses,
      expiresInDays: req.body?.expiresInDays,
      createdBy: actorId
    });
    console.info('[ADMIN_ACTION] invites_generated', { actorId, count: created.length });
    res.json({ items: created });
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/invites', requireAdmin, async (req, res, next) => {
  try {
    const items = await listInvites({
      limit: Number(req.query.limit) || undefined,
      offset: Number(req.query.cursor) || undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined
    });
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

adminRouter.post('/invites/:id/revoke', requireAdmin, async (req, res, next) => {
  try {
    const actorId = req.user?.id;
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: { message: 'invite id is required' } });
    await revokeInvite(id);
    console.info('[ADMIN_ACTION] invite_revoked', { actorId, id });
    res.json({ success: true, id });
  } catch (error) {
    next(error);
  }
});

// ── Per-product access (standalone studio onboarding) ─────────────────────────
// Grant or revoke access to a single studio (stream_studio | comic_studio |
// chat_studio). Optionally sends the branded studio-invite email. Semantics of
// product_access: no rows = default access; rows = the user's allowed set.
const PRODUCTS = ['stream_studio', 'comic_studio', 'chat_studio'] as const;
const PRODUCT_INVITE: Record<(typeof PRODUCTS)[number], { name: string; path: string }> = {
  stream_studio: { name: 'Stream Studio', path: '/live.html' },
  comic_studio: { name: 'Comic Studio', path: '/' },
  chat_studio: { name: 'Chat Studio', path: '/' }
};

adminRouter.post('/product-access', requireAdmin, async (req, res, next) => {
  try {
    const actorId = req.user?.id;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const product = String(req.body?.product || '') as (typeof PRODUCTS)[number];
    const active = req.body?.active !== false;
    const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 300) : null;
    const sendInvite = req.body?.sendInvite === true;
    const inviterName = typeof req.body?.inviterName === 'string' ? req.body.inviterName.slice(0, 80) : undefined;
    const personalNote = typeof req.body?.personalNote === 'string' ? req.body.personalNote.slice(0, 500) : undefined;

    if (!email) return res.status(400).json({ error: { message: 'email is required' } });
    if (!PRODUCTS.includes(product)) {
      return res.status(400).json({ error: { message: `product must be one of: ${PRODUCTS.join(', ')}` } });
    }

    const emailMatch = exactLikeLiteral(email);
    if (emailMatch === null) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, email, username')
      .ilike('email', emailMatch)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.id) {
      return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    }

    // Dedupe: granting a studio the user already actively has is a no-op — report it
    // honestly (alreadyGranted) instead of silently re-upserting / re-emailing.
    if (active) {
      const { data: existingGrant, error: existingError } = await admin
        .from('product_access')
        .select('active')
        .eq('user_id', profile.id)
        .eq('product', product)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existingGrant?.active === true) {
        console.info('[ADMIN_ACTION] product_access_noop_already_granted', { actorId, userId: profile.id, product });
        return res.json({ success: true, alreadyGranted: true, userId: profile.id, product, active: true, emailed: false });
      }
    }

    const { error: upsertError } = await admin.from('product_access').upsert(
      {
        user_id: profile.id,
        product,
        active,
        note,
        granted_by: actorId ?? null,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'user_id,product' }
    );
    if (upsertError) throw upsertError;

    let emailed = false;
    if (sendInvite && active) {
      const target = PRODUCT_INVITE[product];
      const r = await sendStudioInvite(
        email,
        {
          // Stream Studio's address follows shared/streamHost.ts (its own host once switched on).
          inviteUrl: product === 'stream_studio' ? streamAppHref(`${APP_PUBLIC_URL}${target.path}`) : `${APP_PUBLIC_URL}${target.path}`,
          // The studio id selects the per-studio feature cards + deep link in the
          // shared template (stream → Stream Studio, comic/chat → the suite root).
          studio: product,
          studioName: target.name,
          inviterName,
          personalNote,
          firstName: typeof profile.username === 'string' ? profile.username : undefined
        },
        req
      );
      emailed = !!r.ok;
    }

    console.info('[ADMIN_ACTION] product_access_set', { actorId, userId: profile.id, product, active, emailed });
    res.json({ success: true, alreadyGranted: false, userId: profile.id, product, active, emailed });
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/product-access', requireAdmin, async (req, res, next) => {
  try {
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: { message: 'email query param is required' } });
    const emailMatch = exactLikeLiteral(email);
    if (emailMatch === null) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, email')
      .ilike('email', emailMatch)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.id) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    const { data, error } = await admin
      .from('product_access')
      .select('product, active, note, created_at, updated_at')
      .eq('user_id', profile.id);
    if (error) throw error;
    res.json({ userId: profile.id, email: profile.email, grants: data ?? [] });
  } catch (error) {
    next(error);
  }
});

// Reset an account to default full access by deleting every product_access row —
// the inverse of confinement ("all studios" in the console). Per-studio revoke
// stays POST { active: false }; this clears the confinement entirely.
adminRouter.delete('/product-access', requireAdmin, async (req, res, next) => {
  try {
    const actorId = req.user?.id;
    const email = String(req.query.email || req.body?.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: { message: 'email is required' } });
    const emailMatch = exactLikeLiteral(email);
    if (emailMatch === null) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    const admin = getSupabaseAdmin();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, email')
      .ilike('email', emailMatch)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.id) return res.status(404).json(NO_ACCOUNT_FOR_EMAIL);
    const { data: removed, error: deleteError } = await admin
      .from('product_access')
      .delete()
      .eq('user_id', profile.id)
      .select('product');
    if (deleteError) throw deleteError;
    console.info('[ADMIN_ACTION] product_access_reset', { actorId, userId: profile.id, cleared: removed?.length ?? 0 });
    res.json({ success: true, userId: profile.id, cleared: removed?.length ?? 0 });
  } catch (error) {
    next(error);
  }
});

export { adminRouter };
