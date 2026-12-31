// The order of the products on a finder card, and why. The same code runs on the server for the answer and in the card
// when someone moves the budget or says what matters more. No model takes part: every figure and every reason here comes
// out of what was read.
//
// Each thing that matters gives every product 0 to 1 among the products shown: the best known value gets 1, and a value
// falls towards 0 with its distance from the best. A small difference stays small (a span is never read as less than a
// tenth of the best value). A product that does not say gets the average of those that do, so silence counts neither for
// nor against it, and the reasons never lean on it.

import type { ProductFinderArtifact, ProductItem, ProductNeed, ProductOffer } from '../../apiTypes.js';
import { sizesOf } from './options.js';

/** How much a thing matters: not at all, a little, quite a bit, a lot. */
export type Weight = 0 | 1 | 2 | 3;
export const WEIGHT_WORDS: Record<Weight, string> = { 0: 'Not at all', 1: 'A little', 2: 'Quite a bit', 3: 'A lot' };

export interface ProductChoices {
  /** Null: no limit. */
  budget: number | null;
  /** By criterion: 'price', 'rating' or a need's id. */
  weights: Record<string, Weight>;
  /** Needs that must be met. */
  must: Record<string, boolean>;
  /** Used offers count too. */
  used: boolean;
  /** Left out of the comparison by the person. */
  out: string[];
  /** The one they lean towards. */
  pick: string | null;
}

export interface Criterion {
  id: string;
  label: string;
  need?: ProductNeed;
  weight: Weight;
  must: boolean;
  /** Nobody said which way it is better, so it is shown and moves nothing. */
  shownOnly?: true;
}

export interface RankedProduct {
  item: ProductItem;
  /** The offer its price stands for. */
  offer: ProductOffer | null;
  score: number;
  /** What it is known to miss, in words: "$40 over your budget". */
  misses: string[];
  /** Must-haves that no page answers. */
  unsure: string[];
  /** Over the budget by this much. */
  over: number | null;
  /** 0 to 1 for each thing that is known about it. */
  parts: Record<string, number>;
  /** A safety recall names this very model. It goes last, whatever else is good about it. */
  recalled: boolean;
}

type Finder = Pick<ProductFinderArtifact, 'needs' | 'products' | 'currency' | 'budget' | 'used'>;

export const startChoices = (d: Finder): ProductChoices => ({
  budget: d.budget ?? null,
  weights: { price: 2, rating: 1, ...Object.fromEntries(d.needs.map((n) => [n.id, 2 as Weight])) },
  must: Object.fromEntries(d.needs.filter((n) => n.must).map((n) => [n.id, true])),
  used: d.used ?? false,
  out: [],
  pick: null
});

const money = new Map<string, Intl.NumberFormat>();
export const priceText = (amount: number, currency: string): string => {
  const whole = Number.isInteger(amount);
  const key = `${currency}${whole}`;
  let f = money.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, { style: 'currency', currency, ...(whole ? { maximumFractionDigits: 0 } : {}) });
    } catch {
      f = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    }
    money.set(key, f);
  }
  return f.format(amount);
};

/** The offers that count: in the person's own money, new unless used ones are wanted. Cheapest first. */
export const offersFor = (item: ProductItem, o: { currency: string; used: boolean }): ProductOffer[] =>
  item.offers.filter((x) => x.currency === o.currency && Number.isFinite(x.price) && x.price > 0 && (o.used || x.condition !== 'used')).sort((a, b) => a.price - b.price);

/** The lowest price someone can pay now; one that is out of stock only when there is no other. */
export const bestOffer = (item: ProductItem, o: { currency: string; used: boolean }): ProductOffer | null => {
  const all = offersFor(item, o);
  return all.find((x) => x.inStock !== false) ?? all[0] ?? null;
};

const PRIOR = { stars: 4, votes: 10 };
/** Stars out of five, pulled towards an ordinary four while few people have voted: 5.0 from two is not better than 4.7 from nine hundred. */
export const fairStars = (r: ProductItem['rating']): number | undefined => {
  if (!r || !(r.outOf > 0) || !Number.isFinite(r.value)) return undefined;
  const votes = r.count ?? 1;
  return ((r.value / r.outOf) * 5 * votes + PRIOR.stars * PRIOR.votes) / (votes + PRIOR.votes);
};

const specOf = (item: ProductItem, need: string) => item.specs.find((s) => s.need === need);

