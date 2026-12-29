// What every tile of the person's own data is built from: the card, the row you add things in, the small form
// that opens on a row, and the marks for money and time.
import React, { useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, CornerDownLeft, Plus, Upload, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, IconButton, Input, Popover, PopoverContent, PopoverTrigger, Select, Skeleton, Textarea, announce, prefersReducedMotion } from '../../../ds';
import { CLIP_TEXT, DENSITY, FIELD_EMBEDDED, FIELD_GROUP, FOCUS_ITEM, FOCUS_RING, HEADING, INK, MUTED, RADIUS_CONTROL, SECTION_CARD, TONE_TEXT, TRANSITION, WRAP_TEXT } from '../../studioDesign';
import type { TileSize } from '../../../../shared/board/types';
import type { Dataset, DatasetKind, DatasetOf, DatasetShapes } from '../../../../shared/board/data/types';
import { dayOf } from '../../../../shared/board/data/dates';
import { parseAmount } from '../../../../shared/board/data/money';
import { blankData, isEmptyDataset } from '../../../../shared/board/data/shapes';
import { claimDatasets, undoDatasetChange, useDataset, useDatasetEdit, type DatasetChange, type DatasetStatus } from '../../../../services/board/datasets';
import { toast } from '../accountToast';
import type { PersonalTileProps } from '../slots';
import { dropFieldWords, useFieldWords } from './fieldWords';

// ------------------------------------------------------------------ time ------

/** The clock, moved on once a minute while something shows it and the page is in view. */
let clockNow = new Date();
const clockFans = new Set<() => void>();
let clockTimer: ReturnType<typeof setTimeout> | undefined;
const tick = () => {
  clockNow = new Date();
  for (const fn of clockFans) fn();
  schedule();
};
const schedule = () => {
  clearTimeout(clockTimer);
  clockTimer = undefined;
  if (clockFans.size && !document.hidden) clockTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
};
const onVisible = () => (document.hidden ? schedule() : tick());
const watchClock = (fn: () => void) => {
  if (!clockFans.size) document.addEventListener('visibilitychange', onVisible);
  clockFans.add(fn);
  if (Date.now() - clockNow.getTime() > 60_000) tick();
  else schedule();
  return () => {
    clockFans.delete(fn);
    if (!clockFans.size) document.removeEventListener('visibilitychange', onVisible);
    schedule();
  };
};
export const useNow = (): Date => useSyncExternalStore(watchClock, () => clockNow, () => clockNow);
export const hhmm = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// ------------------------------------------------------------------ data ------

export interface PersonalData<K extends DatasetKind> {
  kind: K;
  size: TileSize;
  status: DatasetStatus;
  dataset: DatasetOf<K> | null;
  data: DatasetShapes[K] | null;
  empty: boolean;
  unsaved: boolean;
  /** Made on this device while signed out: offered, never opened on its own. */
  waiting: Dataset[];
  /** Its rows were added on another device and stay there. */
  elsewhere: boolean;
  now: Date;
  today: string;
  /** Change the rows. `say` shows what happened with an Undo; leave it out for a tick. */
  edit: (change: (d: DatasetShapes[K]) => DatasetShapes[K], label: string, o?: { say?: string | false; title?: string }) => DatasetChange | null;
  openImport: (text?: string) => void;
}
/** The gallery's sample rows, kept in the page: they never touch what the person has saved. */
export interface DatasetPreview { read: (kind: DatasetKind) => Dataset | null; write: (kind: DatasetKind, data: unknown) => void }
export const DatasetPreviewContext = React.createContext<DatasetPreview | null>(null);

