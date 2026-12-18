// The "From a chat" list (dr-chatlink), loaded only when the person opens it from the composer's + menu: their recent
// Chat conversations on this device (services/chatStorage, this account's only), newest first. Picking one hands the
// composer a .txt file of its words (fromChat.ts chatScriptText), which then rides the message like any script. Free:
// nothing is sent until they send.

import React, { useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { listChatSessions, type ChatSession } from '../../../services/chatStorage';
import { MUTED, TRANSITION } from '../../chat/studioDesign';
import { Skeleton } from '../../ds/Skeleton';
import { chatScriptText, recentChats } from './fromChat';

const ago = (at: number): string => {
  const mins = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};

export function FromChatSheet({ maxChars, onPick }: { maxChars: number; onPick: (file: File, note: string | null) => void }) {
  const [chats, setChats] = useState<ChatSession[] | null>(null);
  useEffect(() => {
    let live = true;
    void listChatSessions().then((all) => live && setChats(recentChats(all)), () => live && setChats([]));
    return () => {
      live = false;
    };
  }, []);
  const pick = (session: ChatSession) => {
    const script = chatScriptText(session, maxChars);
    if (!script) return;
    const notes = [
      script.leftOut ? `${script.leftOut} answer${script.leftOut === 1 ? '' : 's'} that read your connected accounts stayed in Chat` : '',
      script.truncated ? 'the chat was trimmed to fit' : ''
    ].filter(Boolean);
    onPick(new File([script.text], script.name, { type: 'text/plain' }), notes.length ? `${notes.join('; ')}.` : null);
  };
  if (!chats) {
    return (
      <div role="status" aria-label="Loading your chats" className="space-y-2 p-2">
        <Skeleton shape="text" className="h-4 w-3/4" />
        <Skeleton shape="text" className="h-4 w-2/3" />
      </div>
    );
  }
  if (!chats.length) {
    return <p className={`m-0 p-3 text-[13px] ${MUTED}`}>No chats on this device yet. Talk an idea through in Chat, then bring it here.</p>;
  }
  return (
    <div className="flex flex-col p-1.5">
      <p className={`m-0 px-3 pb-1 pt-1 text-[12px] ${MUTED}`}>Its words come in as a script you can send. Answers that read your connected accounts stay in Chat.</p>
      {/* A plain list of buttons (Tab moves between them): not a menu, so no arrow-key promise to keep. */}
      <ul aria-label="Recent chats" className="m-0 flex list-none flex-col p-0">
        {chats.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => pick(s)}
              className={`press flex min-h-[44px] w-full items-center gap-3 rounded-[var(--ds-radius-control)] px-3 py-1.5 text-left ${TRANSITION} hover:bg-[var(--ds-hover)] focus-visible:bg-[var(--ds-hover)] focus-visible:outline-none coarse:min-h-[48px]`}
            >
              <MessageSquare className={`h-4 w-4 shrink-0 ${MUTED}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-[var(--ds-ink)]">{s.title?.trim() || 'Untitled chat'}</span>
                <span className={`block truncate text-[11.5px] ${MUTED}`}>{ago(s.updatedAt || 0)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
