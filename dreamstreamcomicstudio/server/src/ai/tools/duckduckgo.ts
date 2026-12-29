// DuckDuckGo search — free, keyless, open. DuckDuckGo aggregates results from many
// upstream sources, so this is a single dependency-free web/image tool the agent can call.
//
// NOTE: like the OpenRouter provider, this targets DuckDuckGo's public HTML/JSON
// endpoints and cannot be runtime-verified inside the build sandbox (no outbound
// network). Validate end-to-end in a networked environment. All failures degrade to a
// clear message rather than throwing, so a flaky search never breaks the chat.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const DEFAULT_TIMEOUT_MS = 12_000;

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

export interface ImageResult {
  url: string;
  thumbnail?: string;
  title?: string;
  /** The page the picture is on (the Library and older apps read it from here). */
  source?: string;
  /** The same page, under the name the image results card uses. */
  pageUrl?: string;
  /** The full picture's size in px, when the search says. */
  width?: number;
  height?: number;
}

const withTimeout = (signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; done: () => void } => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
};

const decodeEntities = (text: string): string =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&#x2F;|&#47;/g, '/');

const stripTags = (html: string): string => decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// DDG HTML result links are redirects: //duckduckgo.com/l/?uddg=<encoded real url>&...
const resolveDdgUrl = (href: string): string => {
  try {
    const normalized = href.startsWith('//') ? `https:${href}` : href;
    const u = new URL(normalized, 'https://duckduckgo.com');
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    return normalized;
  } catch {
    return href;
  }
};

/** Parse DuckDuckGo's HTML results page into structured results. Pure + testable. */
export const parseDdgHtml = (html: string, limit = 6): WebResult[] => {
  const results: WebResult[] = [];
  const anchorRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g;

  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html)) !== null) snippets.push(stripTags(sm[1]));

  let am: RegExpExecArray | null;
  let idx = 0;
  while ((am = anchorRe.exec(html)) !== null && results.length < limit) {
    const url = resolveDdgUrl(am[1]);
    const title = stripTags(am[2]);
    if (!title || !url) {
      idx += 1;
      continue;
    }
    results.push({ title, url, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return results;
};

/** Parse DuckDuckGo's Lite results page (simpler, more block-tolerant markup). */
export const parseDdgLite = (html: string, limit = 6): WebResult[] => {
  const results: WebResult[] = [];
  const linkRe = /<a[^>]+class="[^"]*result-link[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<td[^>]*class="[^"]*result-snippet[^"]*"[^>]*>([\s\S]*?)<\/td>/g;
  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html)) !== null) snippets.push(stripTags(sm[1]));
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = linkRe.exec(html)) !== null && results.length < limit) {
    const url = resolveDdgUrl(m[1]);
    const title = stripTags(m[2]);
    if (title && url) results.push({ title, url, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return results;
};

const ddgHtmlSearch = async (query: string, signal: AbortSignal, limit: number): Promise<WebResult[]> => {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' },
    body: `q=${encodeURIComponent(query)}`,
    signal
  });
  if (!res.ok) throw new Error(`DuckDuckGo returned ${res.status}`);
  return parseDdgHtml(await res.text(), limit);
};

const ddgLiteSearch = async (query: string, signal: AbortSignal, limit: number): Promise<WebResult[]> => {
  const res = await fetch('https://lite.duckduckgo.com/lite/', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' },
    body: `q=${encodeURIComponent(query)}`,
    signal
  });
  if (!res.ok) throw new Error(`DuckDuckGo Lite returned ${res.status}`);
  return parseDdgLite(await res.text(), limit);
};

// DuckDuckGo's Instant Answer JSON API — a different host that returns structured
// data (abstract + related topics) even when the scraping endpoints are soft-blocked
// from datacenter IPs. Not full web results, but reliable grounding when the HTML
// endpoints yield nothing.
interface DdgIaTopic { Text?: string; FirstURL?: string; Topics?: DdgIaTopic[] }
const flattenIaTopics = (topics: DdgIaTopic[]): { Text?: string; FirstURL?: string }[] => {
  const out: { Text?: string; FirstURL?: string }[] = [];
  for (const t of topics) {
    if (t.Topics) out.push(...flattenIaTopics(t.Topics));
    else if (t.FirstURL && t.Text) out.push({ Text: t.Text, FirstURL: t.FirstURL });
  }
  return out;
};
const ddgInstantAnswer = async (query: string, signal: AbortSignal, limit: number): Promise<WebResult[]> => {
  const res = await fetch(
    `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&t=dreamstream`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal }
  );
  // The IA API can answer with a 202 yet still return a valid JSON body.
  const data = (await res.json().catch(() => ({}))) as {
    Heading?: string; AbstractText?: string; AbstractURL?: string;
    RelatedTopics?: DdgIaTopic[]; Results?: DdgIaTopic[];
  };
  const results: WebResult[] = [];
  if (data.AbstractText && data.AbstractURL) {
    results.push({ title: data.Heading || query, url: data.AbstractURL, snippet: data.AbstractText });
  }
  for (const r of [...(data.Results || []), ...flattenIaTopics(data.RelatedTopics || [])]) {
    if (results.length >= limit) break;
    if (r.FirstURL && r.Text) results.push({ title: r.Text.split(' - ')[0], url: r.FirstURL, snippet: r.Text });
  }
  return results.slice(0, limit);
};