export const usePersonalData = <K extends DatasetKind>(kind: K, { tile, size, onImport }: PersonalTileProps): PersonalData<K> => {
  const preview = React.useContext(DatasetPreviewContext);
  const saved = useDataset(kind, tile.datasetId, tile.hasRows);
  const dataset = preview ? (preview.read(kind) as DatasetOf<K> | null) : saved.dataset;
  const status = preview ? 'ready' : saved.status;
  const unsaved = !preview && saved.unsaved;
  const waiting = preview ? [] : saved.waiting;
  const patch = useDatasetEdit(kind, saved.dataset);
  const now = useNow();
  const edit = useCallback<PersonalData<K>['edit']>((change, label, o = {}) => {
    if (preview) {
      const before = (preview.read(kind) as DatasetOf<K> | null)?.data ?? blankData(kind);
      preview.write(kind, change(before));
      if (o.say) toast({ title: o.say, action: { label: 'Undo', onClick: () => preview.write(kind, before) } });
      return null;
    }
    const entry = patch(change, label, o.title);
    if (entry && o.say) toast({ title: o.say, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } });
    return entry;
  }, [patch, preview, kind]);
  const openImport = useCallback((text?: string) => onImport(kind, text), [kind, onImport]);
  return { kind, size, status, dataset, data: dataset?.data ?? null, empty: isEmptyDataset(dataset), unsaved, waiting, elsewhere: !preview && saved.elsewhere, now, today: dayOf(now), edit, openImport };
};
export const isTall = (size: TileSize): boolean => size === 'l' || size === 'xl';

// ------------------------------------------------------------------ card ------

/** Set by a frame that already draws the card and says the tile's name: what belongs in a head goes into its header. */
export interface TileFrame { name: string; header: HTMLElement | null; meta: HTMLElement | null; actions: HTMLElement | null }
export const TileFrameContext = React.createContext<TileFrame | null>(null);
/** A frame's header parts, and the refs that fill them in. */
export const useTileFrame = (name: string) => {
  const [header, headerRef] = useState<HTMLElement | null>(null);
  const [meta, metaRef] = useState<HTMLElement | null>(null);
  const [actions, actionsRef] = useState<HTMLElement | null>(null);
  const frame = useMemo<TileFrame>(() => ({ name, header, meta, actions }), [name, header, meta, actions]);
  return { frame, headerRef, metaRef, actionsRef };
};
const into = (node: React.ReactNode, slot: HTMLElement | null) => (slot && node ? createPortal(node, slot) : null);

export const TileCard: React.FC<{ label: string; unsaved?: boolean; className?: string; children: React.ReactNode }> = ({ label, unsaved, className, children }) => {
  const framed = useContext(TileFrameContext);
  const box = cn(!framed && SECTION_CARD, 'flex h-full min-h-0 min-w-0 flex-1 flex-col [container-type:inline-size]', className);
  const inside = (
    <>
    {children}
    {unsaved && (
      <p role="status" className={cn('m-0 border-t border-[var(--ds-hairline)] px-3.5 py-1 text-[12px] leading-4', TONE_TEXT.warning)}>
        Not saved. This browser&rsquo;s storage is full or blocked.
      </p>
    )}
    </>
  );
  // Inside a frame the frame carries the name, so this is only a box.
  return framed ? <div data-personal-tile="" className={box}>{inside}</div> : <section aria-label={label} data-personal-tile="" className={box}>{inside}</section>;
};

