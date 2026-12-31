// Reading and choosing sights: what a guide's listing says about tickets, time and booking, and which listings fit
// the person. Pure, so every rule here is tested on plain text.

import { FREE_TO_ENTER } from '../../../../../shared/trip/free.js';
import type { TripBrief, TripPlace, TripSight } from '../../../../../shared/trip/types.js';
import type { Listing } from '../../../lib/travel/wikivoyage.js';
import { nameWords, sameName } from '../../../lib/travel/names.js';
import { kmBetween } from '../../../lib/travel/wikimedia.js';
import { leadIn } from '../leads.js';
import { minutesFrom, moneyFrom, plain, type Money } from '../read.js';

// ------------------------------------------------------------- phrases ------

/** Copied words as one line: a capital first, no loose punctuation, cut at a word. */
export const line = (words: string, max = 140): string => {
  const s = words.replace(/\s+/g, ' ').replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, '').trim();
  const cut = s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
};

/** Short words that end in a full stop without ending the sentence. */
const NOT_AN_END = /(?:\b(?:st|mt|dr|mr|mrs|ca|c|approx|no|av|ave|jr|sr|vs|etc|e\.g|i\.e|est|hr|hrs|min)|\b[A-Z])\.$/i;
export const sentencesOf = (text: string): string[] => {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?](?=\s+["'(]?[\p{Lu}\d])|\n/gu)) {
    const end = m.index + 1;
    const said = text.slice(from, end).trim();
    if (m[0] === '.' && NOT_AN_END.test(said.slice(-12))) continue;
    if (said) out.push(said);
    from = end;
  }
  const last = text.slice(from).trim();
  return last ? [...out, last] : out;
};

// -------------------------------------------------------------- prices ------

/** A visitor from abroad pays this one, whatever a resident pays. */
const VISITOR = /\b(foreign\w*|tourists?|non-?residents?|international|overseas)\b/i;
const FULL = /\b(adults?|general|regular|standard|full price|entry|entrance|admission)\b/i;
/** Not the price of one grown visitor walking in. */
const REDUCED = /\b(child\w*|kids?|students?|seniors?|pensioners?|concessions?|reduced|discount\w*|residents?|locals?|nationals?|citizens?|domestic|youth|teens?|infants?|famil(?:y|ies)|groups?|under[- ]?\d+|over[- ]?\d+|aged?|years?|guides?|guided|audio\w*|parking|camera|locker|deposit|taxi|bus|per hour)\b/i;
const MONTH = '(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?';
/** The year a price was noted in is not a price. A bare "2000" may well be one, so it stays. */
const NOTED = new RegExp(`\\((?:as of\\s+)?(?:${MONTH}\\s*)?20\\d{2}\\)|\\b(?:as of|since|in)\\s+(?:${MONTH}\\s+)?20\\d{2}\\b|\\b${MONTH}\\s+20\\d{2}\\b|^\\s*20\\d{2}:`, 'gi');

export type Ticket = Money & { covers?: string };

/** "S/130 adult": with one figure in the words, "adult" says whose price it is, not how many people. */
const onePrice = (words: string): string => ((words.match(/\d[\d.,]*/g) ?? []).length === 1 ? words.replace(/\b(?:adults?|persons?|people|pax)\b/gi, ' ') : words);

/** What one grown visitor from abroad pays, out of a line of prices. Null when the line does not say. */
export const ticketPrice = (words: string, local?: string): Ticket | null => {
  const clean = words.replace(NOTED, ' ').replace(/\s+/g, ' ').trim();
  const parts = clean.split(/[;()\n]|,\s+(?=\D)|\s\/\s|\/(?=\s?[€$£¥₹])|(?<!\/)\.\s+(?=[A-Z])/).map((p) => p.trim()).filter(Boolean);
  const priced = parts.map((p) => ({ words: p, money: moneyFrom(onePrice(p), local) })).filter((p): p is { words: string; money: Money } => !!p.money);
  const of = (re: RegExp) => priced.find((p) => re.test(p.words) && !(REDUCED.test(p.words) && !VISITOR.test(p.words)));
  let best = of(VISITOR) ?? of(FULL) ?? priced.find((p) => !REDUCED.test(p.words));
  if (!best && !priced.length && !REDUCED.test(clean)) {
    const money = moneyFrom(clean, local);
    if (money) best = { words: clean, money };
  }
  if (!best) return null;
  const said = line(clean, 120);
  // The full line stays with the figure when it says more than the figure.
  return { ...best.money, ...(/\p{L}{4,}/u.test(said) || priced.length > 1 ? { covers: said } : {}) };
};

