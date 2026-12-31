// The tab title for each app view (WCAG 2.4.2 Page Titled for in-app navigation; docs/features/comic-studio.md
// § Back and the address bar). App sets it from the view on screen; the views that name the tab themselves — an open
// comic in Comic Studio ("Salt Road · Comic Studio") and the comic readers built on PublicComicReader — keep doing so
// and restore the title they found when they close, so App leaves the tab alone while they show.
//
// Product views take the host's name: "Comic Studio" on comics.dreamstreamstudio.ai, "DreamStream" on the main site.
// The account, legal and suite views are DreamStream's everywhere. The comics host's first paint is the edge's head
// (comics-edge/src/brand.ts: the landing "Comic Studio — DreamStream", the Library "Library · Comic Studio"), and
// these are the same words, so the tab does not change when the app takes over.
//
// The tab's icon goes with it: the mark of the studio on screen (docs/design/brand.md).

import { placeMark, placeOfView } from '../components/nav/places';
import { MARK_ICON } from '../shared/brand/icons';
import type { MarkId } from '../shared/brand/marks';
import { stripTabBadge } from './alerts/tabBadge';

export const SUITE_BRAND = 'DreamStream';
export const COMICS_BRAND = 'Comic Studio';
/** index.html's own title: the main site's front page. */
export const SUITE_HOME_TITLE = 'DreamStream Studio — Comics, AI Chat & Code';
/** The comics host's landing (comics-edge/src/brand.ts BRAND.title). */
export const COMICS_HOME_TITLE = 'Comic Studio — DreamStream';

export interface ViewTitleContext {
  /** On comics.dreamstreamstudio.ai. */
  comicsHost: boolean;
  /** The sign-in page's step. */
  authMode?: 'signin' | 'signup' | 'forgot';
  /** The comic open in the classic editor, Page Studio or the classic reader. */
  comicTitle?: string | null;
  /** The classic reader is showing a Comic Studio v4 comic (its reader names the tab). */
  studioReader?: boolean;
  /** The public profile on screen (a username). */
  profileName?: string | null;
  /** My comics shows its New comic form (the comics workspace's frame says "New comic"). */
  newComic?: boolean;
  /** The account does not include this view's studio: the page says so, under the mark of the address. */
  gated?: boolean;
}

/** Product views: named after the host. */
const PRODUCT_LABELS: Readonly<Record<string, string>> = {
  'auth-callback': 'Signing in',
  dashboard: 'My comics',
  gallery: 'Library',
  images: 'Images',
  editor: 'Classic editor',
  pagestudio: 'Page Studio'
};

/** Suite views: DreamStream's on every host. */
const SUITE_LABELS: Readonly<Record<string, string>> = {
  settings: 'Settings',
  privacy: 'Privacy',
  terms: 'Terms',
  learn: 'Learn',
  chat: 'Chat Studio',
  models: 'Models',
  ventures: 'Operator Console',
  shared: 'Shared',
  profile: 'Profile',
  fontlab: 'Font lab'
};

const clean = (text: string | null | undefined): string => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '');
const named = (label: string, brand: string): string => `${label} · ${brand}`;

/**
 * The tab title for `view`, or null for a view that names the tab itself (Comic Studio's open comic, the share
 * reader, a v4 comic in the reader) or one App does not know.
 */
export function viewTitle(view: string, ctx: ViewTitleContext): string | null {
  const host = ctx.comicsHost ? COMICS_BRAND : SUITE_BRAND;
  if (view === 'comicstudio' || view === 'publiccomic') return null;
  if (view === 'home') return ctx.comicsHost ? COMICS_HOME_TITLE : SUITE_HOME_TITLE;
  if (view === 'auth') return named(ctx.authMode === 'signup' ? 'Create your account' : ctx.authMode === 'forgot' ? 'Reset your password' : 'Sign in', host);
  const comic = clean(ctx.comicTitle);
  if (view === 'reader') {
    if (ctx.studioReader) return null;
    return named(comic || 'Comic', host);
  }
  if ((view === 'editor' || view === 'pagestudio') && comic) return named(comic, host);
  if (view === 'profile' && clean(ctx.profileName)) return named(clean(ctx.profileName), SUITE_BRAND);
  if (view === 'dashboard' && ctx.newComic) return named('New comic', host);
  if (PRODUCT_LABELS[view]) return named(PRODUCT_LABELS[view], host);
  if (SUITE_LABELS[view]) return named(SUITE_LABELS[view], SUITE_BRAND);
  return null;
}

/**
 * Put `title` on the tab when it differs (the alert count's prefix, services/alerts/tabBadge.ts, is not part of the
 * comparison: its observer puts the prefix back on whatever title is set).
 */
export function applyViewTitle(title: string | null, doc: Pick<Document, 'title'> | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!title || !doc) return;
  if (stripTabBadge(doc.title) === title) return;
  doc.title = title;
}

/** Put a studio's mark on the tab. The page arrives with its address's own (index.html, comics-edge/src/brand.ts). */
export function applyTabIcon(mark: MarkId, head: ParentNode | undefined = typeof document === 'undefined' ? undefined : document.head): void {
  head?.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach((link) => {
    const href = MARK_ICON[mark][link.type === 'image/svg+xml' ? 'svg' : 'png'];
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  });
}

/** The tab for the view on screen: its name, unless the view names the tab itself, and its studio's mark. */
export function nameTab(view: string, ctx: ViewTitleContext): void {
  applyViewTitle(viewTitle(view, ctx));
  applyTabIcon(placeMark(ctx.gated ? null : placeOfView(view, ctx.comicsHost), ctx.comicsHost));
}
