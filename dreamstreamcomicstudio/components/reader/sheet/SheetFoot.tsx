// Under a sheet: the sheets of the file, what the marked cells add up to, and how a file of plain words was read.
import React, { useEffect, useRef } from 'react';
import type { SheetCells } from '../../../packages/platform-read/src/cells';
import { DELIMITERS, type CsvFacts, type DecimalSign } from '../../../packages/platform-read/src/csv';
import { cn } from '../../../lib/utils';
import { FOCUS_RING_FLUSH, INK, MUTED, TONE_TEXT, WIDGET_CAPTION, WIDGET_LABEL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from '../../ds/Menu';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { paint } from './inks';
import type { Reading } from './sheetBook';
import { many, type Figure } from './sheetWords';
import { Figures } from './ValueLine';

/** The alphabets a file of plain words may have been written with. */
const ALPHABETS = [
  ['utf-8', 'Unicode (UTF-8)'],
  ['utf-16le', 'Unicode (UTF-16)'],
  ['windows-1252', 'Western European'],
  ['windows-1250', 'Central European'],
  ['windows-1251', 'Cyrillic'],
  ['windows-1253', 'Greek'],
  ['windows-1254', 'Turkish'],
  ['windows-1255', 'Hebrew'],
  ['windows-1256', 'Arabic'],
  ['shift_jis', 'Japanese'],
  ['gb18030', 'Chinese, simplified'],
  ['big5', 'Chinese, traditional'],
  ['euc-kr', 'Korean']
] as const;
const alphabet = (encoding: string): string => ALPHABETS.find(([value]) => value === encoding.toLowerCase())?.[1] ?? encoding;

const HowRead: React.FC<{ facts: CsvFacts; busy: boolean; open: boolean; onOpen(open: boolean): void; onRead(how: Reading): void }> = ({ facts, busy, open, onOpen, onRead }) => {
  const known = ALPHABETS.some(([value]) => value === facts.encoding.toLowerCase());
  const between = DELIMITERS.find((d) => d.delimiter === facts.delimiter)?.label ?? 'Comma';
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="shrink-0" aria-label={`How this file is read: ${between.toLowerCase()} between the columns, ${alphabet(facts.encoding)}`}>
          {between}<span className={cn('hidden sm:inline', MUTED)}>{alphabet(facts.encoding).replace(/^Unicode \((.+)\)$/, '$1')}</span><Icon name="chevron-down" className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" aria-label="How this file is read" className="space-y-3">
        <div>
          <p aria-hidden="true" className={cn('m-0 mb-1', WIDGET_LABEL)}>Between the columns</p>
          <Segmented label="Between the columns" size="sm" fullWidth className="flex w-full" value={facts.delimiter} onChange={(delimiter) => onRead({ delimiter, decimal: undefined })} options={DELIMITERS.map((d) => ({ value: d.delimiter, title: d.label, label: d.delimiter === '\t' ? 'Tab' : <span aria-label={d.label}>{d.delimiter}</span> }))} />
        </div>
        {facts.decimal || facts.open?.length ? (
          <div>
            <p aria-hidden="true" className={cn('m-0 mb-1', WIDGET_LABEL)}>Numbers are written</p>
            <Segmented<DecimalSign | ''> label="Numbers are written" size="sm" fullWidth className="flex w-full tabular-nums" value={facts.open?.length ? '' : (facts.decimal ?? '')} onChange={(decimal) => decimal && onRead({ decimal })} options={[{ value: '.', label: '1,234.5' }, { value: ',', label: '1.234,5' }]} />
          </div>
        ) : null}
        <label className="block">
          <span className={cn('mb-1 block', WIDGET_LABEL)}>Letters</span>
          <Select value={facts.encoding.toLowerCase()} onChange={(e) => onRead({ encoding: e.target.value })} options={[...(known ? [] : [{ value: facts.encoding.toLowerCase(), label: facts.encoding }]), ...ALPHABETS.map(([value, label]) => ({ value, label }))]} />
        </label>
        <p className={cn('m-0', WIDGET_CAPTION)}>{busy ? 'Reading the file again…' : 'Change these when the columns, the numbers or the letters look wrong. The file stays as it is.'}</p>
      </PopoverContent>
    </Popover>
  );
};

export interface SheetFootProps {
  sheets: readonly SheetCells[];
  at: number;
  onSheet(index: number): void;
  figures: readonly Figure[] | null;
  onCopy(words: string, said: string): void;
  rows: number;
  reading: boolean;
  words: CsvFacts | null;
  rereading: boolean;
  onRead(how: Reading): void;
  /** The choices of how the file is read stand open. */
  howOpen: boolean;
  onHowOpen(open: boolean): void;
  phone: boolean;
  night: boolean;
  children?: React.ReactNode;
}