// DuckDuckGo HTML scraping is flaky (frequent empty/blocked responses), so we try
// the main HTML endpoint first and fall back to the Lite endpoint — and surface the
// failure to the caller (which converts an empty result into a clear notice) rather
// than silently returning nothing.
export const ddgWebSearch = async (
  query: string,
  signal?: AbortSignal,
  limit = 6
): Promise<WebResult[]> => {
  const t = withTimeout(signal, DEFAULT_TIMEOUT_MS);
  let answered = false;
  try {
    // HTML scraper → Lite scraper → Instant Answer API. The scrapers give the richest
    // results but are often soft-blocked from datacenter IPs; the IA API is the
    // reliable backstop. First non-empty wins.
    for (const attempt of [ddgHtmlSearch, ddgLiteSearch, ddgInstantAnswer]) {
      try {
        const results = await attempt(query, t.signal, limit);
        if (results.length) return results;
        // The Instant Answer API only knows a few subjects, so its silence says nothing about the web.
        if (attempt !== ddgInstantAnswer) answered = true;
      } catch {
        /* try the next source */
      }
    }
    // Nothing answered: a failed search, never "nothing found".
    if (!answered) throw new Error('DuckDuckGo did not answer');
    return [];
  } finally {
    t.done();
  }
};

const getVqd = async (query: string, signal: AbortSignal): Promise<string | null> => {
  const res = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
    headers: { 'User-Agent': UA },
    signal
  });
  const html = await res.text();
  const match =
    html.match(/vqd=["']([\d-]+)["']/) ||
    html.match(/vqd=([\d-]+)&/) ||
    html.match(/"vqd":"([\d-]+)"/);
  return match ? match[1] : null;
};

const pixels = (v: unknown): number | undefined => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? n : undefined;
};

/** One row of the search answer; null without a picture that can be shown. Exported for its test. */
export const toImageResult = (r: any): ImageResult | null => {
  const url = typeof r?.image === 'string' ? r.image.trim() : '';
  if (!/^https?:\/\//i.test(url)) return null;
  const page = typeof r?.url === 'string' && /^https?:\/\//i.test(r.url) ? r.url : undefined;
  const width = pixels(r?.width);
  const height = pixels(r?.height);
  return {
    url,
    thumbnail: typeof r?.thumbnail === 'string' && r.thumbnail ? r.thumbnail : undefined,
    title: typeof r?.title === 'string' ? stripTags(r.title) || undefined : undefined,
    source: page,
    pageUrl: page,
    // One side alone says nothing about the shape.
    ...(width && height ? { width, height } : {})
  };
};

export const ddgImageSearch = async (
  query: string,
  signal?: AbortSignal,
  limit = 12
): Promise<ImageResult[]> => {
  const t = withTimeout(signal, DEFAULT_TIMEOUT_MS);
  try {
    const vqd = await getVqd(query, t.signal);
    if (!vqd) throw new Error('Could not initialize DuckDuckGo image search (no token).');

    const res = await fetch(
      `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=,,,&p=1`,
      {
        headers: {
          'User-Agent': UA,
          Accept: 'application/json',
          Referer: 'https://duckduckgo.com/'
        },
        signal: t.signal
      }
    );
    if (!res.ok) throw new Error(`DuckDuckGo images returned ${res.status}`);
    const json = (await res.json()) as { results?: any[] };
    const rows = Array.isArray(json.results) ? json.results : [];
    const seen = new Set<string>();
    const out: ImageResult[] = [];
    for (const row of rows) {
      const image = toImageResult(row);
      if (!image || seen.has(image.url)) continue;
      seen.add(image.url);
      out.push(image);
      if (out.length >= limit) break;
    }
    return out;
  } finally {
    t.done();
  }
};

export interface VideoSearchResult {
  title: string;
  url: string;
  thumbnail?: string;
  duration?: string;
  publisher?: string;
  views?: string;
}

const formatViews = (n: unknown): string | undefined => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return undefined;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M views`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K views`;
  return `${v} views`;
};

export const ddgVideoSearch = async (
  query: string,
  signal?: AbortSignal,
  limit = 6
): Promise<VideoSearchResult[]> => {
  const t = withTimeout(signal, DEFAULT_TIMEOUT_MS);
  try {
    const vqd = await getVqd(query, t.signal);
    if (!vqd) throw new Error('Could not initialize DuckDuckGo video search (no token).');

    const res = await fetch(
      `https://duckduckgo.com/v.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=,,,,,&p=1`,
      {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://duckduckgo.com/' },
        signal: t.signal
      }
    );
    if (!res.ok) throw new Error(`DuckDuckGo videos returned ${res.status}`);
    const json = (await res.json()) as { results?: any[] };
    const rows = Array.isArray(json.results) ? json.results : [];
    return rows
      .slice(0, limit)
      .map((r) => ({
        title: String(r?.title || ''),
        url: String(r?.content || ''),
        thumbnail:
          (r?.images && (r.images.medium || r.images.large || r.images.small)) || undefined,
        duration: typeof r?.duration === 'string' ? r.duration : undefined,
        publisher: typeof r?.uploader === 'string' ? r.uploader : (typeof r?.publisher === 'string' ? r.publisher : undefined),
        views: formatViews(r?.statistics?.viewCount)
      }))
      .filter((r) => r.url && r.title);
  } finally {
    t.done();
  }
};
