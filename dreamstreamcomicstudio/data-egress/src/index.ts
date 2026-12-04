/**
 * dreamstream-data-egress — allowlisted upstream fetch relay on Cloudflare's edge.
 *
 * Why: the backend's datacenter egress IPs are blocked by several market-data
 * upstreams (Yahoo Finance chart/quote hosts, Stooq, Treasury FiscalData
 * intermittently) — every stock/metals/ticker widget returned nothing in
 * production while working everywhere else. Cloudflare's edge fetches these
 * public endpoints fine, so the backend retries failed calls through this
 * worker (see server/src/lib/egressProxy.ts).
 *
 * Hard constraints (the rules live in ./relay.ts):
 *  - GET only, https only, hostname must be in ALLOWED_HOSTS (public market
 *    data — this can never be a general proxy). The same rule holds at every
 *    hop: redirects are followed here, at most MAX_REDIRECTS of them, and each
 *    Location is checked against the allowlist before it is fetched.
 *  - Shared key: set EGRESS_SHARED_SECRET (wrangler secret) and the same value
 *    as DATA_EGRESS_SECRET on the backend, and every call must carry it in the
 *    x-egress-key header. The key is compared by SHA-256 digest in constant
 *    time. Unset = open but still allowlisted-only.
 *  - accept / user-agent / accept-language pass through. Cookies never cross
 *    the relay as cookies: the caller's `cookie` header is not forwarded and
 *    the upstream's `set-cookie` is not returned. Yahoo's crumb flow needs a
 *    session cookie, so it travels in x-upstream-cookie instead, both ways: on
 *    a request it is sent upstream as `cookie`; on a response it holds the
 *    name=value pairs the upstream set (attributes dropped).
 */
import { COOKIE_HEADER, FORWARD_REQ_HEADERS, allowlisted, cookiePairs, fetchAllowlisted, keyMatches } from './relay';

interface Env {
  EGRESS_SHARED_SECRET?: string;
}

const UPSTREAM_TIMEOUT_MS = 12_000;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method !== 'GET' || !url.pathname.endsWith('/fetch')) {
      return json(404, 'Not found — GET <route>/fetch?url=…');
    }
    const secret = (env.EGRESS_SHARED_SECRET || '').trim();
    if (secret && !(await keyMatches(req.headers.get('x-egress-key'), secret))) {
      return json(403, 'Bad or missing x-egress-key');
    }

    let target: URL;
    try {
      target = new URL(url.searchParams.get('url') || '');
    } catch {
      return json(400, 'url parameter must be an absolute URL');
    }
    if (!allowlisted(target)) {
      return json(403, `Host not allowlisted: ${target.hostname}`);
    }

    const headers = new Headers();
    for (const h of FORWARD_REQ_HEADERS) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }

    try {
      const upstream = await fetchAllowlisted(
        target,
        headers,
        req.headers.get(COOKIE_HEADER) || '',
        AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      );
      if (upstream.ok === false) return json(upstream.status, upstream.message);
      const { res, host } = upstream;
      const out = new Headers();
      const type = res.headers.get('content-type');
      if (type) out.set('content-type', type);
      const cookies = cookiePairs(res.headers);
      if (cookies) out.set(COOKIE_HEADER, cookies);
      out.set('x-egress-host', host);
      return new Response(res.body, { status: res.status, headers: out });
    } catch (err) {
      return json(502, `Upstream fetch failed: ${(err as Error)?.message || 'unknown'}`);
    }
  }
};

const json = (status: number, message: string): Response =>
  new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'content-type': 'application/json' }
  });
