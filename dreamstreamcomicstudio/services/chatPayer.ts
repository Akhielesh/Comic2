// Who answers and who pays for the next message of a chat (docs/features/credit-safety.md § 5).
//
// The rule is the server's own (server/src/middleware/keys.ts and accountKeys.ts), said here so the page can name the
// source before anything is spent: a key on this device goes out with the request; otherwise DreamStream usage pays for
// the providers it serves while the person has it switched on; otherwise the key saved to the account.

import { getProviderDef, isTextProvider, PROVIDERS_ORDERED } from '../shared/providers';
import type { ChatAttempt } from '../shared/chatStream';
import type { ChatPayWith } from './chatPayWith';
import type { SourceCredential } from './sourceBalances';
import { isProviderEnabled } from './sourceGovernance';
import type { AllowanceStatus } from './usageAllowance';

export type ChatPayer =
  | { kind: 'key'; credential: SourceCredential }
  | { kind: 'dreamstream' }
  /** The provider is turned off in Settings. */
  | { kind: 'off' }
  /** Its models need a key and there is none. */
  | { kind: 'none' }
  /** DreamStream usage has not been read yet, and it decides. */
  | { kind: 'unknown' };

export interface PayerFacts {
  provider: string;
  credentials: readonly SourceCredential[];
  allowance: AllowanceStatus | null;
  payWith: ChatPayWith;
}

/** Turned off in Settings: nothing is asked there, with a key of the person's or without one. */
const turnedOff = (provider: string): boolean => isTextProvider(provider) && !isProviderEnabled(provider);

export function chatPayer({ provider, credentials, allowance, payWith }: PayerFacts): ChatPayer {
  const mine = credentials.filter((c) => c.provider === provider);
  if (turnedOff(provider) || mine.some((c) => c.off)) return { kind: 'off' };
  const served = getProviderDef(provider)?.platformServed === true;
  const inUse = mine.find((c) => c.inUse);
  const leftHome = served && payWith === 'dreamstream';
  if (inUse?.where === 'device' && !leftHome) return { kind: 'key', credential: inUse };
  if (!inUse) return served ? { kind: 'dreamstream' } : { kind: 'none' };
  if (!served) return { kind: 'key', credential: inUse };
  // The key saved to the account: DreamStream usage goes first while it is switched on, and hands over only with consent.
  if (!allowance) return leftHome ? { kind: 'dreamstream' } : { kind: 'unknown' };
  if (!allowance.enabled || !allowance.usePlatformAllowance) return { kind: 'key', credential: inUse };
  return allowance.governed && allowance.exhausted && allowance.byokFallbackMode === 'auto' ? { kind: 'key', credential: inUse } : { kind: 'dreamstream' };
}

/** What a chat says about who answers it (ChatSession, and the model locked in Settings when it answers this chat). */
export interface AnsweringFacts {
  autoMode?: boolean;
  modelId?: string | null;
  source?: string | null;
  lockedSource?: string | null;
  turns?: readonly { role: string; attempts?: readonly ChatAttempt[] }[];
}

/**
 * The provider that will most likely answer next: the locked or chosen model's; on Auto the one the chat is held to, the
 * one that answered last, then the preferred one. OpenRouter is where Auto starts. Auto passes over what is turned off.
 */
export function answeringProvider(
  chat: AnsweringFacts | null | undefined,
  settings: { model?: { source: string } | null; lockedSource?: string | null; preferredSource?: string | null } = {}
): string {
  if (settings.model) return settings.model.source;
  if (chat && !chat.autoMode && chat.modelId) return chat.source || 'openrouter';
  const held = chat?.lockedSource || settings.lockedSource;
  if (held) return held;
  let last: string | undefined;
  for (const turn of [...(chat?.turns ?? [])].reverse()) {
    last = turn.attempts?.find((a) => a.ok)?.provider;
    if (last) break;
  }
  const served = PROVIDERS_ORDERED.filter((p) => p.platformServed).map((p) => p.id);
  const order = [last, settings.preferredSource, ...served].filter((p): p is string => Boolean(p));
  return order.find((p) => !turnedOff(p)) ?? order[0];
}
