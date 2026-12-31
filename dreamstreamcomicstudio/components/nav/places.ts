// The one list of DreamStream's places, in one order, under one set of names. Every studio's menu is drawn from it: the
// main site, Comic Studio, Chat Studio (StudioSwitcher), the panel inside a comic (ComicSidePanel) and Stream Studio
// (live/components/StudioSwitch.tsx). A place added, renamed or moved here changes everywhere at once.
//
// Pure data and links: no React, no network. The list never waits for the server; what an account may use only takes
// rows away (visiblePlaces). docs/features/studio-switcher.md.
import type { ProductId } from '../../services/allowedProducts';
import type { MarkId } from '../../shared/brand/marks';
import { COMICS_HOST, MAIN_ORIGIN, comicsEntryUrl, isComicsHost, mainAppUrl } from '../../services/productHost';
import { streamAppHref } from '../../shared/streamHost';

export type PlaceId = 'comics' | 'images' | 'chat' | 'stream' | 'library' | 'models';

export interface Place {
  id: PlaceId;
  /** Its one name, on every screen. */
  name: string;
  /** What it is for, in one short line. */
  about: string;
  /** The studio whose access decides whether an account sees it; none: open to everyone. */
  product?: ProductId;
}

/** The studios, then the two places anyone can browse. */
export const PLACES: readonly Place[] = [
  { id: 'comics', name: 'Comic Studio', about: 'Write, draw and publish comics', product: 'comic_studio' },
  { id: 'images', name: 'Images', about: 'Make and edit single pictures', product: 'comic_studio' },
  { id: 'chat', name: 'Chat Studio', about: 'Ask, plan and work with AI models', product: 'chat_studio' },
  { id: 'stream', name: 'Stream Studio', about: 'Go live, call, or watch the baby', product: 'stream_studio' },
  { id: 'library', name: 'Library', about: 'Read comics people have published' },
  { id: 'models', name: 'Models', about: 'Compare the AI models you can use' }
];

/** The places after the studios start here (a hairline above it). */
export const FIRST_BROWSE_PLACE: PlaceId = 'library';

/** The studios with a mark of their own (shared/brand/marks.ts). Images, Library and Models are places, not studios. */
export const STUDIO_MARK = { comics: 'comic', chat: 'chat', stream: 'stream' } as const satisfies Partial<Record<PlaceId, MarkId>>;
export type StudioPlace = keyof typeof STUDIO_MARK;
/** The same marks by product, for the lists of what an account may open ("Your studios"). */
export const PRODUCT_MARK: Readonly<Record<ProductId, MarkId>> = { comic_studio: 'comic', chat_studio: 'chat', stream_studio: 'stream' };
export const isStudioPlace = (id: PlaceId | null): id is StudioPlace => !!id && id in STUDIO_MARK;

/** The mark a screen wears: its studio's (Images stands inside Comic Studio), or else that of the address it is on. */
export const placeMark = (id: PlaceId | null, onComicsHost = isComicsHost()): MarkId =>
  isStudioPlace(id) ? STUDIO_MARK[id] : onComicsHost || id === 'images' ? 'comic' : 'main';

/** The menu's word where no studio is open (the home page, Settings, the legal pages). */
export const NO_PLACE_NAME = 'Studios';

export const placeName = (id: PlaceId | null): string => PLACES.find((place) => place.id === id)?.name ?? NO_PLACE_NAME;

/** The rows an account sees: null means no limits (services/productAccess.ts); staff are never limited. */
export const visiblePlaces = (allowed: ReadonlySet<ProductId> | null, staff = false): readonly Place[] =>
  staff || !allowed ? PLACES : PLACES.filter((place) => !place.product || allowed.has(place.product));

/** App's view for a place this app draws itself. Stream Studio is an app of its own. */
const VIEW_OF: Partial<Record<PlaceId, string>> = { comics: 'dashboard', images: 'images', chat: 'chat', library: 'gallery', models: 'models' };

const PLACE_OF: Readonly<Record<string, PlaceId>> = {
  dashboard: 'comics',
  comicstudio: 'comics',
  editor: 'comics',
  pagestudio: 'comics',
  reader: 'comics',
  images: 'images',
  chat: 'chat',
  gallery: 'library',
  publiccomic: 'library',
  models: 'models'
};

/** The place an App view belongs to. Comic Studio's own address is Comic Studio wherever no other place is open. */
export const placeOfView = (view: string, onComicsHost: boolean): PlaceId | null => PLACE_OF[view] ?? (onComicsHost ? 'comics' : null);

export interface PlaceLink {
  /** Where the row leads: a real address, so a new tab, a copied link and a middle click all work. */
  href: string;
  /** The App view to switch to on a plain click; null: the browser follows the address. */
  view: string | null;
  /** The other address it opens at, when it leaves this one (sign-in is kept per address); null: it stays. */
  away: string | null;
}

export interface PlaceLinkContext {
  signedIn: boolean;
  /** The page's hostname (tests; the current one by default). */
  hostname?: string;
}

const MAIN_HOST = new URL(MAIN_ORIGIN).hostname;

/**
 * Where a place opens from here. A place this address has opens here, with the sign-in the person has here; one it does
 * not have opens at the address that does. Signed out on the main site, Comic Studio is its own home page.
 */
export const placeLink = (id: PlaceId, { signedIn, hostname }: PlaceLinkContext): PlaceLink => {
  const onComics = isComicsHost(hostname);
  if (id === 'stream') {
    const href = streamAppHref('/live');
    if (!href.startsWith('/')) return { href, view: null, away: new URL(href).hostname };
    return onComics ? { href: mainAppUrl(href), view: null, away: MAIN_HOST } : { href, view: null, away: null };
  }
  if (id === 'models') return onComics ? { href: mainAppUrl('/models'), view: null, away: MAIN_HOST } : { href: '/models', view: 'models', away: null };
  if (id === 'comics' && !signedIn) {
    const entry = comicsEntryUrl(hostname);
    if (entry) return { href: entry, view: null, away: COMICS_HOST };
    if (onComics) return { href: '/', view: 'home', away: null };
  }
  const view = VIEW_OF[id]!;
  return { href: `/?view=${view}`, view, away: null };
};

/** A plain left click: anything else (a new tab, a new window, a download) is the browser's. */
export const isPlainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }): boolean =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
