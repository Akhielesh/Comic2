// A short memory of sources that keep failing, so the next question does not wait for them again.
//
// Kept per ENDPOINT, not per host or provider: one address of a service can refuse while its others answer (a calendar
// a plan does not cover, next to one it does), and resting the whole service would lose the part that works.
//
// Only a failure of the service counts: no answer in time, no connection, an error on its side, "too busy", or a
// refused key. A page that does not exist, a request we got wrong, a person's own cancel and our own daily limit do
// not. Failures seconds apart are one round (a page of cards asks for the same thing several times at once), and any
// answer wipes the count.
//
// Somebody who presses "Try again" gets a real try all the same: one request may go to a resting endpoint for them, once
// in a while for everybody together, and an answer to it ends the rest.
//
// In memory only: nothing is called and no timer runs, so the server can still sleep.

import { AsyncLocalStorage } from 'node:async_hooks';

/** Why a request did not give an answer. */
export type FetchFailure =
  | 'cancelled' // the person stopped it
  | 'budget' // our own limit for this source
  | 'resting' // it kept failing, so it was not asked
  | 'timeout'
  | 'network' // no connection, or the name does not exist
  | 'sign_in' // 401, 407: a key or an account is needed
  | 'payment' // 402
  | 'refused' // 403 and the like
  | 'missing' // 404, 410
  | 'legal' // 451
  | 'busy' // 429
  | 'down' // 5xx
  | 'unreadable' // it answered with something else than was asked for
  | 'unsafe' // an address we never call
  | 'request' // another 4xx: the question was wrong
  | 'unknown';

const MIN = 60_000;
/** The first rest, then longer each time the trial after it fails too. */
const REST_MS = [2 * MIN, 5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN];
/** A refused key or an unpaid plan does not mend itself in minutes. */
const KEY_REST_MS = 60 * MIN;
const ROUNDS_BEFORE_REST = 3;
/** Failures closer together than this are one round. */
const ROUND_MS = 2_000;
/** A shorter wait than this is not worth remembering. */
const MIN_ASKED_WAIT_MS = 5_000;
/** An old failure says nothing about now. */
const FORGET_MS = 30 * MIN;
const MAX_ENDPOINTS = 500;
/** Presses closer together than this share one try. */
const TRIAL_GAP_MS = 10_000;

interface Failing {
  rounds: number;
  lastAt: number;
  until: number;
  /** How many rests in a row it has had. */
  rests: number;
  reason: string;
  /** When a person's press last got a try during a rest. */
  triedAt?: number;
}

const failing = new Map<string, Failing>();

const VERSION = /^v\d+(?:\.\d+)*$/i;
/** A path part that names a thing asked for (a ticker, a date, an id, a city), not the endpoint. */
const isValue = (part: string): boolean =>
  !VERSION.test(part) && (/^\d/.test(part) || /[%,:=^+@]/.test(part) || part.length > 24 || (part.length > 1 && part === part.toUpperCase()));

/** The endpoint an address belongs to: its host and the fixed start of its path ("query1.example.com/v8/finance/chart"). */
export const endpointOf = (url: string): string => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'unknown';
  }
  const parts: string[] = [];
  for (const part of u.pathname.split('/')) {
    if (!part) continue;
    if (parts.length === 4 || isValue(part)) break;
    parts.push(part);
  }
  return [u.hostname.toLowerCase(), ...parts].join('/');
};

/** How long an endpoint is still left alone, in ms (0: ask it). */
export const restLeft = (endpoint: string, now = Date.now()): number => {
  const f = failing.get(endpoint);
  return f && f.until > now ? f.until - now : 0;
};

export class ProviderRestingError extends Error {
  constructor(
    public endpoint: string,
    public waitMs: number,
    /** What it last answered, in a few words. */
    public last: string
  ) {
    super(`${endpoint.split('/')[0]} is resting after repeated failures (last: ${last || 'no answer'})`);
    this.name = 'ProviderRestingError';
  }
}

const pressed = new AsyncLocalStorage<true>();
/** Runs a read a person pressed for: it may try an endpoint that rests. */
export const askedByPerson = <T>(read: () => Promise<T>): Promise<T> => pressed.run(true, read);

/** Throws ProviderRestingError while an endpoint rests. */
export const assertAwake = (url: string, now = Date.now()): void => {
  const endpoint = endpointOf(url);
  const wait = restLeft(endpoint, now);
  if (wait <= 0) return;
  const f = failing.get(endpoint);
  if (f && pressed.getStore() && now - (f.triedAt ?? Number.NEGATIVE_INFINITY) >= TRIAL_GAP_MS) {
    f.triedAt = now;
    return;
  }
  throw new ProviderRestingError(endpoint, wait, f?.reason || '');
};

/** It answered. */
export const noteAwake = (endpoint: string): void => {
  failing.delete(endpoint);
};

const COUNTS: ReadonlySet<FetchFailure> = new Set<FetchFailure>(['timeout', 'network', 'sign_in', 'payment', 'refused', 'busy', 'down', 'unreadable']);

/** It did not. `askedWaitMs`: the wait the service itself asked for (Retry-After). */
export const noteEndpointFailure = (
  endpoint: string,
  why: FetchFailure,
  opts: { reason?: string; askedWaitMs?: number; now?: number } = {}
): void => {
  if (!COUNTS.has(why)) return;
  const now = opts.now ?? Date.now();
  let f = failing.get(endpoint);
  if (f && now - Math.max(f.lastAt, f.until) > FORGET_MS) f = undefined;
  if (!f) {
    f = { rounds: 0, lastAt: Number.NEGATIVE_INFINITY, until: 0, rests: 0, reason: '' };
    failing.delete(endpoint);
    if (failing.size >= MAX_ENDPOINTS) failing.delete(failing.keys().next().value as string);
    failing.set(endpoint, f);
  }
  f.reason = opts.reason ?? why;
  if (f.until > now) return; // sent before the rest began
  if (now - f.lastAt >= ROUND_MS) f.rounds += 1;
  f.lastAt = now;
  let rest = 0;
  if (why === 'busy' && (opts.askedWaitMs ?? 0) >= MIN_ASKED_WAIT_MS) rest = Math.min(opts.askedWaitMs as number, KEY_REST_MS);
  // After a rest one failed try is enough: the count starts at the edge.
  else if (f.rounds >= (f.rests ? 1 : ROUNDS_BEFORE_REST)) {
    rest = why === 'sign_in' || why === 'payment' ? KEY_REST_MS : REST_MS[Math.min(f.rests, REST_MS.length - 1)];
    f.rests += 1;
  }
  if (!rest) return;
  f.until = now + rest;
  f.rounds = 0;
  console.warn(`[provider-rest] ${endpoint}: ${f.reason}; not asked for ${Math.round(rest / 1000)}s`);
};

export interface RestingEndpoint {
  endpoint: string;
  until: number;
  reason: string;
}

/** Endpoints resting now, for the admin pages. */
export const restingEndpoints = (now = Date.now()): RestingEndpoint[] =>
  [...failing].filter(([, f]) => f.until > now).map(([endpoint, f]) => ({ endpoint, until: f.until, reason: f.reason }));

/** Test hook. */
export const __resetProviderRest = (): void => failing.clear();
