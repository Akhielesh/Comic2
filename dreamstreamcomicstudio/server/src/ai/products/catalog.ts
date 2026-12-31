// The shops' own list: Shopify's Global Catalog, products of many shops with the price each asks now.
//
// Its terms (shopify.dev/docs/agents/catalog), kept here once so nothing else has to know them:
//  - a price and a stock line may be kept ten minutes, a title and a photo's address a day: the cache here is ten
//    minutes and lives in memory, and what leaves the server says when it was read (shared/products/keep.ts);
//  - the shop is named on every offer and linked;
//  - the photos stay on the list's own servers: the page loads them from there;
//  - `metadata` (features, specs) is guessed by the list. It is never read here.
//
// It speaks UCP over MCP: one JSON-RPC question a time. Asking needs the address of a public file that says what we
// support (public/ucp-agent.json). Without a key everyone at one address shares a limit; with SHOPIFY_CATALOG_CLIENT_ID
// and SHOPIFY_CATALOG_CLIENT_SECRET a short-lived pass is fetched and used.

import type { ProductItem, ProductOffer } from '../../../../apiTypes.js';
import { PRICE_KEEP_MS } from '../../../../shared/products/keep.js';
import { sizeFit } from '../../../../shared/products/options.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { envKey, HttpBodyError, HttpStatusError, hostOf, postJson } from '../tools/http.js';
import { isAddOn, isModelNumber, sameProduct, shortName, tidy, wordsOf } from './names.js';

const URL_LIST = 'https://catalog.shopify.com/api/ucp/mcp';
const URL_PASS = 'https://api.shopify.com/auth/access_token';
export const AGENT_PROFILE = 'https://dreamstreamstudio.ai/ucp-agent.json';
/** An answer of twenty products is well under this. */
const MAX_BYTES = 3_000_000;
/** The list takes this many ids at once. */
export const MAX_IDS = 50;

export interface CatalogProduct extends Pick<ProductItem, 'title' | 'photo' | 'rating' | 'offers'> {
  id: string;
  title: string;
  /** Barcodes and shop numbers, for joining one product that is listed twice. */
  codes: string[];
  /** The ids that were asked for and led here, when it was looked up. */
  asked?: string[];
}
export interface CatalogAnswer {
  products: CatalogProduct[];
  /** When it was read (ISO). */
  readAt: string;
}

// ------------------------------------------------------------------------ reading ---

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const httpsUrl = (v: unknown): string | undefined => {
  if (typeof v !== 'string' || v.length > 2_000) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const decimals = new Map<string, number>();
/** Prices come in the smallest unit of the money: cents, or whole yen. */
const fromMinor = (amount: number, currency: string): number | undefined => {
  let d = decimals.get(currency);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      return undefined;
    }
    decimals.set(currency, d);
  }
  return amount / 10 ** d;
};
const moneyIn = (v: unknown): { price: number; currency: string } | undefined => {
  const o = obj(v);
  const amount = num(o?.amount);
  const currency = typeof o?.currency === 'string' && /^[A-Za-z]{3}$/.test(o.currency) ? o.currency.toUpperCase() : undefined;
  if (amount === undefined || !currency) return undefined;
  const price = fromMinor(amount, currency);
  return price !== undefined && price > 0 ? { price, currency } : undefined;
};

const USED = /^(?:used|second.?hand|refurbished|renewed|open.?box|pre.?owned)/i;
/** A shop that lists a used one as new still writes what it is in the title. */
const SAYS_USED = /\b(?:refurbished|renewed|pre-?owned|second.?hand|open.box|used)\b/i;
const conditionOf = (v: unknown): ProductOffer['condition'] => {
  const said = (Array.isArray(v) ? v : [v]).map((x) => (typeof x === 'string' ? x : tidy(obj(x)?.value))).filter(Boolean);
  if (!said.length) return 'unknown';
  return said.some((s) => USED.test(s)) ? 'used' : said.some((s) => /^new/i.test(s)) ? 'new' : 'unknown';
};
const stockOf = (v: unknown): boolean | undefined => {
  const o = obj(v);
  if (typeof o?.available === 'boolean') return o.available;
  const status = tidy(o?.status).toLowerCase();
  if (/^(?:in_stock|in stock|available|limited)/.test(status)) return true;
  return /^(?:out_of_stock|out of stock|sold_out|unavailable|discontinued)/.test(status) ? false : undefined;
};
const optionWords = (v: Json): string | undefined => {
  const parts = list(v.options ?? v.selected_options).flatMap((o) => tidy(obj(o)?.label ?? obj(o)?.value ?? obj(obj(o)?.value)?.label) || []);
  const words = parts.length ? parts.join(', ') : tidy(v.title);
  return words && !/^default(?: title)?$/i.test(words) ? words.slice(0, 80) : undefined;
};

