// The public Library (docs/features/public-library.md): a page of sections a person can arrange. This file holds the
// page: what it loads (the listing, the Studio Originals, places and likes), which view it is in (the shelves, a search,
// one topic, a sample) and the sections in the person's order. What each shelf shows is decided in
// services/libraryShelves.ts, how the page is arranged in services/libraryLayout.ts, and each part is drawn by its own
// component in components/comicstudio/library/.
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Baby, BookOpen, Check, SlidersHorizontal } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useLibraryReadingProgress } from './useLibraryReadingProgress';
import { Project } from '../types';
import { GALLERY_CARD_SELECT, GALLERY_PAGE_SIZE, getProjectLikeMap, toggleProjectLike } from '../services/db';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import { FOCUS_RING } from './chat/studioDesign';
import { Button } from './ds/Button';
import { Segmented } from './ds/Segmented';
import { Shelf } from './ds/Shelf';
import { Skeleton } from './ds/Skeleton';
import { useComicTheme } from './comicstudio/useComicTheme';
import { useBackLayer } from './comicstudio/mobile/backStack';
import { GUEST_LIBRARY_HISTORY_KEY, libraryPicks, libraryReads, LIBRARY_HISTORY_CHANGED, MEMBER_ORIGINALS_HISTORY_PREFIX, mergeLibraryReads, type DiscoveryComic } from '../services/libraryDiscovery';
import { flipLike, likeOf, seedLikes, settleLike, uniqueCards, withLike, type LikeMap, type LikeState } from '../services/libraryLikes';
import { isShown, LIBRARY_SECTION_IDS, type LibraryLayout, type LibrarySectionId } from '../services/libraryLayout';
import { dayNumber, featuredChoices, featuredComic, isFinished, likedRank, planShelves, READING_MIN, readingRow, SHELVES_MIN, stylesOf, type ShelfComic, type TopicShelf } from '../services/libraryShelves';
import { loadStudioOriginals, type StudioOriginalCard } from '../services/studioOriginals';
import { originalLook, pendingUseLook } from './comicstudio/library/originalLooks';
import { useComposedPagesCaps, useSeenOnce } from './comicstudio/library/useComposedPagesCaps';
import { lazyImportWithRetry } from '../services/lazyImportWithRetry';
import { isOriginalSlug } from '../shared/comic/originals';
import { filterPublicListing } from '../services/publicListing';
import { discoveryComic, hydratePreview, isKidsFriendly, isOriginalCard, librarySlug, publicCards, shareSlugOf, shelfComicOf, type LibraryCard, type PublicProject } from './comicstudio/library/libraryCards';
import { LibraryFeatured, LibraryFeaturedLoading } from './comicstudio/library/LibraryFeatured';
import { LibraryGridCard, type LookActionsProps } from './comicstudio/library/LibraryGridCard';
import { LibrarySampleReader, LibrarySamples, libraryHref, sampleFromLocation, type SampleStory } from './comicstudio/library/LibrarySamples';
import { LibrarySearch } from './comicstudio/library/LibrarySearch';
import { LibraryStyles } from './comicstudio/library/LibraryStyles';
import { LibraryTile, LibraryTileLoading, plainClick } from './comicstudio/library/LibraryTile';
import { ReadingProgressMenu } from './comicstudio/library/ReadingProgress';
import { PICK_LOOK, SHELF_LOOK } from './comicstudio/library/shelfLook';
import { useLibraryLayout } from './comicstudio/library/useLibraryLayout';
import { SetShelves } from './comicstudio/library/SetShelves';
import { ComingSoonShelf } from './comicstudio/library/ComingSoonShelf';
import './comicshost/comicsLanding.css';
import './publicGallery.css';

export { isKidsFriendly, publicCoverUrl, shareSlugOf } from './comicstudio/library/libraryCards';

