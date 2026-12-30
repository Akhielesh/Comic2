import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Baby, BookOpen, Check, Eye, Heart, Search, X } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useLibraryReadingProgress } from './useLibraryReadingProgress';
import { Project } from '../types';
import { GALLERY_CARD_SELECT, GALLERY_PAGE_SIZE, galleryCardStateOf, getImageUrl, getProjectLikeMap, toggleProjectLike } from '../services/db';
import { useAuth } from '../contexts/AuthContext';
import { IMAGE_TRANSFORMS } from '../services/projectStorage';
import { isComicsHost } from '../services/productHost';
import { isStudioV4Project } from '../services/studioDeepLink';
import { SLUG_RE, SHARE_PATH } from '../shared/comic/publication';
import { isContentRating, type ContentRating } from '../shared/comic/safety';
import { RatingBadge } from './comicstudio/safety/RatingBadge';
import { SmartImage } from './common/SmartImage';
import { cn } from '../lib/utils';
import { CHIP, CHIP_VARIANT, FOCUS_RING, RADIUS_CONTROL } from './chat/studioDesign';
import { Button } from './ds/Button';
import { Segmented } from './ds/Segmented';
import { Skeleton } from './ds/Skeleton';
import { useComicTheme } from './comicstudio/useComicTheme';
import { clearLibraryReads, GUEST_LIBRARY_HISTORY_KEY, libraryPicks, libraryReads, LIBRARY_HISTORY_CHANGED, MEMBER_ORIGINALS_HISTORY_PREFIX, mergeLibraryReads, type DiscoveryComic } from '../services/libraryDiscovery';
import { flipLike, likeOf, seedLikes, settleLike, uniqueCards, withLike, type LikeMap, type LikeState } from '../services/libraryLikes';
import { loadStudioOriginals, type StudioOriginalCard } from '../services/studioOriginals';
import { LOOK_ACTIONS, originalDesign, originalLook, pendingUseLook } from './comicstudio/library/originalLooks';
import { useComposedPagesCaps, useSeenOnce } from './comicstudio/library/useComposedPagesCaps';
import { lazyImportWithRetry } from '../services/lazyImportWithRetry';
import { isOriginalSlug } from '../shared/comic/originals';
import { filterPublicListing, isPubliclyListed } from '../services/publicListing';
import { SAMPLE_COVER_URL, SAMPLE_LOOKS } from './comicstudio/library/sampleArt';
import { ComicSampleReader } from './comicshost/ComicSampleReader';
import { SetShelves } from './comicstudio/library/SetShelves';
import { ComingSoonShelf } from './comicstudio/library/ComingSoonShelf';
import './comicshost/comicsLanding.css';
import './publicGallery.css';

// "Use this look" (STY-5): the sheet that asks where the look goes loads on the first tap (it carries no adoption rules).
const UseLookSheet = lazyImportWithRetry(() => import('./comicstudio/style/UseLookSheet'));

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

/**
 * The publish gate's rating of a listing row, honoured only for a real publication: a v4 row
 * carrying its server-mirrored share slug. The column is server-set, but the rest of a row is the
 * owner's, and a row that no longer reads as a publication (say, its studio marker was flipped)
 * shows its art outside the gate — it gets no badge and never counts as kids-friendly.
 */
const gateRatingOf = (row: { content_rating?: unknown; state?: unknown }): ContentRating | undefined =>
    isContentRating(row.content_rating) && shareSlugOf({ state: row.state } as Project) ? row.content_rating : undefined;

/**
 * Ordered cover candidates for a comic: the stored cover first, then the first
 * rendered page, then the first style board. SmartImage walks this list so a
 * missing OR broken cover URL falls back to the first page rather than a
 * "no image" icon — the icon only appears when a comic truly has no art yet.
 * A Comic Studio (v4) comic shows ONLY its public cover (the frozen, safety-cleared pub/ copy):
 * its classic cover fields are owner-writable and never went through the publish gate, so
 * without a public cover the card shows the book icon rather than one of them.
 */
const coverCandidates = (project: Project): string[] => {
    const out: string[] = [];
    const push = (url?: string | null) => { if (typeof url === 'string' && url.trim()) out.push(url); };
    push(publicCoverUrl(project));
    if (isStudioV4Project(project)) return out;
    push(project.coverImage);
    push(project.state?.coverImageUrl);
    push(project.state?.panels?.find((p) => p.imageUrl)?.imageUrl);
    push(project.state?.styleVariants?.find((v) => v.imageUrl)?.imageUrl);
    return Array.from(new Set(out));
};

interface PublicGalleryProps {
    onReadComic: (projectId: string) => void;
    onUseOriginalLook?: (slug: string) => void;
    /**
     * "Use this look" in one of the signed-in reader's comics (STY-5): App opens that comic and the look is adopted there,
     * free, with Undo. Without it (and signed out) the card offers "Start a comic like this" alone.
     */
    onUseLookIn?: (slug: string, projectId: string) => void;
    /**
     * "Use this page design" (LAY-5): New comic with the book's page design, layouts and page shape. Signed-in readers
     * with composed pages on only (the caps are read once, on demand); absent otherwise.
     */
    onUseOriginalDesign?: (slug: string) => void;
    /** The reader's comics as App holds them (never fetched here); null while they load. */
    myComics?: readonly Project[] | null;
    /** Kept for its callers; the page has no Back button (the header's lockup goes home). */
    onBack?: () => void;
    /** Asked when a signed-in-only action is attempted without an account (kept for its callers; visitors see no such action). */
    onRequireAuth?: () => void;
}

interface PublicProject extends Project {
    editorial?: false;
    average_rating?: number;
    review_count?: number;
    isLiked?: boolean;
    /** The rating the publish gate assigned (projects.content_rating, server-set). */
    contentRating?: ContentRating;
    publicOverview?: string;
}

