// Paste, drop or pick anything and see it as rows before a single one is added. All of it is read on this device.
import React, { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, FileUp, Lock } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogTitle, Segmented, Select, Textarea, toast } from '../../../ds';
import { HAIRLINE, HEADING, INK, MUTED, RADIUS_CONTROL, TONE_TEXT, TRANSITION, WRAP_TEXT } from '../../studioDesign';
import type { Dataset, DatasetKind, DatasetShapes, TripData } from '../../../../shared/board/data/types';
import { blankData } from '../../../../shared/board/data/shapes';
import { addDays, dayOf, shortDay } from '../../../../shared/board/data/dates';
import type { ColumnMap, ColumnRole, ImportChoices, ImportResult } from '../../../../shared/board/import/types';
import { detect, readAs, type Guess } from '../../../../shared/board/import/read';
import { createDataset, defaultDataset, getDataset, loadDatasets, newRowId, patchDataset, undoDatasetChange, useDatasets } from '../../../../services/board/datasets';
import { commitOps } from '../../../../services/board/commit';
import { getDashboard } from '../../../../services/customDashboards';
import type { ImportSheetProps } from '../slots';
import { DatasetPreviewContext } from '../data/parts';
import { PERSONAL_TILES } from '../data/personalTiles';
import { readFileText } from './readFile';

const KINDS: { kind: DatasetKind; label: string; from: string; example: string }[] = [
  { kind: 'ledger', label: 'Money', from: 'Bank or card file', example: 'Download transactions as CSV from your bank' },
  { kind: 'trip', label: 'Trip', from: 'Booking emails', example: 'Copy the whole email or itinerary' },
  { kind: 'study', label: 'Study', from: 'Syllabus or flashcards', example: 'Copy the page with the dates, or front and back pairs' },
  { kind: 'kitchen', label: 'Kitchen', from: 'Recipe', example: 'Copy it from any page, story included' },
  { kind: 'holdings', label: 'Holdings', from: 'Broker positions', example: 'Download positions as CSV' },
  { kind: 'pad', label: 'Checklist', from: 'Any list', example: 'One thing on each line' }
];
const LABEL = Object.fromEntries(KINDS.map((k) => [k.kind, k.label])) as Record<DatasetKind, string>;
const ROLE_WORDS: Record<ColumnRole, string> = { date: 'Date', payee: 'Payee', amount: 'Amount', debit: 'Money out', credit: 'Money in', type: 'In or out', category: 'Category', note: 'Note', symbol: 'Symbol', shares: 'Shares', cost: 'Cost', name: 'Name' };
const NUMBERS = new Set(['Amount', 'Shares', 'Cost each', 'Worth']);

/** A trip import joins a trip it overlaps; anything else joins the dataset the board already shows. */
const targetFor = (kind: DatasetKind, result: ImportResult | null, boardId: string | null, sets: readonly Dataset[]): string => {
  const tools = new Set(PERSONAL_TILES.filter((t) => t.kind === kind).map((t) => t.tool));
  const bound = boardId ? getDashboard(boardId)?.tiles.find((t) => tools.has(t.tool) && t.datasetId && getDataset(t.datasetId))?.datasetId : undefined;
  if (kind === 'trip' && result?.from) {
    const meets = sets.find((d) => { const t = d.data as TripData; return !t.start || (t.start <= addDays(result.to ?? result.from!, 1) && addDays(t.end || t.start, 1) >= result.from!); });
    return meets?.id ?? 'new';
  }
  return bound ?? defaultDataset(kind)?.id ?? 'new';
};

export const ImportSheet: React.FC<ImportSheetProps> = ({ open, boardId, kind, initialText, initialFile, onClose, onDone }) => (
  <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent size="lg" className="flex max-h-[min(46rem,calc(100dvh-1.5rem))] flex-col gap-0 p-0" closeLabel="Close">
      {open && <Inside boardId={boardId} kind={kind} initialText={initialText} initialFile={initialFile} onClose={onClose} onDone={onDone} />}
    </DialogContent>
  </Dialog>
);

