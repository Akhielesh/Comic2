// Plugs, mains voltage and emergency numbers of a country, from Wikidata (CC0). Keyless.
//
// Values are shown as Wikidata words them; nothing is added from memory. A statement that is marked wrong or has ended
// is left out. Null when the site did not answer or has none of the three.

import { TtlCache } from '../cache.js';
import { wikiApi } from './wikimedia.js';

export interface CountryPractical {
  /** The page the facts are on. */
  url: string;
  country: string;
  /** "Europlug", "NEMA 1-15". */
  plugs: string[];
  /** "220 V". */
  volts: string[];
  emergency: { number: string; for?: string }[];
}

interface Snak {
  datavalue?: { value?: { id?: string; amount?: string; unit?: string } | string };
}
interface Claim {
  rank?: string;
  mainsnak?: Snak;
  qualifiers?: Record<string, Snak[]>;
}
interface Entity {
  id?: string;
  labels?: { en?: { value?: string } };
  claims?: Record<string, Claim[]>;
}

const PLUG = 'P2853';
const VOLTAGE = 'P2884';
const EMERGENCY = 'P2852';
/** "has use" and "applies to part": whom an emergency number reaches. */
const REACHES = ['P366', 'P518'];
const ENDED = 'P582';
const VOLT = 'http://www.wikidata.org/entity/Q25250';

const itemOf = (s?: Snak): string | undefined => {
  const v = s?.datavalue?.value;
  return v && typeof v === 'object' && /^Q\d+$/.test(v.id ?? '') ? v.id : undefined;
};

/** The statements that hold today, the preferred ones alone when there are any. */
const standing = (e: Entity, property: string): Claim[] => {
  const all = (e.claims?.[property] ?? []).filter((c) => c.rank !== 'deprecated' && !c.qualifiers?.[ENDED]);
  const best = all.filter((c) => c.rank === 'preferred');
  return best.length ? best : all;
};

/** The three facts, with the names of the items they point to. Pure. */
export const readPractical = (e: Entity, names: Map<string, string>): CountryPractical | null => {
  if (!e.id) return null;
  const name = (s?: Snak) => names.get(itemOf(s) ?? '');
  const plugs = [...new Set(standing(e, PLUG).map((c) => name(c.mainsnak)).filter((n): n is string => !!n))];
  const volts = [...new Set(standing(e, VOLTAGE).flatMap((c) => {
    const v = c.mainsnak?.datavalue?.value;
    const n = v && typeof v === 'object' && v.unit === VOLT ? Number(v.amount) : NaN;
    return Number.isFinite(n) && n >= 90 && n <= 260 ? [`${n} V`] : [];
  }))];
  const emergency = standing(e, EMERGENCY).flatMap((c) => {
    const v = c.mainsnak?.datavalue?.value;
    const number = ((typeof v === 'string' ? v : name(c.mainsnak)) ?? '').replace(/[\s-]/g, '');
    if (!/^\d{2,6}$/.test(number)) return [];
    const reaches = REACHES.flatMap((q) => c.qualifiers?.[q] ?? []).map((q) => name(q)).filter((n): n is string => !!n);
    return [{ number, ...(reaches.length ? { for: [...new Set(reaches)].join(', ') } : {}) }];
  });
  if (!plugs.length && !volts.length && !emergency.length) return null;
  return { url: `https://www.wikidata.org/wiki/${e.id}`, country: e.labels?.en?.value ?? '', plugs, volts, emergency };
};

const cache = new TtlCache<CountryPractical | null>(7 * 24 * 3_600_000, 260);
/** Test hook. */
export const __resetPractical = (): void => cache.clear();

/** By ISO 3166-1 alpha-2 code. Never throws. */
export const countryPractical = async (code: string): Promise<CountryPractical | null> => {
  const cc = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  try {
    return await cache.getOrSet(cc, async () => {
      const found = await wikiApi<{ query?: { search?: { title?: string }[] } }>('www.wikidata.org', {
        list: 'search', srsearch: `haswbstatement:P297=${cc} haswbstatement:P31=Q6256|P31=Q3624078`, srlimit: '1', srnamespace: '0', srprop: ''
      });
      const id = found.query?.search?.[0]?.title;
      if (!id || !/^Q\d+$/.test(id)) return null;
      const entity = (await wikiApi<{ entities?: Record<string, Entity> }>('www.wikidata.org', { action: 'wbgetentities', ids: id, props: 'labels|claims', languages: 'en', languagefallback: '1' })).entities?.[id];
      if (!entity) return null;
      const claims = [PLUG, EMERGENCY].flatMap((p) => standing(entity, p));
      const items = [...new Set(claims.flatMap((c) => [itemOf(c.mainsnak), ...REACHES.flatMap((q) => (c.qualifiers?.[q] ?? []).map(itemOf))]).filter((i): i is string => !!i))].slice(0, 50);
      const named = items.length
        ? (await wikiApi<{ entities?: Record<string, Entity> }>('www.wikidata.org', { action: 'wbgetentities', ids: items.join('|'), props: 'labels', languages: 'en', languagefallback: '1' })).entities ?? {}
        : {};
      return readPractical(entity, new Map(Object.entries(named).flatMap(([k, v]) => (v.labels?.en?.value ? [[k, v.labels.en.value] as [string, string]] : []))));
    });
  } catch {
    return null;
  }
};
