// The one owner of "what is left" in Chat: it says which provider answers the open chat, keeps that one figure fresh
// (when Chat opens, when the source changes, on coming back, after an answer; never on a clock) and holds the list of
// every source. The chip, the side panel's line and the low-balance line only read what it publishes.

import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { onReturn } from '../../../services/resume';
import { refreshCredential } from '../../../services/sourceBalances';
import { useOnline } from '../../ds/useOnline';
import { useUsageAllowance } from '../useUsageAllowance';
import { clearChatSource, closeChatSources, publishChatSource, useAnsweringSource } from './chatSources';

const SourcesSheet = lazy(() => import('./SourcesSheet').then((m) => ({ default: m.SourcesSheet })));

export interface ChatSourcesHostProps {
  /** Who answers the open chat (services/chatPayer answeringProvider). */
  provider: string;
  ownerId: string | null;
  admin: boolean;
  /** Moves when an answer ends: DreamStream usage is read again once, shortly after. */
  refreshKey?: unknown;
  onPickModel: () => void;
}

const Host: React.FC<ChatSourcesHostProps> = ({ provider, ownerId, admin, refreshKey, onPickModel }) => {
  useEffect(() => publishChatSource({ provider, ownerId, admin }), [provider, ownerId, admin]);
  useEffect(() => clearChatSource, []);
  useUsageAllowance({ refreshKey, enabled: ownerId !== null });

  const { credential, open } = useAnsweringSource();
  const online = useOnline();
  const latest = useRef({ ownerId, credential });
  latest.current = { ownerId, credential };
  const id = credential?.id;
  useEffect(() => {
    const now = latest.current;
    if (online && id && now.credential) void refreshCredential(now.ownerId, now.credential);
  }, [ownerId, id, online]);
  useEffect(
    () => onReturn(() => {
      const now = latest.current;
      if (now.credential) void refreshCredential(now.ownerId, now.credential);
    }, { lane: 'later' }),
    []
  );

  return open ? (
    <Suspense fallback={null}>
      <SourcesSheet onClose={closeChatSources} onPickModel={onPickModel} />
    </Suspense>
  ) : null;
};

export const ChatSourcesHost = React.memo(Host);