/** Shown for a person: "AJ Madison", else the shop's own address. The list's own site is nobody's shop. */
const sellerOf = (v: Json, url: string): string | undefined => {
  const s = obj(v.seller);
  const name = tidy(s?.name) || tidy(typeof v.seller === 'string' ? v.seller : '') || tidy(s?.domain);
  if (name) return name.slice(0, 60);
  const host = hostOf(url);
  return /(?:^|\.)(?:shopify\.com|shop\.app)$/.test(host) ? undefined : host;
};

const offerOf = (raw: unknown, productUrl: string | undefined, title: string): ProductOffer | null => {
  const v = obj(raw);
  const money = moneyIn(v?.price);
  const url = httpsUrl(v?.url) ?? httpsUrl(v?.checkout_url) ?? productUrl ?? httpsUrl(obj(v?.seller)?.url);
  const id = tidy(v?.id);
  if (!v || !money || !url || !id) return null;
  const seller = sellerOf(v, url);
  if (!seller) return null;
  const was = moneyIn(v.list_price ?? v.compare_at_price);
  const inStock = stockOf(v.availability);
  const option = optionWords(v);
  return {
    id,
    seller,
    url,
    ...money,
    ...(was && was.currency === money.currency && was.price > money.price ? { was: was.price } : {}),
    ...(inStock !== undefined ? { inStock } : {}),
    condition: SAYS_USED.test(`${title} ${option ?? ''}`) ? 'used' : conditionOf(v.condition),
    ...(option ? { option } : {})
  };
};

const outOfStock = (o: ProductOffer): number => (o.inStock === false ? 1 : 0);
/** The lowest that can be bought of everything that shares a key, lowest first. */
const lowestOf = (offers: readonly ProductOffer[], keyOf: (o: ProductOffer) => string): ProductOffer[] => {
  const by = new Map<string, ProductOffer>();
  for (const o of offers) {
    const key = keyOf(o);
    const had = by.get(key);
    if (!had || outOfStock(o) < outOfStock(had) || (outOfStock(o) === outOfStock(had) && o.price < had.price)) by.set(key, o);
  }
  return [...by.values()].sort((a, b) => outOfStock(a) - outOfStock(b) || a.price - b.price);
};
const shopOf = (o: ProductOffer): string => `${o.seller.toLowerCase()}|${o.condition}|${o.currency}`;
/** Every version a shop has, each once: which one counts is only known beside the question. */
const oneAVersion = (offers: readonly ProductOffer[]): ProductOffer[] => lowestOf(offers, (o) => `${shopOf(o)}|${o.option?.toLowerCase() ?? ''}`).slice(0, 60);
/**
 * One offer a shop and condition. Of the size that was asked for, when one was: a Twin is not a cheaper King. Without
 * one it is the shop's lowest, and says that the shop has others.
 */
const oneAShop = (offers: readonly ProductOffer[]): ProductOffer[] =>
  lowestOf(offers, shopOf).map((o) => (offers.some((x) => shopOf(x) === shopOf(o) && x.option !== o.option && x.price > o.price && !outOfStock(x)) ? { ...o, others: true as const } : o));
/** What costs less than a quarter of what the others ask is a part of it or another thing, whatever its title says. */
const withoutOdd = (offers: readonly ProductOffer[]): ProductOffer[] => {
  const middle = (currency: string): number => {
    const all = offers.filter((o) => o.currency === currency && o.condition !== 'used').map((o) => o.price).sort((a, b) => a - b);
    return all[Math.floor(all.length / 2)] ?? 0;
  };
  return offers.filter((o) => o.price >= middle(o.currency) / 4);
};

const codesOf = (variants: readonly unknown[]): string[] => {
  const out = new Set<string>();
  for (const raw of variants) {
    const v = obj(raw);
    for (const b of [...list(v?.barcodes), v?.barcode, v?.gtin]) {
      const digits = tidy(typeof b === 'object' ? obj(b)?.value : String(b ?? '')).replace(/\D/g, '');
      if (digits.length >= 8 && digits.length <= 14) out.add(`gtin:${digits.replace(/^0+/, '')}`);
    }
    // A shop's own number only says which product it is when it is the maker's model number.
    const sku = tidy(v?.sku).toLowerCase();
    if (sku.length >= 6 && sku.length <= 20 && isModelNumber(sku)) out.add(`sku:${sku}`);
  }
  return [...out].slice(0, 40);
};

