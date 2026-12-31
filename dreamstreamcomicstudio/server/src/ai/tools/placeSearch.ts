// Which service answers find_places, and what is said when the first choice could not.
//
//  - Places to stay: the hotel service first, when one is connected (guest ratings, likes and complaints).
//  - With a food rule: OpenStreetMap first, because only it states what a kitchen can cook.
//  - Everything else: Foursquare when it has a key, then OpenStreetMap, which needs none.

import type { PlaceResult, PlacesResultsArtifact } from '../../../../apiTypes.js';
import { ProviderBudgetError } from '../../lib/providerUsage.js';
import { foodRules, mustConfirm, openWords } from '../../lib/travel/diet.js';
import { findPlacesFoursquare, foursquareEnabled, FoursquareError } from './foursquare.js';
import { enrichPhotos, findHotels, findPlaces, isFoodQuery, isStayQuery, osmFilters, PLACES_BUDGET_MS, type FindPlacesArgs } from './places.js';
import type { ToolExecResult } from './types.js';

export interface PlaceSearch {
  data: PlacesResultsArtifact;
  notice?: ToolExecResult['notice'];
}

/** What went wrong at Foursquare, in words, and what the owner can do about it. */
export const foursquareTrouble = (err: unknown): { message: string; fix?: string } => {
  if (err instanceof FoursquareError) {
    if (err.fault === 'key') return { message: 'Foursquare refused the key', fix: 'Make a new service key in the Foursquare console and set FOURSQUARE_API_KEY' };
    if (err.fault === 'credits') return { message: 'Foursquare has no calls left on this account', fix: 'Wait for the new month or add credits in the Foursquare console' };
    if (err.fault === 'busy') return { message: 'Foursquare is busy right now' };
  }
  if (err instanceof ProviderBudgetError) return { message: err.window === 'day' ? "Today's share of free Foursquare calls is used up" : 'Too many Foursquare searches in one minute' };
  return { message: 'Foursquare did not answer' };
};

const MAP_ONLY = 'these are OpenStreetMap results, which have no guest ratings';

const DIET_IN_QUERY = /\b(?:vegetarian|veggie|veg|vegan|plant[- ]based|egg[- ]?(?:less|free)|pesc[ae]tarian|halal|kosher|jain|gluten[- ]?free|(?:dairy|lactose|nut)[- ]?free|friendly)\b/gi;
/** "vegan food" with a diet is a search for food: left in, the word would be taken for a restaurant's name. */
const withoutDiet = (query: string): string => query.replace(DIET_IN_QUERY, ' ').replace(/\s+/g, ' ').trim() || 'restaurants';

