// Takes the article out of a public web page: headline, standfirst, author, dates, the lead picture
// with its credit, and the text as blocks (headings, paragraphs with their links, lists, quotes,
// tables, code, pictures), without the page's ads, newsletter boxes, share rows, cookie notices,
// related links or tracking pixels.
//
// It reads what the page states about itself first (JSON-LD, Open Graph, itemprop), then finds the
// element that holds the text. It also says when a page is not free to read. The publisher's own
// markup decides that, and what the publisher keeps for subscribers is left out here even when the
// page carries it: only the part shown to everyone is returned.
//
// Pure and linear in the page's size (pageTree.ts): the pages come from strangers.

import { articleMinutes, type ArticleAccess, type ArticleBlock, type ArticleListItem, type ArticlePicture, type ArticleSpan } from '../../../../shared/article.js';
import { stripTagsLinear } from './htmlScan.js';
import { allElements, decodeText, INLINE, parsePage, textOf, type PageElement, type PageNode } from './pageTree.js';

export interface ExtractedArticle {
  title?: string;
  dek?: string;
  byline?: string;
  siteName?: string;
  section?: string;
  publishedAt?: string;
  modifiedAt?: string;
  image?: string;
  lead?: ArticlePicture;
  /** A paper's own DOI, as its head states it. */
  doi?: string;
  lang?: string;
  dir?: 'rtl';
  readMinutes?: number;
  blocks: ArticleBlock[];
  /** Letters of running text (headings, tables, code and captions not counted). */
  charCount: number;
  access: Extract<ArticleAccess, 'open' | 'subscribers' | 'account' | 'refused' | 'empty'>;
  /** A lighter version of the same page the site itself links to (AMP or print), on the same site. */
  lighterUrl?: string;
}

/** Fewer letters than this is not an article (a couple of real paragraphs). */
export const READABLE_CHARS = 240;
/** Longest address kept; a longer one is dropped, never cut. */
const MAX_URL_CHARS = 2048;
const MAX_BLOCKS = 400;
const MAX_TOTAL_CHARS = 220_000;
const MAX_PARAGRAPH = 6_000;
const MAX_PICTURES = 40;
const MAX_TABLE_ROWS = 80;
const MAX_TABLE_COLS = 14;

/* ---------- small readers ---------- */

const clean = (s: string | undefined, max: number): string | undefined => {
  const t = s ? decodeText(s).replace(/\s+/g, ' ').trim() : '';
  return t ? t.slice(0, max) : undefined;
};

const TRACKING = /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ocid|cmpid|ns_\w+|ref_src|ref_url|s_cid|smid|partner)$/i;

