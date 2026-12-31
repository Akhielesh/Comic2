// How good a game's price is, in plain arithmetic: what it costs now, the full price, and the lowest it has ever been.
// The server uses it for the words it hands the model and the card uses it for every filter, so they always agree.
// Nothing here guesses at the next sale.

import type { GameDeal, GameDealsArtifact, GameStorePrice } from '../../apiTypes.js';

const CENT = 0.005;

/** The full price most stores name. Of two named as often, the lower one: a sale is never made to look larger. */
export const fullPrice = (stores: readonly GameStorePrice[]): number => {
  const count = new Map<number, number>();
  for (const s of stores) if (s.full > 0) count.set(s.full, (count.get(s.full) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? Math.max(0, ...stores.map((s) => s.price));
};

/** `unsure`: the store came without its name, and may be one that has closed. */
export type VerdictKind = 'free' | 'lowest' | 'near' | 'sale' | 'full' | 'unknown' | 'unsure' | 'none';
export interface Verdict {
  kind: VerdictKind;
  /** The cheapest store, or nothing when none sells it. */
  best?: GameStorePrice;
  now?: number;
  full: number;
  /** Whole percent off the full price. */
  off: number;
  /** Money over the lowest ever. */
  over?: number;
  /** 0 at the lowest ever, 1 at the full price: where today stands between the two. */
  at?: number;
}

export const verdictOf = (game: Pick<GameDeal, 'stores' | 'lowest'>): Verdict => {
  const best = game.stores[0];
  const full = fullPrice(game.stores);
  if (!best) return { kind: 'none', full, off: 0 };
  const now = best.price;
  const off = full > 0 ? Math.max(0, Math.floor(((full - now) / full) * 100 + 1e-6)) : 0;
  const base = { best, now, full, off };
  if (!best.store) return { ...base, kind: 'unsure' };
  if (now < CENT) return { ...base, kind: 'free', over: 0, at: 0 };
  if (!game.lowest) return { ...base, kind: off >= 5 ? 'unknown' : 'full' };
  // The list of lowest prices can be a few hours behind today's.
  const low = Math.min(game.lowest.price, now);
  const over = now - low;
  const at = full - low > CENT ? Math.min(1, Math.max(0, (now - low) / (full - low))) : 0;
  const all = { ...base, over, at };
  if (full - low <= CENT) return { ...all, kind: 'full' };
  if (over < CENT) return { ...all, kind: 'lowest' };
  if (off >= 5 && low >= CENT && (over <= low * 0.1 + CENT || (over <= 1 + CENT && over <= low * 0.35))) return { ...all, kind: 'near' };
  return { ...all, kind: off >= 5 ? 'sale' : 'full' };
};

/** "$14.99", "Free". */
export const usd = (n: number): string => (n < CENT ? 'Free' : `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "14 March 2024" from a day; "March 2024" when `short`. */
export const dayWords = (day: string | undefined, short = false): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  const month = m && MONTHS[Number(m[2]) - 1];
  if (!m || !month) return '';
  return short ? `${month} ${m[1]}` : `${Number(m[3])} ${month} ${m[1]}`;
};

/** What the lowest price ever was and when: "It has been $9.99, in March 2024". */
const lowWords = (lowest: NonNullable<GameDeal['lowest']>): string => {
  const on = dayWords(lowest.on, true);
  if (lowest.price < CENT) return `it was given away for free${on ? ` in ${on}` : ' once'}`;
  return `it has been ${usd(lowest.price)}${on ? `, in ${on}` : ''}`;
};

/** A few words for a tight row. */
export const verdictShort = (v: Verdict): string => {
  switch (v.kind) {
    case 'none': return 'Not sold in these stores now';
    case 'free': return 'Free right now';
    case 'lowest': return 'Lowest price ever';
    case 'near': return 'Close to its lowest ever';
    case 'sale': return 'On sale, has been lower';
    case 'unknown': return 'On sale';
    case 'unsure': return 'Store not named';
    case 'full': return 'Full price now';
  }
};

/** Whether now is a good moment, in one sentence made only of what is known. */
export const verdictWords = (game: Pick<GameDeal, 'stores' | 'lowest'>, v = verdictOf(game)): string => {
  switch (v.kind) {
    case 'none': return game.lowest ? `No store in this list sells it now, but ${lowWords(game.lowest)}.` : 'No store in this list sells it now.';
    case 'free': return 'It is free right now. It cannot get cheaper.';
    case 'lowest': return 'The lowest price on record. It has never been cheaper in these stores.';
    case 'near': return `Only ${usd(v.over ?? 0)} above the lowest price on record${game.lowest?.on ? `, from ${dayWords(game.lowest.on, true)}` : ''}.`;
    case 'sale': return `On sale, but ${lowWords(game.lowest!)}. Waiting has paid before.`;
    case 'unknown': return `${v.off}% off the full price. Its lowest price ever is not listed.`;
    case 'unsure': return 'This price came without the name of its store, which may have closed. Look there before you count on it.';
    case 'full':
      if (!game.lowest) return 'Not on sale now. Its lowest price ever is not listed.';
      return (v.over ?? 0) < CENT ? 'Not on sale now, and no lower price is on record.' : `Not on sale now, and ${lowWords(game.lowest)}. Waiting has paid before.`;
  }
};

/**
 * The one thing a row does not say already, short enough for one line: "Emberfall has been $9.99, in March 2024."
 * It stands under a heading about every game, so it names its own; a long title would push the price off the line.
 */
export const verdictPeek = (game: Pick<GameDeal, 'title' | 'stores' | 'lowest'>, v = verdictOf(game)): string => {
  const name = game.title.length <= 20 ? game.title : 'This one';
  switch (v.kind) {
    case 'free': return `${name} is free right now.`;
    case 'lowest': return `${name} has never been cheaper in these stores.`;
    case 'near': return `${name} is ${usd(v.over ?? 0)} above its lowest${game.lowest?.on ? `, ${dayWords(game.lowest.on, true)}` : ''}.`;
    default: {
      if (!game.lowest) return `${name} has no lowest price listed.`;
      if (v.kind === 'unsure') return `${name}: no store name came with this price.`;
      if ((v.over ?? 1) < CENT) return `${name} has no lower price on record.`;
      return `${name}${lowWords(game.lowest).slice(2)}.`;
    }
  }
};

// ------------------------------------------------------------------ order ---

/** How sure 88% liked is: 88% of 40 votes counts for less than 88% of 40,000 (the low end of a Wilson interval). */
export const sureRating = (players: GameDeal['players']): number => {
  if (!players || !(players.count > 0)) return 0;
  const n = players.count;
  const p = Math.min(1, Math.max(0, players.percent / 100));
  const z = 1.96;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
};

export type GameOrder = 'liked' | 'cut' | 'cheap' | 'low';
export const ORDERS: readonly { value: GameOrder; label: string }[] = [
  { value: 'liked', label: 'Best liked' },
  { value: 'low', label: 'Nearest its lowest' },
  { value: 'cut', label: 'Biggest cut' },
  { value: 'cheap', label: 'Cheapest' }
];
export interface GameChoices {
  /** The most to pay, or no limit. */
  most: number | null;
  /** At least this share of players liked it, %. 0: any. */
  rating: number;
  order: GameOrder;
}

/** Fits the limits. A game nobody has rated does not pass a rating limit, and one with no price passes no price limit. */
export const fits = (game: GameDeal, c: Pick<GameChoices, 'most' | 'rating'>): boolean => {
  const now = game.stores[0]?.price;
  if (c.most !== null && (now === undefined || now > c.most + CENT)) return false;
  return c.rating <= 0 || (game.players !== undefined && game.players.percent >= c.rating);
};

export const orderGames = (games: readonly GameDeal[], order: GameOrder): GameDeal[] => {
  const seen = games.map((game, i) => ({ game, i, v: verdictOf(game), liked: sureRating(game.players) }));
  const none = (x: (typeof seen)[number]): number => (x.v.now === undefined ? 1 : 0);
  const by: Record<GameOrder, (a: (typeof seen)[number], b: (typeof seen)[number]) => number> = {
    liked: (a, b) => b.liked - a.liked,
    cut: (a, b) => b.v.off - a.v.off,
    cheap: (a, b) => (a.v.now ?? 0) - (b.v.now ?? 0),
    low: (a, b) => (a.v.at ?? 2) - (b.v.at ?? 2)
  };
  return seen.sort((a, b) => none(a) - none(b) || by[order](a, b) || b.liked - a.liked || a.i - b.i).map((x) => x.game);
};

/** The top of the price slider: a round figure that holds every game shown. */
export const priceCeiling = (games: readonly GameDeal[]): number => {
  const top = Math.max(0, ...games.map((g) => g.stores[0]?.price ?? 0));
  return top <= 10 ? Math.max(5, Math.ceil(top)) : Math.ceil(top / 5) * 5;
};

// --------------------------------------------------------------- one line ---

/** The sentence a card leads with. */
export const leadWords = (d: Pick<GameDealsArtifact, 'games'>): string => {
  const n = d.games.length;
  if (!n) return 'No game in the list fits this.';
  const vs = d.games.map((g) => verdictOf(g));
  if (n === 1) return verdictWords(d.games[0], vs[0]);
  if (vs.some((v) => v.kind === 'unsure')) return 'Some prices came without the name of their store, so none is called the lowest here.';
  const count = (...kinds: VerdictKind[]): number => vs.filter((v) => kinds.includes(v.kind)).length;
  const low = count('lowest', 'free');
  if (low) return low === n ? `${n === 2 ? 'Both' : `All ${n}`} are at their lowest price ever.` : `${low} of these ${n} ${low === 1 ? 'is' : 'are'} at the lowest price ever.`;
  const near = count('near');
  if (near) return `${near} of these ${n} ${near === 1 ? 'is close to its' : 'are close to their'} lowest price ever.`;
  // "Cheaper before" is only said when the lowest price of every one of them is known.
  if (d.games.every((g, i) => g.lowest && (vs[i].over ?? 0) > CENT)) return n === 2 ? 'Both have been cheaper before.' : 'Every one of these has been cheaper before.';
  const sale = count('sale', 'unknown');
  return sale === n ? `${n === 2 ? 'Both' : `All ${n}`} are on sale now.` : sale ? `${sale} of these ${n} ${sale === 1 ? 'is' : 'are'} on sale now.` : 'None of these is on sale now.';
};
