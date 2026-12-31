// The Trip Board: one trip, researched by several helpers at once, that a person can look at for any date.
//
// Three rules hold the whole thing together:
//  1. A fact names its sources (`src`, keys into TripBoardData.sources). A source keeps the words the fact came
//     from, so a link can show them without another request. A fact without a source is not shown as a fact.
//  2. Nothing is invented to fill a gap. What was not found goes to `gaps`, with a real link where it can be found.
//  3. The board carries what it needs for every date in range (climate by week, prices by month, holidays, link
//     templates), so moving the time slider is local arithmetic: no request, no model (shared/trip/when.ts).
//
// Items use `key`, never `id`: the account store merges any list whose items have an `id` row by row
// (shared/board/data/rows.ts), and a research run must be replaced whole.

/** How a figure is known. Shown next to it, always in words. */
export type TripBasis =
  /** A booking or data service returned it for these exact dates. */
  | 'live'
  /** A 'live' one on a later day. Never written by the research: the screen says it of a board that is opened again. */
  | 'seen'
  /** The operator, venue or government publishes it. */
  | 'published'
  /** Another page reports it (a fare tracker, a travel guide, a review). */
  | 'reported'
  /** Worked out from stated inputs: `how` says which. */
  | 'estimate';

export interface TripSource {
  key: string;
  url: string;
  title: string;
  /** Host without www. */
  site: string;
  /** Words copied from the page, at most 400 characters. Never written by a model. */
  snippet?: string;
  /** When it was read (ISO). */
  readAt: string;
  /** When the page says it was published or updated. */
  publishedAt?: string;
  /** Credit line the licence asks for, e.g. "Wikivoyage, CC BY-SA 4.0". */
  credit?: string;
}

/** Anything on the board that states something about the world. */
export interface Sourced {
  src: string[];
}

export type PriceUnit = 'person' | 'group' | 'night' | 'ride' | 'day' | 'ticket' | 'meal';

export interface TripPrice extends Sourced {
  /** The price, or the low end when `high` is set. */
  low: number;
  high?: number;
  currency: string;
  per: PriceUnit;
  basis: TripBasis;
  /** What the price covers: "round trip, economy", "two adults, taxes not stated". */
  covers?: string;
  /** The month (YYYY-MM) or day (YYYY-MM-DD) it is for, when the source says. */
  when?: string;
  /** For an estimate: the inputs it was worked out from. */
  how?: string;
}

/** A pro or a con, in few words, with where it was read. */
export interface TripPoint extends Sourced {
  text: string;
}

export interface TripRating extends Sourced {
  value: number;
  outOf: number;
  count?: number;
  /** "Tripadvisor", "Booking.com", "Google", "Foursquare". */
  platform: string;
}

export interface TripImage {
  url: string;
  thumb?: string;
  alt: string;
  /** "Photo: Martin St-Amant, CC BY 3.0". Always shown. */
  credit: string;
  /** The page the picture is on. */
  pageUrl: string;
}

/**
 * A link that works for any date. `template` holds {depart} {return} {month} {adults} {nights} and
 * {departYYMMDD} {returnYYMMDD}; shared/trip/when.ts fillLink writes the chosen dates in. {day3} (or {day3YYMMDD}) is
 * the third day after leaving, for a stop in the middle of the trip.
 */
export interface TripLink {
  label: string;
  /** Who it opens: "Google Flights", "Inca Rail". */
  provider: string;
  template: string;
  /** What the person does there, when it is not obvious: "Opens with your dates filled in". */
  note?: string;
}

// ---------------------------------------------------------------- the ask ------

export type TripDiet =
  | 'vegetarian' | 'vegan' | 'eggless' | 'pescatarian' | 'halal' | 'kosher' | 'jain' | 'gluten-free' | 'dairy-free' | 'nut-free';

export interface TripPlace {
  key: string;
  name: string;
  /** The state or province, where the country alone does not say which town it is: "Maine" for the smaller Portland. */
  region?: string;
  country?: string;
  /** ISO 3166-1 alpha-2. */
  countryCode?: string;
  lat: number;
  lng: number;
  /** IANA zone. */
  tz?: string;
  currency?: string;
  elevationM?: number;
  /** `lat` and `lng` put the airport on the trip map and start a flight's line there. */
  airport?: { iata: string; name: string; km?: number; lat?: number; lng?: number };
  /** Nights here when the trip has several stops. */
  nights?: number;
}

export type TripPace = 'easy' | 'steady' | 'full';