const FREE = /^\W*(?:(?:entry|admission|entrance) (?:is )?)?(?:free|gratis|no charge)\b/i;
/** What may stand after "free" and still mean free for everybody, every day. */
const FREE_REST = /^(?:\s*(?:of charge|entry|entrance|admission|access|to (?:enter|visit|all|everyone)|for (?:all|everyone|everybody|all visitors)))*[\s,;.:!()–-]*(?:(?:but |though )?(?:a |small )*(?:donations?|tips?)\b[^\d.;]{0,40})?[\s.!)]*$/i;
/** "Free", "Free entry, donations welcome": nothing to pay for anybody, on any day. */
export const isFree = (words: string): boolean => FREE.test(words) && FREE_REST.test(words.replace(FREE, ''));
/** "Free on the first Sunday of the month", "Free for locals": free for some or at times, so the condition is the news. */
export const freeWhen = (words: string): string | null =>
  FREE.test(words) && !isFree(words) && !/^\W*free (?:\p{L}+ )?(?:guide[ds]?|tours?|audio\w*|parking|wi-?fi|maps?|coffee|drinks?|shuttle|bus|tastings?|walks?)\b/iu.test(words) ? line(words, 120) : null;

// ---------------------------------------------------------- time and booking ------

/** The time a visit takes, never the time it takes to get there. */
const VISIT = /\b(?:allow|plan(?: on| for)?|set aside|budget|spend|needs?)\b|\b(?:visits?|tours?) (?:usually |typically )?(?:takes?|lasts?)\b/i;
const GETTING_THERE = /\b(?:walk|walking|drive|driving|bus|buses|taxi|train|metro|ferry|boat|ride|away|from the|get there|to reach|journey|queue|queues|wait|line|ahead|advance|before)\b/i;
export const visitMinutes = (text: string): { minutes: number; words: string } | null => {
  for (const s of sentencesOf(text)) {
    const at = VISIT.exec(s);
    if (!at || GETTING_THERE.test(s)) continue;
    const minutes = minutesFrom(s.slice(at.index, at.index + 90));
    if (minutes && minutes >= 10 && minutes <= 14 * 60) return { minutes, words: s };
  }
  return null;
};

const BOOKING =
  /\b(?:book|booking|reserv\w+|buy|purchase|tickets?|permits?)\b[^.]{0,80}\b(?:ahead|in advance|advance|beforehand|early|online only|weeks?|months?|days before)\b|\b(?:sells?|sold) out\b|\b(?:reservations?|booking|advance tickets?) (?:is|are) (?:required|needed|essential|recommended|necessary|a must)\b/i;
/** The sentence that says to book ahead. */
export const bookingLine = (text: string): string | null => sentencesOf(text).find((s) => BOOKING.test(s) && !/\b(?:hotel|hostel|room|flight|train tickets?|bus tickets?)\b/i.test(s)) ?? null;
export const saysBook = (words: string): boolean => BOOKING.test(words) || /\b(?:book|reserve)\b/i.test(words);

// ------------------------------------------------------------ choosing ------

