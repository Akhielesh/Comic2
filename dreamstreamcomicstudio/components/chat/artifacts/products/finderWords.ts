import type { ProductFinderArtifact, ProductItem, ProductOffer, ProductRecalls } from '../../../../apiTypes';
import { bestAt, priceText, type RankedProduct, type Ranking } from '../../../../shared/products/rank';
import { STATE_WORDS, coverageSentence, type AnswerState } from '../../../../shared/recalls/words';
import { whenText } from '../marketWords';
import type { ShopPrices } from './useShopPrices';

// What a product card says, in one place, so the glance, the table and the page of one product use the same words. What
// is not known is said, never left as a gap or a dash.

/** "Prices from 3:42 PM", or why there are none. */
export const priceNote = (p: Pick<ShopPrices, 'state' | 'readAt'>, now = Date.now()): string => {
  const at = whenText(p.readAt, now);
  switch (p.state) {
    case 'read':
      return at ? `Prices from ${at}` : '';
    case 'asking':
      return 'Asking the shops for prices';
    case 'down':
      return at ? `The shops are not answering. The last prices were from ${at}` : 'The shops are not answering, so there are no prices';
    case 'none':
      return 'No shop in the list has these right now';
    default:
      return at ? `The prices were from ${at}` : 'The prices are too old to show';
  }
};

/** Why a price is missing on one product. */
export const noPrice = (item: ProductItem, prices: Pick<ShopPrices, 'state'>, currency: string): string => {
  if (prices.state === 'asking') return 'Asking the shops';
  if (prices.state === 'old' || prices.state === 'down') return 'No price right now';
  if (item.unasked) return 'The shops did not answer about it';
  if (!item.ids.length) return 'Not in the shops\' list';
  return item.offers.some((o) => o.currency !== currency) ? 'Only in another currency' : item.offers.length ? 'Only used' : 'No offer right now';
};

/** Which size or version a price is for. It stands at every price: a Twin next to a King is no bargain. */
export const versionNote = (o: ProductOffer): string => (o.option ? `${o.option}${o.others ? ', others cost more' : ''}` : o.others ? 'other versions cost more' : '');
export const offerNotes = (o: ProductOffer): string[] => [
  ...(versionNote(o) ? [versionNote(o)] : []),
  ...(o.condition === 'used' ? ['used'] : o.condition === 'unknown' ? ['new or used not listed'] : []),
  o.inStock === undefined ? 'stock not listed' : o.inStock ? 'in stock' : 'out of stock'
];

/** Two or three words about a recall check, and whether they are a warning. A check that failed never reads as "none". */
export const recallState = (r: ProductRecalls | undefined): AnswerState => {
  if (r?.notices.some((n) => n.strength === 'exact')) return 'match';
  if (r?.notices.some((n) => n.strength === 'brand')) return 'close';
  return !r?.checks.length || r.checks.some((c) => c.state !== 'ok') ? 'unsure' : 'none';
};
export const recallShort = (r: ProductRecalls | undefined): string => STATE_WORDS[recallState(r)];
export const recallSentence = (r: ProductRecalls | undefined): string => {
  switch (recallState(r)) {
    case 'match':
      return 'A safety recall names this model. Read it before you buy.';
    case 'close':
      return 'There is a recall for the same brand and kind of product. Check if this model is in it.';
    case 'none':
      return 'No recall was found for this model.';
    default:
      if (r && !r.checks.length) return 'No recall list we can ask covers this kind of thing.';
      return r?.checks.some((c) => c.state === 'ok' || c.state === 'part') ? 'Not every recall list answered in full, so this is not a full check.' : 'The recall lists could not be checked just now.';
  }
};
export const recallCover = (r: ProductRecalls | undefined): string => (r?.checks.length ? coverageSentence(r) : '');

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, text.lastIndexOf(' ', max - 1)).replace(/[\s,;:.]+$/, '')}…`);

const HARD_SPACE = '\u00a0';
/** The same sentence with "44 dB" and the "45" of a model's name kept on the line of what they belong to. */
export const unbroken = (text: string, d: Pick<ProductFinderArtifact, 'needs' | 'products'>): string => {
  const units = new Set(d.needs.flatMap((n) => n.unit ?? []));
  const named = d.products.reduce((t, { name }) => {
    const at = name.lastIndexOf(' ');
    return at > 0 && name.length - at <= 6 ? t.replaceAll(name, `${name.slice(0, at)}${HARD_SPACE}${name.slice(at + 1)}`) : t;
  }, text);
  return named.replace(/(\d) (\S+?)(?=[\s).,]|$)/g, (all, digit: string, unit: string) => (units.has(unit) ? `${digit}${HARD_SPACE}${unit}` : all));
};

/** One short line about a product that is pointed at: what testers said for and against it. */
export const peekWords = (item: ProductItem): string | undefined => {
  const [yes, no] = [item.liked[0], item.disliked[0]];
  const both = yes && no && yes.site === no.site ? `${yes.site}: “${yes.text}” But: “${no.text}”` : '';
  if (both && both.length <= 110) return both;
  const one = yes ?? no;
  return one && `${one.site}${yes ? '' : ' did not like'}: “${cut(one.text, 80)}”`;
};

/**
 * The one line under a name in a short row: what speaks against it first, then a must-have that no page answers, then
 * what it is best at, then its first spec.
 */
export const rowReason = (p: RankedProduct, r: Ranking, d: ProductFinderArtifact): string => {
  if (p.misses.length) return p.misses[0].charAt(0).toUpperCase() + p.misses[0].slice(1);
  if (p.unsure.length) return `${p.unsure[0]}: no page says`;
  const best = bestAt(p, r);
  const spec = d.needs.flatMap((n) => {
    const s = p.item.specs.find((x) => x.need === n.id);
    return s ? [typeof s.value === 'boolean' ? `${n.label}: ${s.text.toLowerCase()}` : `${n.label} ${s.text}`] : [];
  })[0];
  return best ?? spec ?? (p.item.pages.length ? 'No page gives the details you asked for' : 'No page about it was read');
};

export const ratingText = (r: ProductItem['rating']): string => (r ? `${r.value} of ${r.outOf}` : 'Not rated');
export const votesText = (r: ProductItem['rating']): string => (!r ? 'by the shops\' list' : r.count === undefined ? 'number of ratings not listed' : `${r.count.toLocaleString()} rating${r.count === 1 ? '' : 's'}`);

/** The shops whose listing a picture is from. */
export const photoCredits = (items: readonly ProductItem[]): { site: string; url: string }[] => {
  const by = new Map(items.flatMap((p) => (p.photo ? [[p.photo.site, p.photo] as const] : [])));
  return [...by.values()].map(({ site, url }) => ({ site, url }));
};

export interface BudgetScale {
  min: number;
  /** The far end stands for no limit. */
  max: number;
  step: number;
}
/** A range that holds every price and the budget, in steps a hand can hit. */
export const budgetScale = (prices: readonly number[], budget: number | null): BudgetScale | null => {
  const all = [...prices, ...(budget !== null ? [budget] : [])].filter((n) => Number.isFinite(n) && n > 0);
  if (!prices.length || !all.length) return null;
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const span = Math.max(high - low, high * 0.2);
  const rough = span / 40;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * ten).find((s) => s >= rough) ?? ten * 10);
  return { min: Math.max(0, Math.floor((low - span * 0.12) / step) * step), max: (Math.floor((high + span * 0.12) / step) + 1) * step, step };
};
export const budgetText = (budget: number | null, currency: string): string => (budget === null ? 'No limit' : priceText(budget, currency));