// "Use this look" (STY-5): the sheet that asks where the look goes loads on the first tap (it carries no adoption rules).
const UseLookSheet = lazyImportWithRetry(() => import('./comicstudio/style/UseLookSheet'));
// "Arrange": the panel loads on the first tap too.
const LibraryArrange = lazyImportWithRetry(() => import('./comicstudio/library/LibraryArrange'));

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

type GallerySort = 'discovery' | 'trending' | 'recent';
/** One topic in place of the shelves: a shelf's See all, or a style's tile. */
type LibraryTopic = { kind: 'new' | 'originals' | 'kids' } | { kind: 'style'; style: string };
const topicTitle = (topic: LibraryTopic): string => (topic.kind === 'style' ? topic.style : { new: 'New comics', originals: 'Studio Originals', kids: 'Kids-friendly' }[topic.kind]);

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

/**
 * What the listing asks for: the shared card columns, and the Library's own three from the published copy (the overview,
 * the style's name and the page count). Profile grids share the first list and need none of the three.
 */
const DISCOVERY_SELECT = GALLERY_CARD_SELECT + ',publishedOverview:state->overview,styleCategory:state->styleCategory,studioPages:state->studioPages';

const NO_LIKES: LikeState = { liked: false, count: 0 };
const EMPTY_LIKES: LikeMap = new Map();
const NO_CARDS: PublicProject[] = [];
/** Whether the browser holds the reader's place itself when something above it changes height (Safari does not). */
const keepsPlace = (): boolean => typeof CSS !== 'undefined' && !!CSS.supports?.('overflow-anchor', 'auto');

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
    const { layout, kept, change: changeLayout } = useLibraryLayout(owner);
    const [arranging, setArranging] = useState(false);
    const arrangeButton = useRef<HTMLButtonElement>(null);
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
    const { theme } = useComicTheme();
    const [projects, setProjects] = useState<PublicProject[]>([]);
    const [originals, setOriginals] = useState<StudioOriginalCard[]>([]);
    /** They have come, or failed to, at least once: the shelves wait for that and never again. */
    const [originalsSettled, setOriginalsSettled] = useState(false);
    const [originalsFailed, setOriginalsFailed] = useState(false);
    const [originalsRefresh, setOriginalsRefresh] = useState(0);
    useEffect(() => {
        let active = true;
        setOriginalsFailed(false);
        void loadStudioOriginals().then(cards => { if (active) setOriginals(cards); })
          .catch(() => { if (active) { setOriginals([]); setOriginalsFailed(true); } })
          .finally(() => { if (active) setOriginalsSettled(true); });
        return () => { active = false; };
    }, [catalogVersion, originalsRefresh]);
    const [listingOwner, setListingOwner] = useState<string | null | undefined>(undefined);
    /**
     * The comics the shelves are made of: the first page that came for this account. A new sort, a search or a later
     * page never changes them, so nothing above the reader moves; the page of a visit that begins with the Kids-friendly
     * filter gives way to the whole one.
     */
    const [home, setHome] = useState<{ owner: string | null; version: number; kidsOnly: boolean; failed: boolean; cards: PublicProject[] } | null>(null);
    /** Comics with a place or a like that the first page does not hold, kept while the page is open. */
    const [past, setPast] = useState<{ owner: string | null; cards: PublicProject[] }>({ owner: null, cards: [] });
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    /** The listing request that failed: its first page (nothing listed) or a later one (the first pages stay). */
    const [loadFailure, setLoadFailure] = useState<'first' | 'more' | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [nextOffset, setNextOffset] = useState(0);
    const [filter, setFilter] = useState<GallerySort>('discovery');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    const [topic, setTopic] = useState<LibraryTopic | null>(null);
    // Kids-friendly starts as the person arranged it; the button in All comics changes it for this visit.
    const [kidsVisit, setKidsVisit] = useState<{ owner: string | null; on: boolean } | null>(null);
    const kids = kidsVisit?.owner === owner ? kidsVisit.on : layout.kids;
    const kidsOnly = kids || topic?.kind === 'kids';
    const sort: GallerySort = topic?.kind === 'new' ? 'recent' : filter;
    // PUB-3: "Issue 2 · Moon Pirates" on an issue's card, from the public series rows the shelves load.
    const [issueLabel, setIssueLabel] = useState<Map<string, string>>(() => new Map());
    // The set shelves ask once, after the first page of comics has arrived (a Library with no comics has no sets: a set
    // page lists published comics), and stay: a new sort or filter never asks again.
    const [shelvesOn, setShelvesOn] = useState(false);
    const [soonShows, setSoonShows] = useState(false);
    const [seriesShows, setSeriesShows] = useState(false);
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

    // One topic in place of the shelves. The browser's Back leaves it as "Back to Library" does, and the reader is where
    // they were, on the control that opened it.
    const topicTitleRef = useRef<HTMLHeadingElement>(null);
    const topicFrom = useRef<{ el: HTMLElement; scroll: number } | null>(null);
    const topicShown = useRef(false);
    const openTopic = (next: LibraryTopic, from: HTMLElement) => {
        topicFrom.current = { el: from, scroll: window.scrollY };
        setTopic(next);
    };
    useBackLayer(!!topic, () => setTopic(null), 'library-topic', 'route');
    useEffect(() => {
        if (topic) {
            topicShown.current = true;
            window.scrollTo({ top: 0, behavior: 'instant' });
            topicTitleRef.current?.focus({ preventScroll: true });
            return undefined;
        }
        const from = topicShown.current ? topicFrom.current : null;
        topicShown.current = false;
        topicFrom.current = null;
        if (!from) return undefined;
        const frame = window.requestAnimationFrame(() => {
            from.el.focus({ preventScroll: true });
            window.scrollTo({ top: from.scroll, behavior: 'instant' });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [topic]);
    const changeSearch = (value: string) => {
        setSearch(value);
        // Searching from a topic leaves it, and the reader stays in the search field.
        if (topic && value) { topicFrom.current = null; setTopic(null); }
    };

    const fetchPage = useCallback(async (offset: number, generation: number) => {
        if (generation !== requestGeneration.current || pageBusy.current) return;
        pageBusy.current = true;
        setLoadFailure(null);
        if (offset === 0) setLoading(true);
        else setLoadingMore(true);
        const keepHome = (cards: PublicProject[], failed: boolean) => {
            if (offset > 0 || query) return;
            setHome((previous) => previous && previous.owner === owner && previous.version === catalogVersion && !previous.failed && (failed || !previous.kidsOnly || kidsOnly)
                ? previous : { owner, version: catalogVersion, kidsOnly, failed, cards });
        };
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
            keepHome(page, false);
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
            if (generation === requestGeneration.current) {
                setLoadFailure(offset === 0 ? 'first' : 'more');
                // The Studio Originals still make a page without the listing.
                keepHome([], true);
            }
        } finally {
            if (generation === requestGeneration.current) {
                pageBusy.current = false;
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [query, kidsOnly, user?.id, updateLikes, catalogVersion]);

    useEffect(() => {
        const generation = ++requestGeneration.current;
        pageBusy.current = false;
        setLikeError(null);
        // A heart stays busy across a new sort or filter: its like belongs to the comic's one record, not to this listing.
        effectiveSort.current = sort === 'recent' ? 'created_at' : 'likes_count';
        setProjects([]);
        setListingOwner(undefined);
        setHasMore(false);
        setNextOffset(0);
        setTotal(null);
        focusNextPage.current = false;
        void fetchPage(0, generation);
        return () => { requestGeneration.current += 1; };
    }, [sort, fetchPage]);

    // Older reads may no longer be on the first grid page. Revalidate their slugs through exactly
    // the public listing query; local history never supplies a title, cover or private capability.
    const pastCards = past.owner === owner ? past.cards : NO_CARDS;
    useEffect(() => {
        let cancelled = false;
        if (sort !== 'discovery' || query || !hasMore || (!reads.length && !owner) || listingOwner !== owner) return;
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
                    setPast({ owner, cards });
                }
            } catch { /* The rest of the Library stays available. */ }
        })();
        return () => { cancelled = true; };
    }, [sort,query,hasMore,reads,projects,owner,listingOwner,updateLikes]);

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

    // ── What is on the page ──────────────────────────────────────────────────────────────────────────────────────
    const isSearching = search.trim() !== query;
    const searching = !!query || !!search.trim();
    /** All comics alone, in place of the shelves. */
    const results = searching || !!topic;
    /** The listing and the Originals have both answered, for this account. */
    const homeReady = !authLoading && home?.owner === owner && originalsSettled;
    const homeCards = home?.owner === owner ? home.cards : NO_CARDS;

    const places = useMemo(() => new Map(reads.filter(read => !isFinished(read)).map(read => [read.slug, { page: read.page, pages: read.lastPage }])), [reads]);
    const finished = useMemo(() => new Set(reads.filter(isFinished).map(read => read.slug)), [reads]);
    const placeOf = (card: LibraryCard) => places.get(librarySlug(card) ?? '');
    const isHidden = useCallback((card: LibraryCard) => (kids && !isKidsFriendly(card.contentRating)) || (layout.hideFinished && finished.has(librarySlug(card) ?? '')), [kids, layout.hideFinished, finished]);

    const comics = useMemo(() => [...originals, ...homeCards].filter(card => !isHidden(card)).map(shelfComicOf), [originals, homeCards, isHidden]);
    const reading = useMemo(() => {
        if (comics.length < READING_MIN || !isShown(layout, 'reading')) return [];
        const listed: LibraryCard[] = uniqueCards<LibraryCard>([...originals, ...homeCards, ...projects, ...pastCards]);
        return readingRow(listed.filter(card => !isHidden(card)).map(shelfComicOf), reads);
    }, [comics.length, layout, originals, homeCards, projects, pastCards, isHidden, reads]);
    const day = useMemo(() => dayNumber(Date.now()), [catalogVersion]);
    const featured = useMemo(() => (homeReady ? featuredComic(comics, layout, day) : undefined), [homeReady, comics, layout, day]);
    // Today's picks (services/libraryDiscovery.ts). A comic in progress is on Continue reading; while that row is not on
    // the page, one of them leads the picks instead. The featured comic is never one of the three, only a reason for them.
    const ranked = useMemo(() => {
        if (!homeReady) return [];
        const toComic = (rows: LibraryCard[]) => rows.map(row => discoveryComic(row, isOriginalCard(row) ? NO_LIKES : likeOf(likeMap, row)))
            .filter((c): c is DiscoveryComic => !!c);
        return libraryPicks(
            toComic(comics.filter(comic => comic.key !== featured?.key).map(comic => comic.card)),
            reads.map(read => reading.length || read.slug === featured?.slug ? { ...read, page: read.lastPage } : read),
            toComic([...(featured ? [featured.card] : []), ...pastCards.filter(card => !isHidden(card))]));
    }, [homeReady, comics, featured, reading.length, reads, pastCards, isHidden, likeMap]);
    const picks = useMemo(() => {
        const cards = new Map([...pastCards.filter(card => !isHidden(card)).map(shelfComicOf), ...comics].map(comic => [comic.slug, comic]));
        return ranked.flatMap(pick => { const comic = cards.get(pick.slug); return comic ? [{ ...pick, comic }] : []; });
    }, [ranked, pastCards, isHidden, comics]);
    const plan = useMemo(() => planShelves({ comics, layout, featured, reading, picks: picks.map(pick => pick.comic), kidsOnly: kids }), [comics, layout, featured, reading, picks, kids]);

    // ── All comics ───────────────────────────────────────────────────────────────────────────────────────────────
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
    const visibleProjects = listingOwner === owner ? projects : [];
    // A Library too small for a For you shelf has its picks at the head of the grid.
    const leads = !results && !kids && sort === 'discovery' && homeReady && listingOwner === owner && comics.length < SHELVES_MIN ? picks : [];
    const leading = new Map(leads.map(pick => [pick.slug, pick]));
    const listed: LibraryCard[] = topic?.kind === 'new' ? [...visibleProjects] : topic?.kind === 'originals' ? [...visibleOriginals] : [...visibleOriginals, ...visibleProjects];
    if (sort === 'recent') listed.sort((a,b) => b.createdAt-a.createdAt);
    if (sort === 'trending') listed.sort((a,b) => (b.likesCount ?? 0)-(a.likesCount ?? 0));
    if (sort === 'discovery' && layout.styles.length && !searching) listed.sort((a,b) => likedRank(layout.styles, shelfComicOf(a).style)-likedRank(layout.styles, shelfComicOf(b).style));
    const inView = [...leads.map(pick => pick.comic.card), ...listed.filter(project => !leading.has(librarySlug(project) ?? ''))]
      .filter(project => (!kidsOnly || isKidsFriendly(project.contentRating)) && (topic?.kind !== 'style' || shelfComicOf(project).style === topic.style));
    // A finished comic somebody has hidden is still found by a search.
    const shownProjects = layout.hideFinished && !searching ? inView.filter(project => !finished.has(librarySlug(project) ?? '')) : inView;
    const finishedHidden = inView.length - shownProjects.length;
    const showSamples = !searching && !kidsOnly && !topic;
    // A small Library shows its comics and nothing else: no search box, sort or filter until it has enough
    // comics for them to help (and never while the size is unknown, so the tools do not flash in and out).
    const showTools = searching || kidsOnly || originals.length > 0 || (libraryTotal !== null && libraryTotal > LIBRARY_TOOLS_MIN);
    // An empty Library shows no comics section at all (no empty shelf, no "0 comics"): the samples stay.
    const loadNotice = loadFailure === 'first' ? 'The Library could not be loaded.' : loadFailure === 'more' ? 'The next comics could not be loaded. Your place is saved.' : null;
    // Nothing came back at all, neither the comics nor the Studio Originals: one notice and one Try again for both.
    const nothingLoaded = loadFailure === 'first' && originalsFailed;
    const retryLoad = () => {
        if (nothingLoaded) setOriginalsRefresh(n => n + 1);
        void fetchPage(nextOffset, requestGeneration.current);
    };
    const showComics = loading || loadingMore || results || kidsOnly || hasMore || !!loadNotice || originalsFailed || inView.length > 0;
    // A style and the Originals are counted from what is here; every other view knows how many the database lists.
    const counted = topic?.kind === 'style' || topic?.kind === 'originals' || total === null ? null : total;
    const shownCount = counted === null ? shownProjects.length : counted + (topic?.kind === 'new' ? 0 : visibleOriginals.length) - finishedHidden;
    const few = !showTools && !hasMore && shownProjects.length > 0 && shownProjects.length <= LIBRARY_FEW_MAX;
    const countText = loading || isSearching ? 'Finding your next read…'
        : loadNotice && shownProjects.length === 0 ? 'Comics are temporarily unavailable.'
        : `${shownCount} ${shownCount === 1 ? 'comic' : 'comics'}${query ? ` for “${query}”` : ''}${finishedHidden ? `. ${finishedHidden} you have finished ${finishedHidden === 1 ? 'is' : 'are'} hidden.` : ''}`;

    // The filter changes the shelves above its button too. Where the browser does not hold the reader's place itself, the
    // button is put back under the finger that pressed it.
    const heldButton = useRef<{ el: HTMLElement; top: number } | null>(null);
    useLayoutEffect(() => {
        const held = heldButton.current;
        heldButton.current = null;
        if (held) window.scrollBy({ top: held.el.getBoundingClientRect().top - held.top, behavior: 'instant' });
    });
    const toggleKids = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (!keepsPlace()) heldButton.current = { el: event.currentTarget, top: event.currentTarget.getBoundingClientRect().top };
        setKidsVisit({ owner, on: !kids });
    };
    const clearFilters = () => { setSearch(''); setQuery(''); setKidsVisit({ owner, on: false }); };
    const arrange = (next: LibraryLayout) => {
        // The arrangement's own Kids-friendly switch takes over from the button in All comics.
        if (next.kids !== layout.kids) setKidsVisit(null);
        changeLayout(next);
    };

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

    const look: LookActionsProps | undefined = onUseOriginalLook && {
        onStart: onUseOriginalLook,
        onUse: canUseLook ? (slug, title, anchor) => setUseLook({ slug, title, anchor }) : undefined,
        usingSlug: useLook?.slug,
        onDesign: canUseDesign ? onUseOriginalDesign : undefined,
        watchRow: designWanted ? watchDesignRow : undefined
    };

    const comicsSection = showComics && (
        <section aria-labelledby="library-community-title" className="library-community" aria-busy={loading || isSearching || loadingMore}>
            {topic && <button type="button" className={cn('library-back', FOCUS_RING)} onClick={() => setTopic(null)}><ArrowLeft aria-hidden /> Back to Library</button>}
            <div className="library-section-heading"><h2 id="library-community-title" ref={topicTitleRef} tabIndex={-1}>{searching ? 'Search results' : topic ? topicTitle(topic) : 'All comics'}</h2>
                {!results && <span>Made in Comic Studio</span>}</div>
            {showTools && !topic && <div className="library-toolbar">
                <Segmented<GallerySort> className="library-sort" label="Sort the Library" value={filter} onChange={setFilter} options={[{ value: 'discovery', label: 'Discover' }, { value: 'trending', label: 'Trending' }, { value: 'recent', label: 'Recent' }]} />
                <Button type="button" variant="outline" aria-pressed={kids} onClick={toggleKids} title="Only published comics rated G or PG by the publish check" className="library-kids">{kids ? <Check aria-hidden /> : <Baby aria-hidden />} Kids-friendly (G/PG)</Button>
                {(query || kids) && <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={clearFilters}>Clear filters</button>}
            </div>}
            <p className={cn('library-results-count', !showTools && 'sr-only')} role="status" aria-live="polite">{countText}</p>
            {originalsFailed && !nothingLoaded && <div role="status" className="library-inline-error"><p>Studio Originals could not be loaded.</p><Button type="button" variant="outline" size="sm" onClick={() => setOriginalsRefresh(n => n + 1)}>Try Originals again</Button></div>}
            {likeError && <p className="library-inline-error" role="alert">{likeError}</p>}
            {loading ? (
                <div aria-label="Loading the Library" className="library-grid" aria-busy="true">{Array.from({ length: showTools ? 8 : homeReady ? 2 : 4 }, (_, index) => <div key={index}><Skeleton className="library-cover" /><Skeleton shape="text" className="mt-3 w-3/4" /><Skeleton shape="text" className="mt-2 w-1/2" /></div>)}</div>
            ) : (
                <>
                    {shownProjects.length > 0 && <ul className="library-grid" data-layout={few ? 'few' : undefined}>
                        {shownProjects.map((project) => {
                            const slug = librarySlug(project);
                            const pick = slug ? leading.get(slug) : undefined;
                            const resume = placeOf(project)?.page;
                            return <LibraryGridCard
                                key={project.id}
                                itemRef={project.id === nextFocusId.current ? newResults : undefined}
                                card={project}
                                wide={few}
                                resumePage={resume}
                                reason={pick?.reason && (showTools || pick.resumePage || pick.reason.startsWith('Because you')) ? pick.reason : undefined}
                                picked={!!pick}
                                issue={slug ? issueLabel.get(slug) : undefined}
                                like={isOriginalCard(project) ? NO_LIKES : likeOf(likeMap, project)}
                                likeBusy={!!likeBusy[project.id]}
                                onLike={user ? (card) => void toggleLike(card) : undefined}
                                look={look}
                                onReadComic={onReadComic}
                            />;
                        })}
                    </ul>}
                    {/* Said only when it is true: more pages, a search or the filter. An empty listing with only the Originals
                        failing shows the Originals notice alone, never a filter the reader did not turn on. */}
                    {!loadNotice && inView.length === 0 && (hasMore || !!query || kidsOnly) && <div className="library-empty"><BookOpen aria-hidden /><h3>{hasMore ? 'Keep exploring the Library.' : query ? 'No matching comics.' : 'No kids-friendly comics yet.'}</h3><p>{hasMore ? 'No readable comics appeared in this batch. Load the next comics below.' : query ? 'Try another title.' : 'Only published comics rated G or PG show here.'}</p>{(query || kids) && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}</div>}
                    {!loadNotice && shownProjects.length === 0 && finishedHidden > 0 && <div className="library-empty"><BookOpen aria-hidden /><h3>You have finished every comic here.</h3><p>Finished comics are hidden, as you arranged it.</p><Button variant="outline" onClick={() => arrange({ ...layout, hideFinished: false })}>Show finished comics</Button></div>}
                    {loadNotice && <div role="alert" className="library-load-error"><p className="[overflow-wrap:anywhere]">{loadNotice}</p><p>{showSamples && isShown(layout, 'samples') ? 'Studio samples are still available below.' : 'Check your connection and try again.'}</p><Button variant="outline" onClick={retryLoad}>Try again</Button></div>}
                    {hasMore && topic?.kind !== 'originals' && !loadNotice && <div className="library-more"><Button type="button" variant="outline" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading more comics…' : 'Load more comics'}{!loadingMore && <ArrowRight aria-hidden />}</Button><p>{counted === null ? `Showing ${shownProjects.length} so far.` : `Showing ${shownProjects.length} of ${shownCount} comics.`}</p></div>}
                </>
            )}
        </section>
    );

    const shelfLook = SHELF_LOOK[layout.covers];
    const shelf = (title: string, row: TopicShelf<LibraryCard> | undefined, all: LibraryTopic) => row && (
        <Shelf key={title} title={title} items={row.comics} getKey={(comic) => comic.key} {...shelfLook}
            renderItem={(comic) => <LibraryTile card={comic.card} resume={placeOf(comic.card)} line={comic.slug ? issueLabel.get(comic.slug) : undefined} onReadComic={onReadComic} />}
            seeAll={row.total > row.comics.length ? { name: `See all ${title}`, onClick: (event) => openTopic(all, event.currentTarget) } : undefined} />
    );
    const readingControls = { owner, progress };
    // The menu was open when its row went (its places were cleared): the same controls are in Arrange now, so the focus
    // goes there instead of nowhere.
    const focusArrange = () => requestAnimationFrame(() => { if (document.activeElement === document.body) arrangeButton.current?.focus({ preventScroll: true }); });
    const sections: Record<LibrarySectionId, React.ReactNode> = {
        featured: !homeReady ? <LibraryFeaturedLoading /> : featured && <LibraryFeatured key={featured.key} card={featured.card} resume={placeOf(featured.card)} mine={layout.featured.mode === 'mine' && featured.slug === layout.featured.slug} onReadComic={onReadComic} onStartLike={onUseOriginalLook} />,
        reading: homeReady && reading.length > 0 && <Shelf title="Continue reading" items={reading} getKey={(item) => item.comic.key} {...shelfLook} actions={<ReadingProgressMenu {...readingControls} onGone={focusArrange} />}
            renderItem={(item) => <LibraryTile card={item.comic.card} resume={item} progress onReadComic={onReadComic} />} />,
        picks: !homeReady ? <Shelf title="For you" items={[]} getKey={String} renderItem={() => null} loading skeletonCount={3} skeleton={<LibraryTileLoading />} {...PICK_LOOK} />
            : plan.picks.length > 0 && <Shelf title="For you" items={plan.picks} getKey={(comic) => comic.key} {...PICK_LOOK}
                renderItem={(comic) => <LibraryTile beside card={comic.card} resume={placeOf(comic.card)} line={ranked.find(pick => pick.slug === comic.slug)?.reason || undefined} onReadComic={onReadComic} />} />,
        soon: shelvesOn && !sample && <ComingSoonShelf kidsOnly={kids} look={shelfLook} onShows={setSoonShows} />,
        series: shelvesOn && !sample && <SetShelves kidsOnly={kids} look={shelfLook} onIssueLabels={setIssueLabel} onShows={setSeriesShows} />,
        new: homeReady && shelf('New comics', plan.new, { kind: 'new' }),
        originals: homeReady && shelf('Studio Originals', plan.originals, { kind: 'originals' }),
        kids: homeReady && shelf('Kids-friendly', plan.kids, { kind: 'kids' }),
        styles: homeReady && (plan.browse.length > 0 || plan.styles.length > 0) && <div className="library-shelves">
            {plan.browse.length > 0 && <LibraryStyles styles={plan.browse} onOpen={(style, from) => openTopic({ kind: 'style', style }, from)} />}
            {plan.styles.map((row) => shelf(row.name, row, { kind: 'style', style: row.name }))}
        </div>,
        all: comicsSection,
        samples: showSamples && <LibrarySamples onNavigate={navigateSample} />
    };
    // Coming soon and the series load for themselves and say whether they have something.
    const empty = new Set(LIBRARY_SECTION_IDS.filter(id => homeReady && isShown(layout, id) && (id === 'soon' ? !soonShows : id === 'series' ? !seriesShows : !sections[id])));

    return (
        <main data-comics-library="" data-comic-theme={theme} className="comics-library">
            <div className="comics-shell-width library-content" data-covers={layout.covers}>
                {sample && <LibrarySampleReader sample={sample} titleRef={sampleTitle} onNavigate={navigateSample} />}
                <div hidden={!!sample}>
                    <header className="library-heading">
                        <div className="library-heading-words">
                            <h1 ref={libraryTitle} tabIndex={-1}>Library</h1>
                            <p className="library-reading-note"><BookOpen aria-hidden /> Free to read. No account needed.</p>
                        </div>
                        {showTools ? <LibrarySearch value={search} styles={originals.length > 0} onChange={changeSearch} onSubmit={() => setQuery(search.trim())} onClear={() => { setSearch(''); setQuery(''); }} />
                            : !homeReady && <Skeleton className="library-search-waiting" />}
                        <Button ref={arrangeButton} type="button" variant="ghost" className="library-arrange-open" aria-haspopup="dialog" aria-expanded={arranging} onClick={() => setArranging((open) => !open)}><SlidersHorizontal aria-hidden />Arrange</Button>
                    </header>
                    <div className="library-sections">
                        {layout.order.map((id) => {
                            const shown = isShown(layout, id);
                            // A section switched off is not drawn, except the series, whose rows name the issues in the grid.
                            return <div key={id} data-library-section={id} className="library-section" hidden={!shown || (results && id !== 'all')}>{(shown || id === 'series') && sections[id]}</div>;
                        })}
                    </div>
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
            {arranging && !sample && <Suspense fallback={null}>
                <LibraryArrange
                    open
                    onClose={() => { setArranging(false); arrangeButton.current?.focus({ preventScroll: true }); }}
                    anchorRef={arrangeButton}
                    layout={layout}
                    kept={kept}
                    onChange={arrange}
                    empty={empty}
                    choices={featuredChoices(comics, layout.featured.slug)}
                    featuredSlug={featured?.slug}
                    styles={stylesOf(comics, []).map((style) => style.name)}
                    progress={!authLoading && !(reading.length > 0 && homeReady) && (owner || reads.length > 0) ? readingControls : null}
                />
            </Suspense>}
        </main>
    );
};