interface Source { text: string; name?: string }
const Inside: React.FC<Omit<ImportSheetProps, 'open'>> = ({ boardId, kind: wanted, initialText, initialFile, onClose, onDone }) => {
  const [typed, setTyped] = useState('');
  const [source, setSource] = useState<Source | null>(() => (initialText?.trim() ? { text: initialText } : null));
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setReading(true);
    const got = await readFileText(file);
    setReading(false);
    if (got.ok) setSource({ text: got.text, name: file.name });
    else setProblem((got as { say: string }).say);
  };
  const first = useRef(take);
  useEffect(() => { void loadDatasets(); if (initialFile) void first.current(initialFile); }, [initialFile]);

  if (source) return <CheckStep source={source} wanted={wanted} boardId={boardId} onBack={() => { setTyped(source.name ? '' : source.text); setSource(null); }} onClose={onClose} onDone={onDone} />;
  const read = (text: string) => { if (text.trim()) setSource({ text }); };
  const own = KINDS.find((k) => k.kind === wanted);
  return (
    <div className="flex min-h-0 flex-1 flex-col"
      onDragEnter={(e) => { e.preventDefault(); setOver(true); }} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void take(file);
        else read(e.dataTransfer.getData('text/plain'));
      }}>
      <Head title={own ? `Add to ${own.label.toLowerCase()}` : 'Add your own data'} line="Paste it, drop a file, or pick one. You check every row before it is added." />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <div className={cn('flex flex-col gap-2 border border-dashed p-2', RADIUS_CONTROL, TRANSITION, over ? 'border-[var(--ds-ink)] bg-[var(--ds-hover)]' : 'border-[var(--ds-hairline)]')}>
          <Textarea ref={area} autoFocus value={typed} rows={6} aria-label="Paste here" placeholder={own ? `Paste here. ${own.example}.` : 'Paste a bank export, a booking email, a syllabus, a recipe or a list'}
            className="min-h-32 resize-none border-0 bg-transparent shadow-none"
            onChange={(e) => { setTyped(e.target.value); setProblem(null); }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text/plain');
              const file = e.clipboardData.files[0];
              if (!text && file) { e.preventDefault(); void take(file); return; }
              if (!typed.trim() && text.split('\n').filter((l) => l.trim()).length > 1) { e.preventDefault(); read(text); }
            }} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={reading} onClick={() => input.current?.click()}><FileUp />{reading ? 'Reading' : 'Choose a file'}</Button>
            <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label="Choose a file" accept=".csv,.tsv,.txt,.ics,.md,text/*" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
            <span className={cn(MUTED, 'text-[12px] coarse:hidden')}>{over ? 'Let go to read it' : 'or drop one here'}</span>
            <Button size="sm" className="ml-auto" disabled={!typed.trim()} onClick={() => read(typed)}>Read it</Button>
          </div>
        </div>
        {problem && <p role="alert" className={cn(TONE_TEXT.danger, WRAP_TEXT, 'm-0 text-[13px] leading-5')}>{problem}</p>}
        {!own && (
          <ul className="m-0 grid list-none gap-x-6 gap-y-3 p-0 medium:grid-cols-2" aria-label="What can be read">
            {KINDS.map((k) => <li key={k.kind} className="min-w-0"><span className={cn(INK, 'block text-[13px] font-medium leading-5')}>{k.from}</span><span className={cn(MUTED, 'block text-[12px] leading-4')}>{k.example}</span></li>)}
          </ul>
        )}
      </div>
      <Foot />
    </div>
  );
};

const Head: React.FC<{ title: string; line: React.ReactNode; onBack?: () => void }> = ({ title, line, onBack }) => (
  <div className="flex shrink-0 items-start gap-2 border-b border-[var(--ds-hairline)] py-3.5 pl-5 pr-14">
    {onBack && <Button size="sm" variant="ghost" aria-label="Back" className="-ml-2 px-2" onClick={onBack}><ArrowLeft /></Button>}
    <div className="min-w-0"><DialogTitle className={cn(HEADING, 'text-base leading-6')}>{title}</DialogTitle><DialogDescription className={cn(MUTED, 'm-0 text-[13px] leading-5')}>{line}</DialogDescription></div>
  </div>
);
const Foot: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--ds-hairline)] px-5 py-3">
    <span className={cn(MUTED, 'inline-flex items-center gap-1.5 text-[12px] leading-4')}><Lock aria-hidden="true" className="size-3.5" />Read on this device. Nothing is sent.</span>
    {children}
  </div>
);

// ------------------------------------------------------------------ check ------

