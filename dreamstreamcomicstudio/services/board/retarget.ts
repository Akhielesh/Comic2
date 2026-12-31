// "Make this about Lisbon": point a whole board at a new subject. Works out what the board is about now, then
// swaps it wherever a tile asks about it. Returns null when that is not clear, so nothing is half-changed.
import type { Board, BoardOp, BoardTile } from '../../shared/board/types';
import { isPersonalTool, sendsContent } from '../../shared/board/tileKinds';
import { cryptoOf } from '../widgetIntent';
import { resolveKnownSymbol, symbolName } from '../symbolResolve';
import { currencyOfPlace, isKnownPlace } from './places';
import { properCase } from './tileSpecs';

type SubjectKind = 'place' | 'asset' | 'topic';
export interface BoardSubject {
  kind: SubjectKind;
  /** "Lisbon", "NVIDIA", "AI chips". */
  name: string;
}

const lower = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();
const head = (place: string) => place.split(',')[0].trim();
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

interface Mention {
  tileId: string;
  kind: SubjectKind;
  name: string;
  key: string;
}

/** What each tile is about, read from its arguments only. */
const mentions = (t: BoardTile): Mention[] => {
  const out: Mention[] = [];
  const add = (kind: SubjectKind, name: string, key = lower(name)) => {
    if (key && !out.some((m) => m.kind === kind && m.key === key)) out.push({ tileId: t.id, kind, name, key });
  };
  const a = t.args;
  if (text(a.location)) add('place', head(text(a.location)));
  if (text(a.near)) add('place', head(text(a.near)));
  if (Array.isArray(a.places) && a.places.length === 1) add('place', head(text(a.places[0])));
  if (t.tool === 'my_trip' && text(a.destination)) add('place', head(text(a.destination)));
  if (t.tool === 'get_stock' && text(a.symbol)) add('asset', symbolName(text(a.symbol)), text(a.symbol).toLowerCase());
  if (t.tool === 'crypto_price' && text(a.coin)) add('asset', cryptoOf(text(a.coin))?.name ?? text(a.coin), lower(text(a.coin)));
  if ((t.tool === 'get_news' || t.tool === 'video_search' || t.tool === 'get_predictions') && text(a.query)) {
    const q = text(a.query).replace(/\s+(?:news|stock|shares|tutorials?|videos?|travel|guide|things to do|restaurants)$/i, '').trim();
    const sym = resolveKnownSymbol(q);
    if (isKnownPlace(q)) add('place', q);
    else if (sym) add('asset', sym.name, sym.symbol.toLowerCase());
    else add('topic', q);
  }
  return out;
};