const productOf = (raw: unknown): CatalogProduct | null => {
  const p = obj(raw);
  const id = tidy(p?.id);
  const title = tidy(p?.title).slice(0, 200);
  if (!p || !id || !title) return null;
  const url = httpsUrl(p.url);
  const variants = list(p.variants);
  const offers = oneAVersion(variants.flatMap((v) => offerOf(v, url, title) ?? []));
  const media = list(p.media).map(obj);
  const src = media.map((m) => (!m?.type || /image/i.test(String(m.type)) ? httpsUrl(m?.url ?? obj(m?.image)?.url) : undefined)).find(Boolean);
  const r = obj(p.rating);
  const value = num(r?.value);
  const outOf = num(r?.scale_max) ?? 5;
  const count = num(r?.count);
  const at = offers[0];
  const asked = [...new Set(variants.flatMap((v) => list(obj(v)?.inputs).flatMap((i) => tidy(typeof i === 'string' ? i : obj(i)?.id) || [])))];
  return {
    id,
    title,
    offers,
    codes: codesOf(variants),
    ...(asked.length ? { asked } : {}),
    ...(src && (at || url) ? { photo: { src, site: at?.seller ?? hostOf(url!), url: at?.url ?? url! } } : {}),
    ...(value !== undefined && value > 0 && value <= outOf ? { rating: { value, outOf, ...(count !== undefined && count >= 0 ? { count: Math.round(count) } : {}) } } : {})
  };
};

/** The products of an answer. Throws when it is not one. */
export const readCatalog = (body: unknown): CatalogProduct[] => {
  const b = obj(body);
  if (b?.error) throw new HttpBodyError('catalog.shopify.com did not accept the question');
  const result = obj(b?.result);
  let content = obj(result?.structuredContent);
  if (!content) {
    // The same answer as text, for callers that read no structured content.
    const text = list(result?.content).map(obj).find((c) => c?.type === 'text')?.text;
    try {
      content = typeof text === 'string' ? obj(JSON.parse(text)) : undefined;
    } catch {
      content = undefined;
    }
  }
  if (result?.isError || !content || !Array.isArray(content.products)) throw new HttpBodyError('catalog.shopify.com answered without a list of products');
  return content.products.flatMap((p) => productOf(p) ?? []);
};

// ------------------------------------------------------------------------- asking ---

let pass: { token: string; until: number } | null = null;
/** The key's short-lived pass, or undefined: then the question goes without one. */
const passFor = async (timeoutMs: number): Promise<string | undefined> => {
  const client_id = envKey('SHOPIFY_CATALOG_CLIENT_ID');
  const client_secret = envKey('SHOPIFY_CATALOG_CLIENT_SECRET');
  if (!client_id || !client_secret) return undefined;
  if (pass && pass.until > Date.now()) return pass.token;
  try {
    const got = await postJson<{ access_token?: unknown; expires_in?: unknown }>(URL_PASS, { client_id, client_secret, grant_type: 'client_credentials' }, { timeoutMs, maxBytes: 20_000 });
    const token = tidy(got?.access_token);
    if (!token) return undefined;
    // A minute early, and never longer than the hour its pages give it.
    const lasts = Math.min(num(got.expires_in) ?? 3_600, 3_600);
    pass = { token, until: Date.now() + Math.max(0, lasts - 60) * 1_000 };
    return token;
  } catch {
    return undefined;
  }
};

const ask = async (tool: 'search_catalog' | 'lookup_catalog', catalog: Json, timeoutMs: number): Promise<CatalogAnswer> => {
  const started = Date.now();
  const token = await passFor(Math.min(3_000, timeoutMs));
  try {
    const body = await postJson<unknown>(
      URL_LIST,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { meta: { 'ucp-agent': { profile: AGENT_PROFILE } }, catalog: { ...catalog, view: 'compact' } } } },
      { timeoutMs: Math.max(1_000, timeoutMs - (Date.now() - started)), maxBytes: MAX_BYTES, retry: false, ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) }
    );
    return { products: readCatalog(body), readAt: new Date().toISOString() };
  } catch (err) {
    // A pass that was taken back: the next question fetches a new one.
    if (err instanceof HttpStatusError && err.status === 401) pass = null;
    throw err;
  }
};

