// A card deep in an answer asks the chat to open its settings, and hears when an account was linked there. Window events,
// like `dreamstream:send`: a card is not handed anything by the page it stands on.

import { useEffect, useRef } from 'react';

const OPEN = 'dreamstream:open-chat-settings';
const LINKED = 'dreamstream:accounts-linked';

export interface ChatSettingsRequest {
  tab: 'connectors';
  /** The accounts the card is about: the page has them ticked, and closes itself once one of them is linked. */
  accounts?: string[];
}

/** Opens Settings over the chat. False when no chat is there to open it. */
export const openChatSettings = (request: ChatSettingsRequest): boolean =>
  !window.dispatchEvent(new CustomEvent(OPEN, { detail: request, cancelable: true }));

/** Said by the Connectors page after a link went through, with every account that is linked now. */
export const tellAccountsLinked = (ids: readonly string[]): void => {
  window.dispatchEvent(new CustomEvent(LINKED, { detail: { ids: [...ids] } }));
};

const useWindowEvent = <T>(name: string, on: (detail: T, event: Event) => void): void => {
  const latest = useRef(on);
  latest.current = on;
  useEffect(() => {
    const heard = (e: Event) => latest.current((e as CustomEvent<T>).detail, e);
    window.addEventListener(name, heard);
    return () => window.removeEventListener(name, heard);
  }, [name]);
};

/** The chat's side: it takes the request, so the card knows somebody did. */
export const useChatSettingsRequests = (on: (request: ChatSettingsRequest) => void): void =>
  useWindowEvent<ChatSettingsRequest | undefined>(OPEN, (detail, event) => {
    if (detail?.tab !== 'connectors') return;
    event.preventDefault();
    on({ tab: 'connectors', ...(Array.isArray(detail.accounts) ? { accounts: detail.accounts.filter((a) => typeof a === 'string') } : {}) });
  });

export const useAccountsLinked = (on: (ids: string[]) => void): void =>
  useWindowEvent<{ ids?: unknown } | undefined>(LINKED, (detail) => {
    if (Array.isArray(detail?.ids)) on(detail.ids.filter((id): id is string => typeof id === 'string'));
  });
