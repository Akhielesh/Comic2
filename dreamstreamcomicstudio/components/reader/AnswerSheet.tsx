// The answer over the page, for when the chat is not beside it: on a phone, and in full screen. It is the chat's own
// answer, not a copy of it, so opening the chat shows the same words in the same place.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '../../lib/utils';
import { INTERRUPTED_COPY, INTERRUPTED_KEPT_COPY, INTERRUPTED_PARTIAL_COPY, legacyFailureOf } from '../../services/chatErrors';
import type { AskPlace } from '../../services/reader/askAbout';
import { waitingAsks } from '../../services/reader/waitingAsks';
import { crisisIn } from '../../shared/medicines/crisis';
import { ChatMarkdown } from '../chat/ChatMarkdown';
import { PictureRuleContext } from '../chat/files/pictureRule';
import { HelpNow } from '../chat/HelpNow';
import { FailureNotice, InterruptedNoticeCard } from '../chat/TurnNotice';
import { CLIP_TEXT, FIELD_EMBEDDED, FIELD_GROUP, INK, MUTED, OVERLAY, WIDGET_CAPTION, WRAP_TEXT } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { enterAction } from '../ds/enterKey';
import { IconButton } from '../ds/IconButton';
import { useReducedMotion } from '../ds/useReducedMotion';
import { Icon } from '../icons';
import { useAnswer } from './useAnswer';

export interface AnswerSheetProps {
  place: AskPlace;
  narrow: boolean;
  onOpenChat: () => void;
  /** Ask this again, in the same place. The other ways forward need the chat itself. */
  onAgain: (answerId: string) => void;
  /** False when it was not sent: the words stay where they are. */
  onMore: (text: string) => boolean;
  /** What was typed under an answer and never sent, and what is typed now. */
  draft?: string;
  onDraft?: (text: string) => void;
  onClose: () => void;
}

/** The chat carries the rest out: another model, a key, signing in. */
const HERE: ReadonlySet<never> = new Set<never>();

export const AnswerSheet: React.FC<AnswerSheetProps> = ({ place, narrow, onOpenChat, onAgain, onMore, draft = '', onDraft, onClose }) => {
  const { question, answer, working, pictures } = useAnswer(place);
  const still = useReducedMotion();
  const [more, setMore] = useState(draft);
  const type = (words: string) => {
    setMore(words);
    onDraft?.(words);
  };
  const back = useSyncExternalStore(waitingAsks.subscribe, () => waitingAsks.isBack(place.turnId), () => false);
  const waited = useSyncExternalStore(waitingAsks.subscribe, () => waitingAsks.wordsOf(place.turnId), () => '');
  const asked = question?.content || waited;
  const scroller = useRef<HTMLDivElement>(null);
  // Follows the words as they come until the person scrolls up. Numbers to call stand above the answer and stay in view.
  const follows = useRef(true);
  const text = answer?.content ?? '';
  useEffect(() => {
    follows.current = !crisisIn(asked).length;
  }, [place.turnId, asked]);
  useEffect(() => {
    const el = scroller.current;
    if (el && working && follows.current) el.scrollTop = el.scrollHeight;
  }, [text, working]);
  const failed = back || Boolean(answer?.error || answer?.notice || answer?.failure || (answer?.interrupted && !working)) || (!working && !answer);
  const cards = (answer?.artifacts?.length ?? 0) + (answer?.images?.length ?? 0) > 0;
  const send = () => {
    const words = more.trim();
    if (words && onMore(words)) type('');
  };
  const again = answer ? () => onAgain(answer.id) : undefined;
  // The same words and the same first step as the card in the chat.
  const failure = answer?.failure ?? (answer?.error && !answer.interrupted ? legacyFailureOf(answer.content) : undefined);
  const { interrupted } = answer ?? {};
  const cut = interrupted?.kind ?? 'no-answer';
  const cutWords = answer?.error ? text || INTERRUPTED_COPY[cut] : !text ? INTERRUPTED_COPY[cut] : (interrupted?.partial ? INTERRUPTED_PARTIAL_COPY : INTERRUPTED_KEPT_COPY)[cut];
  return (
    <section
      aria-label="The answer"
      data-answer-sheet=""
      className={cn(
        'absolute flex min-h-0 flex-col overflow-hidden',
        OVERLAY,
        narrow ? 'inset-x-0 bottom-0 max-h-[62%] rounded-b-none border-x-0 border-b-0 pb-[var(--sa-bottom)]' : 'bottom-4 end-4 max-h-[min(70%,40rem)] w-[26rem] max-w-[calc(100%-2rem)]',
        still ? '' : 'ds-rise-in'
      )}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-[var(--ds-hairline-soft)] py-1.5 pe-1.5 ps-4">
        <p className={cn('m-0 flex-1 text-[length:var(--ds-text-sm)] font-medium leading-5', INK, CLIP_TEXT)}>{asked || 'Your question'}</p>
        <Button size="sm" variant="ghost" onClick={onOpenChat}>Open chat</Button>
        <IconButton label="Close the answer" size="sm" onClick={onClose}><Icon name="close" className="size-4" /></IconButton>
      </header>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          follows.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
        }}
        tabIndex={0}
        aria-live={working ? 'off' : 'polite'}
        className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[length:var(--ds-text-md)] leading-6 outline-none', INK, WRAP_TEXT)}
      >
        <HelpNow text={asked} sentAt={question?.createdAt} className="mb-3" />
        {text && !answer?.error ? <PictureRuleContext.Provider value={pictures}><ChatMarkdown text={text} streaming={working} /></PictureRuleContext.Provider> : null}
        {back ? (
          <p role="status" className="m-0">Your question was not sent. It is in the message box of the chat, so you can send it from there.</p>
        ) : failed ? (
          <div className={cn(text && !answer?.error && 'mt-3')}>
            {answer?.notice ? null : failure ? (
              <FailureNotice failure={failure} busy={working} onRetry={again} can={HERE} />
            ) : (
              <InterruptedNoticeCard kind={cut} message={cutWords} busy={working} onRetry={again} />
            )}
          </div>
        ) : !text ? (
          <p role="status" className={cn('m-0', working && !still && 'ds-shimmer-text', MUTED)}>{place.waiting && !question ? 'This goes next, after the answer that is being written' : 'Reading the words you asked about'}</p>
        ) : null}
        {cards && !working ? <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>There is more to this answer in the chat.</p> : null}
      </div>
      {working || failed ? null : (
        <div className="shrink-0 px-3 pb-3 pt-1">
          <div className={cn(FIELD_GROUP, 'ps-3 pe-1')}>
            <input
              dir="auto"
              value={more}
              aria-label="Ask more"
              placeholder="Ask more"
              enterKeyHint="send"
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (enterAction(e, false) !== 'send') return;
                e.preventDefault();
                send();
              }}
              className={cn(FIELD_EMBEDDED, 'placeholder:text-[var(--ds-muted)] h-9 text-base coarse:h-11 sm:text-[length:var(--ds-text-base)]', INK)}
            />
            <IconButton label="Send" size="sm" disabled={!more.trim()} onClick={send}><Icon name="send" className="size-4 rtl:-scale-x-100" /></IconButton>
          </div>
        </div>
      )}
    </section>
  );
};