const CheckStep: React.FC<{ source: Source; wanted?: DatasetKind; boardId: string | null; onBack: () => void; onClose: () => void; onDone: ImportSheetProps['onDone'] }> = ({ source, wanted, boardId, onBack, onClose, onDone }) => {
  const today = dayOf(new Date());
  const guesses = useMemo(() => detect(source.text, today), [source.text, today]);
  // The tile that asked decides, unless the text is plainly something else.
  const [kind, setKind] = useState<DatasetKind>(() => {
    const top = guesses[0];
    const mine = guesses.find((g) => g.kind === wanted);
    if (wanted && (mine ? mine.confidence >= 0.3 : !top || top.confidence < 0.9)) return wanted;
    return top?.kind ?? wanted ?? 'pad';
  });
  const guess: Guess | undefined = guesses.find((g) => g.kind === kind);
  const saved = useDatasets(kind) as Dataset[];
  // In the gallery the rows go to the samples on the page, never to the person's own data.
  const preview = useContext(DatasetPreviewContext);
  const sample = preview?.read(kind);
  const sets = useMemo(() => (preview ? (sample ? [sample] : []) : saved), [preview, sample, saved]);
  const [choices, setChoices] = useState<ImportChoices>({});
  const [picked, setPicked] = useState<string | null>(null);
  const current = (picked && picked !== 'new' ? sets.find((d) => d.id === picked) : null) ?? (preview ? sample : defaultDataset(kind));
  const currency = kind === 'ledger' || kind === 'holdings' ? ((current?.data as { currency?: string } | undefined)?.currency ?? localCurrency()) : localCurrency();
  const result = useMemo(() => readAs(kind, source.text, { today, newId: newRowId, currency, choices, current: current?.data }, { fileName: source.name, format: guess?.format }), [kind, source, today, currency, choices, current, guess?.format]);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [showLeft, setShowLeft] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const leftId = useId();
  const into = picked ?? (preview ? sample?.id ?? 'new' : targetFor(kind, result, boardId, sets));
  const target = sets.find((d) => d.id === into);
  const isOn = (id: string, off?: boolean) => flipped.has(id) === !!off;
  const leaveOut = useMemo(() => new Set((result?.rows ?? []).filter((r) => flipped.has(r.id) !== !!r.off).map((r) => r.id)), [result, flipped]);
  // Worked out before adding, so the button says exactly what it will do.
  const plan = useMemo(() => (result ? result.apply((target?.data ?? blankData(kind, currency)) as DatasetShapes[DatasetKind], leaveOut) : null), [result, target, kind, currency, leaveOut]);
  const change = (next: DatasetKind) => { setKind(next); setChoices({}); setFlipped(new Set()); setPicked(null); setAll(false); };

  const add = () => {
    if (!result || !plan?.added) return;
    if (preview) {
      const before = sample?.data;
      preview.write(kind, plan.data);
      toast({ title: `Added ${plan.added}`, action: { label: 'Undo', onClick: () => preview.write(kind, before ?? blankData(kind)) } });
      onDone(sample?.id ?? kind, kind);
      return onClose();
    }
    const sourceOf = { type: source.name ? 'file' : 'paste', ...(source.name ? { name: source.name } : {}), at: new Date().toISOString() } as Dataset['source'];
    let id = into;
    let undo: string | null = null;
    if (target) undo = patchDataset(target.id, (d) => result.apply(d as DatasetShapes[DatasetKind], leaveOut).data as DatasetShapes[DatasetKind], `Added ${plan.added} from ${source.name ?? 'a paste'}`, { source: sourceOf })?.id ?? null;
    else {
      const other = sets.length > 0;
      const made = createDataset(kind, { title: result.title, data: plan.data as DatasetShapes[DatasetKind], source: sourceOf });
      id = made.dataset.id;
      undo = made.entry.id;
      // With more than one of a kind, this board's tiles should show the one just added.
      if (boardId && other) {
        const tools = new Set(PERSONAL_TILES.filter((t) => t.kind === kind).map((t) => t.tool));
        const tiles = getDashboard(boardId)?.tiles.filter((t) => tools.has(t.tool) && !t.datasetId) ?? [];
        if (tiles.length) commitOps(boardId, tiles.map((t) => ({ op: 'update' as const, tileId: t.id, datasetId: id })), { by: 'you', label: `Showing ${made.dataset.title}` });
      }
    }
    toast({ title: `Added ${plan.added}${plan.already ? `. ${plan.already} were already there` : ''}`, ...(undo ? { action: { label: 'Undo', onClick: () => void undoDatasetChange(undo) } } : {}) });
    onDone(id, kind);
    onClose();
  };

  const kindPick = <Select size="sm" aria-label="What this is" wrapperClassName="w-36" value={kind} onChange={(e) => change(e.target.value as DatasetKind)} options={KINDS.map((k) => ({ value: k.kind, label: k.label }))} />;
  if (!result) {
    return (
      <>
        <Head title="Nothing to add yet" line={source.name ?? 'What you pasted'} onBack={onBack} />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
          <p className={cn(INK, WRAP_TEXT, 'm-0 text-sm leading-6')}>{EMPTY_WORDS[kind] ?? 'No rows were found in this.'}</p>
          <div className="flex items-center gap-2 text-[13px]"><span className={MUTED}>Read it as</span>{kindPick}</div>
          <pre className={cn(RADIUS_CONTROL, MUTED, 'm-0 max-h-40 overflow-auto whitespace-pre-wrap bg-[var(--ds-well)] p-3 font-mono text-[12px] leading-4 [overflow-wrap:anywhere]')}>{source.text.slice(0, 900)}</pre>
        </div>
        <Foot><Button size="sm" variant="outline" className="ml-auto" onClick={onBack}>Try something else</Button></Foot>
      </>
    );
  }
  const rows = result.rows;
  const shown = all ? rows.slice(0, 400) : rows.slice(0, 8);
  const range = result.from ? (result.to && result.to !== result.from ? `, ${shortDay(result.from)} to ${shortDay(result.to)}` : `, ${shortDay(result.from)}`) : '';
  const waiting = result.ask.order || result.ask.flip;
  return (
    <>
      <Head title={`${result.count}${range}`} line={source.name ? `From ${source.name}` : 'From what you pasted'} onBack={onBack} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-5">
          <span className="flex items-center gap-2"><span className={MUTED}>This is</span>{kindPick}</span>
          {(sets.length > 0) && <span className="flex min-w-0 items-center gap-2"><span className={MUTED}>Add to</span><Select size="sm" aria-label="Add to" wrapperClassName="w-44" value={into} onChange={(e) => setPicked(e.target.value)} options={[...sets.map((d) => ({ value: d.id, label: d.title })), { value: 'new', label: result.title ? `New: ${result.title}` : 'A new one' }]} /></span>}
        </div>
        {waiting && (
          <div className={cn(RADIUS_CONTROL, HAIRLINE, 'flex flex-col gap-3 bg-[var(--ds-well)] p-3')}>
            {result.ask.order && <Ask words="Which date is 03/04?"><Segmented size="sm" label="Which date is 03/04?" value={result.choices.order ?? 'mdy'} onChange={(v) => setChoices((c) => ({ ...c, order: v as 'mdy' | 'dmy' }))} options={[{ value: 'mdy', label: 'March 4' }, { value: 'dmy', label: '3 April' }]} /></Ask>}
            {result.ask.flip && <Ask words="In this file, a purchase is written as"><Segmented size="sm" label="How purchases are written" value={result.choices.flip ? 'plus' : 'minus'} onChange={(v) => setChoices((c) => ({ ...c, flip: v === 'plus' }))} options={[{ value: 'minus', label: '\u221212.50' }, { value: 'plus', label: '12.50' }]} /></Ask>}
          </div>
        )}
        {result.note && <p className={cn(MUTED, WRAP_TEXT, 'm-0 text-[13px] leading-5')}>{result.note}</p>}
        <div role="region" aria-label="Rows found" tabIndex={0} className={cn(RADIUS_CONTROL, HAIRLINE, 'shrink-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ds-ring)]')}>
          <table className="w-full border-collapse text-left text-[13px] leading-5">
            <thead><tr className={cn(MUTED, 'text-[12px]')}><th className="w-9 py-1.5 pl-3"><span className="sr-only">Add</span></th>{result.headings.map((h) => <th key={h} scope="col" className={cn('px-2 py-1.5 font-medium', NUMBERS.has(h) && 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.map((r) => {
                const on = isOn(r.id, r.off);
                return (
                  <tr key={r.id} className={cn('border-t border-[var(--ds-hairline)]', !on && 'opacity-50')}>
                    <td className="py-1 pl-3 align-middle"><Checkbox checked={on} aria-label={`Add ${r.cells.filter(Boolean).slice(0, 2).join(', ')}`} onCheckedChange={() => setFlipped((s) => { const n = new Set(s); if (!n.delete(r.id)) n.add(r.id); return n; })} /></td>
                    {r.cells.map((c, i) => <td key={i} className={cn('max-w-[15rem] truncate px-2 py-1', NUMBERS.has(result.headings[i]) ? cn(INK, 'text-right tabular-nums') : i === 0 ? cn(MUTED, 'whitespace-nowrap') : INK)}>{c}{r.check && i === r.cells.length - 1 && <span className={cn(INK, 'pl-2 font-medium')}>Check this</span>}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > 8 && <Button size="sm" variant="ghost" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>}
        {all && rows.length > 400 && <p className={cn(MUTED, 'm-0 text-[12px]')}>{`The first 400 are shown. The other ${rows.length - 400} are added too.`}</p>}
        {result.table && (
          <Fold open={showColumns} onToggle={() => setShowColumns(!showColumns)} label="Columns are wrong">
            <div className="grid grid-cols-2 gap-2 medium:grid-cols-3">
              {result.table.roles.map((role) => (
                <label key={role} className="min-w-0"><span className={cn(MUTED, 'mb-1 block text-[12px] leading-4')}>{ROLE_WORDS[role]}</span>
                  <Select size="sm" value={String(result.table!.map[role] ?? '')} onChange={(e) => { const map: ColumnMap = { ...result.table!.map }; if (e.target.value === '') delete map[role]; else map[role] = Number(e.target.value); setChoices((c) => ({ ...c, columns: map })); }} options={[{ value: '', label: 'Not in the file' }, ...result.table!.header.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))]} />
                </label>
              ))}
            </div>
          </Fold>
        )}
        {result.skipped.length > 0 && (
          <Fold id={leftId} open={showLeft} onToggle={() => setShowLeft(!showLeft)} label={`${result.skipped.length} ${result.skipped.length === 1 ? 'line' : 'lines'} left out`}>
            <ul className="m-0 list-none p-0">
              {result.skipped.slice(0, 60).map((s, i) => <li key={i} className="flex min-w-0 flex-col py-1 text-[12px] leading-4"><span className={INK}>{s.why}</span><span className={cn(MUTED, 'truncate')}>{`Line ${s.line}: ${s.text}`}</span></li>)}
              {result.skipped.length > 60 && <li className={cn(MUTED, 'py-1 text-[12px]')}>{`And ${result.skipped.length - 60} more`}</li>}
            </ul>
          </Fold>
        )}
      </div>
      <Foot>
        <span aria-live="polite" className={cn(MUTED, 'ml-auto text-[12px]')}>{plan?.already ? `${plan.already} already there` : ''}</span>
        <Button disabled={!plan?.added} onClick={add}>{plan?.added ? `Add ${plan.added}` : plan?.already ? 'All there already' : 'Nothing picked'}</Button>
      </Foot>
    </>
  );
};

const EMPTY_WORDS: Partial<Record<DatasetKind, string>> = {
  ledger: 'No payments were found. A bank file needs a date and an amount on each line.',
  trip: 'No dates were found. Paste the part with the days and times.',
  study: 'No due dates or cards were found. Dates like Oct 14, or lines like front = back, can be read.',
  kitchen: 'No ingredients were found. Paste the part with the amounts.',
  holdings: 'No symbols and shares were found. Use the positions export, not the activity one.'
};
const localCurrency = (): string => {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region ?? '';
    return ({ US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', IN: 'INR', JP: 'JPY', CH: 'CHF', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR', PT: 'EUR', AT: 'EUR', BE: 'EUR', FI: 'EUR', GR: 'EUR', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', BR: 'BRL', MX: 'MXN', NZ: 'NZD', SG: 'SGD' } as Record<string, string>)[region] ?? 'USD';
  } catch { return 'USD'; }
};
const Ask: React.FC<{ words: string; children: React.ReactNode }> = ({ words, children }) => <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><span className={cn(INK, 'text-[13px] leading-5')}>{words}</span>{children}</div>;
const Fold: React.FC<{ id?: string; open: boolean; onToggle: () => void; label: string; children: React.ReactNode }> = ({ id, open, onToggle, label, children }) => (
  <div className="shrink-0">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className={cn(MUTED, TRANSITION, 'inline-flex items-center gap-1 text-[13px] leading-6 hover:text-[var(--ds-ink)] coarse:min-h-11')}><ChevronDown aria-hidden="true" className={cn('size-3.5', TRANSITION, !open && '-rotate-90')} />{label}</button>
    {open && <div id={id} className="pt-2">{children}</div>}
  </div>
);
