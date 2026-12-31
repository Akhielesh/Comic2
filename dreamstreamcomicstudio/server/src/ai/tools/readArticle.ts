// Reads a public page for the in-app reader and for the read_url tool: fetches it once, takes the
// article out of it (articleExtract.ts) and says plainly when it cannot be read here.
//
// Most news sites refuse to be framed, so taking the text out is the only way to read in the app.
// When a site refuses, or keeps a piece for its subscribers, that is the answer: we do not try to
// get round it (no copies from caches or archives, no pretending to be a search engine or a
// person). openCoverage.ts then finds the same story at publishers that are open to read.

import { articleMinutes, type ArticleAccess, type ArticleBlock, type ArticleListItem, type ReadArticleResult } from '../../../../shared/article.js';
import { TtlCache } from '../../lib/cache.js';
import { currentAccountId } from '../../lib/accountContext.js';
import { envKey, failureKind, fetchTextCapped, hostOf } from './http.js';
import { ACCOUNT_LINE, extractPage, READABLE_CHARS, SUBSCRIBE_LINE } from './articleExtract.js';
import { decodeGoogleNewsUrl, isGoogleNewsUrl } from './googleNews.js';
import { stripMarkdownInline } from './htmlScan.js';
import { isPaywalled } from './news.js';

export type { ReadArticleResult } from '../../../../shared/article.js';

/**
 * Download cap for a page read (the body stops streaming here). The parser sees all of it: it is
 * linear (pageTree.ts), and real articles start deep in big pages (a GitHub README's <article>
 * sits past 400 KB).
 */
export const READ_MAX_BYTES = 1_000_000;
/** Cap for the reader proxy's response. */
const JINA_MAX_BYTES = 1_000_000;
/** Longest lead-image URL kept (a longer one is dropped, never echoed back whole). */
const MAX_IMAGE_URL_CHARS = 2048;
const PAGE_TIMEOUT_MS = 9_000;
/** The page and the reader proxy together: under read_url's own limit (toolDeadline.ts). */
const WHOLE_READ_MS = 18_000;
/** A site known for its paywall with less than this on the page is showing its preview. */
const PREVIEW_ONLY_CHARS = 1_500;

export interface ReadArticleOptions {
  /**
   * May a page that loaded with no text in it (built by scripts), or that did not answer us at all, go to
   * the reader proxy, a shared, budgeted quota? Only for signed-in callers. Defaults to "is there a signed-in account in this
   * request's context", so a caller with no account context — anonymous, or work started outside a
   * request — never reaches it unless it says so explicitly. A page whose site refused us, or that
   * is for subscribers, never goes there, and neither does any page of a site known for its paywall.
   */
  allowJina?: boolean;
  /** Time for the page itself (default 9 s). */
  timeoutMs?: number;
}

// --- SSRF guard: only fetch public http(s) URLs, never internal/loopback hosts. ---
const PRIVATE_HOST = /^(localhost$|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0$|\[?::1\]?$|\[?fe80:|\[?fc00:|\[?fd)/i;
const isPrivateIpv4 = (host: string): boolean => {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31);
};
export const isFetchableUrl = (raw: string): boolean => {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (PRIVATE_HOST.test(host) || isPrivateIpv4(host)) return false;
  return true;
};

/**
 * The article in a page's HTML, with the amount of text found (pure, linear-time).
 * Exported for tests and for callers that already hold the HTML.
 */
export const extractArticle = (html: string, url: string): ReturnType<typeof extractPage> => extractPage(html, url);

/** What a failed request says about the page and its site. */
const ACCESS_OF_FAILURE: Partial<Record<ReturnType<typeof failureKind>, { access: ArticleAccess; siteWide?: true }>> = {
  sign_in: { access: 'account' },
  payment: { access: 'subscribers' },
  legal: { access: 'refused' },
  refused: { access: 'refused', siteWide: true },
  busy: { access: 'refused', siteWide: true },
  missing: { access: 'gone' },
  timeout: { access: 'unreachable', siteWide: true },
  network: { access: 'unreachable', siteWide: true },
  down: { access: 'unreachable' },
  unsafe: { access: 'unsafe' },
  unreadable: { access: 'empty' }
};

/** An address the reader proxy may be told: nothing in it that could be a key or a private link. */
const isPlainAddress = (raw: string): boolean => {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    for (const [k, v] of u.searchParams) if (/token|key|sig|auth|pass|secret|session|code|jwt|hash/i.test(k) || v.length > 80) return false;
    // The id of a shared link: a UUID, or one long run of letters and digits (from 16 on when it mixes capitals in).
    return !u.pathname.split('/').some(
      (p) =>
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p) ||
        (/^[A-Za-z0-9~%]+$/.test(p) && /\d/.test(p) && /[A-Za-z]/.test(p) && (p.length > 24 || (p.length >= 16 && /[a-z]/.test(p) && /[A-Z]/.test(p))))
    );
  } catch {
    return false;
  }
};

const upgraded = (raw: string): string => raw.replace(/^http:\/\/(?=[^/:]+(?:\/|$|\?))/i, 'https://');

