// What the person owns, priced by symbol. Shares, cost and totals are worked out here and never sent. A record, not a broker.
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ChartPie, RefreshCw } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { IconButton } from '../../../ds';
import { CLIP_TEXT, INK, MUTED } from '../../studioDesign';
import { refreshArtifact } from '../../../../services/chatApi';
import type { PortfolioArtifact } from '../../../../apiTypes';
import type { HoldingsData } from '../../../../shared/board/data/types';
import { parseLot, positions, type Quote } from '../../../../shared/board/data/life';
import { money, parseAmount } from '../../../../shared/board/data/money';
import { clock } from '../../../../shared/board/data/dates';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { useTileSays } from './tileSays';
import { AddBar, DatasetPreviewContext, EditableRow, Figure, HeadWithAdd, MONEY_MARKS, Quiet, RowForm, SplitBar, Swatch, TileCard, TileEmpty, ELSEWHERE_WORDS, TileLoading, TileScroll, TileSmall, hhmm, isTall, usePersonalData, type AddSpec, type PersonalData } from './parts';

type Holdings = PersonalData<'holdings'> & { data: HoldingsData };
interface Prices { quotes: Record<string, Quote>; at: number; failed?: boolean }
const STALE = 5 * 60_000;
let held: { key: string; prices: Prices } | null = null;

/** Only the symbols go out: not how many, not what was paid. */
const readPrices = async (symbols: readonly string[]): Promise<Prices> => {
  const res = await refreshArtifact('build_portfolio', { holdings: symbols.map((symbol) => ({ symbol })) });
  const list = (res.artifacts.find((a) => a.type === 'portfolio')?.data as PortfolioArtifact | undefined)?.positions ?? [];
  const quotes: Record<string, Quote> = {};
  for (const p of list) if (Number.isFinite(p.price)) quotes[p.symbol.toUpperCase()] = { price: p.price, currency: p.currency, changePct: p.changePercent, name: p.name };
  return { quotes, at: Date.now(), failed: !list.length };
};
/** Prices for the gallery, which asks nobody. */
export const HoldingsPreviewContext = React.createContext<Record<string, Quote> | null>(null);