export interface HeadProps {
  title: React.ReactNode;
  /** The title is data (a place, a month, a recipe), so a frame shows it beside the tile's own name. */
  says?: boolean;
  meta?: React.ReactNode;
  children?: React.ReactNode;
}
export const TileHead: React.FC<HeadProps> = ({ title, says, meta, children }) => {
  const framed = useContext(TileFrameContext);
  if (framed) {
    // "Day by day, Lisbon" already says Lisbon.
    const own = says && !(typeof title === 'string' && framed.name.includes(title));
    const said = own ? <>{title}{meta !== undefined && <>, {meta}</>}</> : meta;
    return <>{into(said, framed.meta)}{into(children, framed.actions)}</>;
  }
  return (
    <div className="flex min-h-9 shrink-0 items-center gap-2 pl-3.5 pr-2 pt-1">
      <h3 className={cn(HEADING, CLIP_TEXT, 'm-0 shrink text-[13px] leading-5')}>{title}</h3>
      {meta !== undefined && <span className={cn(MUTED, CLIP_TEXT, 'text-[12px] leading-5')}>{meta}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-0.5">{children}</span>
    </div>
  );
};
/** A small tile: one figure and the line under it. `over` names it, which a frame has done already unless it is data. */
export const TileSmall: React.FC<{ label: string; over: React.ReactNode; says?: boolean; figure: React.ReactNode; line?: React.ReactNode; words?: boolean; unsaved?: boolean; children?: React.ReactNode }> = ({ label, over, says, figure, line, words, unsaved, children }) => {
  const framed = !!useContext(TileFrameContext);
  const long = typeof figure === 'string' && figure.length > 9;
  return (
    <TileCard label={label} unsaved={unsaved}>
      <div className={cn('flex min-h-0 flex-1 flex-col gap-1', framed ? 'px-3 pb-3' : 'justify-between p-3.5')}>
        {(!framed || says) && <Quiet className={CLIP_TEXT}>{over}</Quiet>}
        <div className="min-w-0">
          {words ? <span className={cn(HEADING, 'line-clamp-2 text-base leading-5 [overflow-wrap:anywhere]')}>{figure}</span> : <Figure className={long ? 'line-clamp-2 text-lg leading-6' : 'block truncate'}>{figure}</Figure>}
          {line && <Quiet className="line-clamp-2">{line}</Quiet>}
        </div>
        {children && <div className="mt-auto">{children}</div>}
      </div>
    </TileCard>
  );
};
/** Rows of a list. A tile as wide as the board sets them side by side, so a name and its number stay close together. */
export const ROWS = 'm-0 grid list-none gap-x-10 p-0 [@container(min-width:44rem)]:grid-cols-2 [@container(min-width:80rem)]:grid-cols-3';
/** The part under the head that scrolls inside the tile. */
export const TileScroll: React.FC<{ className?: string; children: React.ReactNode; label?: string }> = ({ className, children, label }) => (
  <div {...(label ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})} className={cn('min-h-0 flex-1 overflow-y-auto px-3.5 pb-3', label && FOCUS_RING, className)}>{children}</div>
);
export const Figure: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <span className={cn(HEADING, 'text-2xl leading-8 tabular-nums', className)}>{children}</span>
);
export const Quiet: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => <span className={cn(MUTED, 'text-[12px] leading-4', className)}>{children}</span>;