const cache = new TtlCache<CatalogAnswer>(PRICE_KEEP_MS, 150);
/** For tests. */
export const __resetCatalog = (): void => {
  cache.clear();
  pass = null;
};

/** Two people with the same question share one read; one of them stopping does not end it for the other. */
const kept = (tool: 'search_catalog' | 'lookup_catalog', catalog: Json, signal: AbortSignal | undefined, timeoutMs: number): Promise<CatalogAnswer> =>
  orStopped(cache.getOrSet(`${tool}${JSON.stringify(catalog)}`, () => ask(tool, catalog, timeoutMs)), signal);

export interface CatalogQuestion {
  query: string;
  country: string;
  /** In `currency`, whole money. */
  max?: number;
  currency: string;
  used?: boolean;
  limit?: number;
}

const toMinor = (amount: number, currency: string): number => {
  const one = fromMinor(1, currency);
  return Math.round(amount / (one ?? 0.01));
};

/** Products for some words, sold and in stock in one country. */
export const searchCatalog = (q: CatalogQuestion, signal: AbortSignal | undefined, timeoutMs: number): Promise<CatalogAnswer> => {
  const query = tidy(q.query).slice(0, 120);
  const catalog: Json = {
    query,
    context: { address_country: q.country },
    filters: {
      available: true,
      ships_to: { country: q.country },
      condition: q.used ? ['new', 'secondhand'] : ['new'],
      ...(q.max ? { price: { max: toMinor(q.max, q.currency) } } : {})
    },
    pagination: { limit: q.limit ?? 10 }
  };
  return kept('search_catalog', catalog, signal, timeoutMs);
};

/** Shaped like an id of the list ("gid://shopify/p/…"): these come back from a saved card, so from anyone. */
export const isCatalogId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9:/_.?=-]{2,159}$/.test(v);

/** The same products again, with their prices of now. */
export const lookUpCatalog = (ids: readonly string[], country: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<CatalogAnswer> => {
  const asked = [...new Set(ids.filter(isCatalogId))].sort().slice(0, MAX_IDS);
  const catalog: Json = { ids: asked, context: { address_country: country }, filters: { ships_to: { country } } };
  return kept('lookup_catalog', catalog, signal, timeoutMs);
};

// ------------------------------------------------------------------------ joining ---

export interface CatalogGroup {
  name: string;
  ids: string[];
  products: CatalogProduct[];
}

/**
 * One entry a product: listed twice under the same barcode, model number or name, it is still one, with every shop under
 * it. `kind` is the kind of thing that is wanted ("dishwasher").
 */
export const groupProducts = (products: readonly CatalogProduct[], asked = '', kind = ''): CatalogGroup[] => {
  const groups: (CatalogGroup & { codes: Set<string> })[] = [];
  for (const p of products) {
    if (isAddOn(p.title, asked, kind)) continue;
    const name = shortName(p.title);
    const same = groups.find((g) => p.codes.some((c) => g.codes.has(c)) || sameProduct(g.products[0].title, p.title) || (g.name.toLowerCase() === name.toLowerCase() && wordsOf(name).length > 1));
    if (same) {
      if (!same.ids.includes(p.id)) same.ids.push(p.id);
      same.products.push(p);
      p.codes.forEach((c) => same.codes.add(c));
    } else groups.push({ name, ids: [p.id], products: [p], codes: new Set(p.codes) });
  }
  return groups.map(({ codes: _codes, ...g }) => g);
};

/** What the card holds of a group: every shop's offer in the size asked for, and the title, photo and rating of its fullest entry. */
export const fromGroup = (g: Pick<CatalogGroup, 'products'>, sizes: readonly string[] = []): Pick<ProductItem, 'title' | 'photo' | 'rating' | 'offers'> => {
  const rated = g.products.filter((p) => p.rating).sort((a, b) => (b.rating!.count ?? 0) - (a.rating!.count ?? 0))[0];
  const pictured = g.products.find((p) => p.photo);
  return {
    title: g.products[0]?.title,
    offers: oneAShop(withoutOdd(g.products.flatMap((p) => p.offers.filter((o) => sizeFit(o, p.title, sizes) !== 'other')))).slice(0, 12),
    ...(pictured?.photo ? { photo: pictured.photo } : {}),
    ...(rated?.rating ? { rating: rated.rating } : {})
  };
};