const usePrices = (symbols: readonly string[]) => {
  const sample = useContext(HoldingsPreviewContext);
  const preview = useContext(DatasetPreviewContext);
  const key = symbols.join(',');
  const [prices, setPrices] = useState<Prices | null>(() => (held?.key === key ? held.prices : null));
  const [busy, setBusy] = useState(false);
  const off = !!sample || !!preview || !key;
  const load = useCallback((force: boolean) => {
    if (off) return;
    if (!force && held?.key === key && Date.now() - held.prices.at < STALE) return setPrices(held.prices);
    setBusy(true);
    readPrices(key.split(',')).then((p) => { held = { key, prices: p }; setPrices(p); }).catch(() => setPrices((p) => (p ? { ...p, failed: true } : { quotes: {}, at: Date.now(), failed: true }))).finally(() => setBusy(false));
  }, [key, off]);
  useEffect(() => {
    load(false);
    const back = () => { if (!document.hidden) load(false); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);
  return { prices: sample ? { quotes: sample, at: Date.now() } : prices, busy, reload: () => load(true) };
};

const lotAdd = (h: PersonalData<'holdings'>): AddSpec => ({
  label: 'Add a holding', placeholder: '10 AAPL at 150', hint: 'Give the shares and the symbol, like 10 AAPL at 150', onMany: h.openImport,
  preview: (text) => { const l = parseLot(text); return l && `${l.shares} ${l.symbol}${l.costPerShare ? ` at ${l.costPerShare}` : ''}`; },
  add: (text) => { const l = parseLot(text); if (l) h.edit((d) => ({ ...d, lots: [...d.lots, { id: newRowId('l'), ...l }] }), `Added ${l.symbol}`, { say: `Added ${l.symbol}` }); }
});
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${Math.abs(n).toFixed(1)}%`;

const View: React.FC<{ h: Holdings; view: string; tileId: string }> = ({ h, view, tileId }) => {
  const { data: d } = h;
  const cur = d.currency;
  const symbols = useMemo(() => [...new Set(d.lots.map((l) => l.symbol))].sort(), [d.lots]);
  const { prices, busy, reload } = usePrices(symbols);
  // A price in another currency cannot be added up without a rate, so it is listed and left out of the total.
  const quotes = useMemo(() => Object.fromEntries(Object.entries(prices?.quotes ?? {}).filter(([, q]) => !q.currency || q.currency === cur)), [prices, cur]);
  const list = useMemo(() => positions(d, quotes), [d, quotes]);
  const priced = list.filter((p) => p.value !== undefined);
  const total = priced.reduce((s, p) => s + p.value!, 0);
  const day = priced.reduce((s, p) => s + (p.dayChange ?? 0), 0);
  const costed = priced.filter((p) => p.gain !== undefined);
  const gain = costed.reduce((s, p) => s + p.gain!, 0);
  const cost = costed.reduce((s, p) => s + p.cost!, 0);
  const out = list.length - priced.length;
  const when = prices && priced.length ? `Prices from ${clock(hhmm(new Date(prices.at)))}` : '';
  const facts = [
    priced.length ? `${money(day, cur, { sign: true, whole: true })} today` : busy ? 'Getting prices' : prices?.failed ? 'No prices right now' : '',
    costed.length ? `${money(gain, cur, { sign: true, whole: true })} (${pct(cost ? (gain / cost) * 100 : 0)}) since you bought` : '',
    out && priced.length ? `${out} without a price in ${cur}, left out of the total` : ''
  ].filter(Boolean);
  const figure = priced.length ? money(total, cur, { whole: true }) : `${list.length} ${list.length === 1 ? 'holding' : 'holdings'}`;
  // A total with a holding missing would be wrong, so nothing is said until every one has a price.
  const before = total - day;
  useTileSays(tileId, priced.length && !out ? {
    headline: `Your holdings are at ${money(total, cur, { whole: true })}`, value: total, unit: cur, state: 'ok', urgency: 0, ...(before > 0 ? { changePct: (day / before) * 100 } : {})
  } : null);
  if (h.size === 's') return <TileSmall label="Holdings" over="Holdings" unsaved={h.unsaved} figure={figure} line={facts[0] ?? when} />;
  const tall = isTall(h.size);
  const marks = list.map((p, i) => ({ ...p, mark: i < MONEY_MARKS.length ? MONEY_MARKS[i] : 'fill-[var(--ds-ink-faint)]' }));
  const again = <IconButton size="sm" label="Check prices again" disabled={busy} onClick={reload}><RefreshCw className={busy ? 'motion-safe:animate-spin' : undefined} /></IconButton>;
  const row = (p: (typeof marks)[number]) => (
    <li key={p.symbol}>
      <EditableRow label={`${p.symbol}, ${p.shares} shares. Edit`} className="flex min-w-0 items-center gap-2 py-1 text-[13px] leading-5" form={(close) => <LotForm h={h} symbol={p.symbol} close={close} />}>
        <Swatch mark={p.mark} />
        <span className={cn(INK, 'shrink-0 font-medium')}>{p.symbol}</span>
        <Quiet className="min-w-0 truncate">{tall && p.name ? p.name : `${p.shares} shares`}</Quiet>
        {tall && <Quiet className="ml-auto shrink-0 tabular-nums">{p.shares}{p.price !== undefined && ` at ${money(p.price, cur)}`}</Quiet>}
        <span className={cn(INK, 'shrink-0 tabular-nums', tall ? 'w-20 text-right' : 'ml-auto')}>{p.value === undefined ? 'No price' : money(p.value, cur, { whole: true })}</span>
        {tall && <span className={cn(MUTED, 'w-14 shrink-0 text-right text-[12px] tabular-nums')}>{p.gainPct === undefined ? '' : pct(p.gainPct)}</span>}
      </EditableRow>
    </li>
  );
  return (
    <TileCard label="Holdings" unsaved={h.unsaved}>
      <HeadWithAdd title="Holdings" meta={when} add={tall ? undefined : lotAdd(h)}>{again}</HeadWithAdd>
      {(tall || view !== 'lots') && (
        <div className={cn('grid shrink-0 px-3.5', tall ? 'gap-2 pb-2' : 'min-h-0 flex-1 grid-cols-2 items-start gap-4 pb-3')}>
          <div className="min-w-0"><Figure className="block truncate">{figure}</Figure><Quiet className="line-clamp-2">{(tall ? facts : facts.slice(0, 2)).join('. ')}</Quiet></div>
          {tall ? priced.length > 1 && <SplitBar parts={marks.filter((p) => p.share).map((p) => ({ key: p.symbol, share: p.share!, mark: p.mark }))} label={`Split: ${priced.map((p) => `${p.symbol} ${Math.round((p.share ?? 0) * 100)}%`).join(', ')}`} />
            : <ul className="m-0 flex list-none flex-col gap-1 p-0 pt-1">{marks.slice(0, 3).map((p) => <li key={p.symbol} className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4"><Swatch mark={p.mark} /><span className={cn(INK, CLIP_TEXT)}>{p.symbol}</span><span className={cn(MUTED, 'ml-auto shrink-0 tabular-nums')}>{p.share !== undefined ? `${Math.round(p.share * 100)}%` : `${p.shares}`}</span></li>)}</ul>}
        </div>
      )}
      {(tall || view === 'lots') && <TileScroll className={tall ? '' : 'pb-1.5'}><ul className="m-0 list-none p-0">{(tall ? marks : marks.slice(0, 3)).map(row)}</ul></TileScroll>}
      {tall && <AddBar spec={lotAdd(h)} onImport={() => h.openImport()} importLabel="Add a file from your broker" />}
    </TileCard>
  );
};
/** One symbol at a time: its shares and what was paid. Several buys show as one until they are changed here. */
const LotForm: React.FC<{ h: Holdings; symbol: string; close: () => void }> = ({ h, symbol, close }) => {
  const lots = h.data.lots.filter((l) => l.symbol === symbol);
  const shares = lots.reduce((s, l) => s + l.shares, 0);
  const paid = lots.every((l) => l.costPerShare !== undefined) ? lots.reduce((s, l) => s + l.shares * (l.costPerShare ?? 0), 0) / (shares || 1) : null;
  return (
    <RowForm onDone={close} fields={[{ key: 'shares', label: 'Shares', type: 'number', half: true }, { key: 'cost', label: 'Paid per share', type: 'money', half: true, optional: true }]} values={{ shares: String(shares), cost: paid === null ? '' : String(Math.round(paid * 1e4) / 1e4) }}
      check={(v) => ((parseAmount(v.shares) ?? 0) > 0 ? null : 'Shares must be more than zero')}
      onSave={(v) => h.edit((d) => { const first = d.lots.find((l) => l.symbol === symbol)!; return { ...d, lots: [...d.lots.filter((l) => l.symbol !== symbol), { ...first, shares: parseAmount(v.shares) ?? shares, costPerShare: parseAmount(v.cost) ?? undefined }] }; }, `Changed ${symbol}`, { say: `Changed ${symbol}` })}
      onRemove={() => h.edit((d) => ({ ...d, lots: d.lots.filter((l) => l.symbol !== symbol) }), `Removed ${symbol}`, { say: `Removed ${symbol}` })} />
  );
};

export const HoldingsTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const h = usePersonalData('holdings', props);
  if (h.status === 'loading') return <TileLoading size={h.size} label="Holdings" />;
  if (h.empty || !h.data) return <TileEmpty size={h.size} label="Holdings" icon={<ChartPie />} waiting={h.waiting} unsaved={h.unsaved} title="What do you hold?" line="Type shares and a symbol, or add a file from your broker. It is a record only: nothing is bought or sold here." {...(h.elsewhere ? ELSEWHERE_WORDS : {})} add={lotAdd(h)} onImport={() => h.openImport()} importLabel="Add a file from your broker" />;
  return <View h={h as Holdings} tileId={props.tile.id} view={props.view} />;
};
