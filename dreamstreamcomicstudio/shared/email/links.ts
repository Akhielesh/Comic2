// Where a link inside an email may point. Every link parameter a caller hands the renderer
// (ctaUrl, actionUrl, confirmUrl, secureUrl, inviteUrl, unsubscribeUrl, ackUrl, pixelUrl: any
// key ending in "Url") must open one of our own origins. A link that doesn't is left out, so
// the template renders as it does without that parameter (its own default link, or no button)
// and the rest of the message still goes out. A param that carries raw HTML (bodyHtml) is
// always left out: the links inside markup can't be held to our origins one by one, so the
// template renders its plain-text body instead.
//
// The origins: the product's fixed hosts (the suite, Comic Studio, Stream Studio) plus whatever
// the caller configures: the Worker's APP_URL, its receipt origin and EMAIL_LINK_ORIGINS; the
// backend's APP_PUBLIC_URL, EMAIL_PUBLIC_BASE_URL and AUTH_LINK_ORIGINS for the admin preview and
// product updates. Pure: used by the email Worker's /send route, the backend's admin preview and
// product updates sent through Postmark.

import { MAIN_ORIGIN, STREAM_ORIGIN } from '../streamHost.js';
import { COMICS_ORIGIN } from '../../services/productHost.js';
import type { EmailParams } from './templates.js';

/** The product's fixed origins: the suite, the Comic Studio host and the Stream Studio host. */
export const PRODUCT_ORIGINS: readonly string[] = [MAIN_ORIGIN, COMICS_ORIGIN, STREAM_ORIGIN];

/** A params key that carries a link (`ctaUrl`, `actionUrl`, …). New link params end in "Url". */
export const isLinkParam = (key: string): boolean => /Url$/.test(key);

/** Params that carry raw HTML, whose links can't be checked one by one: always left out. */
const RAW_HTML_PARAMS: ReadonlySet<string> = new Set(['bodyHtml']);

/** `https://Example.com/x` → `https://example.com`; null for blanks, wildcards and anything not http(s). */
const originOf = (raw: string | undefined): string | null => {
  const value = (raw || '').trim();
  if (!value || value.includes('*')) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
};

/** A comma-separated list of exact origins; blank entries and anything that isn't an origin are ignored. */
export const parseOrigins = (list: string | undefined): string[] =>
  String(list || '').split(',').map(originOf).filter((o): o is string => Boolean(o));

/** The origins links may open: the product's own plus the configured ones. */
export const linkOrigins = (configured: ReadonlyArray<string | undefined> = []): string[] =>
  [...new Set([...PRODUCT_ORIGINS, ...configured.map(originOf)].filter((o): o is string => Boolean(o)))];

/**
 * The link as it goes out, or null when it may not. A link already in its normal form goes out
 * exactly as sent; any other spelling goes out in the normal form the check read.
 */
const pinLink = (value: string, allowed: ReadonlySet<string>): string | null => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || !allowed.has(url.origin)) return null;
  return value === url.href || `${value}/` === url.href ? value : url.href;
};

export interface PinnedLinks {
  /** The params with every link on an allowed origin, and every other link and raw HTML param removed. */
  params: EmailParams;
  /** The keys that were removed, in the order they were sent. */
  dropped: string[];
}

/**
 * Keep each link param only when it opens one of `origins`, and leave out raw HTML params;
 * every other param passes untouched.
 */
export const pinLinkParams = (input: EmailParams | undefined, origins: readonly string[]): PinnedLinks => {
  const params: EmailParams = { ...input };
  const allowed = new Set(origins);
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (!value) continue;
    if (RAW_HTML_PARAMS.has(key)) {
      delete params[key];
      dropped.push(key);
      continue;
    }
    if (!isLinkParam(key)) continue;
    const pinned = typeof value === 'string' ? pinLink(value, allowed) : null;
    if (pinned === null) {
      delete params[key];
      dropped.push(key);
    } else {
      params[key] = pinned;
    }
  }
  return { params, dropped };
};