export const TileLoading: React.FC<{ size: TileSize; label: string }> = ({ size, label }) => {
  const framed = !!useContext(TileFrameContext);
  return (
  <TileCard label={label}>
    <div className={cn('flex flex-1 flex-col gap-2.5 p-3.5', framed && 'pt-1')} aria-busy="true">
      {!framed && <Skeleton className="h-3.5 w-24" />}
      <Skeleton className="h-7 w-32" />
      {isTall(size) && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-5 w-full" />)}
    </div>
  </TileCard>
  );
};

// ------------------------------------------------------------- adding things ------

export interface AddSpec {
  /** "12.50 coffee" */
  placeholder: string;
  /** The field's name. */
  label: string;
  /** What the words will become. Null = not enough yet. */
  preview: (text: string) => string | null;
  add: (text: string) => void;
  /** Said when Enter is pressed too early: "Start with an amount, like 12.50 coffee". */
  hint: string;
  /** Why these words cannot be added as they are, in place of `hint`. */
  refuse?: (text: string) => string | null;
  /** A paste of several lines goes to the import sheet. */
  onMany?: (text: string) => void;
}
/** Which tile this is, so its field can take the words the board bar kept for it. */
export const TileIdContext = React.createContext<string | null>(null);

/** `over`: drawn on top of the tile's header, so a hint would cover the first line of the tile. */
export const QuickAdd: React.FC<{ spec: AddSpec; autoFocus?: boolean; onClose?: () => void; className?: string; over?: boolean }> = ({ spec, autoFocus, onClose, className, over }) => {
  const [text, setText] = useState('');
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const refused = text.trim() ? (spec.refuse?.(text) ?? null) : null;
  const ready = text.trim() && !refused ? spec.preview(text) : null;
  useEffect(() => { if (autoFocus) ref.current?.focus({ preventScroll: true }); }, [autoFocus]);
  const tileId = useContext(TileIdContext);
  const kept = useFieldWords(tileId);
  useEffect(() => {
    if (kept === undefined || !tileId) return;
    setText(kept);
    // The bar says what is missing. Over a header there is no room to say it twice.
    setHint(!over);
    const input = ref.current;
    input?.focus({ preventScroll: true });
    dropFieldWords(tileId);
    // In the middle of the screen, clear of the bar's message. A tile still gliding is waited for.
    window.requestAnimationFrame(() => {
      const moving = input?.closest('[data-tile-id]')?.getAnimations?.() ?? [];
      void Promise.allSettled(moving.map((a) => a.finished)).then(() => input?.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }));
    });
  }, [kept, tileId, over]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (!ready) return setHint(true);
    spec.add(text);
    announce(`Added ${ready}`);
    setText('');
    setHint(false);
  };
  return (
    <form onSubmit={submit} className={cn('min-w-0', className)}>
      <div className={cn(FIELD_GROUP, 'h-9 min-w-0 gap-1.5 pl-3 pr-1', DENSITY.coarse)}>
        <input
          ref={ref} value={text} aria-label={spec.label} aria-describedby={hint && !ready ? hintId : undefined} placeholder={spec.placeholder} autoComplete="off" enterKeyHint="done"
          onChange={(e) => { setText(e.target.value); setHint(false); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && (onClose || text)) { e.stopPropagation(); setText(''); if (!text) onClose?.(); }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text/plain');
            if (!spec.onMany || pasted.split('\n').filter((l) => l.trim()).length < 2) return;
            e.preventDefault();
            spec.onMany(pasted);
            onClose?.();
          }}
          className={cn(FIELD_EMBEDDED, 'h-full basis-1/2 p-0 text-base md:text-[13px]')}
        />
        {ready && <span aria-live="polite" className={cn(MUTED, CLIP_TEXT, 'max-w-[55%] shrink text-[12px]')}>{ready}</span>}
        <IconButton type="submit" size="sm" label="Add" variant={ready ? 'secondary' : 'ghost'}>{ready ? <CornerDownLeft /> : <Plus />}</IconButton>
        {onClose && <IconButton size="sm" label="Close" onClick={onClose}><X /></IconButton>}
      </div>
      {hint && !ready && <p id={hintId} role="alert" className={cn(MUTED, 'm-0 px-1 pt-1 text-[12px] leading-4', over && 'pb-2')}>{refused ?? spec.hint}</p>}
    </form>
  );
};

/** The head of a short tile: a plus turns it into the add row, so nothing under it moves. */
export const HeadWithAdd: React.FC<HeadProps & { add?: AddSpec }> = ({ title, says, meta, add, children }) => {
  const [open, setOpen] = useState(false);
  const framed = useContext(TileFrameContext);
  const kept = useFieldWords(useContext(TileIdContext));
  const canAdd = !!add;
  useEffect(() => { if (kept !== undefined && canAdd) setOpen(true); }, [kept, canAdd]);
  if (open && add) {
    const row = <QuickAdd spec={add} autoFocus over={!!framed} onClose={() => setOpen(false)} />;
    // Over the frame's header, for the same reason: the rows under it stay where they are.
    return framed ? into(<div data-no-drag="" className="absolute inset-x-0 top-0 border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-1.5 pt-0.5 has-[[role=alert]]:border-b" style={{ zIndex: 1 }}>{row}</div>, framed.header) : <div className="shrink-0 px-2 pt-1.5">{row}</div>;
  }
  return (
    <TileHead title={title} says={says} meta={meta}>
      {children}
      {add && <IconButton size="sm" label={add.label} onClick={() => setOpen(true)}><Plus /></IconButton>}
    </TileHead>
  );
};
/** The add row at the foot of a tall tile, with the way in for a file beside it. */
export const AddBar: React.FC<{ spec: AddSpec; onImport?: () => void; importLabel?: string }> = ({ spec, onImport, importLabel = 'Paste or add a file' }) => (
  <div className="flex shrink-0 items-start gap-1.5 border-t border-[var(--ds-hairline)] px-2.5 py-2">
    <QuickAdd spec={spec} className="flex-1" />
    {onImport && <IconButton size="lg" label={importLabel} onClick={onImport}><Upload /></IconButton>}
  </div>
);