/** An absolute https address without campaign tags, or undefined. */
const webUrl = (raw: string | undefined, base: string, keepQuery = false): string | undefined => {
  const value = raw ? decodeText(raw).trim() : '';
  if (!value || value.length > MAX_URL_CHARS || /^(?:#|data:|javascript:|blob:|mailto:|tel:)/i.test(value)) return undefined;
  let u: URL;
  try {
    u = new URL(value, base);
  } catch {
    return undefined;
  }
  if (u.protocol === 'http:' && (!u.port || u.port === '80')) u.protocol = 'https:';
  if (u.protocol !== 'https:' || u.username || u.password) return undefined;
  if (!keepQuery) for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  return u.href.length <= MAX_URL_CHARS ? u.href : undefined;
};

const isoTime = (raw: string | undefined): string | undefined => {
  if (!raw || raw.length > 60) return undefined;
  const ms = Date.parse(raw.trim());
  // Before the web, or well into the future: a placeholder, not a date.
  return Number.isFinite(ms) && ms > Date.UTC(1990, 0, 1) && ms < Date.now() + 3 * 86_400_000 ? new Date(ms).toISOString() : undefined;
};

const classWords = (el: PageElement): string[] =>
  `${el.attrs.get('class') ?? ''} ${el.attrs.get('id') ?? ''}`
    .slice(0, 600)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/* ---------- what is not the article ---------- */

const NEVER = new Set('nav footer aside form button input select label dialog svg canvas template object embed video audio menu applet map math'.split(' '));
const JUNK_WORD = new Set(
  (
    'ad ads advert adverts advertisement advertising adslot adunit adbox adwrapper adcontainer dfp gpt promo promos promobox promotion newsletter newsletters signup subscribe subscribebox ' +
    'subscription related recirc recirculation recommended recommendation recommendations trending mostread share sharing sharebar sharetools social socials cookie cookies consent gdpr ccpa ' +
    'sponsor sponsored outbrain taboola popup modal interstitial paywall regwall gateway piano breadcrumb breadcrumbs toolbar sidebar pagination pager donate donation masthead navbar navigation ' +
    'footer skiplink navbox infobox metadata noprint editsection hidden srcset visuallyhidden'
  ).split(' ')
);
/** Junk on a news page, but real content on a forum or a reference page. */
const NEWS_JUNK_WORD = new Set('comment comments commenting disqus popular topics topic tags tag byline author authors timestamp dateline readmore livefyre rail widget player'.split(' '));
const JUNK_PAIR = /\b(?:most (?:read|popular|viewed)|read (?:next|more|also)|also read|up next|more (?:from|on|stories|coverage)|sign up|sr only|visually hidden|screen reader|in this story|follow us|call to action|author bio|about the author|print only|skip link|follow button|audio player|video player)\b/;

const JUNK_ROLE = new Set(['navigation', 'complementary', 'dialog', 'alertdialog', 'search', 'banner', 'contentinfo', 'toolbar', 'menu', 'form', 'button', 'tablist']);

/** Short lines that are the site talking about itself. */
const JUNK_LINE =
  /^(?:advertisement|advertising|ad|sponsored(?: content)?|promoted|story continues below(?: advertisement)?|article continues (?:below|after).{0,40}|continue reading(?: below)?|scroll to continue|skip (?:past )?(?:ad|advertisement|newsletter).{0,60}|share(?: this)?(?: (?:article|story|page))?(?: on .{0,40})?|follow us.{0,60}|listen to this article.{0,40}|\d+ min(?:ute)?s?(?: read| listen)?|copy link|print(?: this)?(?: (?:article|page))?|save(?: (?:article|for later))?|comments?(?: \(\d+\))?|(?:view|show|load) (?:all |more )?comments|back to top|read more|see more|more on this story|related(?: (?:stories|articles|topics|content|links))?:?|recommended(?: (?:stories|for you|reading))?:?|most (?:read|popular|viewed):?|trending(?: now)?:?|you (?:may|might) also (?:like|be interested in):?|up next:?|editor'?s picks?:?|top stories:?|image source,?|image caption,?|getty images|toggle .{0,20}|close|menu)\.?$/i;
/** Whole boxes that arrive as one paragraph. */
const JUNK_BOX =
  /^(?:sign up (?:for|to|here|now)|subscribe (?:to|now|for|today)|get (?:our|the) .{0,60}(?:newsletter|in your inbox|delivered)|we use cookies|this (?:site|website) uses cookies|by (?:signing up|subscribing|clicking|continuing)|enter your email|thank you for (?:signing up|subscribing)|download (?:the|our) .{0,30}app|join (?:our|the) .{0,40}(?:whatsapp|telegram|channel|newsletter)|(?:read more|related|see also|also read|read also|more|watch|don'?t miss|recommended)\s*[:|»>]|copyright ©|© ?(?:19|20)\d\d|all rights reserved|(?:please )?enable javascript|your browser does not support|follow .{0,40} on (?:x|twitter|facebook|instagram|google news))/i;
const JUNK_HEADING =
  /^(?:related(?: (?:stories|articles|topics|content|links|coverage|posts))?|more (?:from|on|like|stories|news|in|to read|coverage).{0,60}|most (?:read|popular|viewed|commented)|recommended.{0,40}|trending.{0,30}|you (?:may|might) also like|read (?:next|more|also)|up next|editor'?s picks?|top stories|latest(?: news| stories)?|popular(?: now| stories)?|share(?: this.{0,20})?|comments?(?: \(\d+\))?|(?:leave|post|add) a (?:comment|reply)|newsletter.{0,40}|sign up.{0,60}|subscribe.{0,60}|advertisement|follow us.{0,30}|about the author.{0,20}|tags|topics|what to read next|don'?t miss.{0,20}|sponsored.{0,30})$/i;

/* ---------- pictures ---------- */

const TRACKER = /(?:^|[/._-])(?:pixel|1x1|spacer|blank|transparent|beacon|tracking|tracker|clear)\b|doubleclick|scorecardresearch|facebook\.com\/tr|google-analytics|googletagmanager|quantserve|adservice|adsystem|\/ads?\//i;
const NOT_A_PICTURE = /(?:^|[/._-])(?:logo|icon|avatar|sprite|favicon|emoji|badge|gravatar|author|headshot|placeholder|loading)(?:[/._-]|$)/i;

/** The best address in a srcset: the widest up to 1600 px, else the narrowest above it. */
const fromSrcset = (srcset: string | undefined): string | undefined => {
  if (!srcset) return undefined;
  let best: { url: string; w: number } | undefined;
  for (const part of decodeText(srcset).split(/,\s+/)) {
    const [url, size] = part.trim().split(/\s+/);
    if (!url || url.startsWith('data:')) continue;
    const w = size ? (size.endsWith('x') ? parseFloat(size) * 800 : parseInt(size, 10)) || 0 : 0;
    const better = !best || (w <= 1600 ? best.w > 1600 || w > best.w : best.w > 1600 && w < best.w);
    if (better) best = { url: url.replace(/,$/, ''), w };
  }
  return best?.url;
};

const px = (raw: string | undefined): number | undefined => {
  const v = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(v) && v > 0 && v < 20_000 && !/%/.test(raw as string) ? v : undefined;
};

const pictureOf = (el: PageElement, base: string): ArticlePicture | undefined => {
  const at = el.attrs;
  const candidates = [
    fromSrcset(at.get('srcset')),
    fromSrcset(at.get('data-srcset')),
    fromSrcset(at.get('data-lazy-srcset')),
    at.get('data-src'),
    at.get('data-lazy-src'),
    at.get('data-original'),
    at.get('data-image'),
    at.get('src')
  ];
  if (el.parent?.tag === 'picture') {
    for (const c of el.parent.children) if (typeof c !== 'string' && c.tag === 'source') candidates.push(fromSrcset(c.attrs.get('srcset') ?? c.attrs.get('data-srcset')));
  }
  const src = candidates.map((c) => webUrl(c, base, true)).find(Boolean);
  if (!src || TRACKER.test(src) || /\.svg(?:$|\?)/i.test(src)) return undefined;
  const width = px(at.get('width'));
  const height = px(at.get('height'));
  if ((width && width < 80) || (height && height < 60)) return undefined;
  const name = `${src.replace(/^https:\/\/[^/]+/, '').split('?')[0]} ${classWords(el).join(' ')}`;
  if (NOT_A_PICTURE.test(name)) return undefined;
  const alt = clean(at.get('alt'), 400);
  return { src, ...(alt ? { alt } : {}), ...(width && height ? { width, height } : {}) };
};

const CREDIT_CLASS = new Set(['credit', 'credits', 'copyright', 'photographer', 'attribution', 'imagecredit', 'rights']);
const CREDIT_TAIL = /(?:^|[\s.(])((?:(?:photo(?:graph)?|image|picture|pic|illustration|credit|source)s?(?: (?:credit|by|courtesy(?: of)?|source|:))?\s*[:/]\s*|©\s*|(?:photo(?:graph)?|image|illustration) (?:by|courtesy of) ).{2,90}|[^.()]{2,60}\/(?:Getty Images|AP|AFP|Reuters|EPA|Shutterstock|PA|Bloomberg)[^.()]{0,30})\)?\.?$/i;

const tidyCredit = (s: string): string => s.replace(/^(?:(?:photo(?:graph)?|image|picture|credit|source)s?(?: credit| by| source)?\s*[:/]\s*|©\s*)+/i, '').replace(/^\(|\)$/g, '').trim().slice(0, 160);

/** A caption and its credit, apart, so the credit can be set smaller. */
const captionOf = (figcaption: PageElement | undefined): { caption?: string; credit?: string } => {
  if (!figcaption) return {};
  const whole = textOf(figcaption, 4_000);
  const creditEl = allElements(figcaption).find((e) => classWords(e).some((w) => CREDIT_CLASS.has(w)) || e.attrs.get('itemprop') === 'copyrightHolder');
  let credit = creditEl ? textOf(creditEl, 400) : '';
  let caption = credit && whole.includes(credit) ? whole.replace(credit, '').trim() : whole;
  if (!credit) {
    const tail = CREDIT_TAIL.exec(caption);
    if (tail) {
      credit = tail[1];
      caption = caption.slice(0, tail.index + (tail[0].startsWith('.') ? 1 : 0)).trim();
    }
  }
  caption = caption.replace(/^(?:image caption|image source|caption)[,:]?\s*/i, '').slice(0, 600);
  credit = tidyCredit(credit);
  return { ...(caption ? { caption } : {}), ...(credit ? { credit } : {}) };
};

/** One picture at any size has one name: its file without the size and the query. */
const pictureKey = (src: string): string => {
  const path = src.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0];
  const file = path.split('/').filter((p) => /[a-z]/i.test(p) || p.length > 5).pop() || path;
  return file.replace(/\.(?:jpe?g|png|webp|avif|gif)$/i, '').replace(/[-_@](?:\d{2,4}x\d{2,4}|\d{2,4}w?|\dx|scaled|large|medium|small)$/i, '').toLowerCase();
};

/* ---------- what the page says about itself ---------- */

interface LdArticle {
  headline?: string;
  description?: string;
  authors: string[];
  published?: string;
  modified?: string;
  image?: ArticlePicture;
  body?: string;
  section?: string;
  publisher?: string;
  lang?: string;
  /** false when the publisher says the page is not free. */
  free?: boolean;
  /** CSS selectors of the parts it keeps for subscribers. */
  lockedSelectors: string[];
}

const ARTICLE_TYPE = /(?:Article|BlogPosting|Report|LiveBlog)$/i;
type Json = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const isFalse = (v: unknown): boolean => v === false || (typeof v === 'string' && /^(?:false|no)$/i.test(v.trim()));
const isTrue = (v: unknown): boolean => v === true || (typeof v === 'string' && /^(?:true|yes)$/i.test(v.trim()));

const readJsonLd = (scripts: string[], base: string): LdArticle | undefined => {
  const nodes: Json[] = [];
  for (const raw of scripts) {
    let data: unknown;
    try {
      data = JSON.parse(raw.replace(/^\s*(?:<!--|\/\/<!\[CDATA\[|<!\[CDATA\[)/, '').replace(/(?:-->|\/\/\]\]>|\]\]>)\s*$/, '').trim());
    } catch {
      continue;
    }
    for (const top of list(data).slice(0, 50)) {
      if (!top || typeof top !== 'object') continue;
      nodes.push(top as Json);
      for (const g of list((top as Json)['@graph']).slice(0, 100)) if (g && typeof g === 'object') nodes.push(g as Json);
      const main = (top as Json).mainEntity;
      if (main && typeof main === 'object' && !Array.isArray(main)) nodes.push(main as Json);
    }
  }
  const node = nodes.find((x) => list(x['@type']).some((t) => typeof t === 'string' && ARTICLE_TYPE.test(t)));
  if (!node) return undefined;
  const nameOf = (v: unknown): string | undefined => str(v) ?? (v && typeof v === 'object' ? str((v as Json).name) : undefined);
  const pic = list(node.image)[0];
  const picUrl = webUrl(str(pic) ?? (pic && typeof pic === 'object' ? str((pic as Json).url) ?? str((pic as Json).contentUrl) : undefined), base, true);
  const p = (pic && typeof pic === 'object' ? pic : {}) as Json;
  const size = (v: unknown) => px(v === undefined || v === null ? undefined : String(typeof v === 'object' ? (v as Json).value ?? '' : v));
  const image: ArticlePicture | undefined = picUrl
    ? {
        src: picUrl,
        ...(clean(str(p.caption) ?? str(p.description), 600) ? { caption: clean(str(p.caption) ?? str(p.description), 600) } : {}),
        ...(clean(str(p.creditText) ?? nameOf(p.copyrightHolder), 160) ? { credit: tidyCredit(clean(str(p.creditText) ?? nameOf(p.copyrightHolder), 160) as string) } : {}),
        ...(size(p.width) && size(p.height) ? { width: size(p.width), height: size(p.height) } : {})
      }
    : undefined;
  const parts = list(node.hasPart).filter((x): x is Json => !!x && typeof x === 'object');
  const locked = parts.filter((x) => isFalse(x.isAccessibleForFree));
  return {
    headline: clean(str(node.headline) ?? str(node.name), 300),
    description: clean(str(node.description), 600),
    authors: list(node.author).map(nameOf).map((a) => clean(a, 80)).filter((a): a is string => !!a).slice(0, 6),
    published: isoTime(str(node.datePublished) ?? str(node.dateCreated)),
    modified: isoTime(str(node.dateModified)),
    image,
    body: str(node.articleBody),
    section: clean(str(list(node.articleSection)[0]), 60),
    publisher: clean(nameOf(list(node.publisher)[0]), 80),
    lang: str(node.inLanguage),
    free: isFalse(node.isAccessibleForFree) || (node.isAccessibleForFree === undefined && locked.length > 0) ? false : isTrue(node.isAccessibleForFree) ? true : undefined,
    lockedSelectors: locked.flatMap((x) => list(x.cssSelector)).filter((c): c is string => typeof c === 'string' && c.length < 300).slice(0, 10)
  };
};

/* ---------- paywalls ---------- */

export const SUBSCRIBE_LINE =
  /subscribe (?:now |today )?(?:to|and) (?:continue|keep|read|unlock)|to (?:continue|keep) reading[^.]{0,80}(?:subscri|join|member)|this (?:article|story|content|page|post) is (?:only )?(?:for|available (?:only )?to|exclusive to|reserved for|exclusively for)[^.]{0,30}(?:subscribers|members|paying)|(?:subscribers?|members?)[- ]only|(?:unlock|read) (?:the (?:full|rest|whole)|this) (?:article|story)[^.]{0,60}(?:subscri|member|trial)|you(?:'|’)?(?:ve| have) (?:reached|read|used)[^.]{0,40}(?:limit|last|free articles)|continue reading with a[^.]{0,30}(?:subscription|trial)|become a (?:subscriber|member) to (?:read|continue)|réservé aux abonnés|article réservé|nur für abonnent|jetzt weiterlesen|weiterlesen mit|exclusivo para (?:suscriptores|assinantes)|contenuto riservato agli abbonati|alleen voor abonnees|この記事は有料|会員限定/i;
export const ACCOUNT_LINE =
  /(?:create (?:a |an |your )?(?:free )?account|register(?: for free)?|sign in|log in|sign up for free) (?:to|and) (?:continue|keep|read|unlock)|to (?:continue|keep) reading[^.]{0,60}(?:sign in|log in|register|create (?:a|an) (?:free )?account)|registration (?:is )?required/i;
/** The wall itself, where the text stops: not the "subscribe to read more like this" under a free piece. */
const STOPS_HERE = /(?:to|and) (?:continue|keep) reading|to unlock (?:the|this)|(?:the|this) (?:full|rest of the|whole) (?:article|story)|abonnés|abonnent|assinantes|suscriptores|abbonati|abonnees|有料|会員限定/i;
/** Pages a gate sends instead of the article, with status 200. */
const GATE_TITLE = /^(?:just a moment|attention required|access (?:to this page has been )?denied|are you a (?:robot|human)|pardon our interruption|verify(?:ing)? you are (?:a )?human|security check|please verify|robot or human|request blocked|forbidden|403 forbidden|blocked)\b/i;
const GATE_TEXT = /please enable js and disable any ad ?blocker|checking your browser before|unusual (?:traffic|activity) from your|press (?:&|and) hold to confirm|verify you are (?:a )?human|enable javascript and cookies to continue/i;

/** How much of a piece that is not free is shown: what a reader sees above the wall. */
const PREVIEW_PARAGRAPHS = 3;
const PREVIEW_CHARS = 900;
/** With this much text on the page, "already a subscriber?" is only a line in its header. */
const FULL_TEXT_CHARS = 1_500;

/** Elements a simple selector (".a", "#b", "div.c") names. */
const matcher = (selector: string): ((el: PageElement) => boolean) => {
  const wants = selector.split(',').flatMap((s) => {
    const last = s.trim().split(/[\s>+~]+/).pop() || '';
    const m = /^([a-z][a-z0-9-]*)?((?:[.#][\w-]+)*)$/i.exec(last);
    if (!m || (!m[1] && !m[2])) return [];
    const names = m[2].match(/[.#][\w-]+/g) || [];
    return [{ tag: m[1]?.toLowerCase(), ids: names.filter((x) => x[0] === '#').map((x) => x.slice(1)), classes: names.filter((x) => x[0] === '.').map((x) => x.slice(1)) }];
  });
  return (el) =>
    wants.some((w) => {
      // A bare tag would lock the whole page.
      if (!w.ids.length && !w.classes.length) return false;
      const classes = (el.attrs.get('class') || '').split(/\s+/);
      return (!w.tag || w.tag === el.tag) && w.ids.every((id) => el.attrs.get('id') === id) && w.classes.every((c) => classes.includes(c));
    });
};

/* ---------- text runs ---------- */

interface Run extends ArticleSpan {
  /** A line break the page asked for. */
  br?: true;
}

const sameLook = (a: ArticleSpan, b: ArticleSpan): boolean => a.href === b.href && a.strong === b.strong && a.em === b.em && a.code === b.code;

/** Runs as spans: decoded, spaces collapsed across run ends, equal neighbours joined. */
const spansOf = (runs: Run[]): ArticleSpan[] => {
  const out: ArticleSpan[] = [];
  let space = true; // drops the leading space
  for (const r of runs) {
    let t = r.text.replace(/\s+/g, ' ');
    if (space) t = t.replace(/^ /, '');
    if (!t) continue;
    space = t.endsWith(' ');
    const last = out[out.length - 1];
    if (last && sameLook(last, r)) last.text += t;
    else out.push({ text: t, ...(r.href ? { href: r.href } : {}), ...(r.strong ? { strong: true as const } : {}), ...(r.em ? { em: true as const } : {}), ...(r.code ? { code: true as const } : {}) });
  }
  const end = out[out.length - 1];
  if (end) end.text = end.text.replace(/ $/, '');
  return out.filter((s) => s.text);
};

const joined = (spans: ArticleSpan[]): string => spans.map((s) => s.text).join('');
const rich = (spans: ArticleSpan[]): boolean => spans.some((s) => s.href || s.strong || s.em || s.code);

/** Cut to a length without leaving a run half styled. */
const clipSpans = (spans: ArticleSpan[], max: number): ArticleSpan[] => {
  let left = max;
  const out: ArticleSpan[] = [];
  for (const s of spans) {
    if (left <= 0) break;
    out.push(s.text.length <= left ? s : { ...s, text: s.text.slice(0, left) });
    left -= s.text.length;
  }
  return out;
};

const linkShare = (spans: ArticleSpan[]): number => {
  const all = joined(spans).length;
  return all ? spans.reduce((n, s) => n + (s.href ? s.text.length : 0), 0) / all : 0;
};

/* ---------- the extractor ---------- */

interface Measure {
  text: number;
  links: number;
  /** Letters in paragraph-like elements that are not junk. */
  body: number;
  /** Tables under it. */
  tables: number;
}

const PARA = new Set(['p', 'pre', 'blockquote', 'li', 'dd']);
const RTL_LANG = /^(?:ar|he|iw|fa|ur|ps|sd|yi|dv|ckb|ug)\b/i;
const RTL_LETTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;

/** The same site: equal hosts, or both under one registered name (www., m., amp.). */
const sameSite = (a: string, b: string): boolean => {
  const tail = (u: string) => {
    const parts = new URL(u).hostname.toLowerCase().split('.');
    const short = parts.length > 2 && parts[parts.length - 1].length === 2 && parts[parts.length - 2].length <= 3;
    return parts.slice(short ? -3 : -2).join('.');
  };
  try {
    return tail(a) === tail(b);
  } catch {
    return false;
  }
};

/**
 * The article in a page's HTML. `url` is the page's own address (links and pictures resolve against it).
 * `forSubscribers`: a site known to keep its pieces for subscribers, where only the text on the page counts.
 */
export const extractPage = (html: string, url: string, opts: { forSubscribers?: boolean } = {}): ExtractedArticle => {
  const { root, jsonLd } = parsePage(html);
  const elements = allElements(root);

  /* What the page states. */
  const meta = new Map<string, string>();
  const links: PageElement[] = [];
  let base = url;
  let titleTag: string | undefined;
  for (const el of elements) {
    if (el.tag === 'meta') {
      const content = (el.attrs.get('content') || '').trim();
      if (!content) continue;
      for (const attr of ['property', 'name', 'itemprop']) {
        const key = (el.attrs.get(attr) || '').trim().toLowerCase();
        if (key && !meta.has(key)) meta.set(key, content);
      }
    } else if (el.tag === 'link') links.push(el);
    else if (el.tag === 'base' && base === url) base = webUrl(el.attrs.get('href'), url, true) ?? url;
  }
  const lowerHead = /<title\b[^>]{0,300}>([^<]{1,1000})</i.exec(html.slice(0, 400_000));
  if (lowerHead) titleTag = clean(lowerHead[1], 300);
  const metaText = (keys: string[], max: number): string | undefined => {
    for (const k of keys) {
      const v = clean(meta.get(k), max);
      if (v) return v;
    }
    return undefined;
  };
  const ld = readJsonLd(jsonLd, base);
  const siteName = metaText(['og:site_name', 'application-name'], 80) ?? ld?.publisher;
  const isNews = !!ld || /^article$/i.test(meta.get('og:type') || '');

  /* Lengths of every element, children first (elements are in page order, so walk back). */
  const NOTHING: Measure = { text: 0, links: 0, body: 0, tables: 0 };
  const size = new Map<PageElement, Measure>();
  const measure = (el: PageElement): Measure => size.get(el) ?? NOTHING;
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    let text = 0;
    let linked = 0;
    let tables = 0;
    for (const c of el.children) {
      if (typeof c === 'string') {
        for (let k = 0; k < c.length; k += 1) if (c.charCodeAt(k) > 32) text += 1;
      } else {
        const m = measure(c);
        text += m.text;
        linked += m.links;
        tables += m.tables + (c.tag === 'table' ? 1 : 0);
      }
    }
    size.set(el, { text, links: el.tag === 'a' ? text : linked, body: 0, tables });
  }
  const pageText = root.children.reduce((n, c) => n + (typeof c === 'string' ? c.trim().length : measure(c).text), 0);

  /* Mark what is not the article. A wrapper named after its ads still holds the article, so an
     element is only dropped for its name when it is a small part of the page. */
  const lockedBy = (ld?.lockedSelectors ?? []).map(matcher);
  const junk = new Set<PageElement>();
  const locked = new Set<PageElement>();
  const markedBy = (el: PageElement): boolean => {
    if (NEVER.has(el.tag)) return true;
    const at = el.attrs;
    if (at.size === 0) return false;
    if (at.has('hidden') || (at.get('aria-hidden') === 'true' && el.tag !== 'img') || /display:\s*none|visibility:\s*hidden/i.test(at.get('style') || '')) return true;
    if (JUNK_ROLE.has(at.get('role') || '')) return true;
    if (el.tag === 'body' || el.tag === 'html' || el.tag === 'main' || el.tag === 'article') return false;
    const words = classWords(el);
    if (!words.length) return false;
    if (el.tag === 'sup' && words.includes('reference')) return true;
    const named = words.some((w) => JUNK_WORD.has(w) || (isNews && NEWS_JUNK_WORD.has(w))) || JUNK_PAIR.test(words.join(' '));
    return named && measure(el).text < Math.max(400, pageText * 0.35);
  };
  // Parents come before their children, so a mark passes down in one walk.
  for (const el of elements) {
    if (lockedBy.some((is) => is(el)) || (el.parent && locked.has(el.parent))) locked.add(el);
    if ((el.parent && junk.has(el.parent)) || markedBy(el)) junk.add(el);
  }

  /* Paragraph letters, added up through the parents. */
  for (const el of elements) {
    if (junk.has(el) || !PARA.has(el.tag)) continue;
    if (el.parent && PARA.has(el.parent.tag)) continue;
    const m = measure(el);
    const own = m.text - m.links;
    if (own < 20) continue;
    for (let up: PageElement | null = el; up; up = up.parent) {
      const mu = size.get(up);
      if (mu) mu.body += own;
    }
  }

  /* The element that holds the text. */
  const bodyOf = (el: PageElement) => measure(el).body;
  const most = (els: PageElement[]): PageElement | undefined => els.reduce<PageElement | undefined>((best, el) => (!best || bodyOf(el) > bodyOf(best) ? el : best), undefined);
  const free = elements.filter((el) => !junk.has(el));
  const pageBody = free.reduce((n, el) => (el.parent === root ? n + bodyOf(el) : n), 0);
  const stated = most(free.filter((el) => /\barticlebody\b/i.test(el.attrs.get('itemprop') || '')));
  const article = most(free.filter((el) => el.tag === 'article' || el.attrs.get('role') === 'article'));
  const main = most(free.filter((el) => el.tag === 'main' || el.attrs.get('role') === 'main' || el.attrs.get('id') === 'main-content'));

  /** The densest group of paragraphs under an element, widened while its parent adds real text. */
  const densest = (inside: PageElement | null): PageElement | undefined => {
    const score = new Map<PageElement, number>();
    const within = (el: PageElement): boolean => {
      for (let up: PageElement | null = el; up; up = up.parent) if (up === inside) return true;
      return inside === null;
    };
    for (const el of free) {
      if (!PARA.has(el.tag)) continue;
      const m = measure(el);
      const own = m.text - m.links;
      if (own < 25 || !within(el)) continue;
      const points = 1 + Math.min(own / 100, 4);
      let up = el.parent;
      for (const share of [1, 0.5, 0.25]) {
        if (!up || up === root) break;
        score.set(up, (score.get(up) ?? 0) + points * share);
        up = up.parent;
      }
    }
    let best: PageElement | undefined;
    let top = 0;
    for (const [el, s] of score) {
      const m = measure(el);
      const value = s * (1 - Math.min(0.9, m.text ? m.links / m.text : 0));
      if (value > top) {
        top = value;
        best = el;
      }
    }
    while (best?.parent && best.parent !== root && best.parent !== inside && bodyOf(best.parent) > bodyOf(best) * 1.2 && !['body', 'html'].includes(best.parent.tag)) best = best.parent;
    return best;
  };

  let holder: PageElement | undefined;
  if (stated && bodyOf(stated) >= READABLE_CHARS) holder = stated;
  else if (article && (bodyOf(article) >= pageBody * 0.4 || (bodyOf(article) >= FULL_TEXT_CHARS && (!main || bodyOf(article) >= bodyOf(main) * 0.5)))) holder = article;
  else if (main && bodyOf(main) > 0) holder = isNews ? densest(main) ?? main : main;
  else holder = densest(null) ?? elements.find((el) => el.tag === 'body');
  const from: PageElement = holder ?? root;
  const inArticle = isNews || from === stated || from === article;

  /* Its blocks. */
  const blocks: ArticleBlock[] = [];
  const said = new Set<string>();
  let chars = 0;
  let pictures = 0;
  let sawLocked = false;
  const room = () => blocks.length < MAX_BLOCKS && chars < MAX_TOTAL_CHARS;
  const add = (b: ArticleBlock) => {
    blocks.push(b);
    chars += b.text.length;
  };

  type Look = Omit<Run, 'text' | 'br'>;
  /** An element's inline text as runs; `onBlock` gets the block-level children met on the way. */
  const inline = (node: PageNode, look: Look, out: Run[], onBlock: (el: PageElement) => void): void => {
    if (typeof node === 'string') {
      const text = decodeText(node);
      if (text) out.push({ text, ...look });
      return;
    }
    if (junk.has(node)) return;
    if (locked.has(node)) {
      sawLocked = true;
      return;
    }
    if (node.tag === 'br') {
      out.push({ text: ' ', br: true });
      return;
    }
    if (!INLINE.has(node.tag)) {
      onBlock(node);
      return;
    }
    let next = look;
    if (node.tag === 'a') {
      const href = webUrl(node.attrs.get('href'), base);
      // A jump inside this page goes nowhere in the reader.
      if (href && !(node.attrs.get('href') || '').trim().startsWith('#')) next = { ...look, href };
    } else if (node.tag === 'strong' || node.tag === 'b') next = { ...look, strong: true };
    else if (node.tag === 'em' || node.tag === 'i' || node.tag === 'cite' || node.tag === 'dfn') next = { ...look, em: true };
    else if (node.tag === 'code' || node.tag === 'kbd' || node.tag === 'samp' || node.tag === 'tt') next = { ...look, code: true };
    for (const c of node.children) inline(c, next, out, onBlock);
  };

  /** Keep a paragraph, unless it is the site talking about itself. */
  const paragraph = (runs: Run[], min: number) => {
    // Two breaks in a row are how old pages end a paragraph.
    const parts: Run[][] = [[]];
    let breaks = 0;
    for (const r of runs) {
      if (r.br) {
        breaks += 1;
        parts[parts.length - 1].push({ text: ' ' });
      } else if (r.text.trim()) {
        if (breaks >= 2) parts.push([]);
        breaks = 0;
        parts[parts.length - 1].push(r);
      } else parts[parts.length - 1].push(r);
    }
    for (const part of parts) {
      if (!room()) return;
      const spans = clipSpans(spansOf(part), MAX_PARAGRAPH);
      const text = joined(spans);
      if (text.length < min || (text.length >= 40 && said.has(text))) continue;
      if (text.length < 160 && JUNK_LINE.test(text)) continue;
      if (text.length < 320 && JUNK_BOX.test(text)) continue;
      // A line that is only a link, short of a sentence: "Read the full report here".
      if (inArticle && text.length < 160 && linkShare(spans) > 0.9 && !/[.!?…"”»。！？]$/.test(text)) continue;
      said.add(text);
      add({ type: 'p', text, ...(rich(spans) ? { spans } : {}) });
    }
  };

  const figure = (el: PageElement) => {
    const inside = allElements(el);
    const quote = inside.find((e) => e.tag === 'blockquote' && !junk.has(e));
    if (quote) return block(quote);
    const table = inside.find((e) => e.tag === 'table' && !junk.has(e));
    if (table) return block(table);
    const pre = inside.find((e) => e.tag === 'pre' && !junk.has(e));
    if (pre) return block(pre);
    const pics = inside.filter((e) => e.tag === 'img' || e.tag === 'amp-img').map((e) => pictureOf(e, base)).filter((p): p is ArticlePicture => !!p);
    if (!pics.length) return undefined;
    const words = captionOf(inside.find((e) => e.tag === 'figcaption'));
    const one = [...new Map(pics.map((p) => [pictureKey(p.src), p])).values()];
    one.forEach((p, k) => picture({ ...p, ...(k === one.length - 1 ? words : {}) }));
    return undefined;
  };
  const picture = (p: ArticlePicture) => {
    if (pictures >= MAX_PICTURES || !room()) return;
    const key = `img:${pictureKey(p.src)}`;
    if (said.has(key)) return;
    said.add(key);
    pictures += 1;
    blocks.push({ type: 'img', text: p.caption || p.alt || '', ...p });
  };

  const tableBlock = (el: PageElement) => {
    // Its own rows, never those of a table inside it (each table is walked once).
    const rowsOf: PageElement[] = [];
    const takeRows = (part: PageElement) => {
      for (const c of part.children) {
        if (typeof c === 'string' || junk.has(c)) continue;
        if (c.tag === 'tr') rowsOf.push(c);
        else if (c.tag === 'tbody' || c.tag === 'thead' || c.tag === 'tfoot') takeRows(c);
      }
    };
    takeRows(el);
    const nested = measure(el).tables > 0;
    const cellsOf = (tr: PageElement) => tr.children.filter((c): c is PageElement => typeof c !== 'string' && (c.tag === 'td' || c.tag === 'th'));
    const wide = Math.max(0, ...rowsOf.slice(0, 200).map((r) => cellsOf(r).length));
    // A table used to lay the page out: read its cells as page.
    if (nested || rowsOf.length < 2 || wide < 2 || el.attrs.get('role') === 'presentation' || rowsOf.slice(0, 200).some((r) => cellsOf(r).some((c) => measure(c).text > 700))) {
      for (const tr of rowsOf) for (const c of cellsOf(tr)) flow(c);
      return;
    }
    const rows = rowsOf.slice(0, MAX_TABLE_ROWS + 1).map((tr) => ({
      head: cellsOf(tr).every((c) => c.tag === 'th') || tr.parent?.tag === 'thead',
      cells: cellsOf(tr).slice(0, MAX_TABLE_COLS).map((c) => textOf(c, 2_000).slice(0, 300))
    }));
    const filled = rows.filter((r) => r.cells.some(Boolean));
    if (filled.length < 2) return;
    const head = filled[0].head ? filled[0].cells : undefined;
    const bodyRows = (head ? filled.slice(1) : filled).map((r) => r.cells).slice(0, MAX_TABLE_ROWS);
    if (!bodyRows.length) return;
    const cap = el.children.find((c): c is PageElement => typeof c !== 'string' && c.tag === 'caption');
    const caption = cap ? textOf(cap, 1_000).slice(0, 300) : '';
    add({
      type: 'table',
      text: [...(caption ? [caption] : []), ...(head ? [head] : []), ...bodyRows].map((r) => (typeof r === 'string' ? r : r.join(' | '))).join('\n'),
      ...(caption ? { caption } : {}),
      ...(head ? { head } : {}),
      rows: bodyRows
    });
  };

  const listBlock = (el: PageElement) => {
    const items: ArticleListItem[] = [];
    const after: PageElement[] = [];
    const take = (ul: PageElement) => {
      for (const li of ul.children) {
        if (typeof li === 'string' || junk.has(li) || items.length >= 100) continue;
        if (locked.has(li)) {
          sawLocked = true;
          continue;
        }
        if (li.tag === 'ul' || li.tag === 'ol') {
          take(li);
          continue;
        }
        const runs: Run[] = [];
        const deeper: PageElement[] = [];
        const onBlock = (b: PageElement) => {
          if (b.tag === 'ul' || b.tag === 'ol') deeper.push(b);
          else if (b.tag === 'img' || b.tag === 'figure' || b.tag === 'picture' || b.tag === 'table' || b.tag === 'pre') after.push(b);
          else {
            runs.push({ text: ' ' });
            for (const c of b.children) inline(c, {}, runs, onBlock);
            runs.push({ text: ' ' });
          }
        };
        for (const c of li.children) inline(c, {}, runs, onBlock);
        const spans = clipSpans(spansOf(runs), 2_000);
        const text = joined(spans);
        if (text && !JUNK_LINE.test(text) && !JUNK_BOX.test(text)) items.push({ text, ...(rich(spans) ? { spans } : {}) });
        deeper.forEach(take);
      }
    };
    take(el);
    const letters = items.reduce((n, i) => n + i.text.length, 0);
    const linked = items.reduce((n, i) => n + (i.spans ? linkShare(i.spans) * i.text.length : 0), 0);
    // A list of nothing but links is a menu or "more stories".
    const menu = letters > 0 && linked / letters > 0.8 && (inArticle || !items.some((i) => i.text.length >= 40));
    const kept = inArticle ? items : items.filter((i) => i.text.length >= 2);
    const enough = inArticle ? kept.length > 0 : kept.some((i) => i.text.length >= 25);
    if (!menu && enough && room()) {
      const fresh = kept.filter((i) => i.text.length < 40 || !said.has(i.text));
      fresh.forEach((i) => said.add(i.text));
      if (fresh.length) add({ type: 'list', text: fresh.map((i) => i.text).join('\n'), ...(el.tag === 'ol' ? { ordered: true as const } : {}), items: fresh });
    }
    after.forEach((b) => block(b));
  };

  /** One block-level element. */
  function block(el: PageElement): void {
    if (junk.has(el) || !room()) return;
    if (locked.has(el)) {
      sawLocked = true;
      return;
    }
    switch (el.tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const text = textOf(el, 2_000).replace(/\s*[¶#]$/, '').slice(0, 300);
        if (text.length < 2 || JUNK_HEADING.test(text) || said.has(text)) return;
        said.add(text);
        const n = Number(el.tag[1]);
        add({ type: 'h', text, level: n <= 2 ? 2 : n === 3 ? 3 : 4 });
        return;
      }
      case 'ul':
      case 'ol':
      case 'menu':
        listBlock(el);
        return;
      case 'blockquote': {
        const runs: Run[] = [];
        let cite = '';
        const onBlock = (b: PageElement) => {
          if (b.tag === 'footer' || b.tag === 'figcaption') {
            cite = cite || textOf(b, 1_000);
            return;
          }
          if (b.tag === 'img') return;
          runs.push({ text: ' ' });
          for (const c of b.children) inline(c, {}, runs, onBlock);
          runs.push({ text: ' ' });
        };
        const citeEl = allElements(el).find((e) => e.tag === 'footer' || (e.tag === 'cite' && e.parent?.tag !== 'p'));
        if (citeEl) {
          cite = textOf(citeEl, 1_000);
          junk.add(citeEl); // shown under the quote, not in it
        }
        for (const c of el.children) inline(c, {}, runs, onBlock);
        const spans = clipSpans(spansOf(runs), MAX_PARAGRAPH);
        const text = joined(spans);
        if (text.length < 2 || said.has(text) || JUNK_BOX.test(text)) return;
        said.add(text);
        cite = cite.replace(/^[-–—\s]+/, '').slice(0, 200);
        add({ type: 'quote', text, ...(rich(spans) ? { spans } : {}), ...(cite ? { cite } : {}) });
        return;
      }
      case 'pre': {
        const raw: string[] = [];
        const visit = (x: PageNode) => {
          if (typeof x === 'string') raw.push(x);
          else if (x.tag === 'br') raw.push('\n');
          else if (!junk.has(x)) x.children.forEach(visit);
        };
        el.children.forEach(visit);
        const text = decodeText(raw.join('')).replace(/^\n+|\s+$/g, '').slice(0, 8_000);
        if (text.length > 1) add({ type: 'code', text });
        return;
      }
      case 'table':
        tableBlock(el);
        return;
      case 'figure':
        figure(el);
        return;
      case 'img':
      case 'amp-img': {
        const p = pictureOf(el, base);
        // A picture with no caption and no size may be decoration; keep it only inside an article.
        if (p && inArticle) picture(p);
        return;
      }
      case 'p': {
        const runs: Run[] = [];
        const inner: PageElement[] = [];
        for (const c of el.children) inline(c, {}, runs, (b) => inner.push(b));
        paragraph(runs, inArticle ? 2 : 40);
        inner.forEach(block);
        return;
      }
      case 'header':
        // The headline, the author and the share row; its pictures were read for the lead.
        return;
      case 'noscript':
        // The real picture behind a lazy one; the text in it is about JavaScript.
        for (const e of allElements(el)) if (e.tag === 'img') block(e);
        return;
      default:
        flow(el);
    }
  }

  /** A container: loose text between its blocks is a paragraph too. */
  function flow(el: PageElement): void {
    let runs: Run[] = [];
    const flush = () => {
      if (runs.length) paragraph(runs, 40);
      runs = [];
    };
    const onBlock = (b: PageElement) => {
      flush();
      block(b);
    };
    for (const c of el.children) {
      if (!room()) return;
      inline(c, {}, runs, onBlock);
    }
    flush();
  }
  flow(from);

  /* A quote that repeats a line of the text is decoration, and a heading with nothing under it says nothing. */
  const prose = blocks.filter((b) => b.type === 'p').map((b) => b.text).join('\n');
  let body = blocks.filter((b) => b.type !== 'quote' || b.text.length < 20 || !prose.includes(b.text.replace(/^["“”']+|["“”']+$/g, '').slice(0, 200)));
  while (body.length && body[body.length - 1].type === 'h') body = body.slice(0, -1);

  /* The headline, without the site's name on the end. */
  const h1 = elements.find((el) => el.tag === 'h1' && !junk.has(el) && measure(el).text > 0);
  const h1Text = h1 ? textOf(h1, 1_000).slice(0, 300) : undefined;
  const rawTitle = metaText(['og:title', 'twitter:title'], 300) ?? ld?.headline ?? titleTag ?? h1Text;
  const title = ((): string | undefined => {
    if (!rawTitle) return h1Text;
    if (h1Text && h1Text.length > 12 && rawTitle.length > h1Text.length && rawTitle.startsWith(h1Text)) return h1Text;
    const tail = /^(.{8,}?)\s+[|–—\-·:]\s+([^|–—]{2,60})$/.exec(rawTitle);
    const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (tail) {
      const site = bare(tail[2]);
      let host = '';
      try {
        host = bare(new URL(url).hostname.replace(/^www\./, ''));
      } catch {
        // No host to compare with.
      }
      if (site && ((siteName && bare(siteName) === site) || (site.length > 3 && host.includes(site.replace(/^the/, ''))))) return tail[1].trim();
    }
    return rawTitle;
  })();
  if (title && body[0]?.type === 'h' && body[0].text === title) body = body.slice(1);

  /* Who wrote it. */
  const metaAuthor = metaText(['author', 'article:author', 'parsely-author', 'sailthru.author', 'dc.creator', 'byl'], 160);
  const authorEl = () => elements.find((el) => (el.attrs.get('rel') === 'author' || el.attrs.get('itemprop') === 'author' || classWords(el).some((w) => w === 'byline')) && measure(el).text > 2 && measure(el).text < 120);
  const pick = (metaAuthor && !/^https?:|^@|\.(?:com|org|net)\b/i.test(metaAuthor) ? metaAuthor : undefined) ?? (ld?.authors.length ? ld.authors.join(', ') : undefined) ?? (inArticle && authorEl() ? textOf(authorEl() as PageElement, 500) : undefined);
  const byline = pick?.replace(/^(?:by|von|par|por|di|door)\s+/i, '').slice(0, 160) || undefined;

  /* When. */
  const timeEl = elements.find((el) => el.tag === 'time' && el.attrs.has('datetime'));
  const publishedAt =
    ld?.published ??
    isoTime(meta.get('article:published_time') ?? meta.get('datepublished') ?? meta.get('parsely-pub-date') ?? meta.get('date') ?? meta.get('dc.date.issued') ?? meta.get('pubdate')) ??
    (inArticle ? isoTime(timeEl?.attrs.get('datetime')) : undefined);
  const modified = ld?.modified ?? isoTime(meta.get('article:modified_time') ?? meta.get('og:updated_time') ?? meta.get('datemodified'));
  // An edit within minutes is a typo fixed; say "updated" only when it was.
  const modifiedAt = modified && publishedAt && Date.parse(modified) - Date.parse(publishedAt) > 15 * 60_000 ? modified : undefined;

  const doi = ['citation_doi', 'bepress_citation_doi', 'prism.doi', 'dc.identifier', 'dc.identifier.doi', 'evt-doipage'].flatMap((k) => /\b10\.\d{4,9}\/[^\s"'<>]{1,180}/.exec(meta.get(k) ?? '')?.[0] ?? [])[0];

  /* The lead picture, with the caption and the credit of the same picture in the page. */
  const ogImage = webUrl(meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('og:image:secure_url') ?? meta.get('twitter:image') ?? meta.get('twitter:image:src'), base, true);
  let lead: ArticlePicture | undefined;
  const leadSrc = ogImage && !NOT_A_PICTURE.test(ogImage.replace(/^https:\/\/[^/]+/, '').split('?')[0]) ? ogImage : ld?.image?.src;
  if (leadSrc) {
    const key = pictureKey(leadSrc);
    const width = px(meta.get('og:image:width'));
    const height = px(meta.get('og:image:height'));
    const alt = metaText(['og:image:alt', 'twitter:image:alt'], 400);
    lead = {
      src: leadSrc,
      ...(alt ? { alt } : {}),
      ...(leadSrc === ogImage && width && height ? { width, height } : {}),
      ...(ld?.image && pictureKey(ld.image.src) === key ? { ...(ld.image.caption ? { caption: ld.image.caption } : {}), ...(ld.image.credit ? { credit: ld.image.credit } : {}) } : {})
    };
    const inBody = body.find((b): b is Extract<ArticleBlock, { type: 'img' }> => b.type === 'img' && pictureKey(b.src) === key);
    const inPage = inBody ? undefined : elements.find((el) => el.tag === 'figure' && allElements(el).some((e) => e.tag === 'img' && (() => { const p = pictureOf(e, base); return !!p && pictureKey(p.src) === key; })()));
    const words = inBody ?? (inPage ? captionOf(allElements(inPage).find((e) => e.tag === 'figcaption')) : undefined);
    if (words?.caption) lead.caption = words.caption;
    if (words?.credit) lead.credit = words.credit;
    if (inBody && !lead.alt && inBody.alt) lead.alt = inBody.alt;
    if (inBody) body = body.filter((b) => b !== inBody);
  } else {
    // No picture stated: the first one in the text, when it opens the piece.
    const first = body.findIndex((b) => b.type === 'img');
    if (first !== -1 && first <= 1) {
      const { type: _t, text: _x, ...p } = body[first] as Extract<ArticleBlock, { type: 'img' }>;
      lead = p;
      body = body.filter((_, k) => k !== first);
    }
  }

  /* Language and direction. */
  const htmlEl = elements.find((el) => el.tag === 'html');
  const lang = clean(htmlEl?.attrs.get('lang') ?? htmlEl?.attrs.get('xml:lang') ?? ld?.lang ?? meta.get('og:locale') ?? meta.get('content-language'), 20)?.replace('_', '-');
  const sample = body.slice(0, 12).map((b) => b.text).join(' ').slice(0, 2_000);
  const rtl = (htmlEl?.attrs.get('dir') || '').toLowerCase() === 'rtl' || (!!lang && RTL_LANG.test(lang)) || (sample.match(RTL_LETTERS) || []).length > sample.replace(/\s/g, '').length * 0.4;

  /* Is it free to read? */
  const lettersOf = (bs: ArticleBlock[]) => bs.reduce((n, b) => n + (b.type === 'p' || b.type === 'list' || b.type === 'quote' ? b.text.length : 0), 0);
  let charCount = lettersOf(body);
  const tier = (meta.get('article:content_tier') || meta.get('cxenseparse:access') || '').trim().toLowerCase();
  const statedClosed = ld?.free === false || tier === 'locked' || tier === 'paid' || tier === 'premium' || sawLocked;
  let access: ExtractedArticle['access'] = charCount >= READABLE_CHARS ? 'open' : 'empty';
  if (statedClosed) access = 'subscribers';
  else if (charCount < FULL_TEXT_CHARS && ld?.free !== true) {
    const whole = textOf(root, 60_000);
    if ((titleTag && GATE_TITLE.test(titleTag)) || (charCount < READABLE_CHARS && GATE_TEXT.test(whole))) access = 'refused';
    else if (SUBSCRIBE_LINE.test(whole)) access = 'subscribers';
    else if (charCount < 800 && ACCOUNT_LINE.test(whole)) access = 'account';
  } else if (ld?.free !== true) {
    // A long preview: the wall stands right under the text (or, on a subscriber site, anywhere on the page).
    const said = opts.forSubscribers ? textOf(root, 60_000) : textOf(from, 200_000).slice(-600);
    if (SUBSCRIBE_LINE.test(said) && (opts.forSubscribers || STOPS_HERE.test(said))) access = 'subscribers';
    else if (ACCOUNT_LINE.test(said) && (opts.forSubscribers || STOPS_HERE.test(said))) access = 'account';
  }
  if (access === 'refused') body = [];

  /*
   * The publisher's own copy of the text, when the page builds it with scripts. A page that shows less than that
   * copy and asks the visitor to subscribe or sign in is holding the rest back: the copy is left alone.
   */
  if ((access === 'open' || access === 'empty') && ld?.body) {
    const ownCopy = decodeText(ld.body.includes('<') ? stripTagsLinear(ld.body, '\n') : ld.body).trim();
    const heldBack = ownCopy.length > Math.max(READABLE_CHARS, charCount * 1.4);
    const page = heldBack && ld.free !== true ? textOf(root, 60_000) : '';
    if (heldBack && (opts.forSubscribers || SUBSCRIBE_LINE.test(page))) access = 'subscribers';
    else if (heldBack && ACCOUNT_LINE.test(page)) access = 'account';
    else if (heldBack) {
      body = paragraphsOf(ownCopy);
      charCount = lettersOf(body);
      access = charCount >= READABLE_CHARS ? 'open' : 'empty';
    }
  }

  /* A piece that is not free stops where the wall stands. */
  if (access === 'subscribers' || access === 'account') {
    const shown: ArticleBlock[] = [];
    let used = 0;
    for (const b of body) {
      if (b.type !== 'p') continue;
      if (SUBSCRIBE_LINE.test(b.text) || ACCOUNT_LINE.test(b.text)) break;
      if (shown.length >= PREVIEW_PARAGRAPHS || used + b.text.length > PREVIEW_CHARS) break;
      shown.push(b);
      used += b.text.length;
    }
    body = shown;
    charCount = used;
  }

  const description = metaText(['og:description', 'description', 'twitter:description'], 600) ?? ld?.description;
  const firstText = body.find((b) => b.type === 'p')?.text ?? '';
  // Many sites repeat the opening line as the description.
  const dek = description && !firstText.startsWith(description.replace(/[….\s]+$/, '').slice(0, 80)) ? description : undefined;

  /* A lighter page of its own, for when this one came back thin. */
  const lighter = links.find((el) => /\bamphtml\b/i.test(el.attrs.get('rel') || '')) ?? links.find((el) => /\balternate\b/i.test(el.attrs.get('rel') || '') && /\bprint\b/i.test(el.attrs.get('media') || ''));
  const lighterUrl = webUrl(lighter?.attrs.get('href'), base, true);

  return {
    ...(title ? { title } : {}),
    ...(dek ? { dek } : {}),
    ...(byline ? { byline } : {}),
    ...(siteName ? { siteName } : {}),
    ...(ld?.section ?? metaText(['article:section'], 60) ? { section: ld?.section ?? metaText(['article:section'], 60) } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(modifiedAt ? { modifiedAt } : {}),
    ...(lead ? { image: lead.src, lead } : {}),
    ...(doi ? { doi } : {}),
    ...(lang ? { lang } : {}),
    ...(rtl ? { dir: 'rtl' as const } : {}),
    ...(access === 'open' ? { readMinutes: articleMinutes(body) } : {}),
    blocks: body,
    charCount,
    access,
    ...(lighterUrl && lighterUrl !== url && sameSite(lighterUrl, url) ? { lighterUrl } : {})
  };
};

/** Plain text as paragraphs: by its own lines, or in groups of sentences when it is one long run. */
export const paragraphsOf = (text: string): ArticleBlock[] => {
  const lines = text.split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !JUNK_LINE.test(l) && !(l.length < 320 && JUNK_BOX.test(l)));
  const out: ArticleBlock[] = [];
  for (const line of lines) {
    if (out.length >= MAX_BLOCKS) break;
    if (line.length <= 1_200) {
      out.push({ type: 'p', text: line });
      continue;
    }
    let part = '';
    for (const sentence of line.match(/[^.!?。！？]+(?:[.!?。！？]+["”’)]*|$)\s*/g) ?? [line]) {
      part += sentence;
      if (part.length >= 420) {
        out.push({ type: 'p', text: part.trim().slice(0, MAX_PARAGRAPH) });
        part = '';
      }
    }
    if (part.trim()) out.push({ type: 'p', text: part.trim().slice(0, MAX_PARAGRAPH) });
  }
  return out.slice(0, MAX_BLOCKS);
};