export interface TripBrief {
  title: string;
  origin?: TripPlace;
  stops: TripPlace[];
  /** First and last day the trip may fall in (YYYY-MM-DD): the slider's range. */
  windowFrom: string;
  windowTo: string;
  nights: number;
  /** Set once exact dates are known. */
  start?: string;
  /** Without exact dates: the first day the slider opens on (the middle of the month they named). */
  opens?: string;
  adults: number;
  children?: number;
  /** How old the children are, in whole years (0 to 17), when they said so. Prices go by them only with one for every child. */
  childAges?: number[];
  /** Countries of the passports they said they travel with (ISO 3166-1 alpha-2). Entry rules go by these, not by where they live. */
  passports?: string[];
  budget?: { amount: number; currency: string; per: 'person' | 'group' };
  diet: TripDiet[];
  /** The person's own words about food: "no eggs, dairy is fine". */
  dietNote?: string;
  pace: TripPace;
  interests: string[];
  mustDo: string[];
  avoid: string[];
  /** Ways of travelling they asked for or ruled out. */
  prefer?: TripMode[];
  refuse?: TripMode[];
  /** Defaults that were chosen for them, said out loud. */
  assumed: string[];
}

// ------------------------------------------------------------- sections ------

export type TripSectionKey =
  | 'climate' | 'flights' | 'ground' | 'stays' | 'food' | 'sights' | 'calendar' | 'entry' | 'money' | 'news' | 'photos' | 'days';

/** `waiting` and `working` appear only while the plan is being made. */
export type TripSectionState = 'waiting' | 'working' | 'ready' | 'partial' | 'none';

export interface TripSectionStatus {
  key: TripSectionKey;
  state: TripSectionState;
  /** What it did, or why there is nothing: "Read 6 pages, kept 4 fares". */
  note?: string;
  /** Written on the screen, never by the research: the answer ended while this part was still open. */
  cut?: true;
  ms?: number;
  asOf?: string;
}

/** Middle value with the range most years stay inside (10th to 90th percentile). */
export interface TripSpread {
  low: number;
  mid: number;
  high: number;
}

/** One week of the year at one place, from past years: week 0 starts on 1 January. */
export interface ClimateWeek {
  week: number;
  highC: TripSpread;
  lowC: TripSpread;
  /** Share of days with at least 1 mm, 0 to 1. */
  wet: number;
  /** Average mm a day. */
  rainMm: number;
}

export interface TripClimate extends Sourced {
  placeKey: string;
  weeks: ClimateWeek[];
  /** "2006 to 2025". */
  years: string;
  /** What to know about the data: "Grid average for the area; the valley floor is warmer." */
  caution?: string;
}

/** A real forecast, only for days close enough to have one. */
export interface TripForecastDay extends Sourced {
  placeKey: string;
  date: string;
  highC: number;
  lowC: number;
  rainChance?: number;
  text?: string;
}

export type TripMode = 'flight' | 'train' | 'bus' | 'shuttle' | 'taxi' | 'rideshare' | 'car' | 'ferry' | 'metro' | 'walk' | 'bike';

/** One way of doing one leg. */
export interface TripOption extends Sourced {
  key: string;
  mode: TripMode;
  /** "Copa Airlines", "PeruRail Vistadome", "Uber". */
  name: string;
  /** Door to door or station to station, minutes. */
  minutes?: number;
  /** How `minutes` is known. */
  minutesBasis?: TripBasis;
  km?: number;
  stops?: number;
  /** "Every 20 minutes", "4 a day", when a source says. */
  runs?: string;
  price?: TripPrice;
  pros: TripPoint[];
  cons: TripPoint[];
  links: TripLink[];
  /**
   * When it leaves and when it lands, by the clock of each end ("2027-05-15T23:35"), for the day `price` was asked for.
   * On other dates it is only the usual hour, and the board says so.
   */
  departs?: string;
  arrives?: string;
  /** The numbers on the ticket, in the order they are flown: "DL151", "LA2024". */
  flights?: string[];
  /** Where it is changed on the way, and for how long. */
  layovers?: TripLayover[];
  /** Sold on one ticket with the way out: its price is inside that one. */
  withOut?: true;
  /** A boat a page speaks of, while the seller has no sailing on the day it is needed. */
  offSale?: true;
  /**
   * Its figures belong to a service that only lends them (shared/trip/lent.ts), so a saved board does not hold them.
   * `asking`: they are being asked for again. Never written by the research.
   */
  lent?: 'away' | 'asking';
  /** With `lent`: on which day after leaving they arrive, worked out while its times were here. The nights go by it. */
  lands?: number;
}

/** A wait between two flights of one journey. */
export interface TripLayover {
  /** The airport, "LIM", and its town when it is known. */
  at: string;
  name?: string;
  minutes: number;
  /** They go on from another airport: "JFK". */
  next?: string;
}

