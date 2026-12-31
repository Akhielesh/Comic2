// The small box a question is written in, right beside the words it is about: three ready questions and a line of one's own.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { FIELD_EMBEDDED, FIELD_GROUP, INK, MUTED, WIDGET_CAPTION, WRAP_TEXT } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { enterAction } from '../ds/enterKey';
import { IconButton } from '../ds/IconButton';
import { Icon } from '../icons';

export interface ReadyQuestion {
  label: string;
  /** What is sent, as the person would have written it. */
  text: string;
}

export const ABOUT_WORDS: readonly ReadyQuestion[] = [
  { label: 'Explain this', text: 'Explain this passage.' },
  { label: 'Put it simply', text: 'Put this passage in simple words.' },
  { label: 'Is this right?', text: 'Is what this passage says right? Check it.' }
];
export const aboutPage = (one: string): readonly ReadyQuestion[] => [
  { label: `Summarise this ${one}`, text: `Summarise this ${one}.` },
  { label: 'Quiz me on it', text: `Quiz me on this ${one}, one question at a time.` },
  { label: 'Make cards from it', text: `Make flashcards from this ${one}.` }
];
export const ABOUT_MARKS: readonly ReadyQuestion[] = [
  { label: 'Sum these up', text: 'Sum up these highlights and how they belong together.' },
  { label: 'Quiz me on them', text: 'Quiz me on these highlights, one question at a time.' },
  { label: 'Make cards from them', text: 'Make flashcards from these highlights.' }
];

export interface AskBoxProps {
  /** What it is about, in words: "Page 12", "6 highlights". */
  about: string;
  /** The first words of the passage. */
  quote?: string;
  ready: readonly ReadyQuestion[];
  /** Under a finger the box does not open the keyboard by itself: the ready questions come first. */
  touch: boolean;
  /** What was typed here before and never sent, and what is typed now. */
  draft?: string;
  onDraft?: (text: string) => void;
  onAsk: (text: string) => void;
  onClose: () => void;
  className?: string;
}

export const AskBox: React.FC<AskBoxProps> = ({ about, quote, ready, touch, draft = '', onDraft, onAsk, onClose, className }) => {
  const [text, setText] = useState(draft);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (touch ? root.current : root.current?.querySelector('textarea'))?.focus({ preventScroll: true });
  }, [touch]);
  // As tall as its words, also when they were typed before.
  useLayoutEffect(() => {
    const field = root.current?.querySelector('textarea');
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
  }, [text]);
  const send = () => {
    const words = text.trim();
    if (words) onAsk(words);
  };
  return (
    <div ref={root} role="group" tabIndex={-1} aria-label={`Ask about ${about}`} className={cn('space-y-2.5 p-3 outline-none', className)}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={cn('m-0', WIDGET_CAPTION)}>{about}</p>
          {quote ? <p dir="auto" className={cn('m-0 mt-0.5 line-clamp-2 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>{quote}</p> : null}
        </div>
        <IconButton label="Close" title={null} size="sm" onClick={onClose} className="-me-1 -mt-1"><Icon name="close" className="size-4" /></IconButton>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ready.map((q) => (
          <Button key={q.label} size="sm" variant="outline" onClick={() => onAsk(q.text)}>{q.label}</Button>
        ))}
      </div>
      <div className={cn(FIELD_GROUP, 'items-end ps-3 pe-1')}>
        <textarea
          rows={1}
          dir="auto"
          value={text}
          aria-label="Your question"
          placeholder="Or ask your own question"
          enterKeyHint={touch ? 'enter' : 'send'}
          onChange={(e) => {
            setText(e.target.value);
            onDraft?.(e.target.value);
          }}
          onKeyDown={(e) => {
            if (enterAction(e, touch) !== 'send') return;
            e.preventDefault();
            send();
          }}
          className={cn(FIELD_EMBEDDED, 'placeholder:text-[var(--ds-muted)] max-h-[7.5rem] resize-none overflow-y-auto py-2 text-base leading-5 sm:text-[length:var(--ds-text-base)]', INK)}
        />
        <IconButton label="Ask" size="sm" disabled={!text.trim()} onClick={send} className={cn('mb-0.5', !text.trim() && MUTED)}><Icon name="send" className="size-4 rtl:-scale-x-100" /></IconButton>
      </div>
    </div>
  );
};