type LibraryCard = PublicProject | StudioOriginalCard;
const librarySlug = (card: LibraryCard) => 'state' in card ? shareSlugOf(card) : card.slug;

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

type GallerySort = 'discovery' | 'trending' | 'recent';
type SampleStory = 'paper-boat' | 'last-tram';
const SAMPLES = [
    { id: 'last-tram' as const, title: 'The Last Tram', note: 'One last ride through a city after dark.', image: '/assets/comic-sample/last-tram-page-1-480.webp', detail: 'A city story · 2 pages' },
    { id: 'paper-boat' as const, title: 'The Paper Boat', note: 'A small boat. A big adventure for Mira and Biscuit.', image: SAMPLE_COVER_URL, detail: 'An everyday adventure · 2 pages' }
];
const sampleFromLocation = (): SampleStory | null => {
    const value = new URLSearchParams(window.location.search).get('sample');
    return value === 'paper-boat' || value === 'last-tram' ? value : null;
};
const libraryHref = (sample?: SampleStory) => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'gallery');
    url.searchParams.delete('id');
    if (sample) url.searchParams.set('sample', sample);
    else url.searchParams.delete('sample');
    url.hash = '';
    return `${url.pathname}${url.search}${url.hash}`;
};
const plainClick = (event: React.MouseEvent<HTMLAnchorElement>) =>
    !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0;
// ilike is a structured PostgREST filter; escape SQL LIKE metacharacters so the input is literal.
const literalLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');
// Only schema failures may fall back to creation-date ordering; network failures stay retryable.
const isMissingGalleryColumn = (failure: { code?: string }) =>
    failure.code === '42703' || failure.code === 'PGRST204';
/**
 * Search, sort and the Kids-friendly filter appear only once the Library holds more than this many comics:
 * with a handful, every comic is already on screen and the tools would only add clutter.
 */
export const LIBRARY_TOOLS_MIN = 6;
/**
 * With this many comics or fewer (and no tools, filter or further pages) a cover grid would leave most of its row
 * empty, so each comic is a wide card instead: the cover beside its title, date and a read link, the shape of the
 * Studio samples below it.
 */
export const LIBRARY_FEW_MAX = 2;

async function hydratePreview(project: PublicProject): Promise<PublicProject> {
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

const DISCOVERY_SELECT = GALLERY_CARD_SELECT + ',publishedOverview:state->overview';

function publicCards(received: Record<string, unknown>[], kidsOnly = false): PublicProject[] {
    // The same rule again on the client (a backstop), then the card's own shape checks.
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
        publicOverview: typeof row.publishedOverview === 'string' ? row.publishedOverview.slice(0,600) : '',
        createdAt: new Date(row.created_at).getTime(), updatedAt: new Date(row.updated_at).getTime(),
        publishedAt: normalizeTimestamp(row.published_at) ?? normalizeTimestamp(row.state.publishedAt) ?? new Date(row.created_at).getTime(),
        coverImage: typeof row.cover_image_url === 'string' ? row.cover_image_url : undefined,
        state: row.state, isPublic: !!row.is_public,
        likesCount: typeof row.likes_count === 'number' ? row.likes_count : 0,
        viewsCount: typeof row.views_count === 'number' ? row.views_count : 0,
        contentRating: gateRatingOf(row)
    }));
}

/**
 * The one creator key the Library can know without a user id: the Studio Originals share one public byline, so
 * Discover can keep them from taking every pick. A member comic carries none (see publicCards).
 */
const ORIGINALS_CREATOR = 'studio-originals';
const NO_LIKES: LikeState = { liked: false, count: 0 };
const EMPTY_LIKES: LikeMap = new Map();

function discoveryComic(project: LibraryCard, like: LikeState): DiscoveryComic | null {
    const slug = librarySlug(project);
    return slug ? {slug, title:project.name, overview:project.publicOverview ?? '', owner:project.editorial ? ORIGINALS_CREATOR : undefined,
        rating:project.contentRating, likes:like.count, publishedAt:project.publishedAt || project.createdAt,
        liked:like.liked} : null;
}

