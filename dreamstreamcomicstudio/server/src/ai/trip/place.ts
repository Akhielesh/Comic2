// A written place ("Cusco, Peru") turned into a point on the map with its country, clock, money and airport.
//
// OpenStreetMap's own search answers first, through the one queue and the one cache every tool shares
// (lib/geo/osmSearch.ts). Open-Meteo's place search is the backup when OPEN_METEO_API_KEY is set: its free host is for
// non-commercial use and is never asked. A hit in another country than the one written is refused, and so is a whole
// country or a large region: a middle point of Japan is nowhere anyone wants to go.
// Place data: OpenStreetMap contributors (ODbL). Time zones: @photostructure/tz-lookup (CC0). Height: OpenStreetMap,
// else Wikidata (CC0).

import tzLookup from '@photostructure/tz-lookup';
import type { TripPlace } from '../../../../shared/trip/types.js';
import { kmBetween, nearestAirports } from '../../lib/airports.js';
import { TtlCache } from '../../lib/cache.js';
import { findCity, type City } from '../../lib/geo/cities.js';
import { __resetOsmSearch, searchOsm, type OsmPlace } from '../../lib/geo/osmSearch.js';
import { wikiApi } from '../../lib/travel/wikimedia.js';
import { envKey, fetchJson } from '../tools/http.js';
import { countryInAnyLanguage } from './languages.js';
import { plain } from './read.js';

// ------------------------------------------------------------ countries ------

/** Money by country: ISO 4217 with the countries that use each one. Intl knows the currencies, not who uses them. */
const MONEY =
  'AED:AE AFN:AF ALL:AL AMD:AM AOA:AO ARS:AR AUD:AU,CC,CX,HM,KI,NF,NR,TV AWG:AW AZN:AZ BAM:BA BBD:BB BDT:BD BHD:BH BIF:BI BMD:BM BND:BN BOB:BO ' +
  'BRL:BR BSD:BS BTN:BT BWP:BW BYN:BY BZD:BZ CAD:CA CDF:CD CHF:CH,LI CLP:CL CNY:CN COP:CO CRC:CR CUP:CU CVE:CV CZK:CZ DJF:DJ DKK:DK,FO,GL DOP:DO ' +
  'DZD:DZ EGP:EG ERN:ER ETB:ET EUR:AD,AT,AX,BE,BG,BL,CY,DE,EE,ES,FI,FR,GF,GP,GR,HR,IE,IT,LT,LU,LV,MC,ME,MF,MQ,MT,NL,PM,PT,RE,SI,SK,SM,TF,VA,XK,YT ' +
  'FJD:FJ FKP:FK GBP:GB,GG,GS,IM,JE GEL:GE GHS:GH GIP:GI GMD:GM GNF:GN GTQ:GT GYD:GY HKD:HK HNL:HN HTG:HT HUF:HU IDR:ID ILS:IL,PS INR:IN IQD:IQ ' +
  'IRR:IR ISK:IS JMD:JM JOD:JO JPY:JP KES:KE KGS:KG KHR:KH KMF:KM KPW:KP KRW:KR KWD:KW KYD:KY KZT:KZ LAK:LA LBP:LB LKR:LK LRD:LR LSL:LS LYD:LY ' +
  'MAD:EH,MA MDL:MD MGA:MG MKD:MK MMK:MM MNT:MN MOP:MO MRU:MR MUR:MU MVR:MV MWK:MW MXN:MX MYR:MY MZN:MZ NAD:NA NGN:NG NIO:NI NOK:BV,NO,SJ NPR:NP ' +
  'NZD:CK,NU,NZ,PN,TK OMR:OM PAB:PA PEN:PE PGK:PG PHP:PH PKR:PK PLN:PL PYG:PY QAR:QA RON:RO RSD:RS RUB:RU RWF:RW SAR:SA SBD:SB SCR:SC SDG:SD SEK:SE ' +
  'SGD:SG SHP:SH SLE:SL SOS:SO SRD:SR SSP:SS STN:ST SYP:SY SZL:SZ THB:TH TJS:TJ TMT:TM TND:TN TOP:TO TRY:TR TTD:TT TWD:TW TZS:TZ UAH:UA UGX:UG ' +
  'USD:AS,BQ,EC,FM,GU,IO,MH,MP,PR,PW,SV,TC,TL,UM,US,VG,VI UYU:UY UZS:UZ VES:VE VND:VN VUV:VU WST:WS XAF:CF,CG,CM,GA,GQ,TD XCD:AG,AI,DM,GD,KN,LC,MS,VC ' +
  'XCG:CW,SX XOF:BF,BJ,CI,GW,ML,NE,SN,TG XPF:NC,PF,WF YER:YE ZAR:ZA ZMW:ZM ZWG:ZW';