export interface TripLeg {
  key: string;
  /** Place keys, or a plain name when the end is not a stop of the trip (a station, an airport). */
  from: string;
  to: string;
  fromName: string;
  toName: string;
  /** Main journeys come first; `local` is getting around inside a stop. */
  kind: 'main' | 'between' | 'local';
  options: TripOption[];
  /** The ways as they would be taken, best first. Written when the figures they were weighed by were only lent (shared/trip/lent.ts). */
  order?: string[];
}

/** What a trip tends to cost in one month, from published or reported prices. */
export interface TripMonthPrice extends TripPrice {
  /** YYYY-MM, or MM when the source speaks of the month in general. */
  month: string;
  what: 'flight' | 'stay';
  /** The stop a price for rooms is about. The nights of another town cost something else. */
  placeKey?: string;
}

export interface TripStay extends Sourced {
  key: string;
  name: string;
  placeKey: string;
  area?: string;
  kind?: string;
  lat?: number;
  lng?: number;
  price?: TripPrice;
  rating?: TripRating;
  pros: TripPoint[];
  cons: TripPoint[];
  image?: TripImage;
  links: TripLink[];
  /** Why it suits this person, from their brief: "Serves an egg-free breakfast on request". */
  fits?: TripPoint[];
  /** What to know about the entry itself: "Not found on the map, so its place is not checked." */
  note?: string;
}

/** How sure we are that a kitchen can feed this person. */
export type DietMatch =
  /** The whole kitchen fits the diet. */
  | 'all'
  /** It marks dishes that fit. */
  | 'marked'
  /** A page or a review says it can. */
  | 'said'
  /** Nothing says so: ask first. */
  | 'ask';

export interface TripFood extends Sourced {
  key: string;
  name: string;
  placeKey: string;
  area?: string;
  cuisine?: string;
  lat?: number;
  lng?: number;
  match: DietMatch;
  /** The words behind `match`: "OpenStreetMap: diet:vegan=only". */
  matchWhy?: string;
  /** Opening hours in OSM format, as published. */
  hours?: string;
  price?: TripPrice;
  rating?: TripRating;
  pros: TripPoint[];
  cons: TripPoint[];
  image?: TripImage;
  links: TripLink[];
  /** What to know about the entry itself: "Not found on the map, so its place is not checked." */
  note?: string;
}

export interface TripSight extends Sourced {
  key: string;
  name: string;
  placeKey: string;
  kind?: string;
  /** Why go, one line. */
  why?: string;
  lat?: number;
  lng?: number;
  hours?: string;
  minutes?: number;
  price?: TripPrice;
  /** "Sells out weeks ahead: book before you buy the train." */
  /** `lead`: how long before, when the source says it in a number ("2 to 3 weeks ahead"). */
  bookAhead?: TripPoint & { lead?: TripLead };
  pros: TripPoint[];
  cons: TripPoint[];
  image?: TripImage;
  links: TripLink[];
}

/** Something that happens on certain dates. `yearly` repeats every year on MM-DD. */
export interface TripEvent extends Sourced {
  key: string;
  name: string;
  /** YYYY-MM-DD, or MM-DD when `yearly`. */
  from: string;
  to: string;
  yearly?: boolean;
  placeKey?: string;
  kind: 'holiday' | 'festival' | 'closure' | 'season' | 'event';
  /** What it changes for a visitor: "Museums close", "Hotels fill up". */
  effect?: string;
}

export interface TripMonthMood extends Sourced {
  /** 1 to 12. */
  month: number;
  crowds?: 'quiet' | 'normal' | 'busy';
  text?: string;
}

export interface TripNote extends Sourced {
  key: string;
  topic: 'visa' | 'passport' | 'advice' | 'health' | 'safety' | 'money' | 'power' | 'phone' | 'transport' | 'custom' | 'altitude' | 'law';
  text: string;
  /** The issuer's own level: "Level 2: Exercise increased caution". */
  level?: string;
  /** Only from an official level; decides the word and icon, never an alarm of our own. */
  tone?: 'ok' | 'care' | 'stop';
  /** How long before it has to be done, as its own sentence says it: "at least 10 days before travel". */
  lead?: TripLead;
  /** How long the passport must stay valid, as its own sentence says it. `months` 0 is "for the whole stay". */
  validity?: { months: number; from: 'arrival' | 'departure' };
}

/** Read out of the source's own words, never worked out. The longest time it names. */
export interface TripLead {
  n: number;
  unit: 'day' | 'week' | 'month';
}

export interface TripRate extends Sourced {
  from: string;
  to: string;
  rate: number;
  date?: string;
}

export interface TripBudgetLine extends Sourced {
  key: string;
  label: string;
  low: number;
  high: number;
  basis: TripBasis;
  /** "2 people × round trip", "5 nights × one room". */
  how: string;
  /** Moves with the date (flights, stays) or with the length of the stay. */
  scales: 'fixed' | 'nights' | 'month-flight' | 'month-stay';
}