export const readArticle = async (url: string, signal?: AbortSignal, opts: ReadArticleOptions = {}): Promise<ReadArticleResult> => {
  const allowJina = opts.allowJina ?? Boolean(currentAccountId());
  const until = Date.now() + WHOLE_READ_MS;
  const base: ReadArticleResult = { url, host: hostOf(url), blocks: [], ok: false };
  if (!isFetchableUrl(url)) return { ...base, access: 'unsafe' };

  // Google News RSS links are JS-redirect interstitials with no article text —
  // resolve them to the publisher's URL first or extraction always comes up empty.
  let target = upgraded(url);
  if (isGoogleNewsUrl(url)) {
    const real = await decodeGoogleNewsUrl(url, signal).catch(() => null);
    if (!real || !isFetchableUrl(real)) return { ...base, access: signal?.aborted ? 'unreachable' : 'empty', reason: 'empty' };
    target = upgraded(real);
    base.resolvedUrl = target;
    base.resolvedHost = hostOf(target);
  }

  // SSRF gate: this route is reachable pre-auth, so every hop goes through fetchPublicUrl
  // (https + public host, the resolved IP pinned for the connection, each redirect
  // re-checked — a 302 to 127.0.0.1 or cloud metadata is refused, not followed). One
  // deadline covers headers AND body, and the download stops at 1 MB (all of it is parsed).
  // Where a link really led: a short link to a subscriber site is that site's page.
  let reached = target;
  const forSubscribers = () => isPaywalled(hostOf(target)) || isPaywalled(hostOf(reached));
  const load = async (address: string) =>
    extractPage(
      (
        await fetchTextCapped(address, {
          timeoutMs: opts.timeoutMs ?? PAGE_TIMEOUT_MS,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
          signal,
          maxBytes: READ_MAX_BYTES,
          publicOnly: true,
          onHop: (hop) => (reached = hop),
          // A file, a picture or a film is not a page to read.
          contentTypes: /html|xml|^text\/|^$/i
        })
      ).text,
      address,
      { forSubscribers: forSubscribers() }
    );

  let page: ReturnType<typeof extractPage>;
  try {
    page = await load(target);
  } catch (err) {
    // The reason decides what may be said about the rest of the site: a missing page, a cancel or
    // our own limit says nothing about it.
    const kind = failureKind(err, signal);
    const known = ACCESS_OF_FAILURE[kind] ?? { access: 'unreachable' as const };
    const access = known.access === 'refused' && forSubscribers() ? 'subscribers' : known.access;
    // It said nothing at all (too slow, no connection, an error on its side): the reader proxy may reach it.
    // Never for a subscriber site: a dropped connection there is not a way round its paywall.
    const silent = kind === 'timeout' || kind === 'network' || kind === 'down';
    if (silent && !forSubscribers() && allowJina && !signal?.aborted && isPlainAddress(target)) {
      const viaJina = await readViaJina(target, until - Date.now(), signal).catch((): null => null);
      if (viaJina) return { ...base, title: viaJina.title, image: viaJina.image, blocks: viaJina.blocks, readMinutes: articleMinutes(viaJina.blocks), access: 'open', ok: true };
    }
    return { ...base, ...known, access, reason: 'fetch_failed' };
  }

  // Built by scripts, or cut short: the site's own lighter page (AMP or print), when it links one.
  // Not on a subscriber site, whose lighter page can carry what this one kept back.
  if (page.access === 'empty' && page.lighterUrl && !forSubscribers() && !signal?.aborted) {
    const lighter = await load(page.lighterUrl).catch(() => null);
    if (lighter && lighter.charCount > page.charCount) page = { ...page, ...lighter, title: page.title ?? lighter.title };
  }

  const { charCount, lighterUrl: _lighter, access: found, ...article } = page;
  const access: ArticleAccess = (found === 'open' || found === 'empty') && charCount < PREVIEW_ONLY_CHARS && forSubscribers() ? 'subscribers' : found;
  const direct: ReadArticleResult = {
    ...base,
    ...article,
    access,
    ok: access === 'open' && charCount >= READABLE_CHARS, // a couple of real paragraphs
    ...(access === 'refused' ? { siteWide: true as const } : {})
  };
  if (direct.ok) return direct;
  // It loaded, so this says nothing about the rest of the site.
  direct.reason = 'empty';

  // The page came with no text in it (a site drawn by scripts). Only then, and only for signed-in
  // callers, the reader proxy may render it: an anonymous visitor must not be able to spend the
  // shared quota or have pages fetched through it. Failures keep the honest "open original".
  if (!allowJina || access !== 'empty' || signal?.aborted || !isPlainAddress(target)) return direct;
  const viaJina = await readViaJina(target, until - Date.now(), signal).catch((): null => null);
  if (viaJina && viaJina.blocks.length) {
    return {
      ...direct,
      title: direct.title || viaJina.title,
      image: direct.image || viaJina.image,
      blocks: viaJina.blocks,
      readMinutes: articleMinutes(viaJina.blocks),
      access: 'open',
      reason: undefined,
      ok: true
    };
  }
  return direct;
};