const moneyBy = new Map(MONEY.split(' ').flatMap((part) => {
  const [money, list] = part.split(':');
  return list.split(',').map((cc) => [cc, money] as const);
}));
export const currencyOfCountry = (cc: string | undefined): string | undefined => (cc ? moneyBy.get(cc.toUpperCase()) : undefined);

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
/** Where the formal name is not what people write. */
const SHORT_NAMES: Record<string, string> = { HK: 'Hong Kong', MO: 'Macao', MM: 'Myanmar', PS: 'Palestine', TR: 'Turkey', CI: 'Ivory Coast', CD: 'DR Congo', CG: 'Congo' };
export const countryName = (cc: string | undefined): string | undefined => {
  const code = cc?.toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) return undefined;
  const name = SHORT_NAMES[code] ?? regionNames.of(code);
  return name && name !== code ? name : undefined;
};

const ALSO: Record<string, string> = {
  usa: 'US', us: 'US', 'u s a': 'US', 'u s': 'US', 'united states of america': 'US', america: 'US', uk: 'GB', 'u k': 'GB', 'great britain': 'GB', britain: 'GB',
  england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB', uae: 'AE', emirates: 'AE', korea: 'KR', 'republic of korea': 'KR', turkiye: 'TR',
  'viet nam': 'VN', 'czech republic': 'CZ', burma: 'MM', holland: 'NL', macau: 'MO', 'cote d ivoire': 'CI', swaziland: 'SZ', macedonia: 'MK', vatican: 'VA',
  bosnia: 'BA', 'bosnia and herzegovina': 'BA', trinidad: 'TT', 'trinidad and tobago': 'TT', 'cabo verde': 'CV', 'east timor': 'TL', 'republic of ireland': 'IE',
  'democratic republic of the congo': 'CD', 'antigua and barbuda': 'AG', 'saint lucia': 'LC', 'turks and caicos': 'TC'
};
let countryBy: Map<string, string> | null = null;
/** The country some words are, or null when they are not a country's name. */
export const countryCodeOf = (words: string | undefined): string | null => {
  if (!words) return null;
  countryBy ??= new Map([...[...moneyBy.keys(), 'AQ'].flatMap((cc) => [[plain(regionNames.of(cc) ?? cc), cc], [plain(countryName(cc) ?? cc), cc]] as [string, string][]), ...Object.entries(ALSO)]);
  return countryBy.get(plain(words).replace(/^the /, '')) ?? null;
};

/** Territories the map files under another country, by the region code it gives them. Their money and rules differ. */
const TERRITORIES: Record<string, string> = {
  'CN-HK': 'HK', 'CN-MO': 'MO', 'US-PR': 'PR', 'US-GU': 'GU', 'US-VI': 'VI', 'US-AS': 'AS', 'US-MP': 'MP', 'FR-971': 'GP', 'FR-972': 'MQ', 'FR-973': 'GF',
  'FR-974': 'RE', 'FR-976': 'YT', 'FR-NC': 'NC', 'FR-PF': 'PF', 'NL-AW': 'AW', 'NL-CW': 'CW', 'NL-SX': 'SX', 'FI-01': 'AX'
};
/** The same, for a territory written by name: its hits may come back under either code. */
const FILED_UNDER = new Map(Object.entries(TERRITORIES).map(([region, cc]) => [cc, region.slice(0, 2)]));
/** "Hong Kong, China" and the code for China: the place is the territory, with rules and numbers of its own. */
export const territoryIn = (words: string, country: string): string | null =>
  words.split(',').map((part) => countryCodeOf(part)).find((cc) => !!cc && FILED_UNDER.get(cc) === country) ?? null;

