import { createHash } from 'node:crypto';
import { IMAGE_MODELS } from '../../../shared/comic/models.js';
import { standaloneSpec } from '../../../shared/standaloneImage.js';
import { routeState } from '../comic/models/health.js';
import type { StudioKeys, ResolvedKey } from '../comic/types.js';
import { TtlCache } from '../lib/cache.js';
import { recentOpenRouterCreditExhaustion } from './providerBalances.js';

type Provider = 'gemini' | 'openrouter';
type Availability = 'ready' | 'unavailable' | 'invalid' | 'exhausted' | 'model_denied';
export interface WorkspaceImageRoute { provider: Provider; payer: 'personal' | 'platform'; model: string }

const credentialId = (owner: string, provider: Provider, key: string) =>
  createHash('sha256').update(JSON.stringify([owner, provider, key])).digest('hex');
const validated = new TtlCache<Availability>(60_000, 1000);
const probes = new TtlCache<Availability>(30_000, 1000);
type DefiniteRefusal = 'invalid' | 'exhausted' | 'model_denied';
// Metadata can succeed while the image endpoint refuses this exact model. Keep that result
// separate from read-only probes and from other members who use the same platform credential.
const refused = new TtlCache<DefiniteRefusal>(60_000, 1000);
const refusalId = (owner: string, route: WorkspaceImageRoute, key: string) =>
  credentialId(owner, route.provider, key) + ':' + route.payer + ':' + route.model;

export function reportImageRouteRefusal(owner: string, route: WorkspaceImageRoute, actualKey: string, reason: DefiniteRefusal) {
  refused.set(refusalId(owner, route, actualKey), reason);
}

// A Settings validation belongs only to this exact account and credential. Unknown
// responses don't erase a concrete rejection. A replacement key has a new identity.
export function rememberImageKeyValidation(owner: string, provider: string, key: string, status: string) {
  if ((provider === 'gemini' || provider === 'openrouter') && (status === 'invalid' || status === 'valid')) {
    const id = credentialId(owner, provider, key);
    validated.set(id, status === 'valid' ? 'ready' : 'invalid');
    for (const spec of IMAGE_MODELS) if (spec.routes[provider]) probes.delete(id + ':' + spec.routes[provider]);
  }
}

async function credentialReadiness(owner: string, provider: Provider, key: string, model: string): Promise<Availability> {
  const id = credentialId(owner, provider, key);
  const verified = validated.get(id);
  if (verified === 'invalid') return 'invalid';
  if (provider === 'openrouter' && recentOpenRouterCreditExhaustion(owner, key)) return 'exhausted';
  // A model-list validation proves the secret, not which Gemini image model it can access.
  // This short metadata probe checks the exact direct model or the router key's own limit.
  const cacheKey = id + ':' + model;
  return probes.getOrSet(cacheKey, async () => {
    try {
      const google = provider === 'gemini';
      const url = google
        ? 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model)
        : 'https://openrouter.ai/api/v1/key';
      const headers: Record<string, string> = google ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key };
      const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(1800) });
      if (!response.ok) {
        // A Google model lookup can deny the model even when the credential itself is valid.
        if (google && response.status === 400) {
          const body = await response.json().catch(() => null) as { error?: { details?: { reason?: string }[] } } | null;
          return body?.error?.details?.some(detail => detail.reason === 'API_KEY_INVALID') ? 'invalid' : 'unavailable';
        }
        await response.body?.cancel();
        if (!google && response.status === 402) return 'exhausted';
        if (response.status === 401 || (!google && response.status === 403)) return 'invalid';
        if (google && (response.status === 403 || response.status === 404)) return 'model_denied';
        return 'unavailable';
      }
      if (google) {
        await response.body?.cancel();
        return 'ready';
      }
      const { data } = await response.json() as { data?: { limit_remaining?: number | null } };
      if (!data || typeof data !== 'object') return 'unavailable';
      return typeof data.limit_remaining === 'number' && data.limit_remaining <= 0 ? 'exhausted' : 'ready';
    } catch { return 'unavailable'; }
  });
}

const unavailable = (status: number, publicCode: string, message: string) =>
  Object.assign(new Error(message), { status, publicCode, publicMessage: message });

