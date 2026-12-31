// How long what the shops' list says may be kept, and what a saved copy of a product card holds.
//
// The list's terms allow a price and a stock line to be kept for ten minutes, and titles, photos and ratings for a day.
// A chat or a board tile is saved for good, so its copy keeps the product ids and what was read on the web (each with
// its link) and none of that; the card asks the shops again when someone opens it. Nothing here runs on a clock.

import type { EvidenceBoardArtifact, ProductFinderArtifact } from '../../apiTypes.js';
import { holdsFactChecks, savedBoard } from '../evidence/keep.js';
import { isPlaceStep, keptPlaces, keptStep } from '../places/keep.js';
import { isLentSource, keptTrip } from '../trip/lent.js';

export const PRICE_KEEP_MS = 10 * 60_000;
/** A device clock a little behind the server's is not a stale price. */
const CLOCK_SLACK_MS = 60_000;

/** When these prices may no longer be shown (ms since the epoch), or null for the made-up prices of an example. */
export const pricesUntil = (prices: ProductFinderArtifact['prices']): number | null => (prices.example ? null : Date.parse(prices.readAt) + PRICE_KEEP_MS);

/** The prices may be shown now. */
export const pricesFresh = (prices: ProductFinderArtifact['prices'], now = Date.now()): boolean => {
  if (prices.state !== 'read') return false;
  const until = pricesUntil(prices);
  // A time in the future is a clock that cannot be trusted, not a price that stays fresh longer.
  return until === null || (now < until && until - now <= PRICE_KEEP_MS + CLOCK_SLACK_MS);
};

const isFinder = (a: { type: string; data: unknown }): a is { type: 'product_finder'; data: ProductFinderArtifact } =>
  a.type === 'product_finder' && Array.isArray((a.data as Partial<ProductFinderArtifact> | null)?.products);

/** The copy that may be saved: no price, no stock, no title, photo or rating from the shops' list. */
export const savedFinder = (d: ProductFinderArtifact): ProductFinderArtifact => ({
  ...d,
  // Shops that never answered stay shops that never answered: there is no earlier price to speak of.
  prices: d.prices.state === 'read' ? { state: 'unkept', readAt: d.prices.readAt } : d.prices,
  products: d.products.map(({ title: _title, photo: _photo, rating: _rating, ...p }) => ({ ...p, offers: [] }))
});

const holdsShopWords = (d: ProductFinderArtifact): boolean =>
  d.prices?.state === 'read' || d.products.some((p) => p.offers?.length || p.title !== undefined || p.photo || p.rating);

const isEvidence = (a: { type: string; data: unknown }): a is { type: 'evidence_board'; data: EvidenceBoardArtifact } =>
  a.type === 'evidence_board' && holdsFactChecks(a.data as Partial<EvidenceBoardArtifact> | null);

type Card = { type: string; data: unknown };
type Step = { tool: string; summary?: string };

/** The list with what may be kept of each entry: the same list when that is all of it. */
const keptList = <T>(list: T[], keep: (x: T) => T): T[] => {
  const out = list.map((x) => (x && typeof x === 'object' ? keep(x) : x));
  return out.some((x, i) => x !== list[i]) ? out : list;
};

/** What is kept of a card's data, for the cards that hold other cards, places or steps. */
const keptData = (type: string, data: unknown): unknown => {
  if (type === 'trip_board') return keptTrip(data);
  if (type === 'places_results') return keptPlaces(data);
  const d = data as { artifact?: Card; items?: Card[]; steps?: Step[]; agents?: { toolEvents?: Step[] }[] } | null;
  if (type === 'live_monitor' && d?.artifact && typeof d.artifact === 'object') {
    const artifact = savedCard(d.artifact);
    return artifact === d.artifact ? data : { ...d, artifact };
  }
  if (type === 'widget_stack' && Array.isArray(d?.items)) {
    const items = keptList(d.items, savedCard);
    return items === d.items ? data : { ...d, items };
  }
  if (type === 'agent_activity' && Array.isArray(d?.steps)) {
    const steps = keptList(d.steps, keptStep);
    return steps === d.steps ? data : { ...d, steps };
  }
  if (type === 'swarm_trace' && Array.isArray(d?.agents)) {
    const agents = keptList(d.agents, (a) => {
      const toolEvents = Array.isArray(a.toolEvents) ? keptList(a.toolEvents, keptStep) : a.toolEvents;
      return toolEvents === a.toolEvents ? a : { ...a, toolEvents };
    });
    return agents === d.agents ? data : { ...d, agents };
  }
  return data;
};

