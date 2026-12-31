// The line that says a cell in full: its address, its whole value, how it was worked out, its comment and its link. Pressed,
// it opens so long words can be read and copied; an address typed into it leads there.
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { FADE_IN, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WRAP_TEXT, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { isImeComposing } from '../../ds/enterKey';
import { Icon } from '../../icons';
import type { Figure } from './sheetWords';

export interface Inspected {
  /** "B4", "B4:D9", "C". */
  at: string;
  column: string;
  value: string;
  shown: string;
  formula?: string;
  /** The file holds no result for the formula. */
  unworked?: true;
  comment?: string;
  link?: string;
  to?: string;
}

export interface ValueLineProps {
  cell: Inspected | null;
  figures: readonly Figure[] | null;
  phone: boolean;
  onGo(words: string): boolean;
  onLink(): void;
  onAsk(): void;
  onColumn(at: HTMLElement): void;
  onCopy(words: string, said: string): void;
}

const NameBox: React.FC<{ at: string; onGo(words: string): boolean }> = ({ at, onGo }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    setTyped(null);
    setWrong(false);
  }, [at]);
  return (
    <input
      value={typed ?? at}
      aria-label="Cell address. Type one to go there"
      aria-invalid={wrong || undefined}
      placeholder="Cell"
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      enterKeyHint="go"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setTyped(e.target.value);
        setWrong(false);
      }}
      onBlur={() => {
        setTyped(null);
        setWrong(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && typed !== null) {
          e.preventDefault();
          e.stopPropagation();
          setTyped(null);
          return;
        }
        if (e.key !== 'Enter' || isImeComposing(e) || !typed) return;
        e.preventDefault();
        if (onGo(typed)) setTyped(null);
        else setWrong(true);
      }}
      className={cn('h-7 w-[5.5rem] shrink-0 border-0 bg-[var(--ds-surface-soft)] px-2 text-center text-[length:var(--ds-text-xs)] font-medium tabular-nums coarse:h-9 coarse:text-base', RADIUS_CONTROL, FOCUS_RING, wrong ? 'text-[var(--ds-danger-text)] outline outline-1 outline-[color:var(--ds-danger-mark)]' : INK)}
    />
  );
};