export const SheetFoot: React.FC<SheetFootProps> = ({ sheets, at, onSheet, figures, onCopy, rows, reading, words, rereading, onRead, howOpen, onHowOpen, phone, night, children }) => {
  const track = useRef<HTMLDivElement>(null);
  const { head } = sheets[0].book;
  const open = sheets.filter((s) => !head.sheets[s.index].hidden || s.index === at);
  const hidden = sheets.filter((s) => head.sheets[s.index].hidden);
  useEffect(() => {
    track.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [at]);
  if (sheets.length < 2 && !words && phone && !reading && !children) return null;
  const go = (e: React.KeyboardEvent): void => {
    const now = open.findIndex((s) => s.index === at);
    const to = e.key === 'ArrowRight' ? now + 1 : e.key === 'ArrowLeft' ? now - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? open.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    const next = open[Math.min(open.length - 1, Math.max(0, to))];
    onSheet(next.index);
    track.current?.querySelector<HTMLElement>(`[data-tab="${next.index}"]`)?.focus();
  };
  return (
    <div className="flex min-h-9 shrink-0 items-center gap-1 border-t border-[var(--ds-hairline)] bg-[var(--ds-sidebar)] px-1 coarse:min-h-11">
      {sheets.length > 1 ? (
        <>
          <Menu>
            <MenuTrigger asChild><IconButton label="All sheets" size="sm"><Icon name="menu" className="size-4" /></IconButton></MenuTrigger>
            <MenuContent side="top" align="start" className="max-h-[60vh] overflow-y-auto">
              <MenuRadioGroup value={`${at}`} onValueChange={(v) => onSheet(Number(v))}>
                {sheets.filter((s) => !head.sheets[s.index].hidden).map((s) => <MenuRadioItem key={s.index} value={`${s.index}`}><span className="line-clamp-2">{s.name}</span></MenuRadioItem>)}
                {hidden.length ? <><MenuSeparator /><MenuLabel>Hidden in the file</MenuLabel></> : null}
                {hidden.map((s) => <MenuRadioItem key={s.index} value={`${s.index}`}><span className="line-clamp-2">{s.name}</span></MenuRadioItem>)}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
          <div ref={track} role="tablist" aria-label="Sheets" onKeyDown={go} className="flex min-w-0 flex-1 items-stretch self-stretch overflow-x-auto [scrollbar-width:none]">
            {open.map((s) => {
              const on = s.index === at;
              const mark = s.head.tab ? paint(s.head.tab, undefined, night).background : undefined;
              return (
                <button
                  key={s.index}
                  type="button"
                  role="tab"
                  data-tab={s.index}
                  aria-selected={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => onSheet(s.index)}
                  className={cn('relative flex max-w-56 shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap border-x border-transparent px-3 text-[length:var(--ds-text-xs)] font-medium', FOCUS_RING_FLUSH, on ? cn('border-[var(--ds-hairline)] bg-[var(--ds-surface)]', INK) : cn('hover:bg-[var(--ds-hover)]', MUTED))}
                >
                  {mark ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: mark }} /> : null}
                  <span dir="auto" className="truncate">{s.name}</span>
                  {on ? <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-[var(--ds-ink)]" /> : null}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <span className={cn('min-w-0 flex-1 truncate px-2 tabular-nums', WIDGET_CAPTION)}>{many(rows, 'row')}{reading ? ' so far' : ''}</span>
      )}
      {reading ? <span role="status" className={cn('shrink-0 truncate px-2', WIDGET_CAPTION)}>Reading the rest…</span> : null}
      {figures && !phone ? <Figures figures={figures} onCopy={onCopy} className="max-w-[60%] shrink-0" /> : null}
      {words ? <HowRead facts={words} busy={rereading} open={howOpen} onOpen={onHowOpen} onRead={onRead} /> : null}
      {children}
    </div>
  );
};

/** One quiet line about the sheet, with what can be done about it. */
export const SheetNote: React.FC<{ say: string; action?: { label: string; run(): void }; onClose?(): void; strong?: boolean }> = ({ say, action, onClose, strong }) => (
  <div role="status" className={cn('flex min-h-9 shrink-0 items-center gap-2 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] py-1 pe-1 ps-3 text-[length:var(--ds-text-xs)] leading-5', INK)}>
    <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', strong && TONE_TEXT.warning)}>{say}</span>
    {action ? <Button size="sm" variant="ghost" className="shrink-0" onClick={action.run}>{action.label}</Button> : null}
    {onClose ? <IconButton label="Close this note" size="sm" onClick={onClose}><Icon name="close" className="size-4" /></IconButton> : null}
  </div>
);