const US_STATES = new Map(
  ('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|' +
    'IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|' +
    'MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|' +
    'PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|' +
    'WI Wisconsin|WY Wyoming')
    .split('|')
    .map((s) => [s.slice(0, 2), s.slice(3)] as const)
);

// ------------------------------------------------------------- the asks ------

/** One place a map service knows, whichever service it was. */
interface Hit {
  name: string;
  countryCode: string;
  /** Other names in its address: state, county, country. */
  around: string[];
  lat: number;
  lng: number;
  /** The state or province, when the service says. */
  region?: string;
  /** 0 to 1. */
  importance: number;
  /** A town, a village, a sight. False for a country, a state, a county. */
  spot: boolean;
  country: boolean;
  /** Corner to corner, for an area. */
  acrossKm?: number;
  elevationM?: number;
  wikidata?: string;
  /** The service matched every word of the question, the region included. */
  allWords?: true;
  /** A house, a street or a postcode: the town it is in stands here, never the address. */
  address?: true;
}

const OPEN_METEO = 'https://customer-geocoding-api.open-meteo.com/v1/search';
const DAY_MS = 86_400_000;
const hitCache = new TtlCache<Hit[]>(DAY_MS, 1_000);
const heightCache = new TtlCache<{ m: number | null }>(DAY_MS, 1_000);

/** With the wait in the queue. Longer than this, and the backup is quicker. */
const OSM_MS = 7_000;
/**
 * The same for a city that is in our own list too: the first board waits for its places, and everybody shares one
 * request a second. A look-up that has not come by then is not waited for; the list knows where the city is.
 */
const LISTED_MS = 2_600;
/** What the backup may still take to add the height of a listed city. */
const LISTED_HEIGHT_MS = 1_000;

/** Shops and streets that carry a place's name are not the place. A well-known one is (it has its own article). */
const NOT_A_PLACE = new Set(['shop', 'office', 'highway', 'craft', 'club', 'building', 'amenity', 'emergency', 'healthcare', 'power', 'telecom']);
const NOT_A_PLACE_TYPE = new Set(['hotel', 'hostel', 'guest_house', 'motel', 'apartment', 'chalet', 'information', 'camp_site']);

/** Rows for a house, a street or a postcode. */
const ADDRESS_TYPES = new Set(['house', 'house_number', 'building', 'road', 'postcode']);
/** The town around an address, in the words the map uses for it. */
const townOf = (address: Record<string, string>): string | undefined => address.city ?? address.town ?? address.village ?? address.municipality ?? address.hamlet;
/** Two decimals: which part of town, about a kilometre, and never whose door. */
export const roughly = (n: number): number => Math.round(n * 100) / 100;

/** The height some map editor wrote: "3399", "3399 m". */
const metres = (v: unknown): number | undefined => {
  const m = /^\s*(-?\d{1,4}(?:\.\d+)?)\s*m?\s*$/i.exec(String(v ?? ''));
  const n = m ? Math.round(Number(m[1])) : NaN;
  return n >= -450 && n <= 8_000 ? n : undefined;
};

