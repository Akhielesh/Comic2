// The board's sources. A source is one page AND the words a fact came from, so two facts from one page are two
// sources and each link can show its own words. The words are always copied from the page, never written.

import { TRIP_LIMITS, type TripSource } from '../../../../shared/trip/types.js';

export interface SourceInput {
  url: string;
  title?: string;
  snippet?: string;
  publishedAt?: string;
  credit?: string;
}

export const cleanSnippet = (text: string | undefined): string | undefined => {
  const s = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  if (s.length <= TRIP_LIMITS.snippet) return s;
  const cut = s.slice(0, TRIP_LIMITS.snippet - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 200 ? space : cut.length)}…`;
};

/** One address however it was written: no fragment, no tracking tags, no trailing slash. */
export const pageKey = (url: string): string => {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const name of [...u.searchParams.keys()]) if (/^(utm_|gclid|fbclid|msclkid|mc_)/i.test(name)) u.searchParams.delete(name);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return url;
  }
};

export class SourceBook {
  private readonly byKey = new Map<string, TripSource>();
  private readonly byWords = new Map<string, string>();

  /** Each specialist has its own book and its own prefix, so finished work can be kept and reused with its sources. */
  constructor(private readonly prefix = 's', private readonly now: () => Date = () => new Date()) {}

  /** The key of this page with these words, or null for an address that is not a public https page. */
  add(input: SourceInput): string | null {
    let host: string;
    try {
      const u = new URL(input.url);
      if (u.protocol !== 'https:') return null;
      host = u.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return null;
    }
    const snippet = cleanSnippet(input.snippet);
    const words = `${pageKey(input.url)}|${(snippet ?? '').toLowerCase()}`;
    const known = this.byWords.get(words);
    if (known) return known;
    const key = `${this.prefix}${this.byKey.size + 1}`;
    this.byWords.set(words, key);
    this.byKey.set(key, {
      key,
      url: input.url,
      title: (input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 160) || host,
      site: host,
      ...(snippet ? { snippet } : {}),
      readAt: this.now().toISOString(),
      ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
      ...(input.credit ? { credit: input.credit } : {})
    });
    return key;
  }

  /** `src` for a fact: the keys that exist. */
  src(...inputs: (SourceInput | string | null | undefined)[]): string[] {
    const keys = inputs.map((i) => (typeof i === 'string' ? (this.byKey.has(i) ? i : null) : i ? this.add(i) : null));
    return [...new Set(keys.filter((k): k is string => !!k))];
  }

  get(key: string): TripSource | undefined {
    return this.byKey.get(key);
  }

  /** The sources with these keys, in the order they were found. */
  only(used: ReadonlySet<string>): TripSource[] {
    return [...this.byKey.values()].filter((s) => used.has(s.key));
  }
}