// ------------------------------------------------------------------ empty ------

/** For a tile of money or holdings on a device that does not have its rows. */
export const ELSEWHERE_WORDS = { title: 'Not on this device', line: 'These rows stay on the device where you added them.' };

export const TileEmpty: React.FC<{
  size: TileSize;
  label: string;
  icon: React.ReactNode;
  title: string;
  line: string;
  add?: AddSpec;
  /** Words to try: pressing one adds nothing, it only shows how. */
  onImport?: () => void;
  importLabel?: string;
  waiting?: Dataset[];
  unsaved?: boolean;
  children?: React.ReactNode;
}> = ({ size, label, icon, title, line, add, onImport, importLabel = 'Paste or add a file', waiting = [], unsaved, children }) => {
  const [open, setOpen] = useState(false);
  const kept = useFieldWords(useContext(TileIdContext));
  const opens = size === 's' && !!add && kept !== undefined;
  useEffect(() => { if (opens) setOpen(true); }, [opens]);
  const claim = waiting.length > 0 && (
    <Button size="sm" variant="secondary" onClick={() => claimDatasets(waiting.map((d) => d.id))}>Use what you made before signing in</Button>
  );
  if (size === 's') {
    return (
      <TileCard label={label} unsaved={unsaved}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className={cn('flex h-full w-full flex-col items-start justify-between gap-1 p-3.5 text-left hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_ITEM)}>
              <span className={cn(MUTED, '[&_svg]:size-5')} aria-hidden="true">{icon}</span>
              <span className="min-w-0">
                <span className={cn(INK, 'block text-[13px] font-medium leading-5')}>{title}</span>
                <span className={cn(MUTED, 'line-clamp-2 text-[12px] leading-4')}>{line}</span>
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-80 flex-col gap-2">
            {add && <QuickAdd spec={add} autoFocus />}
            {children}
            {claim}
            {onImport && <Button size="sm" variant="outline" onClick={onImport}><Upload />{importLabel}</Button>}
          </PopoverContent>
        </Popover>
      </TileCard>
    );
  }
  const tall = isTall(size);
  return (
    <TileCard label={label} unsaved={unsaved}>
      <div className={cn('flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-4 py-3', tall ? 'mx-auto w-full max-w-md gap-4' : 'gap-2')}>
        <div className={cn('flex min-w-0 gap-3', tall ? 'flex-col items-start' : 'items-center')}>
          {tall && <span aria-hidden="true" className={cn(RADIUS_CONTROL, MUTED, 'flex size-10 shrink-0 items-center justify-center border border-[var(--ds-hairline)] bg-[var(--ds-well)] [&_svg]:size-5')}>{icon}</span>}
          <div className="min-w-0">
            <h3 className={cn(HEADING, 'm-0', tall ? 'text-base leading-6' : 'text-[13px] leading-5')}>{title}</h3>
            <p className={cn(MUTED, WRAP_TEXT, 'm-0 text-[13px] leading-5', !tall && 'line-clamp-2 text-[12px] leading-4')}>{line}</p>
          </div>
        </div>
        {children}
        <div className={cn('flex min-w-0 gap-2', tall && 'flex-col')}>
          {add && <QuickAdd spec={add} className="min-w-0 flex-1" />}
          {onImport && (tall
            ? <Button size="sm" variant="outline" className="self-start" onClick={onImport}><Upload />{importLabel}</Button>
            : <IconButton size="lg" variant="outline" label={importLabel} onClick={onImport}><Upload /></IconButton>)}
          {tall && claim}
        </div>
        {!tall && claim}
      </div>
    </TileCard>
  );
};

// ------------------------------------------------------------------- forms ------

export interface FormField {
  key: string;
  label: string;
  type?: 'text' | 'money' | 'number' | 'date' | 'time' | 'select' | 'area';
  options?: readonly string[] | readonly { value: string; label: string }[];
  half?: boolean;
  optional?: boolean;
  placeholder?: string;
}
export type FormValues = Record<string, string>;
export const RowForm: React.FC<{
  fields: readonly FormField[];
  values: FormValues;
  onSave: (v: FormValues) => void;
  onRemove?: () => void;
  onDone?: () => void;
  saveLabel?: string;
  removeLabel?: string;
  /** A check on the whole form: the message shows under it. */
  check?: (v: FormValues) => string | null;
  /** Something more to offer for what is typed now. */
  extra?: (v: FormValues) => React.ReactNode;
}> = ({ fields, values, onSave, onRemove, onDone, saveLabel = 'Save', removeLabel = 'Remove', check, extra }) => {
  const [v, setV] = useState(values);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    for (const f of fields) {
      const value = (v[f.key] ?? '').trim();
      if (!value) {
        if (f.optional) continue;
        return setProblem(`Add ${f.label.toLowerCase()}`);
      }
      if ((f.type === 'money' || f.type === 'number') && parseAmount(value) === null) return setProblem(`${f.label} needs a number`);
    }
    const wrong = check?.(v);
    if (wrong) return setProblem(wrong);
    onSave(v);
    onDone?.();
  };
  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {fields.map((f, i) => {
        const common = { id: `${id}${f.key}`, value: v[f.key] ?? '', placeholder: f.placeholder };
        const set = (value: string) => { setV((x) => ({ ...x, [f.key]: value })); setProblem(null); };
        return (
          <div key={f.key} className={f.half ? 'col-span-1 min-w-0' : 'col-span-2 min-w-0'}>
            <label htmlFor={common.id} className={cn(MUTED, 'mb-1 block text-[12px] leading-4')}>{f.label}</label>
            {f.type === 'select' ? (
              <Select {...common} options={(f.options ?? []).map((o) => (typeof o === 'string' ? { value: o, label: o } : o))} onChange={(e) => set(e.target.value)} />
            ) : f.type === 'area' ? (
              <Textarea {...common} rows={3} onChange={(e) => set(e.target.value)} />
            ) : (
              <Input {...common} autoFocus={i === 0} type={f.type === 'date' || f.type === 'time' ? f.type : 'text'} inputMode={f.type === 'money' || f.type === 'number' ? 'decimal' : undefined} className="h-9" onChange={(e) => set(e.target.value)} />
            )}
          </div>
        );
      })}
      {extra && <div className="col-span-2 empty:hidden">{extra(v)}</div>}
      {problem && <p role="alert" className={cn(TONE_TEXT.danger, 'col-span-2 m-0 text-[12px] leading-4')}>{problem}</p>}
      <div className="col-span-2 flex items-center justify-between gap-2 pt-0.5">
        {onRemove ? <Button type="button" size="sm" variant="ghost" onClick={() => { onRemove(); onDone?.(); }}>{removeLabel}</Button> : <span />}
        <Button type="submit" size="sm">{saveLabel}</Button>
      </div>
    </form>
  );
};

