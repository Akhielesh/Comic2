// The Library's comics as the page draws them (components/PublicGallery.tsx): a listing row or a Studio Original, its
// address, its covers and the facts a card says. Everything here reads what the listing already brought; a row's words
// are checked, never trusted (docs/features/public-library.md).
import type { Project } from '../../../types';
import { SHARE_PATH, SLUG_RE } from '../../../shared/comic/publication';
import { isContentRating, type ContentRating } from '../../../shared/comic/safety';
import { isOriginalSlug, originalKeyForSlug, type OriginalKey } from '../../../shared/comic/originals';
import { galleryCardStateOf, getImageUrl } from '../../../services/db';
import type { DiscoveryComic } from '../../../services/libraryDiscovery';
import type { LikeState } from '../../../services/libraryLikes';
import type { ShelfComic } from '../../../services/libraryShelves';
import { knownStyle, pageCountOf, styleNameOf } from '../../../services/libraryStyles';
import { IMAGE_TRANSFORMS } from '../../../services/projectStorage';
import { isPubliclyListed } from '../../../services/publicListing';
import { isStudioV4Project } from '../../../services/studioDeepLink';
import type { StudioOriginalCard } from '../../../services/studioOriginals';
import { supabase } from '../../../services/supabase';
import { originalLook } from './originalLooks';

/** The public bucket that holds published (pub/<key>/…) comic copies. */
const PUBLIC_COMIC_BUCKET = 'comic-assets';

/** A published v4 comic's share slug (server-mirrored onto the listing row), when it has one. */
export const shareSlugOf = (project: Project): string | undefined => {
  const slug = (project.state as unknown as { shareSlug?: unknown } | undefined)?.shareSlug;
  return isStudioV4Project(project) && typeof slug === 'string' && SLUG_RE.test(slug) ? slug : undefined;
};

/** Public URL of a published v4 cover (state.publicCover: an opaque pub/<key>/… path in the public bucket). */
export const publicCoverUrl = (project: Project): string | undefined => {
  const path = (project.state as unknown as { publicCover?: unknown } | undefined)?.publicCover;
  if (!isStudioV4Project(project) || typeof path !== 'string' || !/^pub\/[A-Za-z0-9]{22}\/[A-Za-z0-9._/-]{1,200}$/.test(path) || path.includes('..')) return undefined;
  return supabase.storage.from(PUBLIC_COMIC_BUCKET).getPublicUrl(path).data?.publicUrl || undefined;
};

/** G and PG comics are the kids-friendly ones; an unrated comic is never assumed to be. */
export const isKidsFriendly = (rating: ContentRating | undefined): boolean => rating === 'G' || rating === 'PG';

export interface PublicProject extends Project {
  editorial?: false;
  average_rating?: number;
  review_count?: number;
  isLiked?: boolean;
  /** The rating the publish gate assigned (projects.content_rating, server-set). */
  contentRating?: ContentRating;
  publicOverview?: string;
  /** The published page count and style name, when the row says them well (services/libraryStyles.ts). */
  pageCount?: number;
  styleName?: string;
}
export type LibraryCard = PublicProject | StudioOriginalCard;
/** A Studio Original's card; every other card is a member comic's row. */
export const isOriginalCard = (card: LibraryCard): card is StudioOriginalCard => card.editorial === true;

/**
 * The publish gate's rating of a listing row, honoured only for a real publication: a v4 row
 * carrying its server-mirrored share slug. The column is server-set, but the rest of a row is the
 * owner's, and a row that no longer reads as a publication (say, its studio marker was flipped)
 * shows its art outside the gate — it gets no badge and never counts as kids-friendly.
 */
const gateRatingOf = (row: { content_rating?: unknown; state?: unknown }): ContentRating | undefined =>
  isContentRating(row.content_rating) && shareSlugOf({ state: row.state } as Project) ? row.content_rating : undefined;