/** The value a criterion judges, or undefined when nothing says. */
const valueOf = (item: ProductItem, offer: ProductOffer | null, c: Criterion): number | undefined => {
  if (c.id === 'price') return offer && offer.inStock !== false ? offer.price : undefined;
  if (c.id === 'rating') return fairStars(item.rating);
  const v = specOf(item, c.id)?.value;
  return typeof v === 'boolean' ? Number(v) : v;
};
const lowIsBetter = (c: Criterion): boolean => c.id === 'price' || (c.need?.kind === 'number' && c.need.better === 'low');
/** The least difference between best and worst that counts as a whole step. */
const leastSpan = (c: Criterion, best: number): number => (c.id === 'rating' ? 1 : c.need?.kind === 'yes' ? 1 : Math.abs(best) * 0.1 || 1);

/** What can be weighed: the price, the buyers' rating and each need, when at least one product says something about it. */
export const criteriaOf = (d: Finder, choices: ProductChoices): Criterion[] => {
  const all: Criterion[] = [
    { id: 'price', label: 'Price', weight: choices.weights.price ?? 2, must: false },
    ...d.needs.map((n): Criterion => (n.kind === 'number' && !n.better ? { id: n.id, label: n.label, need: n, weight: 0, must: false, shownOnly: true } : { id: n.id, label: n.label, need: n, weight: choices.weights[n.id] ?? 2, must: choices.must[n.id] ?? false })),
    { id: 'rating', label: 'Shop rating', weight: choices.weights.rating ?? 1, must: false }
  ];
  return all.filter((c) => d.products.some((p) => valueOf(p, bestOffer(p, { currency: d.currency, used: choices.used }), c) !== undefined));
};

const limitWords = (n: ProductNeed): string => `${n.better === 'high' ? 'at least' : 'at most'} ${n.limit}${n.unit ? ` ${n.unit}` : ''}`;
/** "Noise level, at most 45 dB" */
export const needWords = (n: ProductNeed): string => (n.kind === 'number' && n.limit !== undefined ? `${n.label}, ${limitWords(n)}` : n.label);

/** null: no page says. */
const meets = (item: ProductItem, n: ProductNeed): boolean | null => {
  const v = specOf(item, n.id)?.value;
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v;
  if (n.limit === undefined) return true;
  return n.better === 'high' ? v >= n.limit : v <= n.limit;
};

export interface Ranking {
  /** First to last, without what the person left out. */
  list: RankedProduct[];
  criteria: Criterion[];
}

export const rankProducts = (d: Finder, choices: ProductChoices): Ranking => {
  const shown = d.products.filter((p) => !choices.out.includes(p.id));
  const criteria = criteriaOf({ ...d, products: shown }, choices);
  const rows = shown.map((item) => ({ item, offer: bestOffer(item, { currency: d.currency, used: choices.used }), parts: {} as Record<string, number> }));
  const judged = criteria.filter((c) => !c.shownOnly);
  for (const c of judged) {
    const known = rows.flatMap((r) => valueOf(r.item, r.offer, c) ?? []);
    const best = lowIsBetter(c) ? Math.min(...known) : Math.max(...known);
    const span = Math.max(Math.max(...known) - Math.min(...known), leastSpan(c, best));
    for (const r of rows) {
      const v = valueOf(r.item, r.offer, c);
      if (v !== undefined) r.parts[c.id] = 1 - Math.abs(v - best) / span;
    }
  }
  const list = rows.map((r): RankedProduct => {
    let sum = 0;
    let weights = 0;
    for (const c of judged) {
      const others = rows.flatMap((x) => x.parts[c.id] ?? []);
      sum += c.weight * (r.parts[c.id] ?? others.reduce((a, b) => a + b, 0) / others.length);
      weights += c.weight;
    }
    const price = r.offer?.price;
    const over = choices.budget !== null && price !== undefined && price > choices.budget ? price - choices.budget : null;
    const musts = d.needs.filter((n) => choices.must[n.id]);
    return {
      ...r,
      over,
      recalled: r.item.recalls?.notices.some((n) => n.strength === 'exact') ?? false,
      score: weights ? sum / weights : 0,
      misses: [
        ...(over !== null ? [`${priceText(Math.round(over * 100) / 100, d.currency)} over your budget`] : []),
        ...musts.filter((n) => meets(r.item, n) === false).map((n) => {
          const s = specOf(r.item, n.id)!;
          return typeof s.value === 'boolean' ? `no ${lower(n.label)}` : `${lower(n.label)} ${s.text}, you asked for ${limitWords(n)}`;
        })
      ],
      unsure: musts.filter((n) => meets(r.item, n) === null).map((n) => n.label)
    };
  });
  // What no shop has goes after what can be bought. As many misses: one that lacks a must-have goes after one that only
  // costs too much, the least over comes first, and one known to have a must-have before one that no page answers for.
  const sold = list.some(canBuy);
  const gone = (p: RankedProduct) => Number(sold && notSold(p));
  const lacks = (p: RankedProduct) => p.misses.length - (p.over === null ? 0 : 1);
  list.sort((a, b) => Number(a.recalled) - Number(b.recalled) || gone(a) - gone(b) || a.misses.length - b.misses.length || lacks(a) - lacks(b) || (a.over ?? 0) - (b.over ?? 0) || a.unsure.length - b.unsure.length || b.score - a.score || cheaper(a, b));
  return { list, criteria };
};
const canBuy = (p: RankedProduct): boolean => p.offer !== null && p.offer.inStock !== false;
/** The shops were asked and none has it. When they did not answer about it, that is not known. */
const notSold = (p: RankedProduct): boolean => !canBuy(p) && !p.item.unasked;

