// CheapShark's list of PC game prices (apidocs.cheapshark.com): what each US store asks now, the lowest price on record
// with its day, and how players and critics rate a game. Free and without a key; it asks that links go through its own
// redirect, so every price carries that link and the card names it.
//
// It is asked only because someone asked, one question at a time (lib/hostPace.ts), and every answer is kept for a quarter
// of an hour. It publishes no price history, so none is made here. Texts are data from outside: cleaned, cut and shown.

import type { GameDeal, GameStorePrice } from '../../../../apiTypes.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { plain } from '../trip/read.js';
import { fetchJson, HttpBodyError } from './http.js';

const API = 'https://www.cheapshark.com/api/1.0';
export const CHEAPSHARK = { name: 'CheapShark', url: 'https://www.cheapshark.com' } as const;
const KEEP_MS = 15 * 60_000;
const STORES_KEEP_MS = 24 * 3_600_000;
const EACH_MS = 6_000;
const MAX_BYTES = 1_500_000;
/** The most games one look-up may name. */
export const IDS_AT_ONCE = 25;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 140): string =>
  typeof v === 'string' ? v.replace(/&amp;/g, '&').replace(/[\u0000-\u001f\u007f<>\u200b-\u200f\u202a-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** Its numbers are written as text ("14.99", "88"). Nothing readable is nothing, never zero. */
const number = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const price = (v: unknown): number | undefined => {
  const n = number(v);
  return n !== undefined && n >= 0 && n < 10_000 ? Math.round(n * 100) / 100 : undefined;
};
const idOf = (v: unknown): string | undefined => (/^\d{1,12}$/.test(String(v ?? '')) ? String(v) : undefined);
/** Seconds since 1970 as a day. 0 is its way of saying it does not know. */
const day = (v: unknown): string | undefined => {
  const n = number(v);
  return n !== undefined && n > 86_400 && n < 4_102_444_800 ? new Date(n * 1000).toISOString().slice(0, 10) : undefined;
};

/** Where the stores' own pictures live. A picture from anywhere else is not shown. */
const ART_HOSTS = /(?:^|\.)(?:steamstatic\.com|akamaihd\.net|cheapshark\.com|imgix\.net|gog-statics\.com|humblebundle\.com|fanatical\.com|greenmangaming\.com|epicgames\.com|gamesplanet\.com|wingamestore\.com|gamebillet\.com|2game\.com|indiegala\.com|indiegalacdn\.com|gamersgate\.com|voidu\.com|dlgamer\.com|cloudfront\.net)$/;
export const artOf = (v: unknown): string | undefined => {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  try {
    const u = new URL(v.trim(), CHEAPSHARK.url);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.protocol === 'https:' && !u.username && !u.port && ART_HOSTS.test(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
};

/** Their own redirect to the store. The deal's number comes already escaped; one that is not is escaped here. */
export const dealUrl = (dealId: unknown): string | undefined => {
  const id = typeof dealId === 'string' ? dealId.trim() : '';
  if (!/^[\w%.+=/-]{6,240}$/.test(id)) return undefined;
  return `${CHEAPSHARK.url}/redirect?dealID=${/%[0-9A-Fa-f]{2}/.test(id) ? id : encodeURIComponent(id)}`;
};

// ------------------------------------------------------------- reading ---

export type StoreNames = ReadonlyMap<string, { name: string; open: boolean }>;
export const readStores = (raw: unknown): StoreNames => {
  const out = new Map<string, { name: string; open: boolean }>();
  for (const s of Array.isArray(raw) ? raw : []) {
    if (!isRec(s)) continue;
    const id = idOf(s.storeID);
    const name = text(s.storeName, 40);
    if (id && name) out.set(id, { name, open: number(s.isActive) !== 0 });
  }
  return out;
};

const offer = (o: Rec, stores: StoreNames): (GameStorePrice & { storeId?: string }) | null => {
  const now = price(o.price ?? o.salePrice);
  const url = dealUrl(o.dealID ?? o.dealId);
  if (now === undefined || !url) return null;
  const storeId = idOf(o.storeID ?? o.storeId);
  const store = storeId ? stores.get(storeId) : undefined;
  // A store it marks as closed still has old rows in the list.
  if (store && !store.open) return null;
  const full = price(o.retailPrice ?? o.normalPrice) ?? now;
  return { ...(store ? { store: store.name } : {}), price: now, full: Math.max(full, now), url, ...(storeId ? { storeId } : {}) };
};
/** One price a store, the lowest it gives, cheapest first. */
const offers = (rows: readonly Rec[], stores: StoreNames): GameStorePrice[] => {
  const by = new Map<string, GameStorePrice>();
  for (const r of rows) {
    const o = offer(r, stores);
    if (!o) continue;
    const { storeId, ...rest } = o;
    const key = storeId ?? rest.url;
    if (!by.has(key) || by.get(key)!.price > rest.price) by.set(key, rest);
  }
  return [...by.values()].sort((a, b) => a.price - b.price || b.full - a.full);
};

const criticsUrl = (v: unknown): string | undefined => (typeof v === 'string' && /^\/game\/[\w!.,/-]{1,160}$/.test(v) ? `https://www.metacritic.com${v}` : undefined);

/** What the deal lists say of a game besides its price. A score of 0 with no votes means it has none. */
const about = (r: Rec): Pick<GameDeal, 'players' | 'critics' | 'released'> => {
  const percent = number(r.steamRatingPercent);
  const count = number(r.steamRatingCount);
  const score = number(r.metacriticScore);
  const words = text(r.steamRatingText, 40);
  const released = day(r.releaseDate);
  const link = criticsUrl(r.metacriticLink);
  return {
    ...(percent !== undefined && percent > 0 && percent <= 100 && count !== undefined && count > 0
      ? { players: { percent: Math.round(percent), count: Math.round(count), ...(words && words !== 'null' ? { words } : {}) } }
      : {}),
    ...(score !== undefined && score > 0 && score <= 100 ? { critics: { score: Math.round(score), ...(link ? { url: link } : {}) } } : {}),
    ...(released ? { released } : {})
  };
};

/** `/deals`: one row a store and game, put together by game in the order they came. */
export const readDeals = (raw: unknown, stores: StoreNames): GameDeal[] => {
  if (!Array.isArray(raw)) throw new HttpBodyError('the price list could not be read');
  const rows = new Map<string, Rec[]>();
  for (const r of raw) {
    const id = isRec(r) ? idOf(r.gameID ?? r.gameId) : undefined;
    if (id && text((r as Rec).title)) rows.set(id, [...(rows.get(id) ?? []), r as Rec]);
  }
  return [...rows].flatMap(([id, all]): GameDeal[] => {
    const prices = offers(all, stores);
    if (!prices.length) return [];
    const art = artOf(all.find((r) => artOf(r.thumb))?.thumb);
    const rated = all.map(about);
    return [{ id, title: text(all[0].title), ...(art ? { art } : {}), stores: prices, ...Object.assign({}, ...rated.reverse()) }];
  });
};

/** `/games?ids=`: every store and the lowest price on record, by game number. Also takes the shape of a single look-up. */
export const readLookup = (raw: unknown, stores: StoreNames): Map<string, GameDeal> => {
  if (!isRec(raw)) throw new HttpBodyError('the look-up could not be read');
  const out = new Map<string, GameDeal>();
  for (const [key, g] of Object.entries(raw)) {
    const id = idOf(key);
    if (!id || !isRec(g) || !isRec(g.info)) continue;
    const title = text(g.info.title);
    if (!title) continue;
    const art = artOf(g.info.thumb);
    const low = isRec(g.cheapestPriceEver) ? g.cheapestPriceEver : {};
    const lowest = price(low.price);
    const on = day(low.date);
    out.set(id, {
      id,
      title,
      ...(art ? { art } : {}),
      stores: offers((Array.isArray(g.deals) ? g.deals : []).filter(isRec), stores),
      ...(lowest !== undefined ? { lowest: { price: lowest, ...(on ? { on } : {}) } } : {})
    });
  }
  return out;
};

/** `/games?title=`: names only, for a game that is in no deal list. */
export const readNames = (raw: unknown): { id: string; title: string; art?: string }[] =>
  (Array.isArray(raw) ? raw : []).flatMap((g) => {
    if (!isRec(g)) return [];
    const id = idOf(g.gameID ?? g.gameId);
    const title = text(g.external ?? g.title ?? g.name);
    const art = artOf(g.thumb);
    return id && title ? [{ id, title, ...(art ? { art } : {}) }] : [];
  });

// ------------------------------------------------------------ matching ---

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };
/** Editions and extras: right when they were asked for, wrong when the plain game was. */
const EXTRA = /\b(?:soundtrack|ost|artbook|art book|dlc|season pass|expansion|pack|bundle|upgrade|skin|costume|demo|beta|key|collection|trilogy|deluxe|ultimate|gold|premium|goty|game of the year|complete|definitive|digital|edition|vr|supporter|starter|founder)\b/g;
const words = (s: string): string[] =>
  plain(s.replace(/['\u2019]/g, ''))
    .split(' ')
    .filter((w) => w && w !== 'the')
    .map((w, i) => (i > 0 ? ROMAN[w] ?? w : w));

/** How well a title in the list fits the one asked for: 1 is the same name, 0 is another game. */
export const titleFit = (asked: string, found: string): number => {
  const a = words(asked);
  const b = words(found);
  if (!a.length || !b.length) return 0;
  if (a.join(' ') === b.join(' ')) return 1;
  const have = new Set(b);
  // A number is a different game: "Hades" is not "Hades 2", and the other way round.
  if (numbersIn(a) !== numbersIn(b)) return 0;
  if (!a.every((w) => have.has(w))) return 0;
  const askedExtras = new Set(asked.toLowerCase().match(EXTRA) ?? []);
  const added = (found.toLowerCase().match(EXTRA) ?? []).filter((w) => !askedExtras.has(w)).length;
  return Math.max(0.05, 0.9 - 0.12 * (b.length - a.length) - 0.2 * added);
};
/** Words that name an edition of the same game. Any other word makes it another game: "Minecraft Dungeons" is not Minecraft. */
const EDITION = new Set('edition deluxe ultimate gold goty complete definitive digital premium standard enhanced special anniversary final directors cut game of year pc windows steam'.split(' '));
/** Sold beside a game, and never the game. */
const BESIDE = /\b(?:soundtrack|ost|artbook|art book|dlc|season pass|expansion|pack|upgrade|skin|skins|costume|demo|beta|key|supporter|starter|founder)\b/i;
const numbersIn = (l: readonly string[]): string => l.filter((w) => /^\d{1,2}$/.test(w)).join(' ');
const beyond = (asked: string, found: string): string[] => {
  const a = new Set(words(asked));
  return words(found).filter((w) => !a.has(w));
};

/**
 * The game a title means: the same title, else an edition of it. A title with a number may be longer in the list ("The
 * Witcher 3: Wild Hunt"), when every other one that fits is built on that same longer title. Nothing when it is not sure.
 */
export const pickGame = <T extends { title: string }>(asked: string, found: readonly T[]): T | undefined => {
  const fitting = found.map((g, i) => ({ g, i, fit: titleFit(asked, g.title) })).filter((x) => x.fit > 0).sort((x, y) => y.fit - x.fit || x.i - y.i);
  if (fitting[0]?.fit === 1) return fitting[0].g;
  const games = fitting.filter((x) => BESIDE.test(asked) || !BESIDE.test(x.g.title)).sort((x, y) => beyond(asked, x.g.title).length - beyond(asked, y.g.title).length || x.i - y.i);
  const edition = games.find((x) => beyond(asked, x.g.title).every((w) => EDITION.has(w)));
  if (edition) return edition.g;
  const [short] = games;
  if (!short || !numbersIn(words(asked))) return undefined;
  const base = words(short.g.title).filter((w) => !EDITION.has(w));
  return games.every((x) => base.every((w) => words(x.g.title).includes(w))) ? short.g : undefined;
};
/** Games with a name close to the one asked for, to choose from when none is it. */
export const nearGames = <T extends { id: string; title: string }>(asked: string, found: readonly T[], most = 3): { id: string; title: string }[] => {
  const want = words(asked);
  return [...new Map(found.map((g) => [g.id, g])).values()]
    .filter((g) => {
      const have = words(g.title);
      return !BESIDE.test(g.title) && have.length > 0 && (want.every((w) => have.includes(w)) || have.every((w) => want.includes(w)));
    })
    .sort((a, b) => beyond(asked, a.title).length - beyond(asked, b.title).length)
    .slice(0, most)
    .map(({ id, title }) => ({ id, title }));
};

/** Another way to write a title the list may use: "Hades 2" as "Hades II". */
export const otherWriting = (title: string): string | undefined => {
  const toRoman = Object.fromEntries(Object.entries(ROMAN).map(([r, n]) => [n, r.toUpperCase()]));
  const roman = title.replace(/\s(\d{1,2})\b/, (all, n: string) => (toRoman[n] ? ` ${toRoman[n]}` : all));
  if (roman !== title) return roman;
  const digits = title.replace(/\s([IVX]{2,5}|V|X)\b/, (all, r: string) => (ROMAN[r.toLowerCase()] ? ` ${ROMAN[r.toLowerCase()]}` : all));
  if (digits !== title) return digits;
  // The part before a colon or a dash is the name most lists agree on.
  const head = title.split(/\s*[:\u2013-]\s+/)[0].trim();
  return head.length >= 4 && head !== title ? head : undefined;
};

// -------------------------------------------------------------- asking ---

const kept = new TtlCache<unknown>(KEEP_MS, 200);
const askedAt = new Map<string, number>();
const ask = async (path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal, keepMs = KEEP_MS): Promise<{ raw: unknown; at: number }> => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  const url = `${API}/${path}${q.size ? `?${q}` : ''}`;
  const raw = await orStopped(
    kept.getOrSet(url, async () => {
      const got = await fetchJson<unknown>(url, { timeoutMs: EACH_MS, maxBytes: MAX_BYTES });
      if (askedAt.size > 400) askedAt.clear();
      askedAt.set(url, Date.now());
      return got ?? null;
    }, keepMs),
    signal
  );
  return { raw, at: askedAt.get(url) ?? Date.now() };
};

/** Store names. When they do not come, the prices still do: a store is then shown without its name. */
export const storeNames = async (signal?: AbortSignal): Promise<StoreNames> => {
  try {
    return readStores((await ask('stores', {}, signal, STORES_KEEP_MS)).raw);
  } catch (err) {
    if (signal?.aborted) throw err;
    return new Map();
  }
};

export interface DealsQuestion {
  title?: string;
  most?: number;
  rating?: number;
  /** Left out: the list's own order, best deals first. */
  sort?: 'Savings' | 'Reviews' | 'Price';
}
export const askDeals = async (q: DealsQuestion, stores: StoreNames, signal?: AbortSignal): Promise<{ games: GameDeal[]; at: number }> => {
  const browse = q.title === undefined;
  const { raw, at } = await ask(
    'deals',
    {
      ...(q.title !== undefined ? { title: q.title } : { onSale: 1 }),
      // 50 means no limit there.
      ...(q.most !== undefined && q.most < 50 ? { upperPrice: Math.ceil(q.most) } : {}),
      ...(q.rating !== undefined ? { steamRating: Math.round(q.rating) } : {}),
      sortBy: q.sort,
      pageSize: browse ? 60 : 30
    },
    signal
  );
  return { games: readDeals(raw, stores), at };
};

export const askNames = async (title: string, signal?: AbortSignal): Promise<{ id: string; title: string; art?: string }[]> => readNames((await ask('games', { title, limit: 60 }, signal)).raw);

/** Every store and the lowest ever for up to 25 games in one question. */
export const askGames = async (ids: readonly string[], stores: StoreNames, signal?: AbortSignal): Promise<{ games: Map<string, GameDeal>; at: number }> => {
  const some = [...ids].sort((a, b) => Number(a) - Number(b)).slice(0, IDS_AT_ONCE);
  if (!some.length) return { games: new Map(), at: Date.now() };
  const { raw, at } = await ask('games', { ids: some.join(',') }, signal);
  return { games: readLookup(raw, stores), at };
};

export const __resetGamePrices = (): void => {
  kept.clear();
  askedAt.clear();
};
