// Where this person can eat. The question is not "what is good" but "can this kitchen feed them, and who says so".
//
//  1. The map (OpenStreetMap): what a kitchen states about diets, its hours and its website, within walking distance.
//  2. Pages: what people like, what they complain about and what to order. reviews.ts checks whose words they are.
//  3. Both together: a place is as sure as its best evidence for each rule, and no surer than its weakest rule.
// "Ask first" is an answer. A place nobody says anything about is never called suitable.

import type { DietMatch, TripBrief, TripDiet, TripFood, TripGap, TripPlace, TripPoint } from '../../../../../shared/trip/types.js';
import { CLASHES, cooksWith, cooksWithWords, deniesDiet, dietFilters, dietSearchWords, foodRules, hasFoodRule, matchRank, mustConfirm, namesForbidden, openWords, osmDiet, saysDiet, type FoodRules, type OpenRule } from '../../../lib/travel/diet.js';
import { FOOD_FILTER, foodQuery, namedQuery, osmPlaces, type OsmPlace } from '../../../lib/travel/overpass.js';
import { accessOf, needsAccess } from '../access.js';
import type { SourceInput } from '../book.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import { mapLink, osmLink, placeWords } from '../links.js';
import type { PullDoc } from '../pull.js';
import {
  bestRating, branchesOf, branchIn, factOf, inTime, inTurns, kmBetween, many, NO_REVIEWS, onMap, osmSource, ownSite, packSources, pointsOf, readingPlan, readPlaces, sentence, siteOf, slug, stopsToResearch,
  tellingWords, tidy, townsOf, type Named
} from '../reviews.js';
import { joined } from './countries.js';

/** The run gives everybody about 28 seconds, the look-up of the towns included. */
const JOB_MS = 23_000;
const SPARE_MS = 1_200;
/** Web searches are shared by the whole trip: this many stops get one. The map is asked for every stop. */
const MAX_RESEARCHED = 4;
/** How far from the centre a place named on a page may be and still count as being in town. */
const TOWN_M = 8_000;
const perStop = (stops: number): number => (stops <= 1 ? 8 : stops === 2 ? 6 : stops === 3 ? 5 : 4);

// ------------------------------------------------------------ the rules ------

/** What they ticked and what they said, as rules that can be looked up. The rest of their words: `foodRules(brief).open`. */
export const rulesOf = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): TripDiet[] => foodRules(brief).rules;

const FREE_OF: Record<TripDiet, string> = {
  vegetarian: 'vegetarian food', vegan: 'vegan food', eggless: 'food without eggs', pescatarian: 'fish or vegetarian food', halal: 'halal food', kosher: 'kosher food',
  jain: 'Jain food', 'gluten-free': 'gluten-free food', 'dairy-free': 'food without dairy', 'nut-free': 'food without nuts'
};
const ruleWords = ({ rules, open }: FoodRules): string => joined([...rules.map((d) => FREE_OF[d]), ...(open.length ? [openWords(open)] : [])]);

/**
 * A dish worth passing on: for somebody with a rule, only when the kitchen fits as a whole or the words say the dish does.
 * With a rule nothing here can check, no dish is: "try the garlic prawns" is no tip for somebody who said "no shellfish".
 */
export const dishFits = (dish: string, line: string, rules: TripDiet[], match: DietMatch, open: OpenRule[] = []): boolean =>
  !open.length && (rules.length > 0 || match === 'all') &&
  rules.every((d) => (saysDiet(dish, d) || !(CLASHES[d] ?? []).some((re) => re.test(dish))) && (match === 'all' || saysDiet(line, d)));

// ------------------------------------------------------------- evidence ------

interface Verdict {
  match: DietMatch;
  why?: string;
  /** Pages that say it. */
  said: SourceInput[];
  /** Worth asking: something points to it. */
  lead: boolean;
  /** Sentences that say it cannot. */
  against: { text: string; from: SourceInput }[];
}

const pageOf = (doc: PullDoc, snippet: string): SourceInput => ({ url: doc.url, title: doc.title, snippet, publishedAt: doc.publishedAt, credit: doc.credit });