export interface TripBudget {
  currency: string;
  lines: TripBudgetLine[];
  /** What the lines do not cover, said plainly. */
  missing: string[];
}

export interface TripNewsItem {
  key: string;
  title: string;
  url: string;
  site: string;
  publishedAt?: string;
  snippet?: string;
}

export type TripPart = 'morning' | 'midday' | 'afternoon' | 'evening';

export interface TripDayItem {
  key: string;
  part: TripPart;
  kind: 'travel' | 'sight' | 'food' | 'stay' | 'free' | 'tip';
  /** The sight, food, stay or leg this is about. Its facts live there, not here. */
  ref?: string;
  title: string;
  note?: string;
  /**
   * Getting here from the item before: measured on the road network, never guessed. `path` is the road itself, as
   * [lat, lng] pairs; without it the map draws a dashed straight line and says so.
   */
  hop?: { mode: TripMode; minutes: number; km: number; path?: [number, number][] };
}

export interface TripDay {
  key: string;
  /** 1 is the day they leave home. The slider gives it a date. */
  n: number;
  placeKey?: string;
  title: string;
  items: TripDayItem[];
}

/** Something that could not be found, and the best real route to it. */
export interface TripGap {
  key: string;
  section: TripSectionKey;
  /** The stop it is about, when it is about one. */
  placeKey?: string;
  text: string;
  links: TripLink[];
}

/** What to say at the table: the diet in the local language. */
export interface TripPhraseCard {
  language: string;
  /** BCP 47. */
  lang: string;
  text: string;
  /** The same in the person's language. */
  means: string;
  /** Always true: a model translated it, and the card says so. */
  machine: true;
}

// ------------------------------------------------------------- the board ------

export interface TripBoardData {
  v: 1;
  /** The same trip keeps its id when it is planned again. */
  tripId: string;
  runId: string;
  asOf: string;
  brief: TripBrief;
  status: TripSectionStatus[];
  sources: TripSource[];
  climate: TripClimate[];
  forecast: TripForecastDay[];
  legs: TripLeg[];
  monthPrices: TripMonthPrice[];
  stays: TripStay[];
  food: TripFood[];
  sights: TripSight[];
  events: TripEvent[];
  moods: TripMonthMood[];
  notes: TripNote[];
  rates: TripRate[];
  budget?: TripBudget;
  news: TripNewsItem[];
  photos: TripImage[];
  days: TripDay[];
  phrase?: TripPhraseCard;
  gaps: TripGap[];
}

/** The chat artifact `trip_board`. While it is being made, unfinished sections say so in `status`. */
export interface TripBoardArtifact extends TripBoardData {
  density?: 'compact' | 'detailed';
}

/** Where the time slider stands. */
export interface TripWhen {
  /** First day away (YYYY-MM-DD). */
  start: string;
  nights: number;
  /**
   * Days after leaving that they land at the first stop, when it is not the same day. Worked out by tripView from the
   * way there, never chosen and never saved: the first night at the first stop is that much later.
   */
  lands?: number;
  /** They land after midnight and before dawn. The bed they fall into is the one of the night before (bedWhen). */
  early?: true;
  /** Set by bedWhen alone: days after leaving that the first bed is booked from. The towns still share the nights by `lands`. */
  bed?: number;
  /** The same for the towns further on that they reach a day or more after they set out for them, by key. */
  onward?: Record<string, Pick<TripWhen, 'lands' | 'early' | 'bed'>>;
}

export const TRIP_LIMITS = {
  nights: 60,
  stops: 8,
  /** Five or six stops, each with its sights, kitchens and rooms, and the page behind every one of them. */
  sources: 140,
  snippet: 400,
  /** JSON size of a saved board: an account document may hold 512 KiB. */
  bytes: 300_000
} as const;

/** An empty board for a brief: every section waiting. */
export const TRIP_SECTIONS: readonly TripSectionKey[] = [
  'climate', 'flights', 'ground', 'stays', 'food', 'sights', 'calendar', 'entry', 'money', 'news', 'photos', 'days'
];

export const emptyTripBoard = (brief: TripBrief, ids: { tripId: string; runId: string; asOf: string }): TripBoardData => ({
  v: 1,
  ...ids,
  brief,
  status: TRIP_SECTIONS.map((key) => ({ key, state: 'waiting' })),
  sources: [],
  climate: [],
  forecast: [],
  legs: [],
  monthPrices: [],
  stays: [],
  food: [],
  sights: [],
  events: [],
  moods: [],
  notes: [],
  rates: [],
  news: [],
  photos: [],
  days: [],
  gaps: []
});
