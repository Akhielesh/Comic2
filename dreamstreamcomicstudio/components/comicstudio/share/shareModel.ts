// Share sheet model (sharing.md §7.3): pure helpers for links, channel intents, the embed
// snippet, status copy and in-app-browser detection. No React, no network.

import { deviceZone, isUnreleased, scheduledLine } from '../../../shared/comic/release/schedule';
import { stageAllows, type FlagStage } from '../../../shared/comic/capabilities';
import type { AspectRatio, ComicDoc } from '../../../shared/comic/doc';
import { languageName } from '../../../shared/appLanguage';
import { sameLanguage } from '../../../shared/comic/languages';
import { buildShareUrl, SLUG_RE, type PublicationMirror, type PublicationOwnerView, type ShareChannel, type ShareLinkOptions } from '../../../shared/comic/publication';
import { COMICS_ORIGIN } from '../../../services/productHost';

export type IntentChannel = Extract<ShareChannel, 'whatsapp' | 'x' | 'telegram' | 'email' | 'facebook'>;
export const INTENT_CHANNELS: readonly IntentChannel[] = ['whatsapp', 'x', 'telegram', 'facebook', 'email'];
export const CHANNEL_LABEL: Record<ShareChannel, string> = {
  copy: 'Copy link',
  native: 'Share…',
  qr: 'QR code',
  whatsapp: 'WhatsApp',
  x: 'X',
  facebook: 'Facebook',
  telegram: 'Telegram',
  email: 'Email',
  linkedin: 'LinkedIn',
  embed: 'Embed',
  direct: 'Direct'
};

/** The canonical read-only link (comics host), with optional language/page/channel params. */
export function shareLinkFor(
  view: Pick<PublicationOwnerView, 'slug' | 'defaultLang' | 'startPage'> | null | undefined,
  opts: ShareLinkOptions = {}
): string | null {
  if (!view?.slug || !SLUG_RE.test(view.slug)) return null;
  return buildShareUrl(COMICS_ORIGIN, view.slug, opts, { defaultLang: view.defaultLang, startPage: view.startPage ?? null });
}

/** Only the latest known live publication can be distributed from a conversation card. */
export function liveShareTarget(view: PublicationOwnerView | null | undefined, mirror: PublicationMirror | null | undefined) {
  const current = view ?? mirror;
  if (!current || current.status !== 'live' || current.visibility === 'private') return null;
  const url = shareLinkFor(current);
  if (!url) return null;
  return { url, title: view?.card?.title || 'Read this comic', visibility: current.visibility, slug: current.slug! };
}

