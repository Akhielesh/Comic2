import { Router, type Request } from 'express';
import type { AssistantAccountSummary, UniversalAssistantResponse } from '../../../apiTypes.js';
import { queryUniversalAssistant } from '../ai/assistant.js';
import { NoFreeModelAvailableError, pickTextModel } from '../ai/autoRouter.js';
import {
  ASSISTANT_POLICY_SCOPE,
  sanitizeAssistantContext,
  sanitizeAssistantHistory
} from '../ai/assistantPolicy.js';
import { supabase } from '../services/supabase.js';
import { getBillingSummary } from '../services/billingLedger.js';
import {
  attachBillingToPayload,
  formatLimitErrorResponse,
  hasByokForProvider,
  releaseReservedOperation,
  reserveForOperation,
  settleReservedOperation
} from '../services/usageEnforcer.js';
import { assertModelAllowedForTier } from '../services/modelAccessPolicy.js';
import { getAllowanceStatus, isUsageExemptAdmin, type AllowanceStatus } from '../services/platformAllowance.js';
import { publicLimitInfo } from '../middleware/assistantLimits.js';

export const assistantRouter = Router();

/** The calm answer when no free model can take the call right now (nothing was spent). */
const ASSISTANT_BUSY_BODY = {
  error: {
    code: 'ASSISTANT_BUSY',
    message: "The assistant's free model is busy right now. Nothing was spent — try again in a minute."
  }
};

/** A free model that couldn't take the call: none free in the catalog, retired (404), rate-limited (429). */
const isFreeModelMiss = (err: unknown): boolean => {
  const e = err as { status?: number; message?: string; code?: string } | null | undefined;
  if (err instanceof NoFreeModelAvailableError || e?.code === 'NO_FREE_MODEL_AVAILABLE') return true;
  if (e?.status === 404 || e?.status === 429) return true;
  return /no endpoints|rate.?limit|too many requests|\b404\b|\b429\b/i.test(String(e?.message || ''));
};

const maskEmail = (email?: string) => {
  if (!email || !email.includes('@')) return undefined;
  const [name, domain] = email.split('@');
  if (!name || !domain) return undefined;
  const visible = name.length <= 2 ? name[0] : name.slice(0, 2);
  return `${visible}***@${domain}`;
};

/**
 * The allowance as the usage meter shows it, percent only, never money: the meter floors the percent, shows "<1%" for
 * a sliver and "0%" once used up (services/usageAllowance.ts formatPctLeft and normalizeAllowanceStatus, read from
 * routes/usage.ts toAllowanceResponse). The raw status keeps a decimal (55.5) and can be used up with a sliver left
 * (99.6% used and exhausted), so the model would otherwise say "55.5%" or "0.4% left" beside a meter that says 55% or
 * used up.
 */
const allowanceForAssistant = (status: AllowanceStatus): NonNullable<AssistantAccountSummary['allowance']> => {
  const left = status.exhausted || !(status.pctLeft > 0) ? 0 : Math.min(100, status.pctLeft);
  return {
    pctLeft: Math.floor(left),
    left: left <= 0 ? '0%' : left < 1 ? '<1%' : `${Math.floor(left)}%`,
    exhausted: status.exhausted,
    resetsAt: status.period === 'monthly' ? status.resetsAt : null
  };
};

/**
 * The account summary the assistant sees, built server-side. Admin comes only from the billing
 * plan the server holds (tier 'admin'), never from an email address: anyone can sign up with
 * the old hard-coded test address. Exported for tests.
 *
 * Money (P1-LIMITS): the CT wallet figures (dollars at a fixed rate) go in only when the usage
 * allowance positively does not govern this account (a usage-exempt admin, an exempt budget row,
 * metering off), the rule /api/usage/allowance and the legacy reports use. Everyone else is
 * governed, an unreadable status included, and the assistant hears only the percent left. An
 * account with its own keys stays governed: its platform-funded calls still use the allowance.
 */
export const resolveSafeAccountSummary = async (
  user: { id: string; email?: string },
  req?: Request
): Promise<AssistantAccountSummary> => {
  const account: AssistantAccountSummary = {
    isAuthenticated: true,
    maskedEmail: maskEmail(user.email)
  };

  // Never throws: a failed lookup reads as governed with no percent (getAllowanceStatus fails soft).
  const allowanceP: Promise<AllowanceStatus | null> = isUsageExemptAdmin(req ?? { user })
    .then((isAdmin) => getAllowanceStatus(user.id, { isAdmin }))
    .catch(() => null);

  let usageResult: Awaited<ReturnType<typeof getBillingSummary>> | null = null;
  let allowance: AllowanceStatus | null;
  try {
    const [profileResult, billing, status] = await Promise.all([
      supabase
        .from('profiles')
        .select('username')
        .eq('id', user.id)
        .maybeSingle(),
      getBillingSummary(user.id),
      allowanceP
    ]);
    allowance = status;
    usageResult = billing ?? null;

    const username = profileResult.data?.username;
    if (typeof username === 'string' && username.trim()) {
      account.username = username.trim();
    }
  } catch {
    // No billing answer: the safe default below (free, not admin), never a guess from the email.
    allowance = await allowanceP;
  }

  // One money rule for both paths: CT figures only on a positive "no limit applies".
  const governed = allowance?.governed !== false;
  account.governed = governed;
  if (governed && allowance?.enabled) account.allowance = allowanceForAssistant(allowance);

  const tier = usageResult?.plan?.id;
  if (usageResult && tier) {
    account.planTier = tier;
    account.isAdmin = tier === 'admin';
    const isPremium = tier === 'pro' || tier === 'studio' || tier === 'admin';
    account.usage = governed
      ? { isPremium }
      : {
          dailyRemainingCt: usageResult.usage?.dailyRemainingCt,
          availableCt: usageResult.wallet?.availableCt,
          isPremium
        };
    // The provider only receives the allowlisted usage and tier above. The billing
    // summary also contains payment preferences and external subscription identifiers.
  } else {
    account.planTier = 'free';
    account.isAdmin = false;
  }

  return account;
};