export const hitsFromNominatim = (rows: unknown): Hit[] => {
  if (!Array.isArray(rows)) throw new Error('The map service answered in another shape');
  const out: Hit[] = [];
  for (const row of rows as OsmPlace[]) {
    const lat = Number(row?.lat);
    const lng = Number(row?.lon);
    const address = row?.address ?? {};
    const filed = (address.country_code ?? '').toUpperCase();
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !/^[A-Z]{2}$/.test(filed)) continue;
    const importance = Number(row.importance) || 0;
    const town = ADDRESS_TYPES.has(row.addresstype ?? '') || ADDRESS_TYPES.has(row.type ?? '') || address.house_number ? townOf(address) : undefined;
    if (town && importance < 0.35) {
      out.push({
        name: town, countryCode: filed, around: Object.entries(address).filter(([k]) => /^(?:state|county|region|province|country)$/.test(k)).map(([, v]) => v),
        ...(address.state ? { region: address.state } : {}), lat: roughly(lat), lng: roughly(lng), importance, spot: true, country: false, allWords: true, address: true
      });
      continue;
    }
    if ((NOT_A_PLACE.has(row.category ?? '') || NOT_A_PLACE_TYPE.has(row.type ?? '')) && importance < 0.35) continue;
    const territory = Object.entries(address).map(([k, v]) => (k.startsWith('ISO3166-2') ? TERRITORIES[v] : undefined)).find(Boolean);
    const [south, north, west, east] = (row.boundingbox ?? []).map(Number);
    const acrossKm = [south, north, west, east].every(Number.isFinite) ? kmBetween({ lat: south, lng: west }, { lat: north, lng: east }) : undefined;
    const country = row.addresstype === 'country';
    const elevationM = metres(row.extratags?.ele);
    out.push({
      name: row.name || (row.display_name ?? '').split(',')[0].trim(),
      countryCode: territory ?? filed,
      around: Object.entries(address).filter(([k]) => !k.startsWith('ISO') && k !== 'country_code').map(([, v]) => v),
      ...(address.state ? { region: address.state } : {}),
      lat,
      lng,
      importance,
      // Rank 13 to 16 is a city, 17 and up a town, an island, a sight; below that an area.
      spot: !country && (row.place_rank ?? 30) >= 13 && row.addresstype !== 'state' && row.addresstype !== 'region',
      country,
      allWords: true,
      ...(acrossKm !== undefined ? { acrossKm } : {}),
      ...(elevationM !== undefined ? { elevationM } : {}),
      ...(/^Q\d+$/.test(row.extratags?.wikidata ?? '') ? { wikidata: row.extratags!.wikidata } : {})
    });
  }
  return out;
};

const askNominatim = async (text: string, cc: string | null, timeoutMs: number): Promise<Hit[]> => hitsFromNominatim(await searchOsm(text, { country: cc, timeoutMs }));

interface OpenMeteoRow {
  name?: string;
  latitude?: number;
  longitude?: number;
  elevation?: number;
  feature_code?: string;
  country_code?: string;
  country?: string;
  admin1?: string;
  admin2?: string;
  population?: number;
}

export const hitsFromOpenMeteo = (json: unknown): Hit[] => {
  const rows = (json as { results?: OpenMeteoRow[] } | null)?.results ?? [];
  return rows
    .filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && /^[A-Za-z]{2}$/.test(r.country_code ?? ''))
    .map((r) => {
      const elevationM = metres(r.elevation);
      const code = r.feature_code ?? '';
      return {
        name: r.name ?? '',
        countryCode: r.country_code!.toUpperCase(),
        around: [r.admin1, r.admin2, r.country].filter((s): s is string => !!s),
        ...(r.admin1 ? { region: r.admin1 } : {}),
        lat: r.latitude!,
        lng: r.longitude!,
        importance: Math.min(1, Math.log10(1 + (r.population ?? 0)) / 8),
        spot: !/^(PCL|ADM)/.test(code),
        country: code.startsWith('PCL'),
        ...(elevationM !== undefined ? { elevationM } : {})
      };
    });
};

/** The backup's answers. Throws when it is not there to be asked (no key), like a service that did not answer. */
const askOpenMeteo = async (name: string): Promise<Hit[]> => {
  const apikey = envKey('OPEN_METEO_API_KEY');
  if (!apikey) throw new Error('No key for the backup place search');
  return hitCache.getOrSet(`om|${plain(name)}`, async () => {
    const params = new URLSearchParams({ name, count: '10', language: 'en', format: 'json', apikey });
    return hitsFromOpenMeteo(await fetchJson(`${OPEN_METEO}?${params}`, { timeoutMs: 4_000, maxBytes: 500_000 }));
  });
};