/** "Near me", as a model may write it into the place: that is where the person is, not a town called Me. */
const HERE = /^(?:near\s+|around\s+)?(?:me|here|us|nearby|my (?:location|place|area|position)|(?:the |your |user'?s? )?current location)$/i;

const SERVES_FOOD = /restaurant|caf[eé]|coffee|food|bar\b|pub|pizz|bak(?:ery|eries)|grill|diner|bistro|steak|ice cream|deli|tea|buffet|joint/i;

export const searchPlaces = async (given: FindPlacesArgs, signal?: AbortSignal): Promise<PlaceSearch> => {
  // "My daughter can't have nuts" is a rule like one that was ticked. What has no name here ("no sesame") stays open.
  const { rules, open } = foodRules({ diet: given.diet ?? [], dietNote: given.dietNote });
  const asked = { ...given, ...(rules.length ? { diet: rules } : {}), near: HERE.test(given.near?.trim() ?? '') ? undefined : given.near };
  const found = await search(asked, signal);
  // Whoever answered: an allergy, and a rule that makes somebody ill, is the kitchen's to confirm. No source settles it.
  if (!isFoodQuery(withoutDiet(asked.query)) || (!open.length && !mustConfirm(rules))) return found;
  // A name can be a shop's as well: then only what is known to serve food.
  const named = !osmFilters(withoutDiet(asked.query)).matched;
  const results = found.data.results.map((p): PlaceResult => {
    if (named && !p.cuisine && !SERVES_FOOD.test(p.category ?? '')) return p;
    const why = (p.matchWhy ?? 'Nothing here says what this kitchen can keep apart').replace(/\.$/, '');
    if (open.length) return { ...p, diet: 'ask', matchWhy: `${why.replace(/\. Confirm with the kitchen\b.*$/i, '')}. Nothing here speaks of ${openWords(open)}. Confirm with the kitchen before you order.` };
    return /confirm with the kitchen/i.test(why) ? p : { ...p, diet: p.diet ?? 'ask', matchWhy: `${why}. Confirm with the kitchen before you order.` };
  });
  return { ...found, data: { ...found.data, results } };
};

const search = async (asked: FindPlacesArgs, signal?: AbortSignal): Promise<PlaceSearch> => {
  const args = asked.diet?.length ? { ...asked, query: withoutDiet(asked.query) } : asked;
  const until = Date.now() + PLACES_BUDGET_MS;
  const left = () => Math.max(2_000, until - Date.now());
  const label = osmFilters(args.query).label;

  if (isStayQuery(args.query)) {
    try {
      const hotels = await findHotels(args, signal);
      if (hotels?.results.length) return { data: hotels };
    } catch (err) {
      if (signal?.aborted) throw err;
      // The map still knows the hotels, only not what guests think of them.
    }
  }

  const byMap = async (): Promise<PlacesResultsArtifact> => findPlaces(args, signal, left());
  const byFoursquare = async (): Promise<PlacesResultsArtifact> => {
    const diet = isFoodQuery(args.query) ? args.diet : undefined;
    const data = await findPlacesFoursquare({ query: args.query, near: args.near, userLocation: args.userLocation, label, diet }, signal);
    // The free fields hold no photo; a place's own website often does.
    if (data.results.length && !data.results.some((p) => p.image)) await enrichPhotos(data.results, Math.min(3_000, until - Date.now()));
    return data;
  };

  if (args.diet?.length && isFoodQuery(args.query)) {
    let failed: unknown;
    try {
      const data = await byMap();
      if (data.results.length || !foursquareEnabled()) return { data };
    } catch (err) {
      if (signal?.aborted || !foursquareEnabled()) throw err;
      failed = err;
    }
    try {
      return { data: await byFoursquare(), notice: { level: 'info', message: `${failed ? 'The map servers did not answer' : 'OpenStreetMap has nothing here'}, so these come from Foursquare, which says little about diets.` } };
    } catch (err) {
      throw failed ?? err;
    }
  }

  if (!foursquareEnabled()) {
    return { data: await byMap(), notice: { level: 'info', message: `No Foursquare key is set, so ${MAP_ONLY}.`, fix: 'Set FOURSQUARE_API_KEY' } };
  }
  try {
    const data = await byFoursquare();
    if (data.results.length) return { data };
  } catch (err) {
    if (signal?.aborted) throw err;
    const { message, fix } = foursquareTrouble(err);
    return { data: await byMap(), notice: { level: 'warn', message: `${message}, so ${MAP_ONLY}.`, ...(fix ? { fix } : {}) } };
  }
  return { data: await byMap(), notice: { level: 'info', message: `Foursquare had no matches here, so ${MAP_ONLY}.` } };
};

const DIET_WORDS: Record<NonNullable<PlaceResult['diet']>, string> = {
  all: 'whole kitchen fits',
  marked: 'has dishes that fit',
  said: 'said to fit',
  ask: 'not stated, ask first'
};

/** One line per place for the model: only what a source said, with who said it. */
export const placeLine = (p: PlaceResult, i: number): string =>
  [
    `[${i + 1}] ${p.name}`,
    p.distanceKm != null ? `${p.distanceKm} km` : '',
    p.rating != null ? `${p.rating} of ${p.ratingScale ?? 5}${p.reviewCount ? ` from ${p.reviewCount} reviews` : ''}` : '',
    p.cuisine ?? '',
    p.diet ? `${DIET_WORDS[p.diet]}${p.matchWhy ? ` (${p.matchWhy})` : ''}` : '',
    p.pros?.length ? `liked: ${p.pros.map((x) => x.text).join('; ')}` : '',
    p.cons?.length ? `complaints: ${p.cons.map((x) => x.text).join('; ')}` : '',
    p.openingHours ?? '',
    p.website ?? ''
  ]
    .filter(Boolean)
    .join(' · ');