assistantRouter.post('/chat', async (req, res, next) => {
  try {
    // The assistant runs on a free OpenRouter model. Use the user's BYOK key or the
    // platform OPENROUTER_API_KEY (both are free against a :free model).
    const apiKey = (req.apiKeys?.openRouterKey || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        error: {
          message: 'Assistant needs an OpenRouter key. Add one in Settings → API Configuration, or set OPENROUTER_API_KEY on the server.',
          code: 'MISSING_ASSISTANT_API_KEY'
        }
      });
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    if (!message) {
      return res.status(400).json({ error: { message: 'message is required' } });
    }

    const isAuthenticated = !!req.user;
    const history = sanitizeAssistantHistory(req.body?.history);
    // The account first: browser context keeps a money field only for an account no usage limit applies to.
    const account: AssistantAccountSummary = isAuthenticated
      ? await resolveSafeAccountSummary({ id: req.user!.id, email: req.user!.email }, req)
      : { isAuthenticated: false };
    const context = sanitizeAssistantContext(req.body?.context, { isAuthenticated, showMoney: account.governed === false });
    context.account = account;

    // S10: on the PLATFORM key the assistant only ever runs free models — a free-only pick (never
    // the cheapest paid model or the catalog-down TEXT_FALLBACK) and no paid retry — so the
    // platform never pays for it and its $0 hold and $0 settle are true for guests, governed users
    // and admins alike. The user's own key (BYOK) keeps the paid safety net, unless they turned
    // Free-only on.
    const freeOnly = !hasByokForProvider(req, 'openrouter') || req.freeOnly === true;
    let effectiveModel: string;
    try {
      // Auto-routed free model from the live catalog (no hardcoded/retired model id).
      effectiveModel = await pickTextModel(freeOnly ? { costPref: 'free-only', stageHint: 'assistant' } : { preferFree: true });
    } catch (err) {
      if (freeOnly && isFreeModelMiss(err)) return res.status(503).json(ASSISTANT_BUSY_BODY);
      throw err;
    }
    const reserve = req.user?.id
      ? await reserveForOperation({
          req,
          operation: 'assistant.chat',
          fallbackModel: effectiveModel,
          provider: 'openrouter',
          stage: 'assistant',
          metadata: {
            route: req.path,
            historyLength: history.length
          }
        })
      : null;

    if (reserve && 'details' in reserve) {
      return res.status(402).json({ error: formatLimitErrorResponse(reserve.details) });
    }

    try {
      const result = await queryUniversalAssistant(apiKey, message, history, context, effectiveModel, { freeOnly });
      const settled = reserve && reserve.allowed
        ? await settleReservedOperation({
            req,
            operation: 'assistant.chat',
            provider: 'openrouter',
            model: result.model,
            seed: {
              provider: 'openrouter',
              model: result.model,
              operation: 'assistant.chat',
              stage: 'assistant',
              byok: reserve.reservation.byokBypass
            },
            usage: result.usage,
            metadata: {
              route: req.path,
              historyLength: history.length
            }
          })
        : null;

      // The account report uses the settled provider cost. The public assistant response
      // contains token usage only, including on its unauthenticated route.
      const { providerCostUsd: _cost, partialProviderCostUsd: _partial, ...publicUsage } = result.usage;
      const payload: UniversalAssistantResponse = {
        text: result.text,
        usage: publicUsage,
        model: result.model,
        // A guest's request count, or an ungoverned account's figures; a governed account's CT wallet never.
        limitInfo: req.assistantLimitInfo && account.governed !== false ? publicLimitInfo(req.assistantLimitInfo) : req.assistantLimitInfo,
        policy: {
          scope: ASSISTANT_POLICY_SCOPE,
          offTopicBlocked: false
        }
      };

      res.json(reserve && reserve.allowed ? attachBillingToPayload(payload as unknown as Record<string, unknown>, reserve.reservation, settled) : payload);
    } catch (error) {
      if (reserve && reserve.allowed) {
        await releaseReservedOperation({
          req,
          operation: 'assistant.chat',
          provider: 'openrouter',
          model: effectiveModel,
          reason: (error as Error)?.message || 'assistant_request_failed',
          metadata: {
            route: req.path,
            historyLength: history.length
          }
        });
      }
      // A busy/retired free model: a calm answer (never the raw provider error), nothing spent.
      if (freeOnly && isFreeModelMiss(error)) return res.status(503).json(ASSISTANT_BUSY_BODY);
      throw error;
    }
  } catch (err) {
    next(err);
  }
});

assistantRouter.all('/story*', (_req, res) => {
  res.status(410).json({ error: { message: 'Story Assistant has been removed.' } });
});

assistantRouter.all('*', (_req, res) => {
  res.status(410).json({ error: { message: 'Story Assistant has been removed. Use /api/assistant/chat for Universal Assistant.' } });
});