/** A page read once is kept for the next person who opens it, and for the check of a story's other pieces. */
const KEEP_MS = 10 * 60_000;
/** A failed read is kept only long enough to stop a burst. */
const KEEP_FAILED_MS = 45_000;
const kept = new TtlCache<ReadArticleResult>(KEEP_MS, 80);

/** Test hook. */
export const __resetArticles = (): void => kept.clear();

/**
 * readArticle with a short memory. A page read in full is the same for everyone; a failed read is
 * remembered apart for signed-in callers, who have one more way to read it.
 */
export const readArticleKept = async (url: string, signal?: AbortSignal, opts: ReadArticleOptions = {}): Promise<ReadArticleResult> => {
  const miss = `${opts.allowJina ?? Boolean(currentAccountId()) ? 'a' : 'p'}|${url}`;
  const hit = kept.get(url) ?? kept.get(miss);
  if (hit) return hit;
  const data = await readArticle(url, signal, opts);
  if (signal?.aborted) return data;
  if (!data.ok) kept.set(miss, data, KEEP_FAILED_MS);
  else for (const key of new Set([url, data.resolvedUrl ?? url])) kept.set(key, data);
  return data;
};

// ------------------------------------------------------ Jina reader fallback ----

/** Parse a Jina Reader text/plain response ("Title: …\n…\nMarkdown Content:\n…")
 *  into reader blocks. Pure + exported for tests. */
export const parseJinaReader = (text: string): { title?: string; image?: string; blocks: ArticleBlock[] } | null => {
  const title = text.match(/^Title:\s*(.+)$/m)?.[1]?.trim().slice(0, 300);
  const idx = text.indexOf('Markdown Content:');
  // The proxy hands on an error page or a "prove you are human" page as text, with a warning above it.
  const above = text.slice(0, idx >= 0 ? idx : 1_000);
  if (/^Warning:.*(?:returned error \d{3}|captcha)/im.test(above)) return null;
  // It followed the link to a subscriber site, or the page it read asks the visitor to pay or sign in.
  const source = /^URL Source:\s*(\S+)/im.exec(above)?.[1];
  if ((source && isPaywalled(hostOf(source))) || SUBSCRIBE_LINE.test(text)) return null;
  const md = idx >= 0 ? text.slice(idx + 'Markdown Content:'.length) : text;
  const blocks: ArticleBlock[] = [];
  let image: string | undefined;
  const seen = new Set<string>();
  for (const rawLine of md.split(/\n+/)) {
    if (blocks.length >= 200) break;
    const line = rawLine.trim();
    if (!line) continue;
    const img = line.match(/^!\[[^\]]*\]\((https?:[^)\s]+)/);
    if (img) {
      if (img[1].length <= MAX_IMAGE_URL_CHARS) image = image || img[1];
      continue;
    }
    const head = line.match(/^#{1,4}\s+(.+)$/);
    if (head) {
      const t = stripMdInline(head[1]);
      if (t && !seen.has(t)) {
        seen.add(t);
        blocks.push({ type: 'h', text: t.slice(0, 300) });
      }
      continue;
    }
    // Lists are kept when their items say something; menus, tables and lines of links are not.
    const item = line.match(/^(?:[-*]|\d{1,3}\.)\s+(.+)$/);
    if (item) {
      const t = stripMdInline(item[1]).slice(0, 2000);
      if (t.length < 40 || /^\[[^\]]*\]\([^)]*\)$/.test(item[1].trim()) || seen.has(t)) continue;
      seen.add(t);
      const last = blocks[blocks.length - 1];
      if (last?.type === 'list') {
        last.items.push({ text: t } satisfies ArticleListItem);
        last.text += `\n${t}`;
      } else blocks.push({ type: 'list', text: t, ...(/^\d/.test(line) ? { ordered: true as const } : {}), items: [{ text: t }] });
      continue;
    }
    if (/^[>|]|^\[/.test(line)) continue;
    const t = stripMdInline(line);
    if (t.length < 40 || seen.has(t)) continue;
    seen.add(t);
    blocks.push({ type: 'p', text: t.slice(0, 2000) });
  }
  const charCount = blocks.reduce((n, b) => n + (b.type === 'p' || b.type === 'list' ? b.text.length : 0), 0);
  if (charCount < READABLE_CHARS || (charCount < 800 && ACCOUNT_LINE.test(text))) return null;
  return { title, image, blocks };
};

/** Strip inline markdown (links, emphasis, images) down to plain text (linear: htmlScan.ts). */
const stripMdInline = stripMarkdownInline;

const readViaJina = async (url: string, timeLeftMs: number, signal?: AbortSignal) => {
  if (timeLeftMs < 2_000) return null;
  const key = envKey('JINA_API_KEY');
  const { text } = await fetchTextCapped(`https://r.jina.ai/${url}`, {
    timeoutMs: Math.min(14_000, timeLeftMs),
    accept: 'text/plain',
    headers: key ? { Authorization: `Bearer ${key}` } : undefined,
    signal,
    maxBytes: JINA_MAX_BYTES
  });
  return parseJinaReader(text);
};
