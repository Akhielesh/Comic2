// One calm line above the message box before the key that answers this chat runs out, saying how many answers like the
// last ones it still covers and what happens then. DreamStream usage has its own strip (components/chat/AllowanceBanner).
// Put away, it stays away for that key until the key has run out or been topped up.

import React, { useEffect, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import { lowNotice } from '../../../services/sourceView';
import { useSourceReading, type SourceCredential } from '../../../services/sourceBalances';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, MUTED, WRAP_TEXT } from '../../chat/studioDesign';
import { IconButton } from '../../ds/IconButton';
import { openChatSources, useAnsweringSource, useChatSourceState } from './chatSources';

const putAway = new Map<string, 'low' | 'out'>();

const Line: React.FC<{ credential: SourceCredential }> = ({ credential }) => {
  const reading = useSourceReading(credential.id);
  const [, redraw] = useState(0);
  const notice = lowNotice(credential, reading);
  const enough = reading.report !== null && !notice;
  useEffect(() => {
    if (enough) putAway.delete(credential.id);
  }, [enough, credential.id]);
  if (!notice || putAway.get(credential.id) === notice.kind) return null;
  return (
    <div data-low-balance={notice.kind} className={cn('flex items-start gap-1.5 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
      <Wallet aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <p role="status" className={cn('m-0 flex-1 py-px tabular-nums', WRAP_TEXT)}>
        {notice.text}{' '}
        <button type="button" onClick={openChatSources} className={cn('font-medium underline underline-offset-2 coarse:-my-2 coarse:py-2', INK, FOCUS_RING)}>See sources</button>
      </p>
      <IconButton
        label="Hide this" size="sm" className="-my-1"
        onClick={() => {
          putAway.set(credential.id, notice.kind);
          redraw((n) => n + 1);
        }}
      >
        <X className="size-4" />
      </IconButton>
    </div>
  );
};

const Live: React.FC = () => {
  const { credential } = useAnsweringSource();
  return credential ? <Line key={credential.id} credential={credential} /> : null;
};

export const LowBalanceLine: React.FC = () => (useChatSourceState().provider ? <Live /> : null);

/** Test hook. */
export const __resetLowBalanceLine = (): void => putAway.clear();
