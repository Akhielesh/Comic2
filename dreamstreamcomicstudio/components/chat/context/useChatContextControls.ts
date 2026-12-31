// One set of context controls for the life of the chat view (compactor.ts), reading its newest functions each time.

import { useRef, useState } from 'react';
import type { ChatSession } from '../../../services/chatStorage';
import { compactChatMessages } from '../../../services/chatApi';
import { createCompactor, type ChatContextControls, type CompactorHost } from './compactor';

export const useChatContextControls = (host: CompactorHost): ChatContextControls => {
  const latest = useRef(host);
  latest.current = host;
  const [controls] = useState(() =>
    createCompactor(
      {
        session: (id) => latest.current.session(id),
        change: (id, updater) => latest.current.change(id, updater),
        room: (session: ChatSession) => latest.current.room(session),
        source: (session: ChatSession) => latest.current.source(session)
      },
      (request) => compactChatMessages(request)
    )
  );
  return controls;
};