export const ValueLine: React.FC<ValueLineProps> = ({ cell, figures, phone, onGo, onLink, onAsk, onColumn, onCopy }) => {
  const [open, setOpen] = useState(false);
  const words = useRef<HTMLButtonElement>(null);
  const leads = Boolean(cell?.link || cell?.to);
  const long = Boolean(cell && (cell.value || cell.formula || cell.comment));
  useEffect(() => {
    if (!cell) setOpen(false);
  }, [cell]);
  const text = cell ? cell.value.replace(/(?<!\s)\s*\n\s*/g, ' ') : '';
  return (
    <div className={cn('relative shrink-0 bg-[var(--ds-surface)]', Z.chrome, phone ? 'border-t border-[var(--ds-hairline)]' : 'border-b border-[var(--ds-hairline)]')}>
      <div className="flex min-h-10 items-center gap-1.5 px-2 coarse:min-h-12">
        <NameBox at={cell?.at ?? ''} onGo={onGo} />
        {figures && phone ? (
          <Figures figures={figures} onCopy={onCopy} className="flex-1" />
        ) : (
          <button
            ref={words}
            type="button"
            disabled={!long}
            aria-expanded={long ? open : undefined}
            aria-label={cell ? `${open ? 'Close' : 'Open'} the whole cell: ${text || 'empty'}` : 'No cell marked'}
            onClick={() => setOpen((o) => !o)}
            className={cn('flex min-h-8 min-w-0 flex-1 items-baseline gap-2 overflow-hidden whitespace-nowrap px-1.5 text-start text-[length:var(--ds-text-sm)] leading-8 enabled:hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:leading-[2.75rem]', RADIUS_CONTROL, FOCUS_RING, INK)}
          >
            {cell ? (
              <>
                {text ? <span dir="auto" className="min-w-0 shrink truncate tabular-nums">{text}</span> : null}
                {cell.formula ? <span className={cn('min-w-0 flex-1 truncate font-mono text-[length:var(--ds-text-xs)]', MUTED)}>={cell.formula}</span> : null}
                {!text && !cell.formula ? <span className={MUTED}>{cell.comment ? 'Empty, with a comment' : 'Empty'}</span> : null}
                {cell.comment ? <span className={cn('inline-flex shrink-0 items-center gap-1 self-center leading-none', WIDGET_CAPTION)}><Icon name="note" className="size-3.5" />{phone ? null : 'Comment'}</span> : null}
              </>
            ) : (
              <span className={MUTED}>{phone ? 'Tap a cell to read it in full' : 'Press a cell to read it in full'}</span>
            )}
          </button>
        )}
        {leads ? <Button size="sm" variant="outline" onClick={onLink} className="shrink-0"><Icon name="link" className="size-3.5" />{phone ? 'Open' : cell?.link ? 'Open link' : 'Go there'}</Button> : null}
        {cell ? (
          <>
            <IconButton label="Sort and filter this column" size="sm" onClick={(e) => onColumn(e.currentTarget)}><Icon name="filter" className="size-4" /></IconButton>
            <IconButton label="Ask, highlight or copy" size="sm" onClick={onAsk}><Icon name="chat" className="size-4" /></IconButton>
          </>
        ) : null}
      </div>
      {open && cell && long ? (
        <div className={cn('absolute inset-x-0 max-h-[min(40vh,18rem)] space-y-3 overflow-y-auto overscroll-contain border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3 text-[length:var(--ds-text-sm)] shadow-[shadow:var(--ds-shadow-overlay)]', FADE_IN, phone ? 'bottom-full border-t' : 'top-full border-b')} tabIndex={0} aria-label="The whole cell" role="region">
          {cell.column ? <p className={cn('m-0', WIDGET_CAPTION)}>{cell.column}</p> : null}
          {cell.value ? <p dir="auto" className={cn('m-0 select-text whitespace-pre-wrap', INK, WRAP_TEXT)}>{cell.value}</p> : null}
          {cell.shown && cell.shown !== cell.value ? <p className={cn('m-0', MUTED)}>Shown as {cell.shown}</p> : null}
          {cell.formula ? (
            <div>
              <p className={cn('m-0 select-text whitespace-pre-wrap font-mono text-[length:var(--ds-text-xs)] leading-5', INK, WRAP_TEXT)}>={cell.formula}</p>
              <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{cell.unworked ? 'The file holds no result for it.' : cell.value ? 'The result is the one saved in the file.' : 'The result saved in the file is empty.'}</p>
            </div>
          ) : null}
          {cell.comment ? <p dir="auto" className={cn('m-0 flex gap-2 whitespace-pre-wrap', INK, WRAP_TEXT)}><Icon name="note" className="mt-0.5 size-4 shrink-0" /><span className="select-text">{cell.comment}</span></p> : null}
          {cell.link ? <p className={cn('m-0 select-text', MUTED, WRAP_TEXT)}>{cell.link}</p> : null}
        </div>
      ) : null}
    </div>
  );
};

/** Sum, average and the rest of what is marked. Pressed, one is copied. */
export const Figures: React.FC<{ figures: readonly Figure[]; onCopy(words: string, said: string): void; className?: string }> = ({ figures, onCopy, className }) => (
  <div className={cn('flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]', className)} role="group" aria-label="Figures of the marked cells">
    {figures.map((f) => (
      <button key={f.key} type="button" title={`Copy ${f.shown}`} onClick={() => onCopy(f.raw, `${f.name} copied`)} className={cn('flex min-h-7 shrink-0 items-baseline gap-1 overflow-hidden whitespace-nowrap px-1.5 text-[length:var(--ds-text-xs)] leading-7 hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:leading-[2.75rem]', RADIUS_CONTROL, FOCUS_RING, MUTED)}>
        {f.name} <span className={cn('font-medium tabular-nums', INK)}>{f.shown}</span>
      </button>
    ))}
  </div>
);