const HEIGHT_WAIT_MS = 1_500;
const FEET = 'http://www.wikidata.org/entity/Q3710';
const METRES = 'http://www.wikidata.org/entity/Q11573';
interface HeightClaims {
  claims?: { P2044?: { rank?: string; mainsnak?: { datavalue?: { value?: { amount?: string; unit?: string } } } }[] };
}
/** Height above the sea from Wikidata, for a town the map has no height for. */
const askHeight = async (item: string): Promise<number | null> => {
  const answer = heightCache.getOrSet(item, async () => {
    const json = await wikiApi<HeightClaims>('www.wikidata.org', { action: 'wbgetclaims', entity: item, property: 'P2044' }, 200_000);
    const claims = json.claims?.P2044 ?? [];
    const value = (claims.find((c) => c.rank === 'preferred') ?? claims[0])?.mainsnak?.datavalue?.value;
    const n = Number(value?.amount);
    const inMetres = value?.unit === METRES ? n : value?.unit === FEET ? n * 0.3048 : NaN;
    return { m: metres(Math.round(inMetres)) ?? null };
  });
  // The plan does not wait long for a height; a late answer is kept for the next trip there.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), HEIGHT_WAIT_MS);
  });
  try {
    return (await Promise.race([answer, late]))?.m ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// -------------------------------------------------------------- choosing ------

/** An area wider than this has no useful middle. */
const TOO_WIDE_KM = 250;
const tooWide = (h: Hit): boolean => (h.country || !h.spot) && (h.acrossKm ?? Infinity) > TOO_WIDE_KM;

interface Written {
  text: string;
  /** Before the first comma. */
  name: string;
  /** After the last comma, when there is one. */
  last?: string;
  /** What stands between the two: "Maine" in "Portland, Maine, USA". */
  between: string[];
  cc: string | null;
}
const readWritten = (text: string): Written => {
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  // "Firenze, Italia", "京都, 日本": the country in the words of whoever wrote it.
  return { text: parts.join(', '), name: parts[0] ?? '', ...(last ? { last } : {}), between: parts.slice(1, -1), cc: countryCodeOf(last) ?? (last ? countryInAnyLanguage(last) : null) };
};

/** Is this hit where the words say? "Atlanta, Georgia" is in the United States, so a state's name counts too. */
const isWhereWritten = (h: Hit, w: Written): boolean => {
  if (!w.last) return true;
  if (w.cc && (h.countryCode === w.cc || (FILED_UNDER.get(w.cc) === h.countryCode && h.around.some((a) => countryCodeOf(a) === w.cc)))) return true;
  const written = plain(US_STATES.get(w.last.toUpperCase()) ?? w.last);
  if (h.around.some((a) => plain(a) === written)) return true;
  // Words that name no country or state we know ("Kyoto, Kansai"): fine when the service itself matched them.
  return !w.cc && !!h.allWords && !US_STATES.has(w.last.toUpperCase());
};

/** "Maine" or "ME", as the map writes it. */
export const stateNamed = (words: string): string | undefined => US_STATES.get(words.trim().toUpperCase()) ?? [...US_STATES.values()].find((s) => plain(s) === plain(words));
const liesIn = (h: Hit, words: string): boolean => h.around.some((a) => plain(a) === plain(stateNamed(words) ?? words));
/** "12 Main Street, Fairfax", "22030": only such words may be answered with an address. */
const looksLikeAddress = (text: string): boolean => /\d|\b(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|terrace|calle|avenida|rue|via|rua|\p{L}*stra(?:ss|ß)e|\p{L}*straat)\b/iu.test(text);

/**
 * The hit these words mean, or null. Towns win over the region of the same name (Cusco the city, not the region),
 * unless the town is an unknown namesake of a famous region. `hint` is the country the other stops are in.
 */
export const chooseHit = (hits: Hit[], w: Written, hint?: string | null): Hit | null => {
  let here = hits.filter((h) => isWhereWritten(h, w) && (!h.address || looksLikeAddress(w.text)));
  if (!here.length) return null;
  // The backup is asked for the name alone, so what else they wrote is held against its answers here: with Maine
  // written, the larger Portland in Oregon is another town.
  if (w.between.length && here.some((h) => !h.allWords)) {
    const there = here.filter((h) => h.allWords || w.between.every((words) => liesIn(h, words)));
    if (!there.length && w.between.some(stateNamed)) return null;
    if (there.length) here = there;
  }
  // The words are a country's name and nothing else: do not settle for a street that shares it.
  if (!w.last && countryCodeOf(w.name)) {
    const whole = here.find((h) => h.country);
    if (whole) return whole;
  }
  const top = here.reduce((a, b) => (b.importance > a.importance ? b : a));
  const known = (h: Hit) => h.importance >= top.importance * 0.6;
  const near = !w.last && hint ? here.find((h) => h.countryCode === hint && h.spot && known(h)) : undefined;
  return near ?? here.find((h) => h.spot && known(h)) ?? top;
};

/** Other towns of the same name that are about as well known: "Springfield" is not one place. Where each of them is. */
const NAMESAKE_KM = 60;
const namesakesOf = (hit: Hit, hits: Hit[], w: Written): { here: string; others: string[] } | null => {
  // A state settles it. A country does not: there are many Springfields in the United States.
  if (w.last && (w.between.length || w.cc !== hit.countryCode)) return null;
  const spot = (h: Hit) => [h.region, countryName(h.countryCode)].filter((s, i, all): s is string => !!s && all.indexOf(s) === i).join(', ');
  const others = hits.filter((h) => h !== hit && isWhereWritten(h, w) && h.spot && plain(h.name) === plain(hit.name) && h.importance >= hit.importance * 0.75 && kmBetween(h, hit) > NAMESAKE_KM && spot(h) && spot(h) !== spot(hit));
  // In the same country the state alone tells them apart.
  const short = (h: Hit) => (h.countryCode === hit.countryCode && h.region ? h.region : spot(h));
  return others.length && spot(hit) ? { here: spot(hit), others: [...new Set(others.map(short))].slice(0, 2) } : null;
};

export interface FoundPlace {
  /** The words that were looked up. */
  text: string;
  place?: TripPlace;
  /** More was written than the map service could check ("Cambridge, ON, Canada"): where the one it knows is. */
  unsure?: string;
  /** Written without a state or without a country, and there are others as well known: where this one is, and where they are. */
  namesakes?: { here: string; others: string[] };
  /** `wide`: a country or a large region. `offline`: no map service answered, so nothing is known. */
  why?: 'unknown' | 'wide' | 'offline';
}

const slug = (name: string): string => plain(name).replace(/ /g, '-').slice(0, 40) || 'place';
const tidy = (s: string): string => (s === s.toLowerCase() ? s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : s);

const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
/**
 * What the place is called on the board: their words, with the map's accents when it is the same name. The board, its
 * guides and its searches are in English, so a name in another script gets the map's name ("京都" is Kyoto).
 */
const shownName = (h: Hit, w: Written): string =>
  h.address || (h.name && (plain(h.name) === plain(w.name) || w.name.length <= 4 || (OTHER_SCRIPT.test(w.name) && !OTHER_SCRIPT.test(h.name)))) ? h.name : tidy(w.name);

/** Countries where a town is told by its state or province, and the same names come back in many of them. */
const BY_STATE = new Set(['US', 'CA', 'AU']);
/** The state or province to keep beside the name: where people always say it, where they wrote it, or where a namesake is. */
const regionToSay = (h: Hit, hits: Hit[], w: Written): string | undefined => {
  if (!h.region || plain(h.region) === plain(h.name)) return undefined;
  const written = [...w.between, w.last ?? ''].some((words) => words && plain(stateNamed(words) ?? words) === plain(h.region!));
  const twin = hits.some((o) => o.countryCode === h.countryCode && o.spot && !!o.region && o.region !== h.region && plain(o.name) === plain(h.name) && kmBetween(o, h) > NAMESAKE_KM);
  return BY_STATE.has(h.countryCode) || written || twin ? h.region : undefined;
};

/** Everything about a point that needs no request. */
export const placeAt = (p: { name: string; region?: string; lat: number; lng: number; countryCode?: string; elevationM?: number; key?: string }): TripPlace => {
  const cc = p.countryCode?.toUpperCase();
  let tz: string | undefined;
  try {
    tz = tzLookup(p.lat, p.lng);
  } catch {
    // Not a position the zone map knows: the board shows no clock for it.
  }
  const [air] = nearestAirports(p.lat, p.lng, { country: cc, max: 1 });
  const country = countryName(cc);
  const currency = currencyOfCountry(cc);
  return {
    key: p.key ?? slug(p.name),
    name: p.name,
    ...(p.region ? { region: p.region } : {}),
    ...(country ? { country } : {}),
    ...(cc ? { countryCode: cc } : {}),
    lat: p.lat,
    lng: p.lng,
    ...(tz ? { tz } : {}),
    ...(currency ? { currency } : {}),
    ...(p.elevationM !== undefined ? { elevationM: p.elevationM } : {}),
    ...(air ? { airport: { iata: air.iata, name: air.name, km: air.km, lat: air.lat, lng: air.lng } } : {})
  };
};

const JOINERS = /\s*(?:&|\/|\+|;|\band\b)\s*/i;

interface Looked {
  w: Written;
  hits: Hit[];
  offline: boolean;
  /** Only the backup answered: what it does not know may still be there. */
  backup?: true;
}

/**
 * The country the map search may be held to for these words, or null. Georgia is a country and a state, and Hong Kong is
 * filed under another code: those are asked without a filter, and the address decides.
 */
export const countryFilterOf = (text: string): string | null => {
  const { cc, last = '' } = readWritten(text);
  return cc && !FILED_UNDER.has(cc) && ![...US_STATES.values()].some((s) => plain(s) === plain(last)) ? cc : null;
};

/** What `work` gives, or null when it fails or takes longer. */
const soon = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });

/** A city of our own list as an answer of a map, with the height the backup knows for that very spot. */
const listedHit = async (city: City): Promise<Hit> => {
  const near = (await soon(askOpenMeteo(city.name), LISTED_HEIGHT_MS))?.find((h) => h.elevationM !== undefined && kmBetween(h, city) <= 30);
  return {
    name: city.name, countryCode: city.countryCode, around: city.state ? [US_STATES.get(city.state) ?? city.state] : [], ...(city.state ? { region: US_STATES.get(city.state) ?? city.state } : {}), lat: city.lat, lng: city.lng,
    importance: Math.min(1, Math.log10(1 + city.people * 1_000) / 8), spot: true, country: false, allWords: true, ...(near ? { elevationM: near.elevationM } : {})
  };
};
const listedCity = (w: Written): City | null => {
  const known = findCity(w.text);
  if (known) return known.city;
  // Their word for the country, ours for the list.
  return w.cc && w.last && !countryCodeOf(w.last) ? findCity(`${w.name}, ${countryName(w.cc)}`)?.city ?? null : null;
};

const look = async (text: string): Promise<Looked> => {
  const w = readWritten(text);
  const filter = countryFilterOf(text);
  const listed = listedCity(w);
  try {
    const hits = await askNominatim(w.text, filter, listed ? LISTED_MS : OSM_MS);
    if (chooseHit(hits, w)) return { w, hits, offline: false };
  } catch {
    if (listed) return { w, hits: [await listedHit(listed)], offline: false };
    // Busy or away: the backup may still know the place.
    try {
      return { w, hits: await askOpenMeteo(w.name), offline: false, backup: true };
    } catch {
      return { w, hits: [], offline: true };
    }
  }
  // Joined names are taken apart by the caller; a backup search for "Cusco & Machu Picchu" finds nothing.
  if (JOINERS.test(w.name)) return { w, hits: [], offline: false };
  // The map has it elsewhere or not at all, and our list knows it where they wrote it.
  if (listed) return { w, hits: [await listedHit(listed)], offline: false };
  return { w, hits: await askOpenMeteo(w.name).catch(() => []), offline: false };
};

