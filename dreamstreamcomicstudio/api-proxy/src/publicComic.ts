/**
 * Edge read path for shared comics (sharing.md §5.4, contract §14.1). Runs INSIDE the
 * dreamstream-api Worker, before the container proxy and after the agent gate, so reading a
 * shared comic never wakes (or even reaches) the backend container.
 *
 *   GET|HEAD /api/comic/public/s/:slug          → { publication, doc, urls } (frozen snapshot)
 *   POST     /api/comic/public/s/:slug/event    → 204 always (view / complete / share analytics)
 *   GET      /api/comic/oembed?url=…            → oEmbed JSON for our own /c/<slug> links only
 *   POST     /api/comic/public/s/:slug/report   → NOT handled here (proxied: Turnstile + safety store)
 *
 * READ-ONLY by construction: these handlers only call the anon read RPCs (and the HMAC-proofed
 * tracking RPC); no route here can change a comic. The `publication` object is rebuilt from an
 * allow-list (never forwarded as the RPC returned it: no assetKey, no row internals); it carries
 * the frozen content rating (G / PG / PG-13) only when the RPC sends a known one, and older
 * publications without a rating still load. The snapshot `doc` is the server-built allow-list.
 * Every miss — unknown, revoked, unpublished, suspended, malformed — returns ONE canonical 404 body. Payloads are re-verified: every image
 * path must sit under this publication's opaque pub/<assetKey>/ prefix, or nothing is served.
 * Rate limits use Workers Rate Limiting bindings (no secrets in wrangler.jsonc).
 */
import { comicShareUrl, COMICS_ORIGIN } from '../../services/productHost';
import { isOriginalSlug } from '../../shared/comic/originals';
import { SLUG_RE } from '../../shared/comic/publication';
import { clampText, escAttr, isTeaserAt, shareReleaseAt, validateShareCardRpc, type ShareCardRpc } from '../../functions/_shared/shareHead';
import { publicPayloadRpcFor, rpc, shareCardRpcFor, supabaseOrigin, type SupabaseEnv } from '../../functions/_shared/supabaseRpc';
import { readCappedText } from './readCapped';

export interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export interface PublicComicEnv extends SupabaseEnv {
  STORAGE_BUCKET?: string;
  /** Comma-separated site origins allowed to read cross-origin (same var the backend uses). */
  CORS_ORIGIN?: string;
  /** Worker secret: salt for the daily viewer hash + the tracking HMAC (= comic_publication_config.view_salt). */
  SHARE_VIEW_SALT?: string;
  PUBLIC_COMIC_RL?: RateLimiter;
  PUBLIC_EVENT_RL?: RateLimiter;
}

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const PAYLOAD_RE = /^\/api\/comic\/public\/s\/([^/]+)\/?$/;
const EVENT_RE = /^\/api\/comic\/public\/s\/([^/]+)\/event\/?$/;
const OEMBED_PATH = '/api/comic/oembed';
const NOT_FOUND_BODY = '{"error":{"message":"This comic isn\'t available.","code":"NOT_FOUND"}}';
const SITE_HOSTS = new Set(['comics.dreamstreamstudio.ai', 'comic.dreamstreamstudio.ai', 'dreamstreamstudio.ai', 'www.dreamstreamstudio.ai']);
const EVENT_TYPES = new Set(['view', 'complete', 'share']);
const CHANNELS = new Set(['copy', 'native', 'qr', 'whatsapp', 'x', 'facebook', 'telegram', 'email', 'linkedin', 'embed', 'direct']);
const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
/**
 * The content ratings a publication can carry (= shared/comic/safety.ts CONTENT_RATINGS; kept local
 * so the Worker bundle doesn't pull the i18n module in — a test pins the two together).
 */
export const PUBLIC_RATINGS: ReadonlySet<string> = new Set(['G', 'PG', 'PG-13']);
export type PublicRating = 'G' | 'PG' | 'PG-13';
/** A known rating from an RPC answer, else undefined (unknown is never shown, never kids-friendly). */
export const publicRatingOf = (v: unknown): PublicRating | undefined => (typeof v === 'string' && PUBLIC_RATINGS.has(v) ? (v as PublicRating) : undefined);

// ── Responses ────────────────────────────────────────────────────────────────

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex'
};

/** The request's origin when it is on the public CORS allow-list (the comics host, the app, CORS_ORIGIN), else null. Shared with publicDiscover.ts. */
export function allowedOrigin(req: Request, env: PublicComicEnv): string | null {
  const origin = req.headers.get('origin');
  if (!origin) return null;
  const allowed = new Set([COMICS_ORIGIN, 'https://dreamstreamstudio.ai', ...(env.CORS_ORIGIN || '').split(',').map((o) => o.trim()).filter(Boolean)]);
  return allowed.has(origin) ? origin : null;
}

