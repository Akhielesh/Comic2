// The arithmetic behind the portfolio card: each holding in the total's currency, what it did to the day, and where the
// whole leans. A holding without a rate or a price stays out of every sum and is named by the card.
import type { PortfolioArtifact, PortfolioPosition } from '../../../../apiTypes';
import { plainName } from './model';

const finite = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

export interface Holding {
  key: string;
  p: PortfolioPosition;
  name: string;
  currency: string;
  /** In its own currency. */
  value?: number;
  /** In the total's currency. */
  home?: number;
  /** Percent of the whole. */
  weight?: number;
  /** What its price added to the day, in the total's currency. */
  day?: number;
}

export const holdingsOf = (data: PortfolioArtifact): { list: Holding[]; total?: number; currency: string } => {
  const currency = data.currency ?? 'USD';
  const rates = new Map((data.rates ?? []).map((r) => [r.from, r.rate]));
  const positions = data.positions ?? [];
  // Cards from before the currency was sent have none on any position: then all of it is one money.
  const worth = (p: PortfolioPosition): number | undefined => (!p.currency || p.currency === currency ? 1 : rates.get(p.currency));
  const read = positions.map((p, i): Holding => {
    const value = finite(p.value) ? p.value : finite(p.shares) ? p.shares * p.price : undefined;
    const by = worth(p);
    const day = finite(p.dayPnl) ? p.dayPnl : finite(p.change) && finite(p.shares) ? p.change * p.shares : undefined;
    return { key: `${p.symbol}:${i}`, p, name: plainName(p.name || p.symbol), currency: p.currency ?? currency, value, home: finite(value) && by ? value * by : undefined, day: finite(day) && by ? day * by : undefined };
  });
  const sum = read.reduce((s, h) => s + (h.home ?? 0), 0);
  const total = finite(data.totals?.value) ? data.totals!.value! : read.every((h) => finite(h.home) || !finite(h.value)) && sum > 0 ? sum : undefined;
  const list = read
    .map((h) => ({ ...h, weight: finite(h.p.weightPct) ? h.p.weightPct : finite(h.home) && total ? (h.home / total) * 100 : undefined }))
    .sort((a, b) => (b.weight ?? -1) - (a.weight ?? -1) || (b.home ?? 0) - (a.home ?? 0));
  return { list, total, currency };
};

/** What kind of thing it is: the source's word for a company, and a word of our own for a coin. */
export const kindOf = (p: PortfolioPosition): string => p.sector || (/-(USD|EUR|GBP)$/.test(p.symbol) ? 'Coins' : 'Kind not known');

export interface Lean {
  name: string;
  share: number;
  keys: string[];
}
/** How the whole splits up, the largest part first. Only what has a weight counts. */
export const leanOf = (list: readonly Holding[], by: (h: Holding) => string): Lean[] => {
  const groups = new Map<string, Lean>();
  for (const h of list) {
    if (!finite(h.weight) || h.weight <= 0) continue;
    const name = by(h);
    const g = groups.get(name) ?? { name, share: 0, keys: [] };
    g.share += h.weight;
    g.keys.push(h.key);
    groups.set(name, g);
  }
  return [...groups.values()].sort((a, b) => b.share - a.share);
};

/** "Apple added the most, +$112. Toyota took the most, -$165." With one holding, or nothing known, nothing. */
export const daySentence = (list: readonly Holding[], money: (n: number) => string): string => {
  const moved = list.filter((h): h is Holding & { day: number } => finite(h.day) && h.day !== 0).sort((a, b) => b.day - a.day);
  if (moved.length < 2) return '';
  const [first, last] = [moved[0], moved[moved.length - 1]];
  const up = first.day > 0 ? `${first.name} added the most, ${money(first.day)}.` : '';
  const down = last.day < 0 ? `${last.name} took the most, ${money(last.day)}.` : '';
  return [up, down].filter(Boolean).join(' ');
};

/** What stands out in how it is spread. Says what is, never what should be. */
export const leanSentence = (list: readonly Holding[], currency: string): string => {
  const whole = list.filter((h) => finite(h.weight) && h.weight > 0);
  if (whole.length < 2) return '';
  const top = whole[0];
  const abroad = whole.filter((h) => h.currency !== currency).reduce((s, h) => s + h.weight!, 0);
  return `${top.name} is ${Math.round(top.weight!)}% of the whole.${abroad >= 1 ? ` ${Math.round(abroad)}% is not in ${currency}, so exchange rates move it too.` : ''}`;
};
