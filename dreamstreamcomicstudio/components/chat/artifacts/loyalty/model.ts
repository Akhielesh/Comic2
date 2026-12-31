// Loyalty programs worked out: what expires first, how far the next tier is and what that means a week, and what a point
// is worth for one booking. No value of a point is assumed: it comes from two prices of the same thing. Pure.
import type { LoyaltyCard, PointsOffer } from '../../../../apiTypes';
import { dayPart, daysBetween } from '../../../../shared/clocks/trip';

export const amount = (n: number): string => Math.round(n).toLocaleString();
export const unitOf = (c: LoyaltyCard): string => c.pointsLabel?.trim() || 'points';

/** Never more than the last four, whatever an old card holds. */
export const maskOf = (number: string | undefined): string | null => {
  const digits = number?.replace(/[^\p{L}\p{N}]/gu, '') ?? '';
  return digits ? `ending in ${digits.slice(-4)}` : null;
};

/** "in 17 days", "in 4 months", "tomorrow". */
export const awayText = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : days < 60 ? `in ${days} days` : `in ${Math.round(days / 30.4)} months`);

export interface Expiry {
  card: LoyaltyCard;
  date: string;
  days: number;
  points?: number;
}
/** What expires from today on, the soonest first. A date in words cannot be placed and is left to the program's own line. */
export const expiries = (cards: readonly LoyaltyCard[], today: string): Expiry[] =>
  cards
    .flatMap((card) => {
      const date = dayPart(card.expiry);
      const days = date ? daysBetween(today, date) : -1;
      return date && days >= 0 ? [{ card, date, days, points: card.expiring ?? card.points }] : [];
    })
    .sort((a, b) => a.days - b.days);

export interface Tier {
  card: LoyaltyCard;
  /** 0 to 1 of the way. */
  share: number;
  left: number;
  unit: string;
  days: number | null;
  /** What it takes a week until the count starts again. */
  weekly: number | null;
}
export const tierOf = (card: LoyaltyCard, today: string): Tier | null => {
  const p = card.tierProgress;
  if (!p || !Number.isFinite(p.value) || !Number.isFinite(p.max) || p.max <= 0) return null;
  const left = Math.max(0, p.max - p.value);
  const by = dayPart(p.by);
  const days = by ? daysBetween(today, by) : null;
  return { card, share: Math.min(1, Math.max(0, p.value / p.max)), left, unit: p.unit?.trim() || unitOf(card), days: days !== null && days >= 0 ? days : null, weekly: days !== null && days >= 7 && left ? left / (days / 7) : null };
};
export const tierWords = (t: Tier): string => {
  const next = t.card.tierProgress?.nextTier;
  if (!t.left) return next ? `${next} is reached` : 'The next tier is reached';
  return `${amount(t.left)} ${t.unit} to ${next ?? 'the next tier'}`;
};
/** "about 3.4 nights a week until 31 Dec" */
export const paceWords = (t: Tier, day: (iso: string) => string): string | null => {
  if (t.weekly === null) return null;
  const each = t.weekly >= 10 ? amount(t.weekly) : t.weekly.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return `about ${each} ${t.unit} a week until ${day(dayPart(t.card.tierProgress!.by)!)}`;
};

/** The one thing worth knowing now: what is about to go, else the nearest tier, else that nothing is known to expire. */
export const leadOf = (cards: readonly LoyaltyCard[], today: string): string => {
  const [soon] = expiries(cards, today);
  if (soon && soon.days <= 120) return `${soon.points !== undefined ? `${amount(soon.points)} ${unitOf(soon.card)}` : `Your ${unitOf(soon.card)}`} with ${soon.card.program} expire ${awayText(soon.days)}.`;
  const words = cards.find((c) => c.expiry && !dayPart(c.expiry));
  const near = cards.flatMap((c) => tierOf(c, today) ?? []).filter((t) => t.left > 0).sort((a, b) => b.share - a.share)[0];
  if (near && near.share >= 0.5) return `${tierWords(near)} with ${near.card.program}.`;
  return soon ? `Nothing expires before ${new Date(`${soon.date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}.` : words ? `${words.program}, expiry: ${words.expiry}.` : 'No expiry dates were given.';
};

/** What one point saves, in hundredths of the currency: the price in money, less what is still paid with points. */
export const centsPerPoint = (o: Pick<PointsOffer, 'points' | 'cash' | 'fees'>): number | null => {
  const saved = o.cash - (o.fees ?? 0);
  return o.points > 0 && Number.isFinite(saved) && o.cash > 0 ? (saved / o.points) * 100 : null;
};
export const centsText = (cents: number, currency: string): string => {
  const n = cents.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === 'USD' || currency === 'EUR' || currency === 'CAD' || currency === 'AUD' ? `${n} cents` : currency === 'GBP' ? `${n} pence` : `${(cents / 100).toLocaleString(undefined, { maximumSignificantDigits: 3 })} ${currency}`;
};