const strippedCard = <A extends Card>(card: A): A => {
  if (isEvidence(card)) return { ...card, data: savedBoard(card.data) };
  const data = keptData(card.type, card.data);
  if (data !== card.data) return { ...card, data };
  return isFinder(card) && !card.data.prices?.example && holdsShopWords(card.data) ? { ...card, data: savedFinder(card.data) } : card;
};

/**
 * A card as it may be saved. Any other card, and one that holds nothing of the kind, is handed back as it is. So is a
 * damaged one: chats and boards are read as a list, and one broken card must not take the rest away.
 */
export const savedCard = <A extends Card>(card: A): A => {
  try {
    return strippedCard(card);
  } catch {
    return card;
  }
};

/** What an answer holds beside its words: its cards, the steps it took and what an unfinished one had found. */
interface Answer {
  artifacts?: Card[];
  toolEvents?: Step[];
  activity?: Step[];
  gathered?: { tool: string }[];
  citations?: { snippet?: string; credit?: string }[];
  variants?: unknown;
}

const savedAnswer = <T extends Answer>(answer: T): T => {
  const next: Answer = {};
  const put = <K extends keyof Answer>(name: K, was: Answer[K], now: Answer[K]) => {
    if (now !== was) next[name] = now;
  };
  if (Array.isArray(answer.artifacts)) put('artifacts', answer.artifacts, keptList(answer.artifacts, savedCard));
  if (Array.isArray(answer.toolEvents)) put('toolEvents', answer.toolEvents, keptList(answer.toolEvents, keptStep));
  if (Array.isArray(answer.activity)) put('activity', answer.activity, keptList(answer.activity, keptStep));
  // The text of a search for places is theirs. Continue looks it up again when the page was closed in between.
  if (Array.isArray(answer.gathered) && answer.gathered.some(isPlaceStep)) next.gathered = answer.gathered.filter((g) => !isPlaceStep(g));
  // A page of a map service stays in the list of sources, by its name and address. What it said of the journey does not.
  if (Array.isArray(answer.citations)) put('citations', answer.citations, keptList(answer.citations, (c) => (c.snippet !== undefined && isLentSource(c) ? (({ snippet: _said, ...rest }) => rest)(c) : c)));
  if (Array.isArray(answer.variants)) put('variants', answer.variants, keptList(answer.variants as Answer[], savedAnswer));
  return Object.keys(next).length ? { ...answer, ...next } : answer;
};

/**
 * The same for every answer of a chat, and every earlier version of one. The words of an answer are never touched. The
 * chat itself is handed back when nothing in it changes.
 */
export const savedTurns = <T extends object>(turns: readonly T[]): readonly T[] => keptList(turns as (T & Answer)[], savedAnswer);

/**
 * A fresh answer with prices only, put on the products the card already shows. A product the shops no longer answer
 * for keeps its place and has no offers.
 */
export const withFreshPrices = (d: ProductFinderArtifact, fresh: ProductFinderArtifact): ProductFinderArtifact => {
  const by = new Map(fresh.products.flatMap((p) => p.ids.map((id) => [id, p] as const)));
  const named = new Map(fresh.products.map((p) => [p.name, p] as const));
  return {
    ...d,
    prices: fresh.prices,
    products: d.products.map((p) => {
      if (fresh.prices.state !== 'read') return p;
      // The shops had not answered about this one before: it was asked for by its name.
      const now = p.unasked ? named.get(p.name) : undefined;
      if (p.unasked && !now) return p;
      if (now) {
        const { unasked: _unasked, ...known } = p;
        return { ...known, ids: now.ids, offers: now.offers, ...(now.title ? { title: now.title } : {}), ...(now.photo ? { photo: now.photo } : {}), ...(now.rating ? { rating: now.rating } : {}) };
      }
      const found = [...new Set(p.ids.flatMap((id) => by.get(id) ?? []))];
      const seen = new Set<string>();
      const first = found.find((f) => f.title) ?? found[0];
      return {
        ...p,
        offers: found.flatMap((f) => f.offers).filter((o) => !seen.has(o.id) && Boolean(seen.add(o.id))).sort((a, b) => a.price - b.price),
        ...(first?.title ? { title: first.title } : {}),
        ...(found.find((f) => f.photo)?.photo ? { photo: found.find((f) => f.photo)!.photo } : {}),
        ...(found.find((f) => f.rating)?.rating ? { rating: found.find((f) => f.rating)!.rating } : {})
      };
    })
  };
};