/** What the board is about: its stated purpose, else a subject at least two tiles share, else the only one there is. */
export const subjectOf = (board: Board): BoardSubject | null => {
  const all = board.tiles.flatMap(mentions);
  const stated = board.purpose?.subject;
  if (stated) {
    const known = all.find((m) => m.key === lower(head(stated)) || lower(m.name) === lower(head(stated)));
    if (known) return { kind: known.kind, name: known.name };
    return { kind: board.purpose!.kind === 'trip' || isKnownPlace(stated) ? 'place' : resolveKnownSymbol(stated) ? 'asset' : 'topic', name: stated };
  }
  const counts = new Map<string, { m: Mention; tiles: Set<string> }>();
  for (const m of all) {
    const k = `${m.kind}:${m.key}`;
    const c = counts.get(k) ?? { m, tiles: new Set<string>() };
    c.tiles.add(m.tileId);
    counts.set(k, c);
  }
  const ranked = [...counts.values()].sort((a, b) => b.tiles.size - a.tiles.size);
  const [first, second] = ranked;
  if (!first) return null;
  const clear = !second || first.tiles.size > second.tiles.size;
  const bearing = new Set(all.map((m) => m.tileId)).size;
  if (clear && (first.tiles.size >= 2 || first.tiles.size * 2 > bearing)) return { kind: first.m.kind, name: first.m.name };
  // A board named for its city ("Trip · Lisbon") says so even when only one tile does.
  const named = ranked.find((r) => r.m.key.length > 2 && lower(board.name).includes(lower(r.m.name)));
  return named ? { kind: named.m.kind, name: named.m.name } : null;
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Swap a whole word or phrase, whatever its case; a place takes its ", Portugal" with it. */
const swapWords = (value: string, from: string, to: string): string =>
  value.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escape(from)}(?:,\\s*\\p{Lu}[\\p{L} ]+)?(?=$|[^\\p{L}\\p{N}])`, 'giu'), (_m, lead: string) => `${lead}${to}`);

const swapDeep = (v: unknown, from: string, to: string): unknown =>
  typeof v === 'string' ? swapWords(v, from, to) : Array.isArray(v) ? v.map((x) => swapDeep(x, from, to)) : v;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const retarget = (board: Board, toRaw: string): BoardOp[] | null => {
  const to = toRaw.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
  // A researched trip is about its own places: other words on the board would sit over the same flights and stays.
  if (board.tiles.some((t) => t.tool === 'trip_board')) return null;
  const subject = subjectOf(board);
  if (!to || !subject) return null;
  const asset = resolveKnownSymbol(to);
  const coin = cryptoOf(to);
  // A company board cannot become a city board by swapping words, nor the other way round.
  if (subject.kind === 'asset' && !asset && !coin) return null;
  if (subject.kind === 'place' && (asset || coin) && !isKnownPlace(to)) return null;
  const name = subject.kind === 'asset' ? (coin?.name ?? asset!.name) : subject.kind === 'place' ? properCase(to) : to;
  if (lower(head(name)) === lower(subject.name)) return null;

  const ops: BoardOp[] = [];
  const oldCurrency = subject.kind === 'place' ? currencyOfPlace(subject.name) : null;
  const newCurrency = subject.kind === 'place' ? currencyOfPlace(name) : null;
  const subjectKey = subject.kind === 'asset' ? (cryptoOf(subject.name)?.coin ?? resolveKnownSymbol(subject.name)?.symbol ?? subject.name).toLowerCase() : lower(subject.name);

  for (const t of board.tiles) {
    // The person's own data stays theirs: only an empty personal tile follows the board.
    if (isPersonalTool(t.tool) ? !!t.datasetId : !sendsContent(t.tool)) continue;
    const update = (args: Record<string, unknown>, label?: string) => {
      if (!same(args, t.args) || (label !== undefined && label !== t.label)) ops.push({ op: 'update', tileId: t.id, args, ...(label !== undefined && label !== t.label ? { label } : {}) });
    };
    const label = t.label === undefined ? undefined : swapWords(t.label, subject.name, name).slice(0, 60);

    if (subject.kind === 'asset') {
      if (t.tool === 'get_stock' && text(t.args.symbol).toLowerCase() === subjectKey) {
        if (asset && !coin) update({ ...t.args, symbol: asset.symbol }, asset.name);
        else if (coin) {
          const index = board.tiles.indexOf(t);
          ops.push({ op: 'remove', tileId: t.id }, { op: 'add', index, sectionId: t.sectionId, tile: { tool: 'crypto_price', args: { coin: coin.coin }, label: coin.name, density: t.density, size: t.size } });
        }
        continue;
      }
      if (t.tool === 'crypto_price' && text(t.args.coin).toLowerCase() === subjectKey) {
        if (coin) update({ ...t.args, coin: coin.coin }, coin.name);
        else {
          const index = board.tiles.indexOf(t);
          ops.push({ op: 'remove', tileId: t.id }, { op: 'add', index, sectionId: t.sectionId, tile: { tool: 'get_stock', args: { symbol: asset!.symbol }, label: asset!.name, density: t.density, size: t.size } });
        }
        continue;
      }
      if (Array.isArray(t.args.symbols)) {
        const next = t.args.symbols.map((s) => (text(s).toLowerCase() === subjectKey && asset ? asset.symbol : s));
        update({ ...t.args, symbols: next }, label);
        continue;
      }
    }

    if (oldCurrency && newCurrency && oldCurrency !== newCurrency && (t.tool === 'exchange_rate' || t.tool === 'convert_currency')) {
      const side = t.args.to === oldCurrency ? 'to' : t.args.from === oldCurrency ? 'from' : null;
      if (!side) continue;
      const other = side === 'to' ? t.args.from : t.args.to;
      // The new place uses the money the person already has: there is no rate left to watch.
      if (other === newCurrency) ops.push({ op: 'remove', tileId: t.id });
      else {
        const args = { ...t.args, [side]: newCurrency };
        update(args, `${String(args.from)} → ${String(args.to)}`);
      }
      continue;
    }

    // A map of the old city's sights has nothing to show in the new one.
    if (subject.kind === 'place' && t.tool === 'show_map' && Array.isArray(t.args.places)) {
      update({ ...t.args, places: [name] }, `Map · ${name}`);
      continue;
    }

    const from = subject.kind === 'asset' && !JSON.stringify(t.args).toLowerCase().includes(subject.name.toLowerCase()) ? subjectKey : subject.name;
    const args = Object.fromEntries(Object.entries(t.args).map(([k, v]) => [k, swapDeep(v, from, name)]));
    update(args, label);
  }

  // With nothing to change yet, the purpose still moves: the next tile added is about the new place.
  if (!ops.length && !board.purpose?.subject) return null;
  const boardName = swapWords(board.name, subject.name, name);
  ops.unshift({
    op: 'board',
    ...(boardName !== board.name ? { name: boardName } : {}),
    ...(board.reason && swapWords(board.reason, subject.name, name) !== board.reason ? { reason: swapWords(board.reason, subject.name, name) } : {}),
    purpose: { kind: board.purpose?.kind ?? (subject.kind === 'place' ? 'trip' : subject.kind === 'asset' ? 'markets' : 'general'), ...(board.purpose ?? {}), subject: name, source: 'you' }
  });
  return ops;
};