/** Every alternative has to serve the same named model and use the same funding preference. */
export async function selectStandaloneRoute(owner: string, keys: StudioKeys, model: string, freeOnly: boolean, deps = {
  readiness: credentialReadiness, circuit: routeState
}): Promise<WorkspaceImageRoute> {
  const spec = standaloneSpec(model);
  if (!spec) throw unavailable(400, 'BAD_REQUEST', 'Choose a supported image model.');
  const candidates: { provider: Provider; credential: ResolvedKey; model: string }[] = [];
  for (const provider of ['gemini', 'openrouter'] as const) {
    const credential = keys[provider];
    const routeModel = spec.routes[provider];
    if (credential && routeModel) candidates.push({ provider, credential, model: routeModel });
  }
  const personal = candidates.some(x => x.credential.byok);
  const eligible = candidates.filter(x => x.credential.byok === personal);
  if (!eligible.length) throw unavailable(422, 'IMAGE_KEY_MISSING', spec.routes.gemini
    ? 'No enabled Gemini or OpenRouter key is available for this model.'
    : `${spec.nickname} runs through OpenRouter. Add an OpenRouter key in Settings, or choose another image model.`);
  const statuses = await Promise.all(eligible.map(async candidate => {
    const id = refusalId(owner, {provider:candidate.provider, model:candidate.model, payer:personal ? 'personal' : 'platform'}, candidate.credential.key);
    const rejection = refused.get(id);
    if (rejection) return rejection;
    if (deps.circuit(candidate.provider, candidate.model).state === 'down') return 'unavailable';
    if (!personal) return 'ready'; // platform credentials never enter a member-key probe
    const status = await deps.readiness(owner, candidate.provider, candidate.credential.key, candidate.model);
    return refused.get(id) || status;
  }));
  const chosen = eligible.find((option, index) => statuses[index] === 'ready' && !(freeOnly && option.provider === 'openrouter'));
  if (!chosen && eligible.some((option, index) => option.provider === 'openrouter' && statuses[index] === 'ready' && freeOnly)) {
    throw Object.assign(unavailable(402, 'NO_FREE_MODEL_AVAILABLE', 'This OpenRouter image requires approval for a paid request.'), {
      code: 'NO_FREE_MODEL_AVAILABLE', details: { provider: 'openrouter', payer: personal ? 'personal' : 'platform', model: spec.routes.openrouter }
    });
  }
  if (!chosen) {
    const waiting = statuses.includes('unavailable');
    const retryNote = waiting ? ' Another provider is temporarily unavailable.' : '';
    // Every route that could draw it refused this exact model: the caller may offer the everyday model before it.
    const denied = `${spec.nickname} isn't available with this key yet. Check the key's model access in Settings, or choose another image model.`;
    if (!personal && statuses.every(status => status === 'model_denied')) throw unavailable(422, 'IMAGE_MODEL_ACCESS_DENIED', `${spec.nickname} isn't available right now. Choose another image model.`);
    if (!personal) throw unavailable(503, 'IMAGE_ROUTE_UNAVAILABLE', 'The account-funded image provider is temporarily unavailable. Check again in a moment.');
    if (statuses.includes('exhausted')) {
      const providers = eligible.filter((_, index) => statuses[index] === 'exhausted').map(c => c.provider === 'gemini' ? 'Gemini' : 'OpenRouter').join(' and ');
      const message = providers === 'OpenRouter'
        ? 'Your OpenRouter key has no spending capacity available. Review its spending limit and available credits in Settings.'
        : `${providers} reported an exhausted quota or credit limit. Check your provider quota, reset time and billing status in Settings.`;
      throw unavailable(402, 'IMAGE_KEY_EXHAUSTED', message + retryNote);
    }
    if (statuses.includes('invalid')) {
      const rejected = eligible.filter((_, index) => statuses[index] === 'invalid')
        .map(candidate => candidate.provider === 'gemini' ? 'Gemini' : 'OpenRouter').join(' and ');
      throw unavailable(422, 'IMAGE_KEY_INVALID', `${rejected} rejected the configured credential. Validate or replace the key in Settings.` + retryNote);
    }
    if (statuses.includes('model_denied')) {
      throw unavailable(422, 'IMAGE_MODEL_ACCESS_DENIED', denied + retryNote);
    }
    throw unavailable(503, 'IMAGE_ROUTE_UNAVAILABLE', 'The image provider could not be reached or is temporarily unavailable. Check again in a moment.');
  }
  return { provider: chosen.provider, payer: personal ? 'personal' : 'platform', model: chosen.model };
}