/** A row that opens its own small form. It is called what it shows; the whole line (words cut short too) is its title. */
export const EditableRow: React.FC<{ label: string; className?: string; children: React.ReactNode; form: (close: () => void) => React.ReactNode; align?: 'start' | 'center' | 'end' }> = ({ label, className, children, form, align = 'start' }) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" title={label} className={cn('-mx-1.5 w-[calc(100%+0.75rem)] min-w-0 px-1.5 text-left hover:bg-[var(--ds-hover)] data-[state=open]:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_ITEM, className)}>{children}</button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-80">{open && form(() => setOpen(false))}</PopoverContent>
    </Popover>
  );
};
/** A small button that opens a form ("Set a limit"). */
export const FormButton: React.FC<{ label: string; children?: React.ReactNode; icon?: React.ReactNode; form: (close: () => void) => React.ReactNode; className?: string }> = ({ label, children, icon, form, className }) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {children ? <Button size="sm" variant="ghost" className={className}>{icon}{children}</Button> : <IconButton size="sm" label={label} className={className}>{icon}</IconButton>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">{open && form(() => setOpen(false))}</PopoverContent>
    </Popover>
  );
};

/** A round tick with a full-size target. */
export const Tick: React.FC<{ on: boolean; label: string; onChange: (on: boolean) => void; className?: string }> = ({ on, label, onChange, className }) => (
  <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn('flex size-7 shrink-0 items-center justify-center', DENSITY.coarseSquare, RADIUS_CONTROL, FOCUS_ITEM, className)}>
    <span aria-hidden="true" className={cn('flex size-[18px] items-center justify-center rounded-full border', TRANSITION, on ? 'border-[var(--ds-ink)] bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : 'border-[var(--ds-control-border)]')}>
      {on && <Check className="ds-pop size-3" strokeWidth={3} />}
    </span>
  </button>
);
/** A checklist line: the tick, the words, and a remove that shows on hover or focus. */
export const TickRow: React.FC<{ on: boolean; text: string; detail?: React.ReactNode; onChange: (on: boolean) => void; onRemove?: () => void }> = ({ on, text, detail, onChange, onRemove }) => (
  <li className="group flex min-h-7 min-w-0 items-center gap-1.5">
    <Tick on={on} label={text} onChange={onChange} className="-ml-1.5" />
    <span className={cn(WRAP_TEXT, 'flex-1 text-[13px] leading-5', TRANSITION, on ? cn(MUTED, 'line-through') : INK)}>{text}</span>
    {detail !== undefined && <Quiet className="shrink-0">{detail}</Quiet>}
    {onRemove && <IconButton size="sm" label={`Remove ${text}`} onClick={onRemove} className={cn('can-hover:opacity-0 group-hover:opacity-100 focus-visible:opacity-100', TRANSITION)}><X /></IconButton>}
  </li>
);

// ------------------------------------------------------------------- marks ------

/** The marks beside money: never the first hue or a ramp, which are kept for controls and scales. */
export const MONEY_MARKS = ['fill-[var(--ds-hue-2)]', 'fill-[var(--ds-hue-6)]', 'fill-[var(--ds-hue-7)]', 'fill-[var(--ds-hue-3)]', 'fill-[var(--ds-hue-4)]', 'fill-[var(--ds-hue-5)]'] as const;
const OTHER_MARK = 'fill-[var(--ds-muted)]';
/** A category keeps its mark whatever its rank this month. */
export const CATEGORY_MARK: Record<string, string> = { 'Eating out': MONEY_MARKS[0], Food: MONEY_MARKS[0], Groceries: MONEY_MARKS[1], Housing: MONEY_MARKS[2], Stays: MONEY_MARKS[2], Transport: MONEY_MARKS[3], 'Getting around': MONEY_MARKS[3], Fun: MONEY_MARKS[4], 'Things to do': MONEY_MARKS[4], Shopping: MONEY_MARKS[5] };
export const markOf = (category: string): string => CATEGORY_MARK[category] ?? OTHER_MARK;

export const Swatch: React.FC<{ mark: string }> = ({ mark }) => (
  <svg aria-hidden="true" viewBox="0 0 8 8" className="size-2 shrink-0"><rect width="8" height="8" rx="2" className={mark} /></svg>
);
const TRACK = 'fill-[var(--ds-hairline)]';
/** How much of a limit is used. Past the limit the bar is full and the words say by how much. */
export const Meter: React.FC<{ share: number; mark?: string; label?: string; className?: string }> = ({ share, mark = MONEY_MARKS[0], label, className }) => {
  const w = Math.max(0, Math.min(1, share)) * 100;
  return (
    <svg {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} className={cn('block h-1.5 w-full overflow-hidden rounded-full', className)}>
      <rect width="100%" height="100%" className={TRACK} />
      {w > 0 && <rect width={`${Math.max(w, 1.5)}%`} height="100%" rx="3" className={cn(mark, 'transition-[width] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none')} />}
    </svg>
  );
};
/** One bar split into parts, largest first, with a thin gap between them. */
export const SplitBar: React.FC<{ parts: { key: string; share: number; mark: string }[]; label: string }> = ({ parts, label }) => {
  let x = 0;
  return (
    <svg role="img" aria-label={label} className="block h-2.5 w-full overflow-hidden rounded-full">
      <rect width="100%" height="100%" className={TRACK} />
      {parts.map((p) => {
        const at = x;
        x += p.share * 100;
        return <rect key={p.key} x={`${at}%`} width={`${Math.max(0.6, p.share * 100 - 0.5)}%`} height="100%" className={p.mark} />;
      })}
    </svg>
  );
};
/** A column a day. The label lists the total and the tallest day for readers who cannot see it. */
export const DayColumns: React.FC<{ values: readonly number[]; upTo?: number; mark?: string; label: string; title?: (i: number) => string; className?: string }> = ({ values, upTo = values.length, mark = MONEY_MARKS[0], label, title, className }) => {
  // One rent payment would flatten every other day, so a day far above the rest is cut and shown as cut.
  const spent = values.filter((v) => v > 0).sort((a, b) => b - a);
  const usual = spent[Math.min(spent.length - 1, Math.floor(spent.length * 0.15))] ?? 0;
  const max = Math.max(spent[0] > usual * 2.5 ? usual * 1.5 : (spent[0] ?? 0), 0.01);
  const step = 100 / values.length;
  return (
    <svg role="img" aria-label={label} preserveAspectRatio="none" viewBox="0 0 100 40" className={cn('block w-full', className)}>
      {values.map((v, i) => {
        const cut = v > max;
        const h = cut ? 40 : v > 0 ? Math.max(1.6, (v / max) * 34) : 0.8;
        const x = i * step + step * 0.14;
        return (
          <g key={i} opacity={i < upTo ? 1 : 0.45}>
            <rect x={x} width={step * 0.72} y={40 - h} height={h} className={v > 0 ? mark : 'fill-[var(--ds-hairline)]'}>{title && <title>{title(i)}</title>}</rect>
            {cut && <path d={`M${x - 0.4} 7.4 l${step * 0.72 + 0.8} -2.6 v1.8 l-${step * 0.72 + 0.8} 2.6 z`} className="fill-[var(--ds-surface)]" />}
          </g>
        );
      })}
    </svg>
  );
};

/** Show the first rows, then more on request: a year of card payments must not be drawn at once. */
export const usePaged = <T,>(list: readonly T[], step = 60): { shown: readonly T[]; more: number; showMore: () => void } => {
  const [n, setN] = useState(step);
  const shown = useMemo(() => list.slice(0, n), [list, n]);
  return { shown, more: Math.max(0, list.length - n), showMore: () => setN((x) => x + step * 2) };
};
export const MoreRows: React.FC<{ more: number; onMore: () => void }> = ({ more, onMore }) => (more > 0 ? <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={onMore}>{`Show more (${more} left)`}</Button> : null);