/** Two that fit equally: the lower price first, and with no price to go by, as they came. */
const cheaper = (a: RankedProduct, b: RankedProduct): number => (a.offer && b.offer ? a.offer.price - b.offer.price : Number(!a.offer) - Number(!b.offer));

/** A label inside a sentence. A name written in capitals ("USB-C", "OLED panel") stays as it is. */
export const lower = (label: string): string => (/^[A-Z][a-z]*(?:\s|$|-[a-z])/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

/**
 * Words without an amount of money are for text that is saved, such as the answer itself: a price may only be kept for
 * minutes (keep.ts), so "costs less" can go there and "costs $80 less" cannot.
 */
export interface SayOptions {
  amounts?: boolean;
}

/** What `a` has over `b`, as the words after "it", strongest first. Only what is known of both. */
const advantages = (a: RankedProduct, b: RankedProduct, criteria: readonly Criterion[], currency: string, amounts: boolean): string[] =>
  criteria
    .filter((c) => c.weight > 0 && a.parts[c.id] !== undefined && b.parts[c.id] !== undefined)
    .map((c) => ({ c, by: c.weight * (a.parts[c.id] - b.parts[c.id]) }))
    .filter((x) => x.by > 0.01)
    .sort((x, y) => y.by - x.by)
    .flatMap(({ c }) => {
      if (c.id === 'price') return amounts ? `costs ${priceText(Math.round((b.offer!.price - a.offer!.price) * 100) / 100, currency)} less` : 'costs less';
      if (c.id === 'rating') {
        const [x, y] = [a.item.rating!, b.item.rating!].map((r) => (Math.round((r.value / r.outOf) * 50) / 10).toFixed(1));
        // The fair count can prefer 4.7 from many to 5.0 from two: then the votes are the reason, not the stars.
        return Number(x) > Number(y) ? `is rated higher in shops (${x} against ${y})` : [];
      }
      const [x, y] = [specOf(a.item, c.id)!, specOf(b.item, c.id)!];
      return c.need!.kind === 'yes' ? `has the ${lower(c.label)} you asked for` : `does better on ${lower(c.label)} (${x.text} against ${y.text})`;
    });

/** What it misses, with no amount of money in it. */
export const plainMisses = (p: RankedProduct): string[] => (p.over === null ? p.misses : ['over your budget', ...p.misses.slice(1)]);

/** A must-have that no page answers is said with the name, never left for the row below. */
const doubt = (p: RankedProduct): string => (p.unsure.length ? ` No page says if the ${p.item.name} has ${p.unsure.length > 1 ? 'these' : 'this'}, which you cannot do without: ${and(p.unsure.map(lower))}.` : '');

const and = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** Why the first leads and what the second does better. Two short sentences at most, or one for a single product. */
export const whyFirst = (d: Pick<ProductFinderArtifact, 'currency'>, r: Ranking, { amounts = true }: SayOptions = {}): string => {
  const missesOf = (p: RankedProduct) => (amounts ? p.misses : plainMisses(p));
  const [a, b] = r.list;
  if (!a) return '';
  const [x, y] = [a.item.name, b?.item.name ?? ''];
  if (a.recalled) return `A safety recall names the ${x}. Read it before you buy.`;
  if (!b) return a.misses.length ? `The ${x}: ${and(missesOf(a))}.` : '';
  if (b.recalled) return `The ${x} comes first. A safety recall names the ${y}, so it goes last.`;
  const better = advantages(b, a, r.criteria, d.currency, amounts);
  const also = better.length ? ` The ${y} ${better[0]}.` : '';
  // Every price that is known is over the budget: that comes before anything else.
  if (a.over !== null && r.list.every((p) => p.over !== null || !p.offer))
    return `Nothing here is within ${amounts ? priceText(Math.round((a.offer!.price - a.over) * 100) / 100, d.currency) : 'your budget'}. The ${x} comes first${amounts ? `, ${priceText(Math.round(a.over * 100) / 100, d.currency)} over` : ''}.${also}`;
  if (canBuy(a) && notSold(b)) return `The ${x} comes first${a.misses.length ? `, though it misses something you asked for: ${and(missesOf(a))}` : ''}. ${b.offer ? `The ${y} is out of stock` : `No shop in the list has the ${y} right now`}.${doubt(a)}`;
  if (a.misses.length) return `Each one misses something you asked for. The ${x}: ${and(missesOf(a))}. The ${y}: ${and(missesOf(b))}.`;
  if (b.misses.length > a.misses.length)
    return `The ${x} comes first. The ${y} ${b.over !== null && b.misses.length === 1 ? `is ${missesOf(b)[0]}` : `misses something you asked for: ${and(missesOf(b))}`}${better.length ? `, though it ${better[0]}` : ''}.${doubt(a)}`;
  // Ahead only because a page says it has what they cannot do without.
  if (b.unsure.length > a.unsure.length && b.score > a.score) return `The ${x} comes first. You cannot do without this, and no page says if the ${y} has it: ${lower(b.unsure[0])}.${also}`;
  if (a.unsure.length) return `${whyFirst(d, { ...r, list: [{ ...a, unsure: [] }, { ...b, unsure: [] }, ...r.list.slice(2)] }, { amounts })}${doubt(a)}`;
  const good = advantages(a, b, r.criteria, d.currency, amounts);
  if (!good.length) {
    // Ahead on something only one of the two states: say which, and that the other is silent, not worse.
    const usual = (c: Criterion): number => {
      const all = r.list.flatMap((p) => p.parts[c.id] ?? []);
      return all.reduce((x, n) => x + n, 0) / all.length;
    };
    const ahead = a.score >= b.score - 1e-9;
    const alone = r.criteria
      .filter((c) => c.weight > 0 && c.need && b.parts[c.id] === undefined && a.parts[c.id] > usual(c))
      .sort((p, q) => q.weight * a.parts[q.id] - p.weight * a.parts[p.id])[0];
    if (alone && ahead) {
      const s = specOf(a.item, alone.id)!;
      return `The ${x} comes first for its ${lower(alone.label)}${typeof s.value === 'number' ? ` (${s.text})` : ''}, which no page gives for the ${y}.${also}`;
    }
    const behind = r.criteria.filter((c) => c.weight > 0 && c.need && a.parts[c.id] === undefined && b.parts[c.id] < usual(c)).sort((p, q) => b.parts[p.id] - b.parts[q.id])[0];
    if (behind && ahead) return `The ${x} comes first because the ${y} is behind the others on ${lower(behind.label)}.${also}`;
    return better.length ? `The ${x} and the ${y} fit about as well.${also}` : `Nothing that is known separates the ${x} from the ${y}.`;
  }
  return `The ${x} comes first: next to the ${y} it ${and(good.slice(0, 2))}.${also}`;
};

const COUNTS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];

