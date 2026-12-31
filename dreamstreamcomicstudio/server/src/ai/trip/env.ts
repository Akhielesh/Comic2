// What each specialist works with: its own source book, and one shared allowance of searches and page reads for the
// whole trip. Search quotas belong to every person who uses the app, so a trip asks a fixed number of times at most;
// two specialists with the same question share one answer.

import { createHash } from 'node:crypto';
import type { TripBrief, TripWhen } from '../../../../shared/trip/types.js';
import { TtlCache } from '../../lib/cache.js';
import { coerceJsonOrNull } from '../jsonCoerce.js';
import { fetchReadable } from '../research/readable.js';
import { webSearch } from '../tools/search.js';
import { pageKey, SourceBook } from './book.js';
import type { FoundPage, SearchAnswer, TripEnv } from './contract.js';
import { createPull, type AskModel, type PullDoc } from './pull.js';
import { isOnPage, plain, startOf } from './read.js';

/** Searches one trip may make, first come first served. */
export const MAX_SEARCHES = 14;
/** And one more for each stop past this many: eight towns are more to look up than two. */
const STOPS_INCLUDED = 4;
/** These many of each specialist go through even then: a trip of many stops must not cost anybody the whole section. */
export const FIRST_SEARCHES = 2;
const SEARCHES_AT_ONCE = 3;
const READS_AT_ONCE = 8;
const ASKS_AT_ONCE = 5;
/** Asked for every search, so a later, larger question for the same words is answered too. */
const RESULTS = 8;
/** Kept of every page; each reader takes the start it wants. */
const PAGE_CHARS = 12_000;
const READ_MS = 7_000;
/** The most pages one pull looks at (pull.ts). */
const MAX_DOCS = 6;

/** Pages and prices are read again after this. */
const REMEMBER_MS = 30 * 60_000;
/**
 * What a trip looked up, kept for the next question about it: "add two days in Porto" is mostly the same searches, the
 * same pages and the same questions to the small model. Only full answers are kept, under exactly what was asked.
 */
export interface TripMemory {
  searches: TtlCache<SearchAnswer>;
  pages: TtlCache<string>;
  replies: TtlCache<string>;
}
export const createTripMemory = (): TripMemory => ({ searches: new TtlCache(REMEMBER_MS, 300), pages: new TtlCache(REMEMBER_MS, 250), replies: new TtlCache(REMEMBER_MS, 400) });

export interface TripEnvOptions {
  brief: TripBrief;
  when: TripWhen;
  today: string;
  ask: AskModel;
  /** Stops the whole run. */
  signal: AbortSignal;
  now?: () => Date;
  /** Without it every run asks everything again. */
  memory?: TripMemory;
  /** Which kind of model answers: what a free one copied is not handed to a paid plan. */
  tier?: string;
  /** Tests pass their own. */
  search?: typeof webSearch;
  readPage?: typeof fetchReadable;
}

/** At most `max` at a time; the rest wait in order. A stopped run lets nobody else in. */
export const gate = (max: number, signal: AbortSignal) => {
  let busy = 0;
  const line: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (busy >= max) await new Promise<void>((resolve) => line.push(resolve));
    busy += 1;
    try {
      signal.throwIfAborted();
      return await run();
    } finally {
      busy -= 1;
      line.shift()?.();
    }
  };
};

/** Settles with the promise, or fails as soon as the signal stops: a slow service never holds a stopped run. */
export const orStop = <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) {
      promise.catch(() => undefined);
      return stop();
    }
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });

/** The credit a page's licence asks for, where it asks. */
const creditOf = (url: string): string | undefined => {
  const host = new URL(url).hostname;
  if (/(^|\.)wikivoyage\.org$/.test(host)) return 'Wikivoyage, CC BY-SA 4.0';
  if (/(^|\.)wikipedia\.org$/.test(host)) return 'Wikipedia, CC BY-SA 4.0';
  return undefined;
};
const isPage = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
};

/** A specialist's env, and what the engine asks of it afterwards. */
export interface TripJobEnv extends TripEnv {
  /** Did something it asked for not answer: a search, or the model that reads the pages? Then "not found" proves nothing. */
  unanswered(): { search: boolean; reading: boolean };
}

