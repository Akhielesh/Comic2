// What can be done with one column: put the rows in its order, leave some of them out, hold it, fit its width. All of it is
// for the eye only.
import React, { useEffect, useMemo, useState } from 'react';
import { KIND, columnLetters } from '../../../packages/platform-read/src/cells';
import { isoMoment } from '../../../packages/platform-read/src/numberFormat';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_ITEM, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL, WRAP_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Checkbox, type CheckedState } from '../../ds/Checkbox';
import { Popover, PopoverAnchor, PopoverContent } from '../../ds/Popover';
import { Segmented } from '../../ds/Segmented';
import { BottomSheet } from '../../ds/sheet';
import { Icon, type IconName } from '../../icons';
import type { Layout } from './layout';
import { bodyOf, valuesIn, type ColumnValue, type Filter, type Ordering } from './order';
import { columnName, many } from './sheetWords';

const SHOWN = 200;

export interface ColumnMenuProps {
  layout: Layout;
  column: number;
  order: Ordering;
  held: number;
  at: DOMRect | null;
  phone: boolean;
  onOrder(next: Ordering): void;
  onHold(columns: number): void;
  onFit(): void;
  onMark(): void;
  onClose(): void;
}

type Kind = 'numbers' | 'days' | 'words';
const kindOf = (layout: Layout, column: number): Kind => {
  const body = bodyOf(layout.sheet, layout.shape, column);
  const seen = { numbers: 0, days: 0, words: 0 };
  for (let row = body.row, looked = 0; row < body.row + body.rows && looked < 200; row += 1) {
    const spot = layout.sheet.spot(row, column);
    const kind = spot?.part.kinds[spot.i] ?? KIND.empty;
    if (kind === KIND.empty) continue;
    looked += 1;
    seen[kind === KIND.number ? 'numbers' : kind === KIND.date ? 'days' : 'words'] += 1;
  }
  return seen.numbers > seen.words && seen.numbers >= seen.days ? 'numbers' : seen.days > seen.words ? 'days' : 'words';
};
const WAYS: Record<Kind, [up: string, down: string]> = { numbers: ['Smallest first', 'Largest first'], days: ['Earliest first', 'Latest first'], words: ['A to Z', 'Z to A'] };
export const wayWords = (layout: Layout, column: number, down: boolean): string => WAYS[kindOf(layout, column)][down ? 1 : 0].toLowerCase().replace(/^([a-z]) to ([a-z])$/, (_, a: string, b: string) => `${a.toUpperCase()} to ${b.toUpperCase()}`);

