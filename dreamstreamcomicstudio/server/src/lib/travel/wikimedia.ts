// One door to the MediaWiki APIs that trips use (Wikivoyage, Wikipedia, Wikidata, Commons). They share one limit per
// client and ask for one call at a time, so every call of a trip goes through one line, whichever specialist asks.
// Keyless; http.ts sends the User-Agent with a contact address that Wikimedia asks for, and meters every host.

import { fetchTextCapped, HttpTimeoutError } from '../../ai/tools/http.js';

export type WikiHost = 'en.wikivoyage.org' | 'en.wikipedia.org' | 'www.wikidata.org' | 'commons.wikimedia.org';

const TIMEOUT_MS = 6_000;
const MAX_BYTES = 5_000_000;
/** After "too many requests" nobody asks again for this long. */
const REST_MS = 30_000;
/** After a call that got no answer in time, that one host is left alone for this long: the line is shared, and everybody behind would wait as long again. */
const QUIET_MS = 5_000;

let line: Promise<unknown> = Promise.resolve();
let restUntil = 0;
const quietUntil = new Map<WikiHost, number>();

/** Test hook: forget the pauses and whoever still waits in the line. */
export const __resetWikimedia = (): void => {
  restUntil = 0;
  quietUntil.clear();
  line = Promise.resolve();
};

/** One Action API call (GET, formatversion 2). Throws when there is no usable answer. */
export const wikiApi = <T>(host: WikiHost, params: Record<string, string>, maxBytes = MAX_BYTES): Promise<T> => {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
  const run = async (): Promise<T> => {
    if (Date.now() < restUntil) throw new Error(`${host} asked for a pause`);
    if (Date.now() < (quietUntil.get(host) ?? 0)) throw new Error(`${host} did not answer a moment ago`);
    try {
      const { text, truncated } = await fetchTextCapped(url, { maxBytes, timeoutMs: TIMEOUT_MS, accept: 'application/json', contentTypes: /json/i });
      if (truncated) throw new Error(`${host} sent more than expected`);
      const data = JSON.parse(text) as T & { error?: unknown };
      if (!data || typeof data !== 'object' || data.error) throw new Error(`${host} did not answer the question`);
      return data;
    } catch (err) {
      if (/returned 429/.test(String((err as Error)?.message))) restUntil = Date.now() + REST_MS;
      if (err instanceof HttpTimeoutError) quietUntil.set(host, Date.now() + QUIET_MS);
      throw err;
    }
  };
  const mine = line.then(run, run);
  line = mine.catch(() => undefined);
  return mine;
};

/** What `promise` gives, or `otherwise` when the caller stops waiting or it fails. The shared work itself goes on. */
export const orStop = <T, U>(promise: Promise<T>, signal: AbortSignal | undefined, otherwise: U): Promise<T | U> =>
  new Promise((resolve) => {
    const stop = () => resolve(otherwise);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    promise.then(resolve, stop).finally(() => signal?.removeEventListener('abort', stop));
  });

/** The address of a page by its title, with the slash of a subpage kept. */
export const wikiPageUrl = (host: WikiHost, title: string): string =>
  `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',')}`;

/** Kilometres between two points. */
export const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
};