/** The strongest thing about one product among all of them, for a row: "Lowest price of the four". Null when it leads in nothing. */
export const bestAt = (p: RankedProduct, r: Ranking): string | null => {
  if (r.list.length < 2) return null;
  const top = r.criteria
    .filter((c) => c.weight > 0 && p.parts[c.id] === 1)
    // Alone at the top, or it is no distinction.
    .filter((c) => r.list.every((o) => o === p || (o.parts[c.id] ?? 0) < 1) && r.list.filter((o) => o.parts[c.id] !== undefined).length > 1)
    .sort((a, b) => b.weight - a.weight)[0];
  if (!top) return null;
  // "Listed" when one of them says nothing: the lowest that is known is not the lowest there is.
  const of = r.list.every((o) => o.parts[top.id] !== undefined) ? `of the ${COUNTS[r.list.length] ?? r.list.length}` : 'listed';
  if (top.id === 'price') return `Lowest price ${of}`;
  if (top.id === 'rating') return `Best rated ${of}`;
  if (top.need!.kind === 'yes') return `The only one with the ${lower(top.label)}`;
  return `${top.need!.better === 'low' ? 'Lowest' : 'Highest'} ${lower(top.label)} ${of}`;
};

/** The products with the best known value of a row, when it tells them apart. */
export const leadersOf = (c: Criterion, r: Ranking): Set<string> => {
  const known = r.list.filter((p) => p.parts[c.id] !== undefined);
  const best = known.filter((p) => p.parts[c.id] > 0.999);
  return new Set(known.length > 1 && best.length < known.length ? best.map((p) => p.item.id) : []);
};