export const PublicGallery: React.FC<PublicGalleryProps> = ({ onReadComic, onRequireAuth, onUseOriginalLook, onUseLookIn, onUseOriginalDesign, myComics = null }) => {
    const { user, loading: authLoading } = useAuth();
    // "Use this page design" (LAY-5): the caps are read once an Original's look actions come into view (not on a Library
    // of community comics, nor for rows never scrolled to), and once per account per page session.
    const designWanted = !!user && !!onUseOriginalDesign;
    const [watchDesignRow, designRowSeen] = useSeenOnce<HTMLDivElement>();
    const composedPages = useComposedPagesCaps(user?.id, designWanted && designRowSeen);
    const canUseDesign = designWanted && composedPages;
    // "Use this look": which book's sheet is open, and the button it sits on (focus goes back there when it closes).
    const [useLook, setUseLook] = useState<{ slug: string; title: string; anchor: HTMLElement | null } | null>(null);
    const useLookAnchor = useMemo(() => ({ current: useLook?.anchor ?? null }), [useLook]);
    const canUseLook = !!user && !!onUseLookIn && !!onUseOriginalLook;
    // An End card's "Use this look" (`/?view=gallery&uselook=<slug>`): read once, then opened on that book's card.
    const [askedUseLook, setAskedUseLook] = useState<string | null>(null);
    useEffect(() => { const slug = pendingUseLook(); if (slug) setAskedUseLook(slug); }, []);
    const owner = user?.id ?? null;
    const [historyVersion, setHistoryVersion] = useState(0);
    const [catalogVersion, setCatalogVersion] = useState(0);
    const progress = useLibraryReadingProgress(authLoading ? null : owner);
    const cloud = progress.current?.data;
    // A guest's places live in this tab. A member's are synced; while sync is on, the tab also lends the places in the
    // Studio Originals that the account could not save yet (comic_reader_library_originals.sql), the newest place winning.
    // Only places recorded under the account's current consent epoch count, so a clear or opt-out anywhere retires them.
    const reads = useMemo(() => {
        if (authLoading) return [];
        if (!owner) return libraryReads();
        const synced = cloud?.reads ?? [];
        return cloud?.enabled && cloud.epoch
            ? mergeLibraryReads(synced, libraryReads(Date.now(), { owner, epoch: cloud.epoch }).filter(read => isOriginalSlug(read.slug)))
            : synced;
    }, [authLoading, owner, cloud, historyVersion]);
    useEffect(() => {
        const reload = () => setHistoryVersion(n => n + 1);
        const pageShown = (event: PageTransitionEvent) => {
            reload();
            if (event.persisted) setCatalogVersion(n => n + 1);
        };
        const storageChanged = (event: StorageEvent) => {
            if (!event.key || event.key === GUEST_LIBRARY_HISTORY_KEY || event.key.startsWith(MEMBER_ORIGINALS_HISTORY_PREFIX)) reload();
        };
        window.addEventListener('pageshow', pageShown);
        window.addEventListener('storage', storageChanged);
        window.addEventListener(LIBRARY_HISTORY_CHANGED, reload);
        return () => {
            window.removeEventListener('pageshow', pageShown);
            window.removeEventListener('storage', storageChanged);
            window.removeEventListener(LIBRARY_HISTORY_CHANGED, reload);
        };
    }, []);
    const { theme } = useComicTheme(); // Paper is the comics address's look; on the main site this page is as light as the rest
    const [projects, setProjects] = useState<PublicProject[]>([]);
    const [originals, setOriginals] = useState<StudioOriginalCard[]>([]);
    const [originalsFailed, setOriginalsFailed] = useState(false);
    const [originalsRefresh, setOriginalsRefresh] = useState(0);
    useEffect(() => {
        let active = true;
        setOriginals([]);
        setOriginalsFailed(false);
        void loadStudioOriginals().then(cards => { if (active) setOriginals(cards); })
          .catch(() => { if (active) setOriginalsFailed(true); });
        return () => { active = false; };
    }, [catalogVersion, originalsRefresh]);
    const [listingOwner, setListingOwner] = useState<string | null | undefined>(undefined);
    const [earlierReading, setEarlierReading] = useState<PublicProject[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    /** The listing request that failed: its first page (nothing listed) or a later one (the first pages stay). */
    const [loadFailure, setLoadFailure] = useState<'first' | 'more' | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [nextOffset, setNextOffset] = useState(0);
    const [filter, setFilter] = useState<GallerySort>('discovery');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    const [kidsOnly, setKidsOnly] = useState(false);
    // PUB-3: "Issue 2 · Moon Pirates" on an issue's card, from the public series rows the shelves load.
    const [issueLabel, setIssueLabel] = useState<Map<string, string>>(() => new Map());
    // The set shelves ask once, after the first page of comics has arrived (a Library with no comics has no sets: a set
    // page lists published comics), and stay: a new sort or filter never asks again.
    const [shelvesOn, setShelvesOn] = useState(false);
    const [likeBusy, setLikeBusy] = useState<Record<string, boolean>>({});
    const [likeError, setLikeError] = useState<string | null>(null);
    // One like record per comic for the signed-in account (services/libraryLikes.ts): the listing, earlier reading and
    // the ranked picks all read it, and every like writes it, so a heart never disagrees between two copies of a comic.
    const [likeBook, setLikeBook] = useState<{ owner: string | null; map: LikeMap }>(() => ({ owner, map: EMPTY_LIKES }));
    const likeMap = likeBook.owner === owner ? likeBook.map : EMPTY_LIKES;
    const likesInFlight = useRef(new Set<string>());
    const likeOwner = useRef(owner);
    likeOwner.current = owner;
    /** Change the account's like record; a change for an account that is no longer the one signed in is dropped. */
    const updateLikes = useCallback((forOwner: string | null, change: (map: LikeMap) => LikeMap) => {
        setLikeBook((previous) => {
            if (previous.owner === forOwner) {
                const map = change(previous.map);
                return map === previous.map ? previous : { owner: forOwner, map };
            }
            return forOwner === likeOwner.current ? { owner: forOwner, map: change(EMPTY_LIKES) } : previous;
        });
    }, []);
    const [sample, setSample] = useState<SampleStory | null>(sampleFromLocation);
    /** Comics the current view lists in all (the database's count less any the client dropped); null until known. */
    const [total, setTotal] = useState<number | null>(null);
    /** Comics the whole Library lists (no search, no filter); null until the first unfiltered page arrives. */
    const [libraryTotal, setLibraryTotal] = useState<number | null>(null);
    const dropped = useRef(0);
    const requestGeneration = useRef(0);
    const effectiveSort = useRef<'likes_count' | 'created_at'>('likes_count');
    const pageBusy = useRef(false);
    const sampleTitle = useRef<HTMLHeadingElement>(null);
    const libraryTitle = useRef<HTMLHeadingElement>(null);
    const previousSample = useRef<SampleStory | null>(null);
    const sampleReturnScroll = useRef(0);
    const sampleTrigger = useRef<HTMLAnchorElement | null>(null);
    const newResults = useRef<HTMLLIElement | null>(null);
    const focusNextPage = useRef(false);
    const previousLength = useRef(0);
    const nextFocusId = useRef<string | undefined>(undefined);

    useEffect(() => {
        const timeout = window.setTimeout(() => setQuery(search.trim()), 300);
        return () => window.clearTimeout(timeout);
    }, [search]);

    useEffect(() => {
        const sync = () => setSample(sampleFromLocation());
        window.addEventListener('popstate', sync);
        return () => window.removeEventListener('popstate', sync);
    }, []);

    useEffect(() => {
        if (sample) {
            previousSample.current = sample;
            sampleTitle.current?.focus({ preventScroll: true });
        } else if (previousSample.current) {
            previousSample.current = null;
            const frame = window.requestAnimationFrame(() => {
                (sampleTrigger.current ?? libraryTitle.current)?.focus({ preventScroll: true });
                window.scrollTo({ top: sampleReturnScroll.current, behavior: 'instant' });
            });
            return () => window.cancelAnimationFrame(frame);
        }
    }, [sample]);

    const navigateSample = (event: React.MouseEvent<HTMLAnchorElement>, story: SampleStory | null) => {
        if (!plainClick(event)) return;
        event.preventDefault();
        if (story) {
            sampleTrigger.current = event.currentTarget;
            sampleReturnScroll.current = window.scrollY;
        }
        // A new entry of the Library's own, starting empty: it never carries App's record of what lies under the
        // Library's entry (services/appHistory.ts), so App's My comics never takes it for that entry.
        window.history.pushState({}, '', libraryHref(story ?? undefined));
        setSample(story);
        if (story) window.scrollTo({ top: 0, behavior: 'instant' });
    };

    const fetchPage = useCallback(async (offset: number, generation: number) => {
        if (generation !== requestGeneration.current || pageBusy.current) return;
        pageBusy.current = true;
        setLoadFailure(null);
        if (offset === 0) setLoading(true);
        else setLoadingMore(true);
        try {
            const cards = (order: 'likes_count' | 'created_at') => {
                // The listing rule (services/publicListing.ts) runs in the database: hidden comics never download.
                // The first page also asks for the count, so "N comics" counts every listed comic, not one page.
                let request = filterPublicListing(supabase.from('projects').select(DISCOVERY_SELECT, offset === 0 ? { count: 'exact' } : undefined));
                if (query) request = request.ilike('name', `%${literalLike(query)}%`);
                if (kidsOnly) request = request.in('content_rating', ['G', 'PG']);
                // A deterministic secondary key prevents equal-score/date rows changing pages.
                return request.order(order, { ascending: false, nullsFirst: false })
                    .order('id', { ascending: true }).range(offset, offset + GALLERY_PAGE_SIZE - 1);
            };
            let result = await cards(effectiveSort.current);
            if (generation !== requestGeneration.current) return;
            if (result.error && effectiveSort.current === 'likes_count' && isMissingGalleryColumn(result.error)) {
                effectiveSort.current = 'created_at';
                result = await cards('created_at');
            }
            if (result.error) throw result.error;
            if (generation !== requestGeneration.current) return;
            const received = (result.data ?? []) as unknown as Record<string, unknown>[];
            const mapped = publicCards(received, kidsOnly);
            const [hydrated, likedIds] = await Promise.all([
                Promise.all(mapped.map(hydratePreview)),
                user?.id ? getProjectLikeMap(mapped.map((project) => project.id), owner ?? undefined).catch(() => ({} as Record<string, boolean>)) : Promise.resolve({} as Record<string, boolean>)
            ]);
            if (generation !== requestGeneration.current) return;
            setListingOwner(owner);
            if (offset > 0) nextFocusId.current = mapped[0]?.id;
            const page = hydrated.map((project) => ({ ...project, isLiked: !!likedIds[project.id] }));
            updateLikes(owner, (map) => seedLikes(map, page, likesInFlight.current));
            setProjects((previous) => offset === 0 ? page : [...previous, ...page.filter((project) => !previous.some((p) => p.id === project.id))]);
            setHasMore(received.length === GALLERY_PAGE_SIZE);
            setNextOffset(offset + received.length);
            if (offset === 0) dropped.current = 0;
            dropped.current += received.length - mapped.length;
            const counted = typeof (result as { count?: unknown }).count === 'number' ? (result as { count: number }).count : null;
            const listed = offset === 0
                ? (counted !== null ? Math.max(mapped.length, counted - dropped.current) : received.length < GALLERY_PAGE_SIZE ? mapped.length : null)
                : undefined;
            if (listed !== undefined) {
                setTotal(listed);
                if (!query && !kidsOnly && listed !== null) setLibraryTotal(listed);
            } else setTotal((previous) => previous === null ? null : Math.max(0, previous - (received.length - mapped.length)));
        } catch {
            if (generation === requestGeneration.current) setLoadFailure(offset === 0 ? 'first' : 'more');
        } finally {
            if (generation === requestGeneration.current) {
                pageBusy.current = false;
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [query, kidsOnly, user?.id, updateLikes]);

    useEffect(() => {
        const generation = ++requestGeneration.current;
        pageBusy.current = false;
        setLikeError(null);
        // A heart stays busy across a new sort or filter: its like belongs to the comic's one record, not to this listing.
        effectiveSort.current = filter === 'recent' ? 'created_at' : 'likes_count';
        setProjects([]);
        setListingOwner(undefined);
        setEarlierReading([]);
        setHasMore(false);
        setNextOffset(0);
        setTotal(null);
        focusNextPage.current = false;
        void fetchPage(0, generation);
        return () => { requestGeneration.current += 1; };
    }, [filter, fetchPage, catalogVersion]);

    // Older reads may no longer be on the first grid page. Revalidate their slugs through exactly
    // the public listing query; local history never supplies a title, cover or private capability.
    useEffect(() => {
        let cancelled = false;
        setEarlierReading([]);
        if (filter !== 'discovery' || query || kidsOnly || !hasMore || (!reads.length && !owner) || listingOwner !== owner) return;
        const missing = reads.map(row => row.slug).filter(slug => !isOriginalSlug(slug) && !projects.some(project => shareSlugOf(project) === slug));
        void (async () => {
            const publicSeedCards = async (column: 'id' | 'state->>shareSlug', values: string[]) => {
                if (!values.length) return [];
                const { data, error } = await filterPublicListing(supabase.from('projects').select(DISCOVERY_SELECT))
                    .in(column, values).limit(values.length);
                return !error && data ? publicCards(data as unknown as Record<string,unknown>[]) : [];
            };
            try {
                const memberLikes = async () => {
                    if (!owner) return [];
                    const { data } = await supabase.from('project_likes').select('project_id').eq('user_id',owner)
                        .order('created_at',{ascending:false}).limit(12);
                    const ids = (data ?? []).map(row => row.project_id).filter((id): id is string =>
                        typeof id === 'string' && !projects.some(project => project.id === id));
                    return (await publicSeedCards('id',ids)).map(card => ({...card,isLiked:true}));
                };
                const [pastReads, pastLikes] = await Promise.all([publicSeedCards('state->>shareSlug',missing), memberLikes()]);
                // A comic both liked and partly read arrives twice: keep one card, liked. A read that is not among the
                // recent likes asks for its own like state, so its heart is right before anyone taps it.
                const liked = new Set(pastLikes.map(card => card.id));
                const unknown = pastReads.map(card => card.id).filter(id => !liked.has(id));
                const readLikes = owner && unknown.length
                    ? await getProjectLikeMap(unknown, owner).catch(() => ({} as Record<string, boolean>))
                    : {} as Record<string, boolean>;
                const cards = uniqueCards([...pastLikes, ...pastReads.map(card => ({ ...card, isLiked: liked.has(card.id) || !!readLikes[card.id] }))]);
                if (!cancelled) {
                    updateLikes(owner, map => seedLikes(map, cards, likesInFlight.current));
                    setEarlierReading(cards);
                }
            } catch { /* The rest of the Library stays available. */ }
        })();
        return () => { cancelled = true; };
    }, [filter,query,kidsOnly,hasMore,reads,projects,owner,listingOwner,updateLikes]);

    useEffect(() => {
        if (!loadingMore && focusNextPage.current && projects.length > previousLength.current) {
            newResults.current?.querySelector<HTMLAnchorElement>('a')?.focus();
            focusNextPage.current = false;
        }
    }, [projects, loadingMore]);

    const loadMore = () => {
        previousLength.current = projects.length;
        focusNextPage.current = true;
        void fetchPage(nextOffset, requestGeneration.current);
    };
    useEffect(() => { if (!loading && !loadFailure && projects.length > 0) setShelvesOn(true); }, [loading, loadFailure, projects.length]);
    const clearFilters = () => { setSearch(''); setQuery(''); setKidsOnly(false); };
    const discoveryActive = filter === 'discovery' && !query && !search.trim() && !kidsOnly && !authLoading && listingOwner === owner;
    const visibleOriginals = useMemo(() => {
        const term = query.toLocaleLowerCase();
        return originals.filter(card => {
            if (kidsOnly && !isKidsFriendly(card.contentRating)) return false;
            if (!term) return true;
            const look = originalLook(card.slug);
            const fields = [card.name, look?.label, look?.format, look?.brief, `${card.pageCount} pages`];
            return fields.some(value => value?.toLocaleLowerCase().includes(term));
        });
    }, [originals, query, kidsOnly]);
    const ranked = useMemo(() => {
        if (!discoveryActive) return [];
        const toComic = (rows: LibraryCard[]) => rows.map(row => discoveryComic(row, row.editorial ? NO_LIKES : likeOf(likeMap, row)))
            .filter((c): c is DiscoveryComic => !!c);
        return libraryPicks(toComic([...originals, ...projects.slice(0,GALLERY_PAGE_SIZE)]),reads,toComic(earlierReading));
    }, [discoveryActive,originals,projects,reads,earlierReading,likeMap]);
    const picks = new Map(ranked.map(pick => [pick.slug,pick]));
    const catalog = new Map([...earlierReading,...projects,...originals].map(project => [librarySlug(project),project]));
    const visibleProjects = listingOwner === owner ? projects : [];
    const rankedProjects = ranked.flatMap(pick => catalog.get(pick.slug) ?? []);
    const merged: LibraryCard[] = [...visibleOriginals, ...visibleProjects];
    if (filter === 'recent') merged.sort((a,b) => b.createdAt-a.createdAt);
    if (filter === 'trending') merged.sort((a,b) => (b.likesCount ?? 0)-(a.likesCount ?? 0));
    const filteredProjects = [...rankedProjects,...merged.filter(project => !picks.has(librarySlug(project) ?? ''))]
      .filter(project => !kidsOnly || isKidsFriendly(project.contentRating));
    const isSearching = search.trim() !== query;
    const filtering = !!query || !!search.trim() || kidsOnly;
    const showSamples = !filtering;
    // A small Library shows its comics and nothing else: no search box, sort or filter until it has enough
    // comics for them to help (and never while the size is unknown, so the tools do not flash in and out).
    const showTools = filtering || originals.length > 0 || (libraryTotal !== null && libraryTotal > LIBRARY_TOOLS_MIN);
    // An empty Library shows no comics section at all (no empty shelf, no "0 comics"): the samples stay.
    const loadNotice = loadFailure === 'first' ? 'The Library could not be loaded.' : loadFailure === 'more' ? 'The next comics could not be loaded. Your place is saved.' : null;
    // Nothing came back at all, neither the comics nor the Studio Originals: one notice and one Try again for both.
    const nothingLoaded = loadFailure === 'first' && originalsFailed;
    const retryLoad = () => {
        if (nothingLoaded) setOriginalsRefresh(n => n + 1);
        void fetchPage(nextOffset, requestGeneration.current);
    };
    const showComics = loading || loadingMore || filtering || hasMore || !!loadNotice || originalsFailed || filteredProjects.length > 0;
    const shownCount = total === null ? filteredProjects.length : total + visibleOriginals.length;
    const few = !showTools && !hasMore && filteredProjects.length > 0 && filteredProjects.length <= LIBRARY_FEW_MAX;
    const countText = loading || isSearching ? 'Finding your next read…'
        : loadNotice && filteredProjects.length === 0 ? 'Comics are temporarily unavailable.'
        : `${shownCount} ${shownCount === 1 ? 'comic' : 'comics'}${query ? ` for “${query}”` : ''}`;

    // A like reads and writes the comic's one record, wherever its card came from (the listing, earlier reading, a
    // pick), so the heart and count change on every copy and a second tap undoes the like instead of repeating it.
    const toggleLike = async (project: PublicProject) => {
        if (!user) { onRequireAuth?.(); return; }
        if (likesInFlight.current.has(project.id)) return;
        const forOwner = owner;
        const before = likeOf(likeMap, project);
        likesInFlight.current.add(project.id);
        setLikeError(null);
        setLikeBusy((previous) => ({ ...previous, [project.id]: true }));
        updateLikes(forOwner, (map) => withLike(map, project.id, flipLike(before)));
        try {
            // No owner id travels with a Library card; the like finds the comic's owner itself, for their notification.
            const result = await toggleProjectLike(project.id, undefined, user.id);
            updateLikes(forOwner, (map) => withLike(map, project.id, settleLike(before, result.liked)));
        } catch {
            updateLikes(forOwner, (map) => withLike(map, project.id, before));
            if (forOwner === likeOwner.current) setLikeError(`Your like for “${project.name}” could not be saved. Please try again.`);
        } finally {
            likesInFlight.current.delete(project.id);
            setLikeBusy((previous) => ({ ...previous, [project.id]: false }));
        }
    };

    useEffect(() => {
        if (!askedUseLook || authLoading) return;
        if (!canUseLook) { setAskedUseLook(null); return; }
        const card = originals.find(c => c.slug === askedUseLook);
        if (!card) { if (originalsFailed) setAskedUseLook(null); return; }
        if (loading) return;
        const anchor = Array.from(document.querySelectorAll<HTMLElement>('[data-use-look]')).find(el => el.dataset.useLook === card.slug) ?? null;
        anchor?.scrollIntoView?.({ block: 'center' });
        anchor?.focus({ preventScroll: true });
        setUseLook({ slug: card.slug, title: card.name, anchor });
        setAskedUseLook(null);
    }, [askedUseLook, authLoading, canUseLook, originals, originalsFailed, loading]);

    const comicsSection = showComics && (
        <section aria-labelledby="library-community-title" className="library-community" aria-busy={loading || isSearching || loadingMore}>
            <div className="library-section-heading"><h2 id="library-community-title">{showTools && discoveryActive ? 'Find your next read' : 'New comics'}</h2>
                <span>Made in Comic Studio</span></div>
            {showTools && <>
                <form role="search" className="library-search-form" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); }}>
                    <label className="library-search-field"><Search aria-hidden /><span className="sr-only">{originals.length ? 'Search titles, art styles and formats' : 'Search comic titles'}</span><input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} placeholder={originals.length ? 'Search titles, styles or formats' : 'Search comic titles'} /></label>
                    {search && <button type="button" className={cn('library-clear-search', FOCUS_RING)} aria-label="Clear search" onClick={() => { setSearch(''); setQuery(''); }}><X aria-hidden /></button>}
                    {/* Below 360 px the label steps aside and the button is the magnifier alone; its name stays "Search". */}
                    <Button type="submit" variant="outline" className="library-search-submit" aria-label="Search"><Search aria-hidden className="library-search-submit-icon" /><span className="library-search-submit-label">Search</span></Button>
                </form>
                <div className="library-toolbar">
                    <Segmented<GallerySort> className="library-sort" label="Sort the Library" value={filter} onChange={setFilter} options={[{ value: 'discovery', label: 'Discover' }, { value: 'trending', label: 'Trending' }, { value: 'recent', label: 'Recent' }]} />
                    <Button type="button" variant="outline" aria-pressed={kidsOnly} onClick={() => setKidsOnly((value) => !value)} title="Only published comics rated G or PG by the publish check" className="library-kids">{kidsOnly ? <Check aria-hidden /> : <Baby aria-hidden />} Kids-friendly (G/PG)</Button>
                    {(query || kidsOnly) && <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={clearFilters}>Clear filters</button>}
                </div>
            </>}
            <p className={cn('library-results-count', !showTools && 'sr-only')} role="status" aria-live="polite">{countText}</p>
            {originalsFailed && !nothingLoaded && <div role="status" className="library-inline-error"><p>Studio Originals could not be loaded.</p><Button type="button" variant="outline" size="sm" onClick={() => setOriginalsRefresh(n => n + 1)}>Try Originals again</Button></div>}
            {likeError && <p className="library-inline-error" role="alert">{likeError}</p>}
            {loading ? (
                <div aria-label="Loading the Library" className="library-grid" aria-busy="true">{Array.from({ length: showTools ? 8 : 2 }, (_, index) => <div key={index}><Skeleton className="library-cover" /><Skeleton shape="text" className="mt-3 w-3/4" /><Skeleton shape="text" className="mt-2 w-1/2" /></div>)}</div>
            ) : (
                <>
                    {filteredProjects.length > 0 && <ul className="library-grid" data-layout={few ? 'few' : undefined}>
                        {filteredProjects.map((project) => {
                            const covers = project.editorial ? [project.coverImage] : coverCandidates(project);
                            const slug = librarySlug(project);
                            const look = project.editorial ? originalLook(project.slug) : undefined;
                            const pick = slug ? picks.get(slug) : undefined;
                            const resume = pick?.resumePage;
                            const why = pick?.reason && (showTools || resume || pick.reason.startsWith('Because you')) ? pick.reason : '';
                            const like = project.editorial ? NO_LIKES : likeOf(likeMap, project);
                            const likes = like.count;
                            // Every cover is the same 2:3 frame, so a row's titles line up; landscape art sits whole inside it.
                            const cover = <div className="library-cover" data-orientation={look?.landscape ? 'landscape' : undefined}><SmartImage src={covers[0]} fallbackSources={covers.slice(1)} alt="" className={cn('h-full w-full', look?.landscape ? 'object-contain' : 'object-cover')} containerClassName="w-full h-full" fallbackIcon={<BookOpen aria-hidden className="size-10" />} />{project.contentRating && <div className="library-rating"><RatingBadge rating={project.contentRating} onArt /></div>}{!few && <span className="library-cover-read" aria-hidden>{resume ? 'Continue reading' : 'Read comic'} <ArrowRight /></span>}</div>;
                            const published = <p className="library-published">{new Date(project.publishedAt || project.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p>;
                            // A wide card keeps one link (cover, title, date and "Read comic"); the likes sit beside it, outside the link.
                            return <li key={project.id} ref={project.id === nextFocusId.current ? newResults : undefined} data-testid="gallery-card" data-share-slug={slug} data-layout={few ? 'wide' : undefined} className="library-card">
                                <a href={slug ? SHARE_PATH(slug)+(resume ? '?p='+resume : '') : `/?view=read&id=${encodeURIComponent(project.id)}`} aria-label={resume ? `Continue ${project.name} from page ${resume}` : `Read ${project.name}`} className={cn('library-card-read', FOCUS_RING)} onClick={slug ? undefined : (event) => { if (plainClick(event)) { event.preventDefault(); onReadComic(project.id); } }}>
                                    {cover}
                                    {few
                                        ? <div className="library-wide-copy"><h3>{project.name}</h3>{why && <p className="library-discovery-reason">{why}</p>}{published}<span className="library-read-link" aria-hidden>{resume ? 'Continue reading' : 'Read comic'} <ArrowRight /></span></div>
                                        : <h3>{project.name}</h3>}
                                    {slug && issueLabel.get(slug) && <span className="library-issue-line">{issueLabel.get(slug)}</span>}
                                </a>
                                {why && !few && <p className="library-discovery-reason">{why}</p>}
                                {pick && !few && project.publicOverview && <p className="library-discovery-summary">{project.publicOverview}</p>}
                                {!few && !project.editorial && published}
                                {project.editorial ? <>
                                  {/* One line of facts (each part kept whole, so a narrow card breaks between them), then the
                                      art technique as a chip, and the format only where it is not the usual portrait page. */}
                                  <p className="library-original-meta"><span>Studio Original ·</span> <span>{project.pageCount} pages</span></p>
                                  {look && <div className="library-technique">
                                    <p className="library-chips">
                                      <span className={cn(CHIP, CHIP_VARIANT.filled, 'library-chip whitespace-normal')}>{look.label}</span>
                                      {(look.landscape || look.rtl) && <span className={cn(CHIP, CHIP_VARIANT.outline, 'library-chip whitespace-normal')}>{look.landscape ? 'Landscape' : 'Right to left'}</span>}
                                    </p>
                                    {/* The book's look actions are one row: "Use this look" asks where it goes (signed in), "Start a
                                        comic like this" opens New comic led by it, "Use this page design" (LAY-5, signed in with
                                        composed pages) opens it with the book's page design. Stacked full width on a phone. */}
                                    {onUseOriginalLook && <div className="library-look-actions" data-look-actions="" ref={designWanted && originalDesign(project.slug) ? watchDesignRow : undefined}>
                                      <button type="button" className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.startLabel(project.name)} onClick={() => onUseOriginalLook(project.slug)}><span>Start a comic like <span className="library-look-tail">this<ArrowRight aria-hidden /></span></span></button>
                                      {canUseLook && <button type="button" data-use-look={project.slug} className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.useLabel(project.name)} aria-haspopup="dialog" aria-expanded={useLook?.slug === project.slug} onClick={(event) => setUseLook({ slug: project.slug, title: project.name, anchor: event.currentTarget })}><span>{LOOK_ACTIONS.use}</span></button>}
                                      {canUseDesign && originalDesign(project.slug) && <button type="button" data-use-design={project.slug} className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.designLabel(project.name)} onClick={() => onUseOriginalDesign?.(project.slug)}><span>{LOOK_ACTIONS.design}</span></button>}
                                    </div>}
                                  </div>}
                                </> :
                                <div className="library-card-stats">
                                    {/* Reading needs no account: a visitor sees the likes, a signed-in reader can add one. */}
                                    {user
                                        ? <button type="button" onClick={() => void toggleLike(project)} aria-pressed={like.liked} aria-label={`${like.liked ? 'Unlike' : 'Like'} ${project.name}, ${likes} likes`} disabled={!!likeBusy[project.id]} className={cn('library-like', RADIUS_CONTROL, FOCUS_RING)}><Heart aria-hidden className={like.liked ? 'fill-current' : undefined} />{likes}</button>
                                        : <span><Heart aria-hidden /><span className="sr-only">Likes: </span>{likes}</span>}
                                    {/* A current-studio comic's reads are counted with its publication, not on this row (whose count stays
                                        0), so a zero is left out rather than shown as if nobody had read it. */}
                                    {(project.viewsCount || 0) > 0 && <span><Eye aria-hidden /><span className="sr-only">Views: </span>{project.viewsCount}</span>}
                                </div>}
                            </li>;
                        })}
                    </ul>}
                    {/* Said only when it is true: more pages, a search or the filter. An empty listing with only the Originals
                        failing shows the Originals notice alone, never a filter the reader did not turn on. */}
                    {!loadNotice && filteredProjects.length === 0 && (hasMore || !!query || kidsOnly) && <div className="library-empty"><BookOpen aria-hidden /><h3>{hasMore ? 'Keep exploring the Library.' : query ? 'No matching comics.' : 'No kids-friendly comics yet.'}</h3><p>{hasMore ? 'No readable comics appeared in this batch. Load the next comics below.' : query ? 'Try another title.' : 'Only published comics rated G or PG show here.'}</p>{(query || kidsOnly) && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}</div>}
                    {loadNotice && <div role="alert" className="library-load-error"><p className="[overflow-wrap:anywhere]">{loadNotice}</p><p>{showSamples ? 'Studio samples are still available below.' : 'Check your connection and try again.'}</p><Button variant="outline" onClick={retryLoad}>Try again</Button></div>}
                    {hasMore && !loadNotice && <div className="library-more"><Button type="button" variant="outline" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading more comics…' : 'Load more comics'}{!loadingMore && <ArrowRight aria-hidden />}</Button><p>Showing {filteredProjects.length} of {shownCount} comics.</p></div>}
                </>
            )}
        </section>
    );

    return (
        <main data-comics-library="" data-comic-theme={isComicsHost() ? theme : 'atlas'} className="comics-library">
            <div className="comics-shell-width library-content">
                {sample && (
                    <section aria-labelledby="library-sample-title" className="library-reader">
                        <a className={cn('library-back', FOCUS_RING)} href={libraryHref()} onClick={(event) => navigateSample(event, null)}><ArrowLeft aria-hidden /> Back to Library</a>
                        <div className="library-reader-heading">
                            <p className="library-eyebrow">Studio sample · 2 pages</p>
                            <h1 id="library-sample-title" ref={sampleTitle} tabIndex={-1}>{SAMPLES.find((story) => story.id === sample)?.title}</h1>
                            <p>Read at your own pace. Use the arrows or swipe to turn the page.</p>
                        </div>
                        <ComicSampleReader key={sample} look={SAMPLE_LOOKS[0]} standalone story={sample} />
                        <a className={cn('library-back', FOCUS_RING)} href={libraryHref()} onClick={(event) => navigateSample(event, null)}><ArrowLeft aria-hidden /> Find your next read</a>
                    </section>
                )}
                <div hidden={!!sample}>
                    <header className="library-heading">
                        <h1 ref={libraryTitle} tabIndex={-1}>Library</h1>
                        <p className="library-reading-note"><BookOpen aria-hidden /> Free to read. No account needed.</p>
                    </header>
                    {owner && !authLoading && <details className="library-progress">
                        <summary className={FOCUS_RING}>Reading progress</summary>
                        <p>Privately sync your place in up to 24 public comics across your DreamStream devices for 30 days.</p>
                        {progress.current?.error && <p role="status">{progress.current.error}</p>}
                        <div className="library-progress-controls" aria-busy={!!progress.current?.working}>
                            {cloud?.enabled && <>
                                <span>Sync is on</span>
                                <button type="button" className={cn('library-reset', FOCUS_RING)} disabled={progress.current?.working} onClick={() => { clearLibraryReads({ owner }); void progress.run('clear', cloud.epoch); }}>Clear reading history</button>
                                <button type="button" className={cn('library-reset', FOCUS_RING)} disabled={progress.current?.working} onClick={() => { clearLibraryReads({ owner }); void progress.run('disable', cloud.epoch); }}>Turn off sync and delete progress</button>
                            </>}
                            {cloud && !cloud.enabled && <Button variant="outline" disabled={progress.current?.working} onClick={() => void progress.run('enable', cloud.epoch)}>Sync my reading progress</Button>}
                            {progress.current?.error && <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={() => void progress.run()}>Refresh progress</button>}
                            {!cloud && !progress.current?.error && <span role="status">Checking your sync settings…</span>}
                        </div>
                    </details>}
                    {!owner && !authLoading && reads.length > 0 && <div className="library-guest-progress">
                        <span>Reading progress stays in this tab.</span>
                        <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={() => clearLibraryReads()}>Clear reading history</button>
                    </div>}
                    {shelvesOn && !sample && <ComingSoonShelf kidsOnly={kidsOnly} />}
                    {shelvesOn && !sample && <SetShelves kidsOnly={kidsOnly} onIssueLabels={setIssueLabel} />}
                    {comicsSection}
                    {showSamples && (
                        <section aria-labelledby="library-samples-title" className="library-samples">
                            <div className="library-section-heading"><h2 id="library-samples-title">Studio samples</h2><span>Two short stories to try the reader</span></div>
                            <div className="library-sample-grid">
                                {SAMPLES.map((story) => (
                                    <a key={story.id} href={libraryHref(story.id)} onClick={(event) => navigateSample(event, story.id)} className={cn('library-sample-card', FOCUS_RING)} aria-label={`Read ${story.title}`}>
                                        <div className="library-sample-image" data-story={story.id}><img src={story.image} srcSet={story.id === 'last-tram' ? '/assets/comic-sample/last-tram-page-1-480.webp 480w, /assets/comic-sample/last-tram-page-1-768.webp 768w, /assets/comic-sample/last-tram-page-1-1200.webp 1200w' : undefined} sizes={story.id === 'last-tram' ? '(max-width: 639px) 44vw, 24vw' : undefined} alt="" width={story.id === 'paper-boat' ? 768 : 480} height={story.id === 'paper-boat' ? 1152 : 384} decoding="async" /></div>
                                        <div className="library-sample-copy"><h3>{story.title}</h3><p className="library-sample-note">{story.note}</p><p className="library-sample-detail">{story.detail}</p><span className="library-read-link">Read the story <ArrowRight aria-hidden /></span></div>
                                    </a>
                                ))}
                            </div>
                        </section>
                    )}
                </div>
            </div>
            {useLook && canUseLook && <Suspense fallback={null}>
                <UseLookSheet
                    open
                    onClose={() => { const back = useLook.anchor; setUseLook(null); back?.focus({ preventScroll: true }); }}
                    anchorRef={useLook.anchor ? useLookAnchor : undefined}
                    book={useLook.title}
                    projects={myComics}
                    onNewComic={() => { setUseLook(null); onUseOriginalLook?.(useLook.slug); }}
                    onComic={(projectId) => { setUseLook(null); onUseLookIn?.(useLook.slug, projectId); }}
                />
            </Suspense>}
        </main>
    );
};
