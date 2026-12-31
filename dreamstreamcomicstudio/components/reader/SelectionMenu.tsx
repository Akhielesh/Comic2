// What can be done with words somebody just marked, and with a highlight that is already there.
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import type { LibraryHighlight } from '../../shared/library/types';
import { FIELD, FOCUS_RING, INK, MUTED, RADIUS_ROUND, WIDGET_CAPTION, WRAP_TEXT } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { Icon } from '../icons';
import { colourOf, MARK_COLOURS } from './marks';

const ROW = 'flex flex-wrap items-center gap-0.5 p-1';

/** The colours, each with its name. The one in use is ringed. */
export const Colours: React.FC<{ hue?: number; onPick: (hue: number) => void; label: string; className?: string }> = ({ hue, onPick, label, className }) => (
  <div role="group" aria-label={label} className={cn('flex items-center', className)}>
    {MARK_COLOURS.map((c) => (
      <button
        key={c.hue}
        type="button"
        aria-label={c.name}
        title={c.name}
        aria-pressed={hue === undefined ? undefined : hue === c.hue}
        onClick={() => onPick(c.hue)}
        className={cn('grid size-8 place-items-center coarse:size-11', RADIUS_ROUND, 'hover:bg-[var(--ds-hover)]', FOCUS_RING)}
      >
        <span aria-hidden className={cn('grid size-[1.125rem] place-items-center', RADIUS_ROUND, c.dot, hue === c.hue && 'outline outline-2 outline-offset-2 outline-[color:var(--ds-ink)]')} />
      </button>
    ))}
  </div>
);

export interface SelectionMenuProps {
  canAsk: boolean;
  canHighlight: boolean;
  /** Under a finger, or in a narrow reader: two even rows instead of one long one. */
  rows: boolean;
  hue: number;
  onAsk: () => void;
  onHighlight: (hue: number) => void;
  onCopy: () => void;
  onCopyWithSource: () => void;
  onLookUp: () => void;
}

export const SelectionMenu: React.FC<SelectionMenuProps> = ({ canAsk, canHighlight, rows, hue, onAsk, onHighlight, onCopy, onCopyWithSource, onLookUp }) => {
  const [colours, setColours] = useState(false);
  const wide = rows ? 'flex-1' : '';
  const ask = canAsk ? <Button size="sm" variant="ghost" className={wide} onClick={onAsk}><Icon name="chat" className="size-4" />Ask</Button> : null;
  const mark = canHighlight ? (
    <span className={cn('flex items-center', wide)}>
      <Button size="sm" variant="ghost" className={wide} onClick={() => onHighlight(hue)}>
        <span aria-hidden className={cn('size-3.5', RADIUS_ROUND, colourOf(hue).dot)} />
        Highlight
      </Button>
      <IconButton label="Choose a colour" size="sm" aria-expanded={colours} onClick={() => setColours((v) => !v)}><Icon name="chevron-down" className={cn('size-4', colours && 'rotate-180')} /></IconButton>
    </span>
  ) : null;
  const copy = <Button size="sm" variant="ghost" className={wide} onClick={onCopy}>Copy</Button>;
  const withSource = <Button size="sm" variant="ghost" className={wide} onClick={onCopyWithSource}>Copy with source</Button>;
  const lookUp = canAsk ? <Button size="sm" variant="ghost" className={wide} onClick={onLookUp}>Look up</Button> : null;
  const palette = colours ? <Colours label="Highlight in" onPick={onHighlight} className={cn('border-t border-[var(--ds-hairline-soft)] p-1', rows && 'justify-around')} /> : null;
  if (!rows) return <div data-selection-menu=""><div className={ROW}>{ask}{mark}{copy}{withSource}{lookUp}</div>{palette}</div>;
  return (
    <div data-selection-menu="" className="w-[21rem] max-w-full">
      <div className="flex items-center gap-0.5 p-1">{ask}{mark}</div>
      {palette}
      <div className="flex items-center gap-0.5 border-t border-[var(--ds-hairline-soft)] p-1">{lookUp}{copy}{withSource}</div>
    </div>
  );
};

export interface MarkMenuProps {
  mark: LibraryHighlight;
  canAsk: boolean;
  onColour: (hue: number) => void;
  /** False when there was no room for it. */
  onNote: (note: string) => boolean;
  /** A note there was no room for the last time. */
  unsaved?: string;
  onAsk: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onShowAsked: () => void;
  onClose: () => void;
}

/** On a highlight that was pressed: its colour, its note, what was asked about it. */
export const MarkMenu: React.FC<MarkMenuProps> = ({ mark, canAsk, onColour, onNote, unsaved = '', onAsk, onCopy, onRemove, onShowAsked, onClose }) => {
  const [note, setNote] = useState(unsaved || (mark.note ?? ''));
  const [writing, setWriting] = useState(Boolean(unsaved));
  const save = () => {
    if (note.trim() === (mark.note ?? '') || onNote(note.trim())) setWriting(false);
  };
  // A press on the page, Esc and Back leave the menu without a word about the note: what was written is kept.
  const leave = useRef<() => void>(() => undefined);
  leave.current = () => void (writing && note.trim() !== (mark.note ?? '') && onNote(note.trim()));
  useEffect(() => () => leave.current(), []);
  return (
    <div data-mark-menu="" className="w-80 max-w-full">
      <div className="flex items-center justify-between gap-1 p-1">
        <Colours label="Colour" hue={mark.hue} onPick={onColour} />
        <IconButton label="Close" title={null} size="sm" onClick={onClose}><Icon name="close" className="size-4" /></IconButton>
      </div>
      {writing ? (
        <div className="px-3 pb-2">
          <textarea
            autoFocus
            rows={3}
            dir="auto"
            value={note}
            maxLength={2000}
            aria-label="Your note"
            placeholder="Your note"
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
            }}
            className={cn(FIELD, 'block w-full resize-none px-2.5 py-2 text-base leading-5 sm:text-[length:var(--ds-text-base)]')}
          />
          <div className="mt-2 flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => { setNote(mark.note ?? ''); setWriting(false); }}>Cancel</Button>
            <Button size="sm" onClick={save}>Save note</Button>
          </div>
        </div>
      ) : mark.note ? (
        <p dir="auto" className={cn('m-0 max-h-32 overflow-y-auto whitespace-pre-wrap px-3 pb-2 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>{mark.note}</p>
      ) : null}
      {mark.asked.length ? (
        <p className={cn('m-0 flex items-center gap-1.5 px-3 pb-1', WIDGET_CAPTION)}>
          <Icon name="chat" className="size-3.5" />
          {mark.asked.length === 1 ? 'Asked about once' : `Asked about ${mark.asked.length} times`}
        </p>
      ) : null}
      <div className={cn(ROW, 'border-t border-[var(--ds-hairline-soft)]')}>
        {mark.asked.length ? <Button size="sm" variant="ghost" onClick={onShowAsked}>See the answer</Button> : null}
        {canAsk ? <Button size="sm" variant="ghost" onClick={onAsk}>Ask</Button> : null}
        {writing ? null : <Button size="sm" variant="ghost" onClick={() => setWriting(true)}>{mark.note ? 'Edit note' : 'Add note'}</Button>}
        <Button size="sm" variant="ghost" onClick={onCopy}>Copy</Button>
        <Button size="sm" variant="ghost" onClick={() => { leave.current = () => undefined; onRemove(); }} className={MUTED}>Remove</Button>
      </div>
    </div>
  );
};