export interface PriceStanding {
  shops: number;
  lowest: ProductOffer;
  highest: ProductOffer;
  /** How many shops ask less than, and more than, the price the person was quoted. */
  below?: number;
  above?: number;
  /** The shops' prices are for different sizes or versions, so a price without its size stands nowhere among them. */
  mixed?: true;
}
/** Where a price stands among the shops asked. One offer a shop, its lowest. */
export const priceStanding = (offers: readonly ProductOffer[], seen?: number): PriceStanding | null => {
  const by = new Map<string, ProductOffer>();
  for (const o of offers) if (o.inStock !== false && (by.get(o.seller)?.price ?? Infinity) > o.price) by.set(o.seller, o);
  const all = [...by.values()].sort((a, b) => a.price - b.price);
  if (!all.length) return null;
  const mixed = all.some((o) => o.others) || new Set(all.map((o) => [...sizesOf(o.option)].sort().join(' '))).size > 1;
  return {
    shops: all.length,
    lowest: all[0],
    highest: all.at(-1)!,
    ...(mixed ? { mixed: true as const } : {}),
    ...(seen !== undefined && !mixed ? { below: all.filter((o) => o.price < seen).length, above: all.filter((o) => o.price > seen).length } : {})
  };
};

/** The answer to "is this a good price", from the shops asked and nothing else. */
export const standingWords = (s: PriceStanding, currency: string, seen?: number, { amounts = true }: SayOptions = {}): string => {
  const shops = (n: number) => `${COUNTS[n] ?? n} ${n === 1 ? 'shop' : 'shops'}`;
  const which = 'These prices are for different sizes or versions of it, so the one you were given cannot be placed among them. Say which size or version it is for.';
  if (s.mixed && seen !== undefined) return amounts ? `${which} The lowest is ${priceText(s.lowest.price, currency)}${s.lowest.option ? ` for ${s.lowest.option}` : ''}, at ${s.lowest.seller}.` : which;
  if (!amounts) {
    if (seen === undefined) return `${shops(s.shops)} in the list ${s.shops === 1 ? 'has' : 'have'} it, the lowest price is at ${s.lowest.seller}.`;
    return s.below ? `The price they named is not the lowest: ${s.below} of ${shops(s.shops)} ${s.below === 1 ? 'asks' : 'ask'} less, the least at ${s.lowest.seller}.` : `None of the ${shops(s.shops)} in the list asks less than the price they named.`;
  }
  const low = `${priceText(s.lowest.price, currency)} at ${s.lowest.seller}`;
  if (seen === undefined) return s.shops === 1 ? `Only one shop in the list has it: ${s.mixed ? 'from ' : ''}${low}.` : `From ${low} to ${priceText(s.highest.price, currency)} at ${s.highest.seller}, in ${shops(s.shops)}.`;
  const your = priceText(seen, currency);
  if (!s.below) return `${your} is ${s.above ? 'less than' : 'the same as'} ${s.shops === 1 ? 'the one shop in the list asks' : `every one of the ${shops(s.shops)} asks`} (${low}).`;
  return `${your} is not the lowest: ${s.below === s.shops ? (s.shops === 1 ? 'the one shop in the list asks' : `all ${shops(s.shops)} ask`) : `${s.below} of ${shops(s.shops)} ${s.below === 1 ? 'asks' : 'ask'}`} less, from ${low}.`;
};
