// Reactive circuit breaker for the SHARED platform OpenRouter key.
//
// WHY: production telemetry showed the shared key hitting its spend cap ("403 Key limit
// exceeded (total limit)"). The default chat chains are all PAID models that draw that
// key, so once it's capped EVERY turn failed — a total outage surfaced as raw errors.
//
// This learns from the first cap: when a shared-key call returns a capacity error
// (403 spend-cap / 402 credits), we open the breaker for a cooldown. While it's open the
// chat router biases to FREE models (which cost $0 and keep working even when the key's
// paid budget is exhausted) instead of hammering the capped key. It self-heals when the
// cooldown expires (and re-trips immediately if the cap is still in force).
//
// CRITICAL: this is scoped to the PLATFORM key only. BYOK requests use the user's own key
// (which has its own, independent limits) and must NEVER be downgraded by a platform-key
// cap — callers gate on `ctx.byok === false` before tripping, and on the same condition
// before consulting the breaker.

import { logger } from '../lib/logger.js';

const DEFAULT_COOLDOWN_MS = 30 * 60_000; // 30 min: long enough to stop hammering, short enough to recover

const cooldownMs = (): number => {
  const raw = Number(process.env.SHARED_KEY_COOLDOWN_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_COOLDOWN_MS;
};

let sharedKeyCappedUntil = 0;

/** Open the breaker for the platform key after a capacity error (spend-cap / out-of-credits). */
export const markSharedKeyCapped = (ttlMs = cooldownMs()): void => {
  sharedKeyCappedUntil = Date.now() + ttlMs;
};

/** True while the platform key is in its post-cap cooldown — route platform chat to free models. */
export const isSharedKeyCapped = (): boolean => Date.now() < sharedKeyCappedUntil;

/** Seconds remaining in the cooldown (0 when closed) — for ops/telemetry. */
export const sharedKeyCappedForMs = (): number => Math.max(0, sharedKeyCappedUntil - Date.now());

// ── A provider that turned DreamStream's own key down ───────────────────────────────────────────
// A refused key does not heal by itself and nobody but the operator can fix it. For a while no turn starts there when
// another source works (ai/turnSource.ts), and the log says it loudly, once per opening. Platform keys only: a
// person's own refused key is theirs to see and to fix.

const REFUSED_COOLDOWN_MS = 10 * 60_000;

const refusedUntil = new Map<string, number>();

export const markProviderRefused = (provider: string, ttlMs = REFUSED_COOLDOWN_MS): void => {
  if (!isProviderRefused(provider)) logger.error('platform_provider_key_refused', { provider, cooldownMs: ttlMs });
  refusedUntil.set(provider, Date.now() + ttlMs);
};

/** True for a while after this provider refused the platform key. */
export const isProviderRefused = (provider: string): boolean => (refusedUntil.get(provider) ?? 0) > Date.now();

/** It answered: the key works again. */
export const clearProviderRefused = (provider: string): void => {
  refusedUntil.delete(provider);
};

/** Test hook. */
export const __resetSharedKeyCircuit = (): void => {
  sharedKeyCappedUntil = 0;
  refusedUntil.clear();
};