function json(req: Request, env: PublicComicEnv, body: string, status = 200, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extra });
  const origin = allowedOrigin(req, env);
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
  }
  return new Response(req.method === 'HEAD' ? null : body, { status, headers });
}

/** The ONE not-found answer (identical bytes and headers for every miss). */
export const notFound = (req: Request, env: PublicComicEnv): Response => json(req, env, NOT_FOUND_BODY, 404);
const tooMany = (req: Request, env: PublicComicEnv): Response =>
  json(req, env, '{"error":{"message":"Too many requests. Try again in a minute.","code":"RATE_LIMIT"}}', 429, { 'retry-after': '60' });

/** The caller's address as Cloudflare saw it (rate-limit keys only; never stored). Shared with publicDiscover.ts. */
export const clientIp = (req: Request) => (req.headers.get('cf-connecting-ip') || '0.0.0.0').slice(0, 64);

/** One rate-limit check; fails open. Shared with publicDiscover.ts. */
export async function allow(limiter: RateLimiter | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch {
    return true; // a limiter outage never takes reading (or Discover) down
  }
}

// ── Payload ──────────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Every storage path in a snapshot (cover, pages, their variants) — the only images a reader needs. */
export function snapshotImagePaths(doc: Record<string, unknown>): string[] | null {
  const out: string[] = [];
  const add = (render: unknown): boolean => {
    if (!isRecord(render) || !isRecord(render.asset)) return true;
    const asset = render.asset;
    if (typeof asset.path !== 'string') return false;
    out.push(asset.path);
    if (asset.variants !== undefined) {
      if (!Array.isArray(asset.variants)) return false;
      for (const v of asset.variants) {
        if (!isRecord(v) || typeof v.path !== 'string') return false;
        out.push(v.path);
      }
    }
    return true;
  };
  if (isRecord(doc.cover) && !add(doc.cover.render)) return null;
  if (!Array.isArray(doc.pages)) return null;
  for (const page of doc.pages) if (!isRecord(page) || !add(page.render)) return null;
  // PUB-4: the Extras' pictures and Meet the cast's crops (pub/<key>/ copies; the prefix check below covers them too).
  if (isRecord(doc.extras)) {
    for (const key of ['covers', 'sketches'] as const) {
      const list = doc.extras[key];
      if (list === undefined) continue;
      if (!Array.isArray(list)) return null;
      for (const item of list) if (!add({ asset: key === 'sketches' && isRecord(item) ? item.asset : item })) return null;
    }
  }
  if (Array.isArray(doc.cast)) for (const c of doc.cast) if (isRecord(c) && isRecord(c.sheet) && c.sheet.status === 'ready' && !add(c.sheet)) return null;
  // PUB-2: a series page's issue covers (its own pub/<key>/m/ copies; the prefix check below covers them too).
  if (isRecord(doc.series) && Array.isArray(doc.series.members)) {
    for (const m of doc.series.members) {
      if (!isRecord(m) || m.cover === undefined) continue;
      if (!isRecord(m.cover) || typeof m.cover.path !== 'string') return null;
      out.push(m.cover.path);
    }
  }
  return out;
}

/**
 * "Readers hear the cast": the published recordings a snapshot carries (doc.castAudio.editions[lang][key].path), only
 * when the author turned it on and the publish copied them. Like the images, each is a pub/<key>/ copy (checked below).
 */
export function snapshotAudioPaths(doc: Record<string, unknown>): string[] {
  const out: string[] = [];
  const audio = doc.castAudio;
  if (!isRecord(audio) || !isRecord(audio.editions)) return out;
  for (const clips of Object.values(audio.editions)) {
    if (!isRecord(clips)) continue;
    for (const c of Object.values(clips)) if (isRecord(c) && typeof c.path === 'string' && /\.wav$/.test(c.path)) out.push(c.path);
  }
  return out;
}

/** Every "path" string anywhere in the snapshot (defense in depth: nothing outside pub/<key>/). */
function allPathStrings(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => allPathStrings(v, out));
  else if (isRecord(value)) for (const [k, v] of Object.entries(value)) k === 'path' && typeof v === 'string' ? out.push(v) : allPathStrings(v, out);
  return out;
}

