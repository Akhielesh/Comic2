// The relay's rules, kept apart from the Worker entry (index.ts exports only its handler).

/** Public market-data hosts the relay may fetch — keep in sync with server/src/lib/egressProxy.ts. */
export const ALLOWED_HOSTS = new Set([
  'query1.finance.yahoo.com',
  'query2.finance.yahoo.com',
  'fc.yahoo.com',
  'stooq.com',
  'api.fiscaldata.treasury.gov'
]);

/** Request headers passed upstream as they are. `cookie` is never among them. */
export const FORWARD_REQ_HEADERS = ['accept', 'user-agent', 'accept-language'];
/** Carries an upstream cookie across the relay, both ways (see index.ts). */
export const COOKIE_HEADER = 'x-upstream-cookie';
export const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const enc = new TextEncoder();
const sha256 = async (value: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value)));

/** workerd's constant-time compare (not in the DOM typings; absent in Node). */
type SubtleWithCompare = SubtleCrypto & { timingSafeEqual?: (a: ArrayBufferView, b: ArrayBufferView) => boolean };

/**
 * True when the presented key equals the expected one. Both sides are hashed first, so the compare
 * always runs over two 32-byte digests whatever the inputs' lengths, and no input can throw.
 */
export const keyMatches = async (presented: string | null, expected: string): Promise<boolean> => {
  const [a, b] = await Promise.all([sha256(presented ?? ''), sha256(expected)]);
  const subtle = crypto.subtle as SubtleWithCompare;
  if (typeof subtle.timingSafeEqual === 'function') return subtle.timingSafeEqual(a, b);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
};

export const allowlisted = (url: URL): boolean => url.protocol === 'https:' && ALLOWED_HOSTS.has(url.hostname);

/** The registrable part of an allowlisted host (yahoo.com, stooq.com, treasury.gov). */
const siteOf = (host: string): string => host.split('.').slice(-2).join('.');

/** name=value pairs from every Set-Cookie on a response, attributes dropped, joined for a cookie header. */
export const cookiePairs = (headers: Headers): string => {
  const all = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.();
  const one = headers.get('set-cookie');
  const list = all ?? (one ? [one] : []);
  return list
    .map((c) => c.split(';')[0].trim())
    .filter((pair) => /^[^=\s;,]+=/.test(pair))
    .join('; ');
};

export type Upstream = { ok: true; res: Response; host: string } | { ok: false; status: number; message: string };

/**
 * GET `start`, following up to MAX_REDIRECTS redirects by hand so every hop is held to the
 * allowlist. A cookie the caller handed over only goes to hops on the site it was meant for.
 */
export const fetchAllowlisted = async (
  start: URL,
  headers: Headers,
  cookie: string,
  signal: AbortSignal
): Promise<Upstream> => {
  let target = start;
  for (let hop = 0; ; hop++) {
    const hopHeaders = new Headers(headers);
    if (cookie && siteOf(target.hostname) === siteOf(start.hostname)) hopHeaders.set('cookie', cookie);
    const res = await fetch(target.toString(), { method: 'GET', headers: hopHeaders, redirect: 'manual', signal });
    const location = REDIRECT_STATUSES.has(res.status) ? res.headers.get('location') : null;
    if (!location) return { ok: true, res, host: target.hostname };
    await res.body?.cancel().catch(() => undefined);
    if (hop >= MAX_REDIRECTS) {
      return { ok: false, status: 502, message: `Upstream redirected more than ${MAX_REDIRECTS} times` };
    }
    let next: URL;
    try {
      next = new URL(location, target);
    } catch {
      return { ok: false, status: 502, message: 'Upstream redirect is not a valid URL' };
    }
    if (!allowlisted(next)) {
      return { ok: false, status: 502, message: `Upstream redirected to a host that is not allowlisted: ${next.hostname}` };
    }
    target = next;
  }
};
