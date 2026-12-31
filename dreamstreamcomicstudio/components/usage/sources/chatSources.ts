// The chat's side of "what is left": which provider answers the open chat, and whether the list of sources is open.
// ChatSourcesHost publishes it once; the chip by the model, the line above the message box and the one in the side
// panel read it, wherever they sit in the layout.

import { useMemo, useSyncExternalStore } from 'react';
import { CHAT_PAY_WITH_CHANGED, chatPaysWith } from '../../../services/chatPayWith';
import { chatPayer, type ChatPayer } from '../../../services/chatPayer';
import {
  followTurnSpend, listSourceCredentials, platformCredential, useSourceCredentials, type SourceCredential, type TurnSpend
} from '../../../services/sourceBalances';
import type { BalanceProvider } from '../../../shared/providerBalances';
import { getLastAllowanceStatus, subscribeAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';

export interface ChatSourceState {
  /** The provider the open chat is answered by; null while no chat has said (nothing is shown then). */
  provider: string | null;
  ownerId: string | null;
  admin: boolean;
  open: boolean;
}

const CLOSED: ChatSourceState = { provider: null, ownerId: null, admin: false, open: false };
let state: ChatSourceState = CLOSED;
const listeners = new Set<() => void>();

const set = (next: Partial<ChatSourceState>) => {
  const merged = { ...state, ...next };
  if ((Object.keys(merged) as (keyof ChatSourceState)[]).every((k) => merged[k] === state[k])) return;
  state = merged;
  listeners.forEach((l) => l());
};

export const publishChatSource = (next: Omit<ChatSourceState, 'open'>): void => set(next);
export const openChatSources = (): void => set({ open: true });
export const closeChatSources = (): void => set({ open: false });
/** Chat went away: nothing is answered, and the list closes with it. */
export const clearChatSource = (): void => set(CLOSED);

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useChatSourceState = (): ChatSourceState => useSyncExternalStore(subscribe, () => state, () => CLOSED);

const subscribePayWith = (listener: () => void): (() => void) => {
  window.addEventListener(CHAT_PAY_WITH_CHANGED, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHAT_PAY_WITH_CHANGED, listener);
    window.removeEventListener('storage', listener);
  };
};

export interface AnsweringSource extends ChatSourceState {
  payer: ChatPayer | null;
  credentials: readonly SourceCredential[];
  allowance: AllowanceStatus | null;
  /** The credential whose balance matters here: the person's key, or for an admin DreamStream's own. */
  credential: SourceCredential | null;
}

/** Who answers the open chat, followed live. Reads nothing itself: ChatSourcesHost keeps the figures fresh. */
export function useAnsweringSource(): AnsweringSource {
  const chat = useChatSourceState();
  const credentials = useSourceCredentials();
  const allowance = useSyncExternalStore(subscribeAllowanceStatus, getLastAllowanceStatus, () => null);
  const payWith = useSyncExternalStore(subscribePayWith, chatPaysWith, () => 'own' as const);
  return useMemo(() => {
    const payer = chat.provider ? chatPayer({ provider: chat.provider, credentials, allowance, payWith }) : null;
    // The figure is money: only an account without a usage limit may see it.
    const platform = payer?.kind === 'dreamstream' && chat.admin && allowance?.governed === false;
    return {
      ...chat, payer, credentials, allowance,
      credential: payer?.kind === 'key' ? payer.credential : platform ? platformCredential(chat.provider as BalanceProvider) : null
    };
  }, [chat, credentials, allowance, payWith]);
}

const NOT_COUNTED: TurnSpend = { answered: () => undefined, ended: () => undefined };

/**
 * Follow what one message spends, from the moment it is sent. `source` is the provider the message names (none on
 * Auto). Counting must never stand in the way of an answer: when the keys cannot be read, nothing is counted.
 */
export function followChatSpend(source: string | null | undefined, admin: boolean): TurnSpend {
  try {
    const allowance = getLastAllowanceStatus();
    const provider = source || 'openrouter';
    const payer = chatPayer({ provider, credentials: listSourceCredentials(), allowance, payWith: chatPaysWith() });
    return followTurnSpend({ source: provider, own: payer.kind === 'key', admin: admin && allowance?.governed === false });
  } catch {
    return NOT_COUNTED;
  }
}