export const publicObjectUrl = (env: PublicComicEnv, path: string): string => {
  const bucket = env.STORAGE_BUCKET && /^[a-z0-9-]{3,63}$/.test(env.STORAGE_BUCKET) ? env.STORAGE_BUCKET : 'comic-assets';
  return `${supabaseOrigin(env)}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
};

/** PUB-5: an issue's series pointer in a teaser, shape-checked (the series page's own slug, number and title). */
const teaserPointer = (raw: unknown): { slug: string; title: string; n: number; count: number } | undefined => {
  if (!isRecord(raw) || typeof raw.slug !== 'string' || !SLUG_RE.test(raw.slug)) return undefined;
  const n = typeof raw.n === 'number' && Number.isInteger(raw.n) && raw.n >= 1 && raw.n <= 100 ? raw.n : undefined;
  if (!n) return undefined;
  const count = typeof raw.count === 'number' && Number.isInteger(raw.count) && raw.count >= n && raw.count <= 100 ? raw.count : n;
  return { slug: raw.slug, title: clampText(raw.title, 120) || 'Series', n, count };
};

/**
 * PUB-5: the card a teaser carries, from an allow-list: the words, the cover and the "Out Fri" teaser image. Never `og`:
 * the designed link card can show crops of inside pages ("Peek inside", a page as the card), and nothing from inside the
 * comic goes out before its time.
 */
export const teaserCardOf = (card: ShareCardRpc['card']): ShareCardRpc['card'] => ({
  v: 1,
  title: card.title,
  description: card.description,
  kindLabel: card.kindLabel,
  pageCount: card.pageCount,
  aspect: card.aspect,
  ...(card.coverUrl ? { coverUrl: card.coverUrl } : {}),
  ...(card.creator ? { creator: card.creator } : {}),
  ...(card.themeColor ? { themeColor: card.themeColor } : {}),
  og: {},
  i18n: Object.fromEntries(Object.entries(card.i18n || {}).map(([lang, t]) => [lang, { title: t.title, description: t.description }])),
  ...(card.releaseAt !== undefined ? { releaseAt: card.releaseAt } : {}),
  ...(card.ogTeaser ? { ogTeaser: card.ogTeaser } : {})
});

async function handlePayload(req: Request, env: PublicComicEnv, slug: string, now: number = Date.now()): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, env, '{"error":{"message":"Method not allowed.","code":"METHOD"}}', 405, { allow: 'GET, HEAD' });
  if (!(await allow(env.PUBLIC_COMIC_RL, `payload:${clientIp(req)}`))) return tooMany(req, env);
  if (!SLUG_RE.test(slug)) return notFound(req, env);
  const result = await rpc<unknown>(env, publicPayloadRpcFor(slug), { p_slug: slug }, { timeoutMs: 4000 });
  if (!result.ok) return json(req, env, '{"error":{"message":"Comics are taking a moment to load. Try again shortly.","code":"UNAVAILABLE"}}', 503, { 'retry-after': '5' });
  const raw = result.data;
  if (!isRecord(raw) || !isRecord(raw.publication)) return notFound(req, env);
  const pub = raw.publication;
  const card = validateShareCardRpc(pub);
  if (!card || card.slug !== slug) return notFound(req, env);
  // PUB-5: before a scheduled release the link is a teaser: the card (cover, title, logline), the rating and the time,
  // never the pages. The RPC says so (`teaser: true`, release_at against the database clock); the card's own time is
  // checked here too, so an RPC from before comic_release_schedule.sql never hands the pages out early.
  const releaseAt = shareReleaseAt(pub.releaseAt) ?? card.card.releaseAt;
  if (raw.teaser === true || isTeaserAt(card, now)) {
    if (releaseAt === undefined) return notFound(req, env);
    const rating = publicRatingOf(pub.rating);
    const issueOf = teaserPointer(raw.issueOf);
    const teaser = {
      publication: {
        slug: card.slug,
        visibility: card.visibility,
        languages: card.languages,
        ...(card.defaultLang ? { defaultLang: card.defaultLang } : {}),
        startPage: null,
        allowDownload: false,
        allowEmbed: card.allowEmbed,
        publishedAt: typeof pub.publishedAt === 'number' ? pub.publishedAt : 0,
        updatedAt: typeof pub.updatedAt === 'number' ? pub.updatedAt : 0,
        card: teaserCardOf(card.card),
        releaseAt,
        ...(rating ? { rating } : {})
      },
      teaser: true,
      ...(issueOf ? { issueOf } : {})
    };
    return json(req, env, JSON.stringify(teaser), 200);
  }
  if (!isRecord(raw.doc)) return notFound(req, env);
  const prefix = `pub/${card.assetKey}/`;
  const images = snapshotImagePaths(raw.doc);
  const every = allPathStrings(raw.doc);
  if (!images || every.some((p) => !p.startsWith(prefix) || p.includes('..'))) {
    console.error('public_comic_payload_rejected', { reason: 'path outside the publication prefix' });
    return notFound(req, env);
  }
  const urls: Record<string, string> = {};
  for (const p of [...images, ...snapshotAudioPaths(raw.doc)]) urls[p] = publicObjectUrl(env, p);
  const rating = publicRatingOf(pub.rating);
  const publication = {
    slug: card.slug,
    visibility: card.visibility,
    languages: card.languages,
    ...(card.defaultLang ? { defaultLang: card.defaultLang } : {}),
    startPage: card.startPage ?? null,
    allowDownload: card.allowDownload,
    allowEmbed: card.allowEmbed,
    publishedAt: typeof pub.publishedAt === 'number' ? pub.publishedAt : 0,
    updatedAt: typeof pub.updatedAt === 'number' ? pub.updatedAt : 0,
    card: card.card,
    ...(rating ? { rating } : {})
  };
  return json(req, env, JSON.stringify({ publication, doc: raw.doc, urls }), 200);
}

// ── Events ───────────────────────────────────────────────────────────────────

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function viewerHash(salt: string, day: string, ip: string, ua: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${day}|${ip}|${ua}`))).slice(0, 32);
}