/** The word on the card, read off the name. */
const KINDS: [RegExp, string][] = [
  [/\b(ruins?|archaeolog\w+|archeolog\w+|citadel)\b/i, 'Ruins'],
  [/\b(museums?|museo|mus[eé]e)\b/i, 'Museum'],
  [/\b(gallery|galleries|galleria)\b/i, 'Gallery'],
  [/\b(cathedral|catedral|duomo|church|iglesia|chiesa|basilica|chapel|abbey|monastery|convent)\b/i, 'Church'],
  [/\b(temple|templo|shrine|pagoda|wat)\b/i, 'Temple'],
  [/\b(mosque|synagogue)\b/i, 'Place of worship'],
  [/\b(palace|palacio|palazzo|castle|castillo|castello|fort|fortress|ch[aâ]teau)\b/i, 'Castle or palace'],
  [/\b(market|mercado|mercato|bazaar|souk)\b/i, 'Market'],
  [/\b(garden|gardens|park|parque)\b/i, 'Park'],
  [/\b(viewpoint|mirador|lookout|observation deck)\b/i, 'Viewpoint'],
  [/\b(beach|playa|praia)\b/i, 'Beach'],
  [/\b(square|plaza|piazza|pra[cç]a)\b/i, 'Square'],
  [/\b(lake|lago|waterfalls?|falls|canyon|glacier|valley|mountain|volcano)\b/i, 'Nature'],
  [/\b(trail|trek|hike|hiking)\b/i, 'Walk'],
  [/\b(zoo|aquarium)\b/i, 'Zoo or aquarium'],
  [/\b(bridge|puente|ponte)\b/i, 'Bridge']
];
export const kindOf = (name: string, listing?: Pick<Listing, 'kind'>): string | undefined => KINDS.find(([re]) => re.test(name))?.[1] ?? (listing?.kind === 'do' ? 'Activity' : undefined);

/** What a wish means in the words guides use. */
const THEMES: [ask: RegExp, sight: RegExp][] = [
  [/histor|ancient|arch(a)?eolog|ruin|inca|roman|heritage/i, /\b(ruins?|ancient|arch(a)?eolog\w+|histor\w+|museum|castle|fort\w*|palace|temple|old town|monument|inca|roman|medieval|\d{1,2}th[- ]century|unesco)\b/i],
  [/\barts?\b|museum|galler|paint/i, /\b(museums?|galler(y|ies)|arts?|paintings?|sculptures?|murals?)\b/i],
  [/architect|building|design/i, /\b(architect\w*|cathedral|church|palace|tower|mosque|temple|bridge|fa[cç]ade|art nouveau|gothic|baroque)\b/i],
  [/food|eat|cook|cuisine|market|culinar|wine|coffee|chocolate/i, /\b(markets?|cook\w*|food|tasting|chocolate|winer(y|ies)|brewer(y|ies)|coffee)\b/i],
  [/nature|outdoor|wildlife|landscape|scener|mountain|animals?|bird/i, /\b(parks?|gardens?|lakes?|forests?|waterfalls?|mountains?|valley|nature|reserve|wildlife|birds?|trails?|glacier|canyon|lagoon)\b/i],
  [/hik|trek|walk|trail/i, /\b(hikes?|hiking|treks?|trekking|trails?|walks?|climb|summit|peak)\b/i],
  [/photo|view|sunset|sunrise|instagram/i, /\b(views?|panoram\w*|lookout|mirador|sunset|sunrise|observation|skyline|viewpoint)\b/i],
  [/beach|sea|swim|surf|snorkel|div(e|ing)|island/i, /\b(beach(es)?|swim\w*|surf\w*|snorkel\w*|div(e|ing)|islands?|coast)\b/i],
  [/shop|craft|textile|souvenir/i, /\b(markets?|shops?|crafts?|textiles?|artisans?|weav\w+|mall|bazaar)\b/i],
  [/kid|famil|child/i, /\b(zoo|aquarium|playground|theme park|amusement|interactive|science|children|kids|park)\b/i],
  [/music|night|bar\b|bars\b|danc|theat|opera/i, /\b(music|concerts?|theat(re|er)|opera|danc\w+|shows?|nightlife|jazz)\b/i],
  [/relig|spirit|temple|church|meditat/i, /\b(temples?|churches|church|cathedral|mosque|shrine|monaster(y|ies)|pilgrim\w*|meditat\w+)\b/i],
  [/adventur|adrenal|raft|zip|bik|climb|kayak/i, /\b(raft\w*|zip ?lin\w*|bik\w+|climb\w*|kayak\w*|paraglid\w+|bungee|quad\w*)\b/i],
  [/relax|spa\b|wellness|hot spring|onsen/i, /\b(spa|hot springs?|thermal|baths?|onsen|hammam|massage)\b/i],
  [/cultur|local life|tradition|festival/i, /\b(museum|theat(re|er)|danc\w+|festival|crafts?|market|tradition\w*|village|ceremon\w+)\b/i]
];