/** The shortest words of a page that say the kitchen cooks with it, and whether one says so of everything it serves. */
const heldBy = (named: Named | null, rule: TripDiet | OpenRule): { lines: Verdict['against']; inAll: boolean } => {
  const holds = (named?.lines ?? []).filter((l) => l.text.length <= 320).map((l) => ({ l, how: cooksWith(l.text, rule) })).filter((x) => x.how);
  const inAll = holds.filter((x) => x.how === 'all');
  const lines = (inAll.length ? inAll : holds).sort((a, b) => a.l.text.length - b.l.text.length).slice(0, 1).map(({ l }) => ({ text: tidy(l.text), from: pageOf(l.doc, l.text) }));
  return { lines, inAll: inAll.length > 0 };
};

/** What map and pages say together. Null when one of them says no to one of the rules. */
export const judge = (tags: Record<string, string>, named: Named | null, known: TripDiet[], brief: Pick<TripBrief, 'dietNote'>): Verdict | null => {
  const note = (brief.dietNote ?? '').trim();
  const { rules, open, serious } = foodRules({ diet: known, dietNote: note });
  // A food we have no name for ("sesame"): no page can call a kitchen safe for it, but one can say what is in the food.
  // With an allergy, a kitchen that has it in everything is left out. With a wish, it is said, and it comes last.
  const against: Verdict['against'] = [];
  const has: OpenRule[] = [];
  let inAll = false;
  for (const o of open) {
    const holds = heldBy(named, o);
    if (holds.inAll && o.serious) return null;
    inAll ||= holds.inAll;
    if (holds.lines.length) has.push(o);
    against.push(...holds.lines.filter((h) => !against.some((a) => a.text === h.text)));
  }
  const unread = open.filter((o) => !has.includes(o));
  // A rule we have no name for ("no shellfish"): nobody can be called safe.
  if (!rules.length) return open.length ? { match: 'ask', why: [has.length && cooksWithWords(has), unread.length && `Nothing says whether it can keep to ${openWords(unread)}.`, 'Ask first.'].filter(Boolean).join(' '), said: [], lead: false, against } : { match: 'all', said: [], lead: true, against: [] };
  const onMapToo = osmDiet(tags, rules);
  if (!onMapToo) return null;
  const said: SourceInput[] = [];
  const reasons: string[] = [];
  let usedPage = false;
  let match: DietMatch = 'all';
  let lead = onMapToo.lead;
  for (const d of rules) {
    const map = osmDiet(tags, [d])!;
    let here: DietMatch = map.match;
    let why = map.why;
    if (map.match === 'ask' && named) {
      const line = named.lines.filter((l) => l.text.length <= 320 && saysDiet(l.text, d)).sort((a, b) => a.text.length - b.text.length)[0];
      // A guide to vegan kitchens that lists it says so too, unless its own words about the place say otherwise.
      const no = named.lines.find((l) => deniesDiet(l.text, d));
      const list = !line && !no ? named.docs.find((doc) => saysDiet(doc.title, d)) : undefined;
      if (line) {
        here = 'said';
        why = `${siteOf(line.doc.url)}: "${tidy(line.text).replace(/\.$/, '')}"`;
        said.push(pageOf(line.doc, line.text));
      } else if (list) {
        here = 'said';
        why = `Listed by ${siteOf(list.url)} in "${tidy(list.title)}"`;
        const mention = named.lines.find((l) => l.doc === list)?.text;
        said.push(pageOf(list, mention ?? list.title));
      }
      if (line || list) usedPage = lead = true;
      if (no) against.push({ text: tidy(no.text), from: pageOf(no.doc, no.text) });
    }
    // What a page says is in the food counts against a kitchen, whoever calls it suitable.
    if (named && (mustConfirm([d]) || serious.includes(d) || d === 'jain')) {
      const holds = heldBy(named, d);
      if (holds.inAll) return null;
      const one = holds.lines[0];
      if (one && !against.some((a) => a.text === one.text)) against.push(one);
      // A vegan kitchen stood in for a Jain one until its own page named the garlic.
      if (one && d === 'jain' && here !== 'ask' && !/^(?:only|yes)$/i.test(tags['diet:jain'] ?? '')) here = 'ask';
    } else if (named && heldBy(named, d).inAll) {
      // Meat on the menu is no news to a vegetarian. Meat in every dish leaves them nothing to order.
      return null;
    }
    if (matchRank(here) > matchRank(match)) match = here;
    if (why && !reasons.includes(why)) reasons.push(why);
  }
  let why = usedPage ? reasons.map((r) => r.replace(/\.$/, '')).join('. ') : onMapToo.why;
  if (!why) why = `Nothing found says whether it cooks ${joined(rules.map((d) => FREE_OF[d]))}. Ask first.`;
  // What the rules do not cover is said out loud, and the kitchen is one to ask: the match above knows nothing about it.
  if (open.length) {
    match = 'ask';
    why = [`${why.replace(/\.$/, '')}.`, has.length && cooksWithWords(has), unread.length && `Nothing was checked for ${openWords(unread)}.`].filter(Boolean).join(' ');
    if (inAll) lead = false;
  }
  if (open.length || mustConfirm(rules, note)) why = `${why.replace(/\.$/, '')}. Confirm with the kitchen before you order.`;
  return { match, why, said, lead, against };
};