export async function trackProof(salt: string, slug: string, viewer: string, day: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${slug}:${viewer}:${day}`)));
}

async function handleEvent(req: Request, env: PublicComicEnv, ctx: Ctx, slug: string, now: number): Promise<Response> {
  const accepted = new Response(null, { status: 204, headers: { ...SECURITY_HEADERS } });
  if (req.method !== 'POST') return json(req, env, '{"error":{"message":"Method not allowed.","code":"METHOD"}}', 405, { allow: 'POST' });
  // Analytics never hold readers up and never answer differently for live vs dead links.
  if (!SLUG_RE.test(slug) || isOriginalSlug(slug) || !env.SHARE_VIEW_SALT || env.SHARE_VIEW_SALT.length < 32) return accepted;
  if (!(await allow(env.PUBLIC_EVENT_RL, `event:${clientIp(req)}`))) return accepted;
  // Capped read: an unsized (chunked / HTTP-2) body is cancelled past 1 KB, never buffered whole.
  const text = await readCappedText(req, 1024);
  if (!text) return accepted;
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed)) return accepted;
    body = parsed;
  } catch {
    return accepted;
  }
  if (typeof body.type !== 'string' || !EVENT_TYPES.has(body.type)) return accepted;
  const channel = typeof body.channel === 'string' && CHANNELS.has(body.channel) ? body.channel : 'direct';
  const lang = typeof body.lang === 'string' && LANG_RE.test(body.lang) ? body.lang : '';
  const day = new Date(now).toISOString().slice(0, 10);
  const viewer = await viewerHash(env.SHARE_VIEW_SALT, day, clientIp(req), (req.headers.get('user-agent') || '').slice(0, 300));
  const proof = await trackProof(env.SHARE_VIEW_SALT, slug, viewer, day);
  ctx.waitUntil(rpc(env, 'comic_publication_track', { p_slug: slug, p_event: body.type, p_viewer: viewer, p_channel: channel, p_lang: lang, p_proof: proof }, { timeoutMs: 3000 }));
  return accepted;
}

// ── oEmbed ───────────────────────────────────────────────────────────────────

/** Our own /c/<slug>[/tail] link → slug; anything else (foreign host, other path, credentials) → null. */
export function slugFromShareUrl(raw: string | null): string | null {
  if (!raw || raw.length > 600) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !SITE_HOSTS.has(u.hostname)) return null;
  const m = /^\/c\/([A-Za-z0-9]{17})(?:\/(?:embed|[a-z0-9-]{1,80}))?\/?$/.exec(u.pathname);
  return m ? m[1] : null;
}

const ASPECT_RATIO = (aspect: string): number => {
  const [w, h] = aspect.split(':').map(Number);
  return w > 0 && h > 0 ? h / w : 1.5;
};

export function oembedFor(card: ShareCardRpc, origin: string, maxwidth?: number, maxheight?: number, rating?: PublicRating, now: number = Date.now()): Record<string, unknown> {
  const title = card.card.title;
  const canonical = comicShareUrl(card.slug);
  // PUB-5: before a scheduled release the thumbnail is its teaser card.
  const teaser = isTeaserAt(card, now) ? card.card.ogTeaser : undefined;
  const og = (teaser && (teaser[card.defaultLang || ''] || Object.values(teaser)[0])) || card.card.og[card.defaultLang || ''] || Object.values(card.card.og)[0];
  let width = Math.min(560, maxwidth && maxwidth >= 200 ? Math.floor(maxwidth) : 560);
  let height = Math.round(width * ASPECT_RATIO(card.card.aspect)) + 56;
  if (maxheight && maxheight >= 200 && height > maxheight) {
    height = Math.floor(maxheight);
    width = Math.max(200, Math.round((height - 56) / ASPECT_RATIO(card.card.aspect)));
  }
  const out: Record<string, unknown> = {
    version: '1.0',
    type: card.allowEmbed ? 'rich' : 'link',
    provider_name: 'DreamStream Studio',
    provider_url: COMICS_ORIGIN,
    title,
    ...(card.card.creator ? { author_name: card.card.creator } : {}),
    // Provider-specific field (oEmbed 1.0 §2.3.4 allows extras): the frozen publish-time rating.
    ...(rating && PUBLIC_RATINGS.has(rating) ? { content_rating: rating } : {})
  };
  if (og) Object.assign(out, { thumbnail_url: `${origin}/og/${og.path.slice('pub/'.length)}`, thumbnail_width: 1200, thumbnail_height: 630 });
  else if (card.card.coverUrl) {
    // No software-made card (its render failed at publish): the cover, as the share head's og:image
    // falls back to it. coverUrl is the 1080-wide copy; oEmbed wants a size beside a thumbnail.
    Object.assign(out, { thumbnail_url: card.card.coverUrl, thumbnail_width: 1080, thumbnail_height: Math.round(1080 * ASPECT_RATIO(card.card.aspect)) });
  }
  if (card.allowEmbed) {
    out.width = width;
    out.height = height;
    out.html = `<iframe src="${escAttr(`${canonical}/embed`)}" title="${escAttr(title)}" width="${width}" height="${height}" loading="lazy" allow="fullscreen" referrerpolicy="strict-origin-when-cross-origin" style="border:0;border-radius:12px;max-width:100%"></iframe>`;
  }
  return out;
}

async function handleOembed(req: Request, env: PublicComicEnv, url: URL, now: number = Date.now()): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, env, '{"error":{"message":"Method not allowed.","code":"METHOD"}}', 405, { allow: 'GET, HEAD' });
  if (!(await allow(env.PUBLIC_COMIC_RL, `oembed:${clientIp(req)}`))) return tooMany(req, env);
  const format = url.searchParams.get('format');
  if (format && format !== 'json') return json(req, env, '{"error":{"message":"Only JSON is supported.","code":"FORMAT"}}', 501);
  const slug = slugFromShareUrl(url.searchParams.get('url'));
  if (!slug) return json(req, env, '{"error":{"message":"Only DreamStream comic links are supported.","code":"BAD_REQUEST"}}', 400);
  const result = await rpc<unknown>(env, shareCardRpcFor(slug), { p_slug: slug });
  if (!result.ok) return json(req, env, '{"error":{"message":"Try again shortly.","code":"UNAVAILABLE"}}', 503, { 'retry-after': '5' });
  const card = validateShareCardRpc(result.data);
  if (!card || card.slug !== slug) return notFound(req, env);
  const num = (k: string) => {
    const v = Number(url.searchParams.get(k));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  // no-store (the shared default) and no oEmbed cache_age: a revoked or regenerated link must stop
  // describing the comic at once (addendum: "revoked slugs stop working immediately").
  const rating = isRecord(result.data) ? publicRatingOf(result.data.rating) : undefined;
  return json(req, env, JSON.stringify(oembedFor(card, url.origin, num('maxwidth'), num('maxheight'), rating, now)), 200);
}

// ── Router ───────────────────────────────────────────────────────────────────

/** Handles the edge public-comic routes; returns null for anything else (the proxy continues). */
export async function handlePublicComic(req: Request, env: PublicComicEnv, ctx: Ctx, url: URL, now = Date.now()): Promise<Response | null> {
  if (url.pathname === OEMBED_PATH) return handleOembed(req, env, url, now);
  const event = EVENT_RE.exec(url.pathname);
  if (event) return handleEvent(req, env, ctx, event[1], now);
  const payload = PAYLOAD_RE.exec(url.pathname);
  if (payload) return handlePayload(req, env, payload[1], now);
  return null;
}