const normalizeTimestamp = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = new Date(value).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

/** The cards of the rows a listing query returned. */
export function publicCards(received: Record<string, unknown>[], kidsOnly = false): PublicProject[] {
  // The listing rule again on the client (a backstop), then the card's own shape checks.
  const rows = received.map((row) => ({ ...row, state: galleryCardStateOf(row) }))
    .filter((row: any) => row && typeof row.id === 'string' && typeof row.name === 'string'
      && typeof row.created_at === 'string' && typeof row.updated_at === 'string'
      && isPubliclyListed(row) && !isOriginalSlug(row.state.shareSlug) && (!kidsOnly || isKidsFriendly(gateRatingOf(row)))
      // PUB-3: a series or collection page has its own shelf (SetShelves), never a grid card of its own.
      && !(row.state as { setKind?: unknown }).setKind);
  // No maker on a card, by name or by id: profiles are readable by their owner only, and a publication's "show my
  // name" choice is not on the listing row, so a name here would be wrong or a stand-in id. The listing does not
  // ask for an owner id at all (GALLERY_CARD_SELECT): a card has no use for one.
  return rows.map((row: any): PublicProject => ({
    id: row.id, name: row.name,
    publicOverview: typeof row.publishedOverview === 'string' ? row.publishedOverview.slice(0, 600) : '',
    pageCount: pageCountOf(row.studioPages), styleName: styleNameOf(row.styleCategory),
    createdAt: new Date(row.created_at).getTime(), updatedAt: new Date(row.updated_at).getTime(),
    publishedAt: normalizeTimestamp(row.published_at) ?? normalizeTimestamp(row.state.publishedAt) ?? new Date(row.created_at).getTime(),
    coverImage: typeof row.cover_image_url === 'string' ? row.cover_image_url : undefined,
    state: row.state, isPublic: !!row.is_public,
    likesCount: typeof row.likes_count === 'number' ? row.likes_count : 0,
    viewsCount: typeof row.views_count === 'number' ? row.views_count : 0,
    contentRating: gateRatingOf(row)
  }));
}

export async function hydratePreview(project: PublicProject): Promise<PublicProject> {
  // Never sign or display owner-writable draft images for a v4 publication.
  if (isStudioV4Project(project)) return project;
  const nextProject = structuredClone(project);
  if (!nextProject.coverImage && nextProject.state.coverImageId) {
    nextProject.coverImage = await getImageUrl(nextProject.state.coverImageId, { transform: IMAGE_TRANSFORMS.thumb });
  }
  if (Array.isArray(nextProject.state.panels)) {
    const index = nextProject.state.panels.findIndex((panel) => !panel.imageUrl && !!panel.imageId);
    if (index >= 0) {
      const panel = nextProject.state.panels[index];
      const imageUrl = await getImageUrl(panel.imageId!, { transform: IMAGE_TRANSFORMS.thumb });
      if (imageUrl) nextProject.state.panels[index] = { ...panel, imageUrl };
    }
  }
  if (Array.isArray(nextProject.state.styleVariants)) {
    const index = nextProject.state.styleVariants.findIndex((variant) => !variant.imageUrl && !!variant.imageId);
    if (index >= 0) {
      const variant = nextProject.state.styleVariants[index];
      const imageUrl = await getImageUrl(variant.imageId!, { transform: IMAGE_TRANSFORMS.thumb });
      if (imageUrl) nextProject.state.styleVariants[index] = { ...variant, imageUrl };
    }
  }
  return nextProject;
}

/** The comic's public address part, when it has one. */
export const librarySlug = (card: LibraryCard): string | undefined => (isOriginalCard(card) ? card.slug : shareSlugOf(card));

/**
 * Ordered cover candidates for a comic: the stored cover first, then the first rendered page, then the first style
 * board. A missing or broken cover falls back to the next one; the book icon only appears when a comic has no art.
 * A Comic Studio (v4) comic shows ONLY its public cover (the frozen, safety-cleared pub/ copy): its classic cover
 * fields are owner-writable and never went through the publish gate, so without a public cover the card shows the book
 * icon rather than one of them.
 */