// ----------------------------------------------------------------- meals ------

export type Meal = 'breakfast' | 'lunch' | 'dinner';
const minutes = (h: string, m: string): number => Number(h) * 60 + Number(m);

/** The meals a place is likely good for. It only spreads the choice over the day and is never shown as a fact. */
export const mealsOf = (tags: Record<string, string>, words = ''): Set<Meal> => {
  const out = new Set<Meal>();
  const cafe = tags.amenity === 'cafe' || /coffee|breakfast|bakery|brunch/i.test(`${tags.cuisine ?? ''} ${words}`);
  const spans = [...(tags.opening_hours ?? '').matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)].map((m) => {
    const from = minutes(m[1], m[2]);
    const to = minutes(m[3], m[4]);
    // "18:00-02:00" closes the next day.
    return [from, to <= from ? to + 1_440 : to];
  });
  const open = (at: number) => spans.some(([a, b]) => a <= at && b > at);
  if (spans.length ? open(minutes('9', '30')) : cafe) out.add('breakfast');
  if (spans.length ? open(minutes('12', '45')) : true) out.add('lunch');
  if (spans.length ? open(minutes('19', '45')) : !cafe) out.add('dinner');
  return out;
};

interface Candidate {
  name: string;
  place: OsmPlace | null;
  /** More than one of this name in town and nobody says which: the one that states the least. Its door is not shown. */
  branch?: OsmPlace;
  named: Named | null;
  verdict: Verdict;
  meals: Set<Meal>;
  score: number;
}

/** The best ones, with something for the morning, midday and evening when there is. The surest kitchens come first. */
export const pick = <C extends Pick<Candidate, 'verdict' | 'meals' | 'score'>>(all: C[], want: number): C[] => {
  const order = (a: C, b: C) => matchRank(a.verdict.match) - matchRank(b.verdict.match) || b.score - a.score;
  const sure = all.filter((c) => c.verdict.match !== 'ask').sort(order);
  const ask = all.filter((c) => c.verdict.match === 'ask').sort((a, b) => Number(b.verdict.lead) - Number(a.verdict.lead) || order(a, b));
  // Places to ask fill a short list; they never push out a kitchen that says it can.
  const pool = [...sure, ...ask.slice(0, sure.length >= want ? 0 : Math.min(want - sure.length, Math.max(3, Math.ceil(want / 2))))];
  const out: C[] = [];
  for (const meal of ['breakfast', 'lunch', 'dinner'] as const) {
    const one = pool.find((c) => c.meals.has(meal) && !out.includes(c));
    if (one && !out.some((c) => c.meals.has(meal)) && out.length < want) out.push(one);
  }
  for (const c of pool) if (out.length < want && !out.includes(c)) out.push(c);
  return out.sort(order);
};

// -------------------------------------------------------------- one stop ------

interface Found {
  food: TripFood[];
  /** Kitchens seen on the map; null when it did not answer. */
  seen: number | null;
  pages: number;
  /** False when neither the map nor a search could be asked. */
  asked: boolean;
}