/** Channel intent URL (every part URI-encoded). */
export function intentUrl(channel: IntentChannel, url: string, title: string): string {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  switch (channel) {
    case 'whatsapp':
      return `https://wa.me/?text=${encodeURIComponent(`${title} — ${url}`)}`;
    case 'x':
      return `https://twitter.com/intent/tweet?url=${u}&text=${t}`;
    case 'telegram':
      return `https://t.me/share/url?url=${u}&text=${t}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case 'email':
      return `mailto:?subject=${t}&body=${encodeURIComponent(`${title}\n${url}`)}`;
  }
}

/** HTML attribute escape for the embed snippet. */
export const escAttr = (s: string): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** `<iframe>` embed snippet for the /embed route (escaped title; aspect from the page shape). */
export function embedSnippet(url: string, title: string, aspect: AspectRatio | string = '2:3'): string {
  const [w, h] = String(aspect).split(':').map(Number);
  const ratio = w > 0 && h > 0 ? `${w}/${h}` : '2/3';
  const src = `${url.split('?')[0].replace(/\/+$/, '')}/embed`;
  return `<iframe src="${escAttr(src)}" title="${escAttr(title)}" loading="lazy" allow="fullscreen" style="width:100%;max-width:560px;aspect-ratio:${ratio};border:0;border-radius:12px"></iframe>`;
}

/**
 * "Private. Only you can see it." / "Published · Link only" / "Published · In the Library + link" / "Paused".
 * The owner view decides. Until it arrives (or when it could not be fetched) the doc's own `publication` mirror
 * does, as the header's Share button already reads it: a published comic never reads "Private" while it loads.
 * No view and no mirror is private (the server writes the mirror; absent = private).
 */
export function statusLine(
  view: PublicationOwnerView | null | undefined,
  mirror?: PublicationMirror | null,
  now: number = Date.now(),
  tz: string = deviceZone()
): { label: string; tone: 'muted' | 'public' | 'unlisted' | 'warn' } {
  const known = view ? (view.visibility === 'private' || !view.slug ? null : { visibility: view.visibility, status: view.status, releaseAt: view.releaseAt }) : mirror || null;
  if (!known) return { label: 'Private. Only you can see it.', tone: 'muted' };
  if (known.status === 'suspended') return { label: 'Paused by review — readers see “This link isn’t active”', tone: 'warn' };
  // PUB-5: a link scheduled for later says when (in this device's zone) until then.
  if (isUnreleased(known.releaseAt, now)) {
    const when = scheduledLine(known.releaseAt!, tz, now);
    return known.visibility === 'public' ? { label: `${when} · In the Library + link`, tone: 'public' } : { label: `${when} · Link only`, tone: 'unlisted' };
  }
  return known.visibility === 'public' ? { label: 'Published · In the Library + link', tone: 'public' } : { label: 'Published · Link only', tone: 'unlisted' };
}

/**
 * AH-2 (EDITIONS-ON-LINK): a finished language reaches the live link in one tap ("हिन्दी is ready · Add हिन्दी to
 * the link"), and a first publish starts with every finished language ticked. The stage: 'off' = the sheet as it
 * was, 'admins' = admin accounts only (studio.caps.admin), 'all' = everyone. Going to everyone is this one word.
 */
export const EDITION_ON_LINK: FlagStage = 'admins';
/** Whether the stage admits this account. */
export const editionOnLinkOn = (isAdmin: boolean | undefined, stage: FlagStage = EDITION_ON_LINK): boolean => stageAllows(stage, !!isAdmin);

/** The most languages one publication carries, the original included (the server's MAX_LANGUAGES, publication.ts). */
export const MAX_LINK_LANGUAGES = 12;

/**
 * Finished languages the live link does not carry yet, in the owner view's order, as many as the link has room for.
 * The owner view lists every edition the comic holds (readiness.languages), with whether it can be published; the
 * original is always on the link.
 */
export function readyOffLink(view: PublicationOwnerView | null | undefined, doc: ComicDoc | null | undefined): string[] {
  if (!view || !doc) return [];
  const source = doc.format?.language || 'en';
  const editions = Object.keys(doc.i18n?.editions || {});
  const onLink = view.languages || [];
  const has = (list: readonly string[], lang: string) => list.some((l) => sameLanguage(l, lang));
  return (view.readiness?.languages || [])
    .filter((l) => l.publishable && !sameLanguage(l.lang, source) && !has(onLink, l.lang) && has(editions, l.lang))
    .map((l) => l.lang)
    .slice(0, Math.max(0, MAX_LINK_LANGUAGES - onLink.length));
}

/** Each language named in the app's language ("Hindi"); a code the app does not know stays as it is. */
export const languageNameList = (langs: readonly string[]): string[] => langs.map((l) => languageName(l));

/** Languages in words, short enough for a button: "Hindi", "Hindi and Telugu", then a count ("3 languages"). */
export function languageNames(langs: readonly string[]): string {
  const names = languageNameList(langs);
  return names.length <= 2 ? names.join(' and ') : `${names.length} languages`;
}

/**
 * The public Library page (the shelf of listed comics): the same view StaticSiteHeader's "Library" item opens
 * (App handleNavigate('gallery')), as the same-origin address App restores on load. Works on both hosts.
 */
export const LIBRARY_HREF = '/?view=gallery';

/** The two ways to publish, in words (Link only / Library + link): every published comic has a read-only link. */
/** Who the Publish sheet is for: a kid (simple or young creator) gets big picture choices and no "More options". */
export type PublishAudience = 'kid' | 'adult';
export const audienceOf = (caps: { simple?: boolean; youngCreator?: boolean } | null | undefined): PublishAudience => (caps?.simple || caps?.youngCreator ? 'kid' : 'adult');

/**
 * The Publish sheet's one readiness line (PUB-1): the first readiness row that is not ready, with the fix it points to
 * ('cover' opens the cover picker, 'pages' the Pages tab), or "Ready to publish".
 */
export const readinessLine = (rows: ReadonlyArray<{ ok: boolean | 'warn'; text: string }>): { text: string; ready: boolean; fix?: 'cover' | 'pages' } => {
  // A row that stops the publish comes before one that only needs attention.
  const row = rows.find((r) => r.ok === false) ?? rows.find((r) => r.ok !== true);
  if (!row) return { text: 'Ready to publish', ready: true };
  const fix = /cover/i.test(row.text) ? 'cover' : /\bpages?\b/i.test(row.text) ? 'pages' : undefined;
  return { text: row.text, ready: false, ...(fix ? { fix } : {}) };
};

export const VISIBILITY_HINT: Record<'unlisted' | 'public', string> = {
  unlisted: 'Anyone with the link can read it; it isn’t listed',
  public: 'Listed in the Library, and you get a link to share'
};

/** "abcdefgh…wxyz" for narrow screens (the full value stays selectable in the input). */
export function middleEllipsis(text: string, max: number): string {
  if (text.length <= max) return text;
  const keep = Math.max(4, max - 1);
  const head = Math.ceil(keep * 0.6);
  return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
}

/** Instagram / Facebook / TikTok / LINE WebViews often lack navigator.share. */
export const isInAppBrowser = (ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean => /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat/i.test(ua);

/** A safe download / share file name from a title. */
export function fileNameFor(title: string, ext: string): string {
  const base = String(title || 'comic')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'comic'}.${ext.replace(/[^a-z0-9]/gi, '')}`;
}

/** Title shown in the sheet and the publish card. */
export const comicTitle = (doc: ComicDoc | null | undefined): string => (doc?.brief?.title || doc?.cover?.title || 'Untitled comic').trim() || 'Untitled comic';

/** Page ids for 1-based page numbers (safety blockers come back as numbers). */
export const pageIdsFor = (doc: ComicDoc | null | undefined, numbers: number[]): string[] =>
  (doc?.pages || []).filter((p) => numbers.includes(p.n)).map((p) => p.id);

/** Compact number for stats ("1.2k"). */
export const compactCount = (n: number): string => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.max(0, Math.round(n))));