/** Makes the env of each specialist. Everything they share lives in here, for one run. */
export const createTripEnvs = (o: TripEnvOptions): { envFor(prefix: string, signal: AbortSignal): TripJobEnv; searches(): number } => {
  const search = o.search ?? webSearch;
  const readPage = o.readPage ?? fetchReadable;
  const inSearch = gate(SEARCHES_AT_ONCE, o.signal);
  const inRead = gate(READS_AT_ONCE, o.signal);
  const inAsk = gate(ASKS_AT_ONCE, o.signal);
  const asked = new Map<string, Promise<SearchAnswer>>();
  const pages = new Map<string, Promise<string | null>>();
  let used = 0;
  const most = MAX_SEARCHES + Math.max(0, o.brief.stops.length - STOPS_INCLUDED);

  const searchOnce = (query: string, first: () => boolean): Promise<SearchAnswer> => {
    const key = plain(query);
    const known = asked.get(key);
    if (known) return known;
    const before = key ? o.memory?.searches.get(key) : undefined;
    if (before) return Promise.resolve(before);
    // Past the allowance nothing was looked up, so the answer is "could not check", never "there is none".
    if (!key || !(first() || used < most)) return Promise.resolve({ results: [], status: 'error' });
    used += 1;
    const answer = inSearch(async (): Promise<SearchAnswer> => {
      const found = await search(query, o.signal, RESULTS);
      const results: FoundPage[] = found.results.filter((r) => isPage(r.url)).map((r) => ({ title: r.title, url: r.url, snippet: r.snippet ?? '' }));
      return { results, status: results.length ? 'ok' : found.status === 'ok' ? 'empty' : found.status };
    }).catch((): SearchAnswer => ({ results: [], status: 'error' }));
    asked.set(key, answer);
    void answer.then((a) => a.status === 'ok' && o.memory?.searches.set(key, a));
    return answer;
  };

  const readOnce = (url: string): Promise<string | null> => {
    const key = pageKey(url);
    const known = pages.get(key);
    if (known) return known;
    const before = o.memory?.pages.get(key);
    if (before) return Promise.resolve(before);
    const text = isPage(url) ? inRead(() => readPage(url, AbortSignal.any([o.signal, AbortSignal.timeout(READ_MS)]), PAGE_CHARS)).catch(() => null) : Promise.resolve(null);
    pages.set(key, text);
    void text.then((t) => t && o.memory?.pages.set(key, t));
    return text;
  };

  const ask: AskModel = async (system, user, maxTokens) => {
    const key = o.memory ? createHash('sha256').update(`${o.tier ?? ''}\n${system}\n\n${user}`).digest('base64') : '';
    const before = o.memory?.replies.get(key);
    if (before !== undefined) return before;
    const reply = await inAsk(() => o.ask(system, user, maxTokens)).catch(() => null);
    // A cut or broken list is asked for again.
    if (reply?.trim() && (!system.includes('JSON') || coerceJsonOrNull(reply))) o.memory?.replies.set(key, reply);
    return reply;
  };

  return {
    searches: () => used,
    envFor: (prefix, signal) => {
      const book = new SourceBook(prefix, o.now);
      let mine = 0;
      const missed = { search: false, reading: false };
      const askNow: AskModel = (...a) => orStop(ask(...a), signal);
      const pull = createPull(askNow, book, () => {
        missed.reading = true;
      });
      const env: TripJobEnv = {
        unanswered: () => ({ ...missed }),
        brief: o.brief,
        when: o.when,
        today: o.today,
        book,
        signal,
        search: async (query, limit = 6) => {
          const a = await orStop(searchOnce(query, () => (mine += 1) <= FIRST_SEARCHES), signal);
          if (a.status === 'error') missed.search = true;
          return { ...a, results: a.results.slice(0, limit) };
        },
        read: async (url, maxChars = 6_000) => {
          const text = await orStop(readOnce(url), signal);
          return text ? startOf(text, Math.min(maxChars, PAGE_CHARS)) : text;
        },
        research: async (query, opts = {}) => {
          const { results, status } = await env.search(query, RESULTS);
          const open = results.filter((r) => !opts.skip?.test(r.url));
          // The search's own order, with the preferred sites first.
          const best = opts.prefer ? [...open.filter((r) => opts.prefer!.test(r.url)), ...open.filter((r) => !opts.prefer!.test(r.url))] : open;
          const toRead = Math.min(MAX_DOCS, opts.pages ?? 3);
          const docs = await Promise.all(
            best.slice(0, MAX_DOCS).map(async (r, i): Promise<PullDoc> => {
              const page = i < toRead ? await env.read(r.url, opts.maxChars ?? 4_000) : null;
              // The words the search found stand further down a long page, or on one that refuses to be read: keep them.
              const text = !page ? r.snippet : !r.snippet || isOnPage(page, r.snippet) ? page : `${r.snippet}\n${page}`;
              const credit = creditOf(r.url);
              return { url: r.url, title: r.title, text, ...(credit ? { credit } : {}) };
            })
          );
          return { docs: docs.filter((d) => d.text.trim()), status };
        },
        pull,
        ask: askNow
      };
      return env;
    }
  };
};