const cuisineOf = (tags: Record<string, string>): string | undefined => {
  const words = (tags.cuisine ?? '').split(/[;,]/).map((w) => w.trim().replace(/_/g, ' ')).filter(Boolean).slice(0, 3);
  const kind = ({ cafe: 'cafe', fast_food: 'quick food', food_court: 'food court', ice_cream: 'ice cream', pub: 'pub', bar: 'bar' } as Record<string, string>)[tags.amenity];
  const all = [...new Set([...(kind ? [kind] : []), ...words])];
  return all.length ? tidy(all.join(', ')) : undefined;
};
const shut = (tags: Record<string, string>): boolean => /^(?:closed|off)$/i.test((tags.opening_hours ?? '').replace(/["\s]/g, ''));

const eatAt = async (env: TripEnv, stop: TripPlace, { rules, open }: FoodRules, want: number, search: boolean, left: () => number): Promise<Found> => {
  const { brief, book, signal } = env;
  const picky = hasFoodRule(brief);
  const plan = readingPlan(townsOf(brief.stops).length);
  const scan = inTime(osmPlaces(foodQuery(stop, dietFilters(rules)), { signal, waitMs: Math.min(15_000, left()) }), left(), null, signal);
  // Awaited further down: a stop before that must not leave it unheard.
  scan.catch(() => undefined);

  const word = dietSearchWords(rules);
  const asked = search
    ? await inTime(
        env.research(word ? `best ${word} restaurants in ${placeWords(stop)} reviews` : `best local restaurants and cafes in ${placeWords(stop)} loved by locals`, { pages: plan.pages, maxChars: 7_000, skip: NO_REVIEWS }),
        Math.min(11_000, left()), { docs: [] as PullDoc[], status: 'error' as const }, signal
      )
    : { docs: [] as PullDoc[], status: 'error' as const };
  const docs = asked.docs.slice(0, plan.pages);
  // The map's names help tell whose sentence is whose. They are worth a short wait, not a long one.
  const early = docs.length ? await inTime(scan, 1_500, null, signal) : null;
  const named = docs.length ? await inTime(readPlaces(env, docs, stop, 'restaurant', { ...plan, others: early?.map((p) => p.name) }), Math.min(11_000, left()), [] as Named[], signal) : [];
  const near = (await scan)?.filter((p) => !shut(p.tags)) ?? null;

  // Pages name places further out than the walk around the centre: look those up by name.
  const missing = named.filter((n) => onMap(n.name, near ?? [], stop) === null);
  const query = missing.length ? namedQuery(stop, FOOD_FILTER, missing.map((n) => tellingWords(n.name, stop.name)), TOWN_M) : null;
  const far = query && left() > 2_000 ? await inTime(osmPlaces(query, { signal, waitMs: Math.min(9_000, left()) }), left(), null, signal) : null;
  const known = near || far ? [...(near ?? []), ...(far ?? []).filter((p) => !shut(p.tags) && !(near ?? []).some((o) => o.type === p.type && o.id === p.id))] : null;
  // Whether a name that is missing from the map was really looked for.
  const looked = !!far || (!query && !!near);

  const candidates: Candidate[] = [];
  const add = (name: string, place: OsmPlace | null, n: Named | null, branches: OsmPlace[] = []): boolean => {
    // Of several branches the least sure one counts: a review of one is no word about the kitchen of the next.
    const said = branches.map((p) => ({ p, v: judge(p.tags, n, rules, brief) })).sort((a, b) => (b.v ? matchRank(b.v.match) : 9) - (a.v ? matchRank(a.v.match) : 9))[0];
    const verdict = said ? said.v : judge(place?.tags ?? {}, n, rules, brief);
    if (!verdict) return false;
    const kinds = new Set(n?.facts.map((f) => f.kind));
    const score =
      kinds.size * 2 + (n ? Math.min(3, n.docs.length) * 2 : 0) + (place ? 2 : 0) + (place?.tags.opening_hours ? 1 : 0) + (place && ownSite(place.tags) ? 1 : 0) -
      (place ? Math.min(3, kmBetween(stop, place)) : 1) - verdict.against.length * 3 - (place?.tags.wheelchair === 'no' && needsAccess(brief) ? 100 : 0);
    candidates.push({ name, place, ...(said ? { branch: said.p } : {}), named: n, verdict, meals: mealsOf(place?.tags ?? {}, n?.lines.map((l) => l.text).join(' ')), score });
    return true;
  };
  const used = new Set<OsmPlace>();
  for (const n of named) {
    const at = known && onMap(n.name, known, stop);
    const branches = known && at === 'several' ? branchesOf(n.name, known, stop) : [];
    const meant = at === 'several' ? branchIn(branches, factOf(n, 'area')?.text) : at;
    const place = meant && !used.has(meant) ? meant : null;
    // Left out because one branch says no: the others may still come in on their own, by the map.
    if (add(n.name, place, n, place ? [] : branches) || place) for (const p of place ? [place] : branches) used.add(p);
  }
  // Kitchens only the map knows: with a rule, those that state something about it; without one, only when no page helped.
  const quiet = (near ?? []).filter((p) => !used.has(p));
  if (rules.length) for (const p of quiet) if (osmDiet(p.tags, rules)?.lead) add(p.name, p, null);
  if (candidates.length < 3) {
    const rest = quiet.filter((p) => !candidates.some((c) => c.place === p) && p.tags.amenity !== 'bar' && p.tags.amenity !== 'fast_food' && (p.tags.opening_hours || p.tags.cuisine));
    for (const p of rest.sort((a, b) => Object.keys(b.tags).length - Object.keys(a.tags).length).slice(0, 6)) add(p.name, p, null);
  }

  const chosen = pick(candidates, want);
  const food = chosen.map((c): TripFood => {
    const { place, branch, named: n, verdict } = c;
    const tags = place?.tags ?? {};
    const stated = place ?? branch;
    const mapSrc = stated ? book.src(osmSource(stated, /^(?:amenity|cuisine|diet:|opening_hours|website|contact:website|addr:)/)) : [];
    const price = n && factOf(n, 'price');
    const rating = n && bestRating(n);
    const area = n && factOf(n, 'area');
    const site = place && ownSite(tags);
    const cuisine = cuisineOf(tags);
    const dish = n?.facts.find((f) => f.kind === 'dish' && dishFits(f.text, n.lines.filter((l) => l.text.toLowerCase().includes(f.text.toLowerCase())).map((l) => l.text).join(' '), rules, picky ? verdict.match : 'all', open));
    const door = needsAccess(brief) ? accessOf(place, book) : {};
    const pros: TripPoint[] = [...(door.pro ? [door.pro] : []), ...(n ? pointsOf(n, 'liked', 6).filter((p) => !picky || !namesForbidden(p.text, { rules, open })).slice(0, dish ? 2 : 3) : []), ...(dish && dish.kind === 'dish' ? [{ text: `To order: ${dish.text.replace(/^(?:the|an?|their)\s+/i, '')}`, src: dish.src }] : [])];
    const cons: TripPoint[] = [...(door.con ? [door.con] : []), ...verdict.against.slice(0, 1).map((a) => ({ text: a.text, src: book.src(a.from) })), ...(n ? pointsOf(n, 'complaint', 3) : [])].filter((p) => p.src.length).slice(0, 3);
    const noteText = place
      ? n || picky ? undefined : 'From the map only: no reviews of it were read.'
      : branch ? 'It has more than one branch in town: check which one this is about.'
      : !looked ? 'The map did not answer, so where it stands is not checked.' : 'Named on a page but not found on the map: check that it is open.';
    const street = tags['addr:suburb'] ?? tags['addr:neighbourhood'] ?? tags['addr:street'];
    const said = { src: book.src(...verdict.said) };
    const first = { src: n ? [...n.facts[0].src] : [] };
    const one: TripFood = {
      key: `food-${stop.key}-${slug(c.name)}`, name: place?.name ?? c.name, placeKey: stop.key,
      ...(area || street ? { area: area ? area.text : street } : {}),
      ...(cuisine ? { cuisine } : {}),
      ...(place ? { lat: place.lat, lng: place.lng } : {}),
      match: verdict.match,
      ...(verdict.why ? { matchWhy: verdict.why } : {}),
      ...(tags.opening_hours ? { hours: tags.opening_hours } : {}),
      ...(price ? { price: { ...price.money, per: 'meal' as const, basis: 'reported' as const, ...(price.covers ? { covers: price.covers } : {}), src: price.src } } : {}),
      ...(rating ? { rating } : {}),
      pros, cons,
      links: [...(site ? [site] : []), { ...mapLink(`${place?.name ?? c.name}, ${placeWords(stop)}`), label: 'Reviews and photos' }, ...(place ? [osmLink(place.type, place.id)] : [])],
      ...(noteText ? { note: noteText } : {}),
      src: []
    };
    packSources(book, [said, first, one.price, one.rating, ...one.pros, ...one.cons]);
    // What says it can feed them comes first: the board shows these beside the reason.
    one.src = [...new Set([...said.src, ...mapSrc, ...first.src])];
    return one;
  });
  return { food: food.filter((f) => f.src.length), seen: near ? near.length : null, pages: docs.length, asked: !!near || asked.status !== 'error' };
};

// ----------------------------------------------------------------- the job ------

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => Math.max(0, JOB_MS - SPARE_MS - (Date.now() - began));
  const { brief } = env;
  const stops = townsOf(brief.stops);
  if (!stops.length) return nothing('Pick a place to go and places to eat can be looked up.');
  const may = foodRules(brief);
  const { rules } = may;
  const picky = hasFoodRule(brief);
  const searched = stopsToResearch(stops, MAX_RESEARCHED);
  const each = await Promise.all(stops.map((s) => eatAt(env, s, may, perStop(stops.length), searched.includes(s), left)));

  const food = inTurns(each.map((f) => f.food));
  const keys = new Set<string>();
  for (const f of food) {
    const base = f.key;
    for (let n = 2; keys.has(f.key); n += 1) f.key = `${base}-${n}`;
    keys.add(f.key);
  }

  const word = dietSearchWords(rules);
  const gaps: TripGap[] = stops.flatMap((stop, i): TripGap[] => {
    const f = each[i];
    const links = [{ ...mapLink(`${word ? `${word} ` : ''}restaurants in ${placeWords(stop)}`), label: `${word ? `${tidy(word)} restaurants` : 'Restaurants'} on the map` }];
    const gap = (text: string): TripGap[] => [{ key: `gap-food-${stop.key}`, section: 'food', placeKey: stop.key, text, links }];
    if (!f.food.length && f.asked && f.seen === null) return gap(`The map did not answer just now${f.pages ? `, and no page that was read names a place to eat in ${stop.name} clearly enough to show` : `, so places to eat in ${stop.name} are not known`}.`);
    if (!f.food.length) return gap(f.asked ? `No place to eat in ${stop.name} was named clearly enough to show.` : `Places to eat in ${stop.name} could not be checked just now.`);
    if (picky && !f.food.some((x) => x.match !== 'ask')) return gap(`Nothing found says that a kitchen in ${stop.name} can keep to ${ruleWords(may)}. The places here are ones to ask.`);
    return [];
  });
  if (!food.length) return nothing(each.some((f) => f.asked && f.seen === null) && !each.some((f) => f.seen !== null) ? 'The map did not answer just now, and no page names a place to eat clearly enough to show.' : each.some((f) => f.asked) ? 'No place to eat was named clearly enough to show.' : 'Places to eat could not be checked just now.', gaps);

  const count = (m: DietMatch) => food.filter((f) => f.match === m).length;
  const seen = each.reduce((n, f) => n + (f.seen ?? 0), 0);
  const pages = each.reduce((n, f) => n + f.pages, 0);
  return {
    patch: { food, gaps },
    state: gaps.length || each.some((f) => f.seen === null || f.food.length < 3) ? 'partial' : 'ready',
    note: sentence([
      seen > 0 && `looked at ${many(seen, 'kitchen')} on the map`,
      pages > 0 && `read ${many(pages, 'page')}`,
      `kept ${food.length}`,
      picky && count('all') > 0 && `${count('all')} where everything fits`,
      picky && count('ask') > 0 && `${count('ask')} to ask first`,
      each.some((f) => f.seen === null) && 'the map did not answer for every stop'
    ])
  };
};

export const foodJob: TripJob = {
  section: 'food',
  step: 'trip_food',
  ms: JOB_MS,
  // Nothing here moves with the dates: opening hours are read against them on the board.
  key: (brief) => JSON.stringify([brief.stops.map((s) => [s.key, s.name, s.lat, s.lng]), stopsToResearch(townsOf(brief.stops), MAX_RESEARCHED).map((s) => s.key), brief.diet, brief.dietNote ?? '', needsAccess(brief)]),
  run
};