const stem = (w: string): string => w.replace(/(?:ies|es|s|ing)$/i, '');
const words = (s: string): string[] => plain(s).split(' ').filter((w) => w.length > 3);

/** 0 to 1: how well a listing's words answer one wish. */
export const fitsInterest = (l: Pick<Listing, 'name' | 'alt' | 'content' | 'section'>, interest: string): number => {
  const text = `${l.name} ${l.alt ?? ''} ${l.section} ${l.content ?? ''}`;
  if (THEMES.some(([ask, sight]) => ask.test(interest) && sight.test(text))) return 1;
  const own = words(interest).map(stem);
  const has = words(text).map(stem);
  return own.length && own.every((w) => has.includes(w)) ? 1 : 0;
};

/** Something they said they do not want: its word is in the name, or its theme is what the thing is. */
export const isAvoided = (l: Pick<Listing, 'name' | 'alt'>, avoid: string[]): boolean => {
  const name = `${l.name} ${l.alt ?? ''}`;
  // With its kind, so that "no museums" also means "Museo Inka".
  const has = words(`${name} ${kindOf(name) ?? ''}`).map(stem);
  return avoid.some((a) => {
    const own = words(a.replace(/\b(?:no|not|any|avoid|long|big|large|lots? of|too many)\b/gi, ' ')).map(stem);
    if (own.length && own.some((w) => has.includes(w))) return true;
    return /hik|trek|climb/i.test(a) && /\b(hikes?|hiking|treks?|trekking|trails?|climb\w*|summit)\b/i.test(name);
  });
};

/** Names a listing goes by: as written, without what stands in brackets, and its other names. */
const namesOf = (l: Pick<Listing, 'name' | 'alt'>): string[] => [l.name, l.name.replace(/\([^)]*\)/g, ' '), ...(l.alt ?? '').split(/[,;/]/)].map((n) => n.trim()).filter(Boolean);

/** "visit the Machu Picchu ruins at sunrise" is about Machu Picchu. */
export const wishName = (wish: string): string =>
  wish.replace(/^\s*(?:(?:to|want to|must|please)\s+)*(?:go\s+(?:to|up|on)|visit(?:ing)?|see(?:ing)?|explor(?:e|ing)|climb(?:ing)?|walk(?:ing)?(?:\s+(?:up|around|through))?|tour(?:ing)?|hik(?:e|ing)(?:\s+(?:to|up))?|(?:a\s+)?day trip to|sunrise (?:at|over)|sunset (?:at|over))\s+/i, '').replace(/^the\s+/i, '').replace(/\s+at (?:sunrise|sunset|night|dawn)$/i, '').trim() || wish.trim();

export const isWish = (l: Pick<Listing, 'name' | 'alt'>, wish: string, stop: Pick<TripPlace, 'name' | 'country'>): boolean => namesOf(l).some((n) => sameName(n, wishName(wish), [stop.name, stop.country ?? '']));

const SELLER = /\b(tours?|travel|agency|agencies|operator|expeditions?|adventures|rentals?|school|spa|gym|cinema|massage)\b/i;
const PACE = { easy: 1, steady: 1.5, full: 2 } as const;

/** 5 to 12 sights a stop, by its nights and their pace. */
export const howMany = (nights: number, pace: TripBrief['pace']): number => Math.max(5, Math.min(12, Math.round(3 + nights * PACE[pace])));
/** The same for one stop; without nights of its own it gets its share of the trip. */
export const howManyAt = (stop: Pick<TripPlace, 'nights'>, brief: Pick<TripBrief, 'nights' | 'pace' | 'stops'>): number =>
  howMany(stop.nights ?? Math.max(1, Math.round(brief.nights / Math.max(1, brief.stops.length))), brief.pace);

/** The words about booking early, with the time they name as a figure beside them. */
export const bookPoint = (text: string, src: string[]): NonNullable<TripSight['bookAhead']> => {
  const lead = leadIn(text);
  return { text, ...(lead ? { lead } : {}), src };
};

export interface Chosen {
  listing: Listing;
  /** The wish it answers, when it is on their own list. */
  wish?: string;
}

/**
 * The listings of one stop worth showing: what they asked for first, then what fits their interests and is well
 * known. `fame` is the number of wikis an item has a page in.
 */