export function coversOf(card: LibraryCard): string[] {
  if (isOriginalCard(card)) return [card.coverImage];
  const out: string[] = [];
  const push = (url?: string | null) => { if (typeof url === 'string' && url.trim()) out.push(url); };
  push(publicCoverUrl(card));
  if (isStudioV4Project(card)) return out;
  push(card.coverImage);
  push(card.state?.coverImageUrl);
  push(card.state?.panels?.find((p) => p.imageUrl)?.imageUrl);
  push(card.state?.styleVariants?.find((v) => v.imageUrl)?.imageUrl);
  return Array.from(new Set(out));
}

/** An Original's technique, or the style its row names. */
export const styleOf = (card: LibraryCard): string | undefined => (isOriginalCard(card) ? originalLook(card.slug)?.label : card.styleName);
/** Landscape art sits whole inside its frame; the rest fills it. */
export const isLandscape = (card: LibraryCard): boolean => isOriginalCard(card) && !!originalLook(card.slug)?.landscape;
/**
 * The Originals whose portrait cover is not the usual 2:3, as measured from the files: the featured comic's frame takes the
 * cover's own shape before the picture arrives, so the art always fills it and nothing is cut.
 */
const COVER_SHAPE: Partial<Record<OriginalKey, string>> = { fox: '4/5', 'table-nine': '40/63' };
export const coverShapeOf = (card: LibraryCard): string | undefined => {
  const key = isOriginalCard(card) ? originalKeyForSlug(card.slug) : undefined;
  return key && COVER_SHAPE[key];
};
export const pagesText = (count: number): string => (count === 1 ? '1 page' : `${count} pages`);

/** The day a card says it came out. */
export const dateText = (card: LibraryCard): string =>
  new Date(card.publishedAt || card.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** What a shelf's card says under its title: pages and style; without either, the day it came out. */
export function factsOf(card: LibraryCard): string[] {
  const style = styleOf(card);
  const facts = [...(card.pageCount ? [pagesText(card.pageCount)] : []), ...(style ? [style] : [])];
  return facts.length ? facts : [dateText(card)];
}

/** Where a card's cover goes (its share page, at the saved page when there is one), and what the link says. */
export const readHref = (card: LibraryCard, resume?: number): string => {
  const slug = librarySlug(card);
  return slug ? SHARE_PATH(slug) + (resume ? '?p=' + resume : '') : `/?view=read&id=${encodeURIComponent(card.id)}`;
};
export const readName = (card: LibraryCard, resume?: number): string => (resume ? `Continue ${card.name} from page ${resume}` : `Read ${card.name}`);

/** A card as the shelves see it (services/libraryShelves.ts). */
export const shelfComicOf = (card: LibraryCard): ShelfComic<LibraryCard> => ({
  key: card.id, slug: librarySlug(card), original: isOriginalCard(card), kids: isKidsFriendly(card.contentRating), style: knownStyle(styleOf(card)),
  hasCover: coversOf(card).length > 0, publishedAt: card.publishedAt || card.createdAt, card
});

/**
 * The one creator key the Library can know without a user id: the Studio Originals share one public byline, so
 * Discover can keep them from taking every pick. A member comic carries none (see publicCards).
 */
const ORIGINALS_CREATOR = 'studio-originals';

export function discoveryComic(card: LibraryCard, like: LikeState): DiscoveryComic | null {
  const slug = librarySlug(card);
  return slug ? {
    slug, title: card.name, overview: card.publicOverview ?? '', owner: isOriginalCard(card) ? ORIGINALS_CREATOR : undefined,
    rating: card.contentRating, likes: like.count, publishedAt: card.publishedAt || card.createdAt, liked: like.liked
  } : null;
}