const Act: React.FC<{ icon: IconName; onClick(): void; children: React.ReactNode }> = ({ icon, onClick, children }) => (
  <button type="button" onClick={onClick} className={cn('flex w-full items-center gap-2.5 px-2 py-1.5 text-start text-[length:var(--ds-text-sm)] leading-5 hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_ITEM, INK)}>
    <Icon name={icon} className={cn('size-4 shrink-0', MUTED)} />
    <span className={WRAP_TEXT}>{children}</span>
  </button>
);

/** The whole row is what is pressed, and the count stands at its end. */
const Pick: React.FC<{ checked: CheckedState; onChange(on: boolean): void; words: string; quiet?: boolean; rows?: number }> = ({ checked, onChange, words, quiet, rows }) => (
  <label className={cn('-mx-1 flex min-h-7 cursor-pointer items-center gap-2.5 px-1 text-[length:var(--ds-text-sm)] leading-5 hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, INK)}>
    <Checkbox checked={checked} onCheckedChange={onChange} aria-label={`${words}${rows === undefined ? '' : `, ${many(rows, 'row')}`}`} />
    <span dir="auto" className={cn('min-w-0 flex-1 truncate', quiet && MUTED)}>{words}</span>
    {rows === undefined ? null : <span aria-hidden="true" className={cn('shrink-0 tabular-nums', WIDGET_CAPTION)}>{rows.toLocaleString('en-US')}</span>}
  </label>
);

/** "1,250.5", "2026-03-14" or "30:15" as the number a cell would hold. */
const numberIn = (words: string, days: boolean, date1904: boolean): number | undefined | null => {
  const plain = words.trim();
  if (!plain) return undefined;
  if (days) {
    const at = Date.parse(`${plain}T00:00:00Z`);
    return Number.isNaN(at) ? null : at / 86_400_000 + (date1904 ? 24_107 : 25_569);
  }
  const length = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(plain);
  if (length) return (Number(length[1]) * 3600 + Number(length[2]) * 60 + Number(length[3] ?? 0)) / 86_400;
  const n = Number(plain.replace(/[\s\u00a0,](?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const Body: React.FC<ColumnMenuProps> = ({ layout, column, order, held, phone, onOrder, onHold, onFit, onMark, onClose }) => {
  const { sheet } = layout;
  const kind = useMemo(() => kindOf(layout, column), [layout, column]);
  const filter = order.filters.get(column);
  const [all, setAll] = useState<readonly ColumnValue[] | null | undefined>(undefined);
  const [typed, setTyped] = useState(filter?.has ?? '');
  const days = kind === 'days';
  const date1904 = Boolean(sheet.book.how.date1904);
  const written = (n: number | undefined): string => (n === undefined ? '' : days ? (isoMoment(n, date1904, false)?.slice(0, 10) ?? '') : String(n));
  const [from, setFrom] = useState(written(filter?.from));
  const [to, setTo] = useState(written(filter?.to));
  const parts = sheet.parts.length;
  useEffect(() => {
    // The menu is drawn first: a hundred thousand rows take a moment to look through.
    const timer = setTimeout(() => setAll(valuesIn(sheet, bodyOf(sheet, layout.shape, column), column)), 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, column, parts]);

  const set = (next: Filter | null): void => {
    const filters = new Map(order.filters);
    const empty = !next || (!next.only && !next.has?.trim() && next.from === undefined && next.to === undefined);
    if (empty) filters.delete(column);
    else filters.set(column, next);
    onOrder({ ...order, filters });
  };
  // What is typed takes hold when the typing stops.
  useEffect(() => {
    if (typed.trim() === (filter?.has ?? '')) return;
    const timer = setTimeout(() => set({ ...filter, has: typed.trim() || undefined }), 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);
  const [low, high] = [numberIn(from, days, date1904), numberIn(to, days, date1904)];
  useEffect(() => {
    if (low === null || high === null || (low === filter?.from && high === filter?.to)) return;
    const timer = setTimeout(() => set({ ...filter, from: low, to: high }), 320);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const way = order.sort?.column === column ? (order.sort.down ? 'down' : 'up') : 'none';
  const near = typed.trim().toLowerCase();
  const list = (all ?? []).filter((v) => !near || v.words.toLowerCase().includes(near));
  const only = filter?.only;
  const pick = (words: string, on: boolean): void => {
    const next = new Set(only ?? (all ?? []).map((v) => v.words));
    if (on) next.add(words);
    else next.delete(words);
    set({ ...filter, only: next.size === all?.length ? undefined : next });
  };
  const letters = columnLetters(column);
  const name = columnName(layout, column);
  const field = cn(FIELD, 'h-8 w-full px-2.5 text-[length:var(--ds-text-sm)] coarse:h-11 coarse:text-base');
  return (
    <div className="space-y-4">
      <p dir="auto" className={cn('m-0 text-[length:var(--ds-text-sm)] font-semibold', INK, WRAP_TEXT)}>{name || `Column ${letters}`}{name ? <span className={cn('ms-1.5 font-normal', MUTED)}>{letters}</span> : null}</p>
      <div>
        <p aria-hidden="true" className={cn('m-0 mb-1', WIDGET_LABEL)}>Order of the rows</p>
        <Segmented label="Order of the rows" size="sm" orientation="vertical" fullWidth value={way} onChange={(v) => onOrder({ ...order, sort: v === 'none' ? null : { column, down: v === 'down' } })} options={[{ value: 'none', label: 'As in the file' }, { value: 'up', label: WAYS[kind][0] }, { value: 'down', label: WAYS[kind][1] }]} />
      </div>
      <div className="space-y-2">
        <div className="flex min-h-7 items-center justify-between gap-2">
          <p className={cn('m-0', WIDGET_LABEL)}>Only some rows</p>
          {filter ? <Button size="sm" variant="ghost" onClick={() => { setTyped(''); setFrom(''); setTo(''); set(null); }}>Show all</Button> : null}
        </div>
        {kind !== 'words' ? (
          <div className="grid grid-cols-2 gap-2">
            {([['From', from, setFrom, low], ['To', to, setTo, high]] as const).map(([label, value, change, read]) => (
              <label key={label} className={cn('block', WIDGET_CAPTION)}>
                {label}
                <input type={days ? 'date' : 'text'} inputMode={days ? undefined : 'decimal'} value={value} aria-invalid={read === null || undefined} onChange={(e) => change(e.target.value)} className={cn(field, 'mt-0.5 tabular-nums')} />
              </label>
            ))}
          </div>
        ) : null}
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="With these letters in it" aria-label="Only rows with these letters in this column" autoComplete="off" spellCheck={false} className={field} />
        {all === undefined ? <p className={cn('m-0', WIDGET_CAPTION)}>Looking through the column…</p> : null}
        {all === null ? <p className={cn('m-0', WIDGET_CAPTION)}>There are more than 1,000 different values here. Type some letters to choose between them.</p> : null}
        {all && list.length ? (
          <div role="group" aria-label="Values in this column" className="max-h-56 overflow-y-auto overscroll-contain border-t border-[var(--ds-hairline-soft)] pt-1">
            {list.length > 1 ? (
              <Pick
                quiet
                words={near ? 'All of these' : 'All'}
                checked={!only || list.every((v) => only.has(v.words)) ? true : list.some((v) => only.has(v.words)) ? 'indeterminate' : false}
                onChange={(on) => {
                  const next = new Set(only ?? all.map((v) => v.words));
                  for (const v of list) if (on) next.add(v.words);
                  else next.delete(v.words);
                  set({ ...filter, only: next.size === all.length ? undefined : next });
                }}
              />
            ) : null}
            {list.slice(0, SHOWN).map((v) => <Pick key={v.words} quiet={!v.words} words={v.words.replace(/\s+/g, ' ') || 'Empty'} rows={v.rows} checked={!only || only.has(v.words)} onChange={(on) => pick(v.words, on)} />)}
            {list.length > SHOWN ? <p className={cn('m-0 px-1 py-1.5', WIDGET_CAPTION)}>{many(list.length - SHOWN, 'more value')}. Type some letters to see fewer.</p> : null}
          </div>
        ) : null}
        {all && !list.length && near ? <p className={cn('m-0', WIDGET_CAPTION)}>Nothing in this column has these letters.</p> : null}
        {layout.kept ? <p role="status" className={cn('m-0', WIDGET_CAPTION)}>{layout.kept.shown.toLocaleString('en-US')} of {many(layout.kept.all, 'row')} shown</p> : null}
      </div>
      <div className="-mx-2 border-t border-[var(--ds-hairline-soft)] pt-2">
        <Act icon="quote" onClick={onMark}>Mark the whole column</Act>
        <Act icon="arrow-right" onClick={onFit}>Make it as wide as its words</Act>
        {held === column + 1 ? <Act icon="unlock" onClick={() => onHold(0)}>Let the held columns move again</Act> : <Act icon="pin" onClick={() => onHold(column + 1)}>{column ? `Hold columns A to ${letters} in place` : 'Hold this column in place'}</Act>}
      </div>
      {phone ? <Button className="w-full" onClick={onClose}>Done</Button> : null}
    </div>
  );
};

export const ColumnMenu: React.FC<ColumnMenuProps> = (props) => {
  const { at, phone, onClose, column, layout } = props;
  const label = `Column ${columnName(layout, column) || columnLetters(column)}`;
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => at ?? new DOMRect(0, 0, 0, 0) } }), [at]);
  if (phone) return <BottomSheet open onClose={onClose} label={label} detents={['content']}><div className="px-4 pb-4"><Body key={column} {...props} /></div></BottomSheet>;
  return (
    <Popover open onOpenChange={(open) => (open ? undefined : onClose())}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent align="start" aria-label={label} className="w-80"><Body key={column} {...props} /></PopoverContent>
    </Popover>
  );
};