export const chooseSights = (
  listings: Listing[],
  stop: TripPlace,
  brief: Pick<TripBrief, 'interests' | 'mustDo' | 'avoid' | 'pace' | 'children' | 'nights' | 'stops'>,
  fame: ReadonlyMap<string, { count: number }> = new Map()
): Chosen[] => {
  const interests = [...brief.interests, ...(brief.children ? ['children'] : [])];
  const seen = new Set<string>();
  const rated = listings.flatMap((l, i) => {
    if (l.kind !== 'see' && l.kind !== 'do') return [];
    const key = l.wikidata ?? nameWords(l.name).join(' ');
    if (!key || seen.has(key)) return [];
    seen.add(key);
    // The town's own entry ("Cusco") is not a sight in it.
    if (plain(l.name) === plain(stop.name)) return [];
    const wish = brief.mustDo.find((w) => isWish(l, w, stop));
    if (!wish && isAvoided(l, brief.avoid)) return [];
    const km = l.lat !== undefined && l.lng !== undefined ? kmBetween({ lat: l.lat, lng: l.lng }, stop) : null;
    if (km !== null && km > (wish ? 250 : 80)) return [];
    const known = l.wikidata ? fame.get(l.wikidata)?.count ?? 0 : 0;
    const score =
      (wish ? 1_000 : 0) +
      Math.min(3, interests.filter((x) => fitsInterest(l, x)).length) * 7 +
      Math.log2(1 + known) * 3 +
      (l.wikidata || l.wikipedia ? 3 : 0) +
      Math.min(4, (l.content?.length ?? 0) / 80) +
      (l.price || l.hours ? 2 : 0) +
      (km !== null ? 2 : 0) +
      (l.kind === 'do' && SELLER.test(l.name) ? -8 : 0) +
      (km !== null && km > 30 ? -4 : 0) -
      // Editors put the main sights first.
      Math.min(6, i * 0.15);
    return [{ listing: l, wish, score, kind: kindOf(l.name, l) }];
  });
  const out: typeof rated = [];
  const count = howManyAt(stop, brief);
  const left = [...rated];
  while (left.length && out.length < Math.max(count, rated.filter((r) => r.wish).length)) {
    // A fourth church has to be better than the first market.
    const worth = (r: (typeof rated)[number]) => r.score - (r.kind ? 3 * out.filter((o) => o.kind === r.kind).length : 0);
    let best = 0;
    for (let i = 1; i < left.length; i += 1) if (worth(left[i]) > worth(left[best])) best = i;
    out.push(...left.splice(best, 1));
  }
  // One wish, one sight: "Machu Picchu" is not also its bus stop.
  const met = new Set<string>();
  return out.map(({ listing, wish }) => {
    const first = !!wish && !met.has(wish);
    if (wish) met.add(wish);
    return { listing, ...(first ? { wish } : {}) };
  });
};

/** One listing as a sight, with only what the guide says. `src` holds the guide's words. */
export const sightOf = (l: Listing, stop: TripPlace, key: string, src: string[]): TripSight => {
  const about = l.content ?? '';
  const ticket = l.price ? ticketPrice(l.price, stop.currency) : null;
  const free = !l.price || ticket ? null : isFree(l.price) ? FREE_TO_ENTER : freeWhen(l.price);
  const time = visitMinutes(about);
  const booking = bookingLine(about);
  const [first] = sentencesOf(about);
  const kind = kindOf(l.name, l);
  return {
    key, name: l.name, placeKey: stop.key,
    ...(kind ? { kind } : {}),
    ...(first && first !== booking ? { why: line(first, 180) } : {}),
    ...(l.lat !== undefined && l.lng !== undefined ? { lat: l.lat, lng: l.lng } : {}),
    ...(l.hours && /\d|dawn|sunrise|daylight|24/i.test(l.hours) ? { hours: line(l.hours, 160) } : {}),
    ...(time ? { minutes: time.minutes } : {}),
    ...(ticket ? { price: { ...ticket, per: 'ticket', basis: 'reported', src } } : {}),
    ...(booking ? { bookAhead: bookPoint(line(booking), src) } : {}),
    pros: free ? [{ text: free, src }] : [],
    cons: [], links: [], src
  };
};