/** The other ways to write a name that was not found: each place of a joined name, or the name without its brackets. */
export const takeApart = (text: string): string[] => {
  const cut = text.lastIndexOf(',');
  const [names, rest] = cut > 0 ? [text.slice(0, cut), text.slice(cut)] : [text, ''];
  const parts = names.replace(/\([^)]*\)/g, ' ').split(JOINERS).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => plain(s).length > 1);
  return parts.length > 1 || (parts.length === 1 && parts[0] !== names.trim()) ? parts.map((p) => `${p}${rest}`) : [];
};

const mostSaid = (codes: string[]): string | null => {
  const count = new Map<string, number>();
  for (const c of codes) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/**
 * Look up several written places at once. One answer per place, in order; a joined name ("Cusco & Machu Picchu, Peru")
 * that is no single place becomes several. Places written without a country lean on the country of the others.
 */
export const findPlaces = async (texts: string[]): Promise<FoundPlace[][]> => {
  // One request a second: the places only the map knows go to the front of the line.
  const inLine = texts.map((_, i) => i).sort((a, b) => Number(!!listedCity(readWritten(texts[a]))) - Number(!!listedCity(readWritten(texts[b]))));
  const asked = new Map(inLine.map((i) => [i, look(texts[i])] as const));
  const first = await Promise.all(texts.map((_, i) => asked.get(i)!));
  const looked = await Promise.all(
    first.map(async (l) => {
      if (l.offline || chooseHit(l.hits, l.w)) return [l];
      const parts = takeApart(l.w.text);
      return parts.length ? Promise.all(parts.map(look)) : [l];
    })
  );
  const written = looked.flat().map((l) => (l.w.last ? chooseHit(l.hits, l.w)?.countryCode : undefined)).filter((c): c is string => !!c);
  const guessed = looked.flat().map((l) => chooseHit(l.hits, l.w)?.countryCode).filter((c): c is string => !!c);
  // One country nobody wrote down is not a hint; two stops agreeing is.
  const hint = mostSaid(written) ?? (guessed.length > 1 ? mostSaid(guessed) : null);
  return Promise.all(
    looked.map((group) =>
      Promise.all(
        group.map(async ({ w, hits, offline, backup }): Promise<FoundPlace> => {
          const hit = chooseHit(hits, w, hint);
          if (!hit) return { text: w.text, why: offline || (backup && hits.length) ? 'offline' : 'unknown' };
          if (tooWide(hit)) return { text: w.text, why: 'wide' };
          let { elevationM } = hit;
          if (elevationM === undefined && hit.wikidata) elevationM = (await askHeight(hit.wikidata)) ?? undefined;
          const namesakes = namesakesOf(hit, hits, w);
          const region = regionToSay(hit, hits, w);
          const unsure = !hit.allWords && !w.between.every((words) => liesIn(hit, words)) ? [hit.region, countryName(hit.countryCode)].filter(Boolean).join(', ') : '';
          return { text: w.text, ...(namesakes ? { namesakes } : {}), ...(unsure ? { unsure } : {}), place: placeAt({ name: shownName(hit, w), ...(region ? { region } : {}), lat: hit.lat, lng: hit.lng, countryCode: hit.countryCode, ...(elevationM !== undefined ? { elevationM } : {}) }) };
        })
      )
    )
  );
};

/** Hours to add to the clock at `a` to get the clock at `b` on a given day. Null when a zone is not known. */
export const hoursBetween = (a: string | undefined, b: string | undefined, day: string): number | null => {
  const offset = (tz: string): number => {
    const t = new Date(`${day}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t);
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return (Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute')) - t.getTime()) / 3_600_000;
  };
  if (!a || !b) return null;
  try {
    return offset(b) - offset(a);
  } catch {
    return null;
  }
};

/** Test hook. */
export const __resetPlaces = (): void => {
  hitCache.clear();
  heightCache.clear();
  __resetOsmSearch();
};
