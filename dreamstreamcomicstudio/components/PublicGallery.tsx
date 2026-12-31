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
import { useReducedMotion } from './ds/useReducedMotion';
import { useLibraryTheme } from './comicstudio/useComicTheme';
import { useBackLayer } from './comicstudio/mobile/backStack';
import { GUEST_LIBRARY_HISTORY_KEY, libraryPicks, libraryReads, LIBRARY_HISTORY_CHANGED, MEMBER_ORIGINALS_HISTORY_PREFIX, mergeLibraryReads, type DiscoveryComic } from '../services/libraryDiscovery';
import { flipLike, likeOf, seedLikes, settleLike, uniqueCards, withLike, type LikeMap, type LikeState } from '../services/libraryLikes';
import { isShown, LIBRARY_SECTION_IDS, type LibraryLayout, type LibrarySectionId } from '../services/libraryLayout';
import { dayNumber, discoverOrder, featuredChoices, featuredComic, isFinished, likedRank, newestFirst, planShelves, READING_MIN, readingRow, SHELVES_MIN, stylesOf, type ShelfComic, type TopicShelf } from '../services/libraryShelves';
import { loadStudioOriginals, type StudioOriginalCard } from '../services/studioOriginals';
import { bootStateOf, forgetBootEntry } from '../services/bootEntry';
import { knownStyle } from '../services/libraryStyles';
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
import { isLargeText, PICK_LOOK, SHELF_LOOK } from './comicstudio/library/shelfLook';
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
const TOPIC_ENTRY = 'libraryTopic';
type LibraryTopic = { kind: 'new' | 'originals' | 'kids' } | { kind: 'style'; style: string };
const topicTitle = (topic: LibraryTopic): string => (topic.kind === 'style' ? topic.style : { new: 'New comics', originals: 'Studio Originals', kids: 'Kids-friendly' }[topic.kind]);
/** The topic a history entry says it shows, when this page load began on that entry (services/bootEntry.ts). */
const topicOfEntry = (): LibraryTopic | null => {
    const said = bootStateOf(TOPIC_ENTRY) as { kind?: unknown; style?: unknown } | undefined;
    if (said?.kind === 'new' || said?.kind === 'originals' || said?.kind === 'kids') return { kind: said.kind };
    const style = said?.kind === 'style' ? knownStyle(said.style) : undefined;
    return style ? { kind: 'style', style } : null;
};
const keepTopicEntry = (topic: LibraryTopic): void => {
    try { window.history.replaceState({ ...window.history.state, [TOPIC_ENTRY]: topic }, ''); } catch { /* No history to write (a sandboxed frame): the topic lasts for this visit. */ }
};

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
const NONE_SHOWN: ReadonlySet<string> = new Set();
const NO_PICKS: never[] = [];

/** What the database has answered so far to one question (an order, a search, a filter). */
interface Listing {
    /** Whose answer it is; undefined until the first page is here. */
    owner: string | null | undefined;
    /** The pages as they came: a later one is listed after the earlier ones, whatever the order inside a page. */
    pages: readonly PublicProject[][];
    more: boolean;
    next: number;
    /** Comics it lists in all (the database's count less any the client dropped); null until known. */
    total: number | null;
    order: 'likes_count' | 'created_at';
}
const NOTHING_LISTED: Listing = { owner: undefined, pages: [], more: false, next: 0, total: null, order: 'likes_count' };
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
    const theme = useLibraryTheme();
    const reduced = useReducedMotion();
    const [largeText, setLargeText] = useState(isLargeText);
    useEffect(() => {
        const read = () => setLargeText(isLargeText());
        window.addEventListener('resize', read);
        return () => window.removeEventListener('resize', read);
    }, []);
    const [listing, setListing] = useState<Listing>(NOTHING_LISTED);
    /** The page's own listing, kept while a search or a topic has one of its own: back on the page nothing is asked again. */
    const [aside, setAside] = useState<{ key: string; listing: Listing } | null>(null);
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
    /**
     * The comics the shelves are made of: the first page that came for this account. A new sort, a search or a later
     * page never changes them, so nothing above the reader moves; the page of a visit that begins with the Kids-friendly
     * filter gives way to the whole one. `whole`: there are no others.
     */
    const [home, setHome] = useState<{ owner: string | null; version: number; kidsOnly: boolean; failed: boolean; whole: boolean; cards: PublicProject[] } | null>(null);
    /** Comics with a place or a like that the first page does not hold, kept while the page is open. */
    const [past, setPast] = useState<{ owner: string | null; cards: PublicProject[] }>({ owner: null, cards: [] });
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    /** The listing request that failed: its first page (nothing listed) or a later one (the first pages stay). */
    const [loadFailure, setLoadFailure] = useState<'first' | 'more' | null>(null);
    const [filter, setFilter] = useState<GallerySort>('discovery');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    const [topic, setTopic] = useState<LibraryTopic | null>(topicOfEntry);
    // Kids-friendly starts as the person arranged it, and the button in All comics changes it for this visit. A filter that
    // is on stays on when another account signs in: only a person, or that account's own arrangement, says otherwise.
    const account = authLoading ? undefined : owner;
    const [kidsHeld, setKidsHeld] = useState({ account, known: !authLoading, arranged: layout.kids, on: layout.kids });
    if (kidsHeld.account !== account || kidsHeld.arranged !== layout.kids) {
        const carried = kidsHeld.account !== account && kidsHeld.on && (kidsHeld.known || !kidsHeld.arranged);
        setKidsHeld({ account, known: kidsHeld.known || !authLoading, arranged: layout.kids, on: layout.kids || carried });
    }
    const kids = kidsHeld.on;
    const kidsOnly = kids || topic?.kind === 'kids';
    // A topic is made of the comics its shelf or its tile counted, and of the listing's later pages. Only Kids-friendly
    // in a Library of more than one page asks for a listing of its own.
    const topicAsks = topic?.kind === 'kids' && !kids && home?.owner === owner && !home.failed && !home.whole;
    const sort: GallerySort = topicAsks ? 'discovery' : filter;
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
    /** Comics the whole Library lists (no search, no filter); null until the first unfiltered page arrives. */
    const [libraryTotal, setLibraryTotal] = useState<number | null>(null);
    /** The listing as it is drawn, for the effects that put it aside. */
    const held = useRef({ listing, aside, settled: false });
    held.current = { listing, aside, settled: !loading && loadFailure !== 'first' };
    const requestGeneration = useRef(0);
    const effectiveSort = useRef<'likes_count' | 'created_at'>('likes_count');
    const pageBusy = useRef(false);
    const sampleTitle = useRef<HTMLHeadingElement>(null);
    const libraryTitle = useRef<HTMLHeadingElement>(null);
    const previousSample = useRef<SampleStory | null>(null);
    const sampleReturnScroll = useRef(0);
    const sampleTrigger = useRef<HTMLAnchorElement | null>(null);
    const searchField = useRef<HTMLInputElement>(null);
    const kidsButton = useRef<HTMLButtonElement>(null);
    const grid = useRef<HTMLUListElement>(null);
    const moreButton = useRef<HTMLButtonElement>(null);
    /** The cards that were listed when more were asked for, until those are here. */
    const listedBefore = useRef<ReadonlySet<string> | null>(null);
    /** The comics that came last were none this view shows (finished ones, another style). */
    const [nothingAdded, setNothingAdded] = useState(false);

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
        setSearch('');
        setQuery('');
        setTopic(next);
    };
    useBackLayer(!!topic, () => setTopic(null), 'library-topic', 'route');
    // The topic's own history entry says which one it is, so a reload, or a Back to a page the browser did not keep, opens
    // it again (after the back layer, whose entry this is).
    useEffect(() => { if (topic) keepTopicEntry(topic); }, [topic]);
    useEffect(() => forgetBootEntry(), []);
    useEffect(() => {
        if (topic) {
            topicShown.current = true;
            window.scrollTo({ top: 0, behavior: 'instant' });
            topicTitleRef.current?.focus({ preventScroll: true });
            return undefined;
        }
        if (!topicShown.current) return undefined;
        const from = topicFrom.current;
        topicShown.current = false;
        topicFrom.current = null;
        const frame = window.requestAnimationFrame(() => {
            // Opened from a search, or from the page's address, there is no such control: the page's own title then.
            const opener = from?.el.isConnected && !from.el.closest('[hidden]') ? from.el : null;
            (opener ?? libraryTitle.current)?.focus({ preventScroll: true });
            window.scrollTo({ top: opener ? from!.scroll : 0, behavior: 'instant' });
            if (!held.current.settled) returning.current = opener;
        });
        return () => window.cancelAnimationFrame(frame);
    }, [topic]);
    // The listing had to be asked for again: what opened the topic is brought back into view once it is here.
    const returning = useRef<HTMLElement | null>(null);
    useEffect(() => {
        const opener = returning.current;
        if (loading || !opener) return;
        returning.current = null;
        if (document.activeElement === opener) opener.scrollIntoView?.({ block: 'nearest' });
    }, [loading]);
    const changeSearch = (value: string) => {
        setSearch(value);
        // Searching from a topic leaves it, and the reader stays in the search field.
        if (topic && value) { topicShown.current = false; setTopic(null); }
    };

    const fetchPage = useCallback(async (offset: number, generation: number) => {
        if (generation !== requestGeneration.current || pageBusy.current) return;
        pageBusy.current = true;
        setLoadFailure(null);
        if (offset === 0) setLoading(true);
        else setLoadingMore(true);
        const keepHome = (cards: PublicProject[], failed: boolean, whole: boolean) => {
            if (offset > 0 || query || topicAsks) return;
            setHome((previous) => previous && previous.owner === owner && previous.version === catalogVersion && !previous.failed && (failed || !previous.kidsOnly || kids)
                ? previous : { owner, version: catalogVersion, kidsOnly: kids, failed, whole, cards });
        };
        try {
            const cards = (order: 'likes_count' | 'created_at') => {
                // The listing rule (services/publicListing.ts) runs in the database: hidden comics never download.
                // The first page also asks for the count, so "N comics" counts every listed comic, not one page.
                let request = filterPublicListing(supabase.from('projects').select(DISCOVERY_SELECT, offset === 0 ? { count: 'exact' } : undefined));
                if (query) request = request.ilike('name', `%${literalLike(query)}%`);
                if (kids || topicAsks) request = request.in('content_rating', ['G', 'PG']);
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
            const mapped = publicCards(received, kids || topicAsks);
            const [hydrated, likedIds] = await Promise.all([
                Promise.all(mapped.map(hydratePreview)),
                user?.id ? getProjectLikeMap(mapped.map((project) => project.id), owner ?? undefined).catch(() => ({} as Record<string, boolean>)) : Promise.resolve({} as Record<string, boolean>)
            ]);
            if (generation !== requestGeneration.current) return;
            const page = hydrated.map((project) => ({ ...project, isLiked: !!likedIds[project.id] }));
            updateLikes(owner, (map) => seedLikes(map, page, likesInFlight.current));
            const count = (result as { count?: unknown }).count;
            const counted = typeof count === 'number' ? count : null;
            const more = received.length === GALLERY_PAGE_SIZE && !(offset === 0 && counted !== null && counted <= received.length);
            const hidden = received.length - mapped.length;
            keepHome(page, false, !more);
            if (offset === 0) {
                const total = counted !== null ? Math.max(mapped.length, counted - hidden) : more ? null : mapped.length;
                setListing({ owner, pages: [page], more, next: received.length, total, order: effectiveSort.current });
                if (!query && !kids && !topicAsks && total !== null) setLibraryTotal(total);
            } else setListing((previous) => ({
                ...previous, more, next: offset + received.length, total: previous.total === null ? null : Math.max(0, previous.total - hidden),
                pages: [...previous.pages, page.filter((project) => !previous.pages.some((earlier) => earlier.some((p) => p.id === project.id)))]
            }));
        } catch {
            if (generation === requestGeneration.current) {
                setLoadFailure(offset === 0 ? 'first' : 'more');
                // The Studio Originals still make a page without the listing.
                keepHome([], true, false);
            }
        } finally {
            if (generation === requestGeneration.current) {
                pageBusy.current = false;
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [query, kids, topicAsks, user?.id, updateLikes, catalogVersion]);

    const listingKey = JSON.stringify([sort === 'recent' ? 'created_at' : 'likes_count', query, kids || topicAsks, owner, catalogVersion]);
    // Before the browser paints, so a listing that comes back does so with the page around it.
    useLayoutEffect(() => {
        const generation = ++requestGeneration.current;
        pageBusy.current = false;
        setLikeError(null);
        // A heart stays busy across a new sort or filter: its like belongs to the comic's one record, not to this listing.
        listedBefore.current = null;
        setNothingAdded(false);
        const kept = held.current.aside;
        if (kept?.key === listingKey) {
            effectiveSort.current = kept.listing.order;
            setListing(kept.listing);
            setLoadFailure(null);
            setLoading(false);
            setLoadingMore(false);
        } else {
            effectiveSort.current = sort === 'recent' ? 'created_at' : 'likes_count';
            setListing(NOTHING_LISTED);
            setLoadingMore(false);
            void fetchPage(0, generation);
        }
        return () => {
            requestGeneration.current += 1;
            if (!query && !topicAsks && held.current.settled) setAside({ key: listingKey, listing: held.current.listing });
        };
    }, [listingKey, fetchPage]);

    // Older reads may no longer be on the first page. Revalidate their slugs through exactly the public listing query;
    // local history never supplies a title, cover or private capability. They are asked for again whenever the first page
    // is (another account, a page the browser had kept), whatever the listing is showing then, so a comic that has been
    // withdrawn goes from these rows too.
    const pastCards = past.owner === owner ? past.cards : NO_CARDS;
    useEffect(() => {
        if (!home || home.owner !== owner) return undefined;
        if (home.whole || home.failed || (!reads.length && !owner)) {
            setPast((previous) => previous.owner === owner && !previous.cards.length ? previous : { owner, cards: NO_CARDS });
            return undefined;
        }
        let cancelled = false;
        const missing = reads.map(row => row.slug).filter(slug => !isOriginalSlug(slug) && !home.cards.some(project => shareSlugOf(project) === slug));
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
                        typeof id === 'string' && !home.cards.some(project => project.id === id));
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
            } catch {
                // The rest of the Library stays available, without comics nobody could check.
                if (!cancelled) setPast({ owner, cards: NO_CARDS });
            }
        })();
        return () => { cancelled = true; };
    }, [reads, home, owner, updateLikes]);

    const anyListed = listing.pages.some((page) => page.length > 0);
    useEffect(() => { if (!loading && !loadFailure && anyListed) setShelvesOn(true); }, [loading, loadFailure, anyListed]);

    // ── What is on the page ──────────────────────────────────────────────────────────────────────────────────────
    const isSearching = search.trim() !== query;
    const searching = !!query || !!search.trim();
    /** All comics alone, in place of the shelves. */
    const results = searching || !!topic;
    /** The listing and the Originals have both answered, for this account. */
    const homeReady = !authLoading && home?.owner === owner && originalsSettled;
    const homeCards = home?.owner === owner ? home.cards : NO_CARDS;
    const homeWhole = home?.owner === owner && home.whole;

    const places = useMemo(() => new Map(reads.filter(read => !isFinished(read)).map(read => [read.slug, { page: read.page, pages: read.lastPage }])), [reads]);
    const finished = useMemo(() => new Set(reads.filter(isFinished).map(read => read.slug)), [reads]);
    const placeOf = (card: LibraryCard) => places.get(librarySlug(card) ?? '');
    const isHidden = useCallback((card: LibraryCard) => (kids && !isKidsFriendly(card.contentRating)) || (layout.hideFinished && finished.has(librarySlug(card) ?? '')), [kids, layout.hideFinished, finished]);

    const everyComic = useMemo(() => [...originals, ...homeCards].map(shelfComicOf), [originals, homeCards]);
    const comics = useMemo(() => everyComic.filter(comic => !isHidden(comic.card)), [everyComic, isHidden]);
    const reading = useMemo(() => {
        if (comics.length < READING_MIN || !isShown(layout, 'reading')) return [];
        const listed: LibraryCard[] = uniqueCards<LibraryCard>([...originals, ...homeCards, ...pastCards]);
        return readingRow(listed.filter(card => !isHidden(card)).map(shelfComicOf), reads);
    }, [comics.length, layout, originals, homeCards, pastCards, isHidden, reads]);
    const day = useMemo(() => dayNumber(Date.now()), [catalogVersion]);
    const featured = useMemo(() => (homeReady ? featuredComic(everyComic, layout, day, comic => !isHidden(comic.card)) : undefined), [homeReady, everyComic, layout, day, isHidden]);
    // Today's picks (services/libraryDiscovery.ts). A comic in progress is on Continue reading; while that row is not on
    // the page, one of them leads the picks instead. The featured comic is never one of the three, only a reason for them,
    // and so is a finished comic while those are hidden.
    const ranked = useMemo(() => {
        if (!homeReady) return [];
        const toComic = (rows: LibraryCard[]) => rows.map(row => discoveryComic(row, isOriginalCard(row) ? NO_LIKES : likeOf(likeMap, row)))
            .filter((c): c is DiscoveryComic => !!c);
        return libraryPicks(
            toComic(comics.filter(comic => comic.key !== featured?.key).map(comic => comic.card)),
            reads.map(read => reading.length || read.slug === featured?.slug ? { ...read, page: read.lastPage } : read),
            toComic([...originals, ...homeCards, ...pastCards].filter(card => !kids || isKidsFriendly(card.contentRating))));
    }, [homeReady, comics, featured, reading.length, reads, originals, homeCards, pastCards, kids, likeMap]);
    const picks = useMemo(() => {
        const cards = new Map([...pastCards.filter(card => !isHidden(card)).map(shelfComicOf), ...comics].map(comic => [comic.slug, comic]));
        return ranked.flatMap(pick => { const comic = cards.get(pick.slug); return comic ? [{ ...pick, comic }] : []; });
    }, [ranked, pastCards, isHidden, comics]);
    const plan = useMemo(() => planShelves({ comics, complete: homeWhole, layout, featured, reading, picks: picks.map(pick => pick.comic), kidsOnly: kids }), [comics, homeWhole, layout, featured, reading, picks, kids]);
    // What the rows show, as All comics' order takes it: from when the page was put together, not from the last like or
    // the last page read, so no card in the grid moves under a reader's hand.
    const placesKnown = !owner || !!progress.current?.data || !!progress.current?.error;
    const shownInRows = useMemo(() => (homeReady ? plan.shown : NONE_SHOWN), [homeReady, home, originals, layout, kids, placesKnown]);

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
    // A Library too small for a For you shelf has its picks at the head of the grid.
    const leads = !results && !kids && filter === 'discovery' && homeReady && listing.owner === owner && comics.length < SHELVES_MIN && isShown(layout, 'picks') ? picks : NO_PICKS;
    const leading = new Map(leads.map(pick => [pick.slug, pick]));
    /** A search finds an art style in the comics this visit has loaded; the database looks at titles alone. */
    const styleFinds = useMemo(() => {
        const term = query.toLocaleLowerCase();
        if (!term) return NO_CARDS;
        return uniqueCards([...homeCards, ...(aside?.listing.owner === owner ? aside.listing.pages.flat() : [])])
            .filter(card => card.styleName?.toLocaleLowerCase().includes(term) && !card.name.toLocaleLowerCase().includes(term) && (!kids || isKidsFriendly(card.contentRating)))
            .filter(card => !listing.pages[0]?.some(found => found.id === card.id));
    }, [query, homeCards, aside, owner, kids, listing.pages]);
    /**
     * The comics of this view, a page at a time: each page is in the view's order and a later one comes after the earlier
     * ones, so loading more adds cards at the end and moves none. The Originals, and what a search finds by its style,
     * come with the first page.
     */
    const pages = useMemo(() => {
        const own = listing.owner === owner ? listing.pages : [];
        // A topic starts with the comics its shelf or its tile counted.
        const members = topic?.kind === 'originals' ? [] : !topic || topicAsks ? own : [homeCards, ...own.map(page => page.filter(card => !homeCards.some(first => first.id === card.id)))];
        const [first = NO_CARDS, ...later] = members;
        const sorted = (page: ShelfComic<LibraryCard>[]): ShelfComic<LibraryCard>[] => {
            if (topic?.kind === 'new' || (!topic && filter === 'recent')) return page.sort(newestFirst);
            if (topic) return page.sort((a, b) => likedRank(layout.styles, a.style) - likedRank(layout.styles, b.style));
            if (filter === 'trending') return page.sort((a, b) => (b.card.likesCount ?? 0) - (a.card.likesCount ?? 0));
            return searching ? page : discoverOrder(page, layout.styles, shownInRows);
        };
        const inOrder = (cards: readonly LibraryCard[]): LibraryCard[] => sorted(cards.map(shelfComicOf)).map(comic => comic.card);
        return [inOrder([...(topic?.kind === 'new' ? [] : visibleOriginals), ...first, ...styleFinds]), ...later.map(inOrder)];
    }, [listing, owner, topic, topicAsks, homeCards, visibleOriginals, styleFinds, filter, searching, layout.styles, shownInRows]);
    const inView = [...leads.map(pick => pick.comic.card), ...uniqueCards(pages.flat()).filter(project => !leading.has(librarySlug(project) ?? ''))]
      .filter(project => (!kidsOnly || isKidsFriendly(project.contentRating)) && (topic?.kind !== 'style' || shelfComicOf(project).style === topic.style));
    // A finished comic somebody has hidden is still found by a search.
    const shownProjects = layout.hideFinished && !searching ? inView.filter(project => !finished.has(librarySlug(project) ?? '')) : inView;
    const finishedHidden = inView.length - shownProjects.length;
    // A topic has every comic it can have once the Library's every page is here; its number is said only then.
    const topicWhole = !!topic && (topic.kind === 'originals' || (homeWhole && !topicAsks) || (listing.owner === owner && !listing.more));
    const hasMore = listing.more && !topicWhole;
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
        void fetchPage(listing.next, requestGeneration.current);
    };
    const loadMore = () => {
        if (loadingMore) return;
        listedBefore.current = new Set(shownProjects.map(project => project.id));
        setNothingAdded(false);
        void fetchPage(listing.next, requestGeneration.current);
    };
    useEffect(() => { listedBefore.current = null; setNothingAdded(false); }, [topic, filter]);
    // The next comics are here: the focus goes to the first card that was not listed before. When this view shows none of
    // them it stays on Load more, or on the last card once there is nothing left to load.
    useEffect(() => {
        const before = listedBefore.current;
        if (!before || loadingMore || loadFailure) return;
        listedBefore.current = null;
        const cardAt = (at: number) => grid.current?.children[at]?.querySelector<HTMLAnchorElement>('a');
        const first = shownProjects.findIndex(project => !before.has(project.id));
        if (first < 0) setNothingAdded(true);
        // Somebody who has gone on to something else meanwhile stays there.
        if (document.activeElement && document.activeElement !== document.body && document.activeElement !== moreButton.current) return;
        (first >= 0 ? cardAt(first) : moreButton.current ?? cardAt(shownProjects.length - 1) ?? topicTitleRef.current)?.focus();
    }, [listing, loadingMore, loadFailure]);
    const showComics = loading || loadingMore || results || kidsOnly || hasMore || !!loadNotice || originalsFailed || inView.length > 0;
    // A topic is counted from what is here; every other view knows how many the database lists. With finished comics left
    // out, only the pages that are here can say which of them those are, so the number is "so far" until all are.
    const unsureHidden = hasMore && layout.hideFinished && !searching && finished.size > 0;
    const counted = topic || unsureHidden || listing.total === null ? null : listing.total;
    const shownCount = counted === null ? shownProjects.length : counted + visibleOriginals.length + styleFinds.length - finishedHidden;
    const soFar = counted === null && hasMore ? ' so far' : '';
    const few = !showTools && !hasMore && shownProjects.length > 0 && shownProjects.length <= LIBRARY_FEW_MAX;
    const countText = loading || isSearching ? 'Finding your next read…'
        : loadNotice && shownProjects.length === 0 ? 'Comics are temporarily unavailable.'
        : `${shownCount} ${shownCount === 1 ? 'comic' : 'comics'}${soFar}${query ? ` for “${query}”` : ''}${nothingAdded ? `. The comics that just loaded are not ones to show here${hasMore ? ', and there are more to load' : ''}` : ''}${finishedHidden ? `. ${finishedHidden} you have finished ${finishedHidden === 1 ? 'is' : 'are'} hidden.` : ''}`;

    // The words of a search that are a style's own name: its comics have a page of their own.
    const searchedStyle = searching && !isSearching ? knownStyle(query) : undefined;
    const wantedStyle = searchedStyle && comics.some(comic => comic.style === searchedStyle) ? searchedStyle : undefined;

    // Brings a section to the top of the window, under the app's bar: one with nothing on the page gives way to the next,
    // and none at all is the first.
    const sectionList = useRef<HTMLDivElement>(null);
    const showSection = (id?: LibrarySectionId) => {
        window.requestAnimationFrame(() => {
            const sections = Array.from(sectionList.current?.children ?? []) as HTMLElement[];
            const at = Math.max(0, sections.findIndex(el => el.dataset.librarySection === id));
            const seen = [...sections.slice(at), ...sections.slice(0, at).reverse()].find(el => !el.hidden && el.childElementCount > 0);
            seen?.scrollIntoView?.({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
        });
    };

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
        setKidsHeld(now => ({ ...now, on: !kids }));
    };
    const clearSearch = () => { setSearch(''); setQuery(''); searchField.current?.focus({ preventScroll: true }); };
    // Clearing takes away what this visit put on, never the filter the page was arranged with: its own button does that.
    const kidsAdded = kids && !layout.kids;
    const clearFilters = () => {
        setSearch('');
        setQuery('');
        if (kidsAdded) setKidsHeld(now => ({ ...now, on: false }));
        kidsButton.current?.focus({ preventScroll: true });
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
                <Button ref={kidsButton} type="button" variant="outline" aria-pressed={kids} onClick={toggleKids} title="Only published comics rated G or PG by the publish check" className="library-kids">{kids ? <Check aria-hidden /> : <Baby aria-hidden />} Kids-friendly (G/PG)</Button>
                {(query || kidsAdded) && <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={clearFilters}>Clear filters</button>}
            </div>}
            <p className={cn('library-results-count', !showTools && 'sr-only')} role="status" aria-live="polite">{countText}</p>
            {originalsFailed && !nothingLoaded && <div role="status" className="library-inline-error"><p>Studio Originals could not be loaded.</p><Button type="button" variant="outline" size="sm" onClick={() => setOriginalsRefresh(n => n + 1)}>Try Originals again</Button></div>}
            {wantedStyle && <p className="library-style-offer"><button type="button" className={cn('library-reset', FOCUS_RING)} onClick={(event) => openTopic({ kind: 'style', style: wantedStyle }, event.currentTarget)}>See every {wantedStyle} comic</button></p>}
            {likeError && <p className="library-inline-error" role="alert">{likeError}</p>}
            {loading ? (
                <div aria-label="Loading the Library" className="library-grid" aria-busy="true">{Array.from({ length: showTools ? 8 : homeReady ? 2 : 4 }, (_, index) => <div key={index}><Skeleton className="library-cover" /><Skeleton shape="text" className="mt-3 w-3/4" /><Skeleton shape="text" className="mt-2 w-1/2" /></div>)}</div>
            ) : (
                <>
                    {shownProjects.length > 0 && <ul ref={grid} className="library-grid" data-layout={few ? 'few' : undefined} data-count={!results && !hasMore ? shownProjects.length : undefined}>
                        {shownProjects.map((project) => {
                            const slug = librarySlug(project);
                            const pick = slug ? leading.get(slug) : undefined;
                            const resume = placeOf(project)?.page;
                            return <LibraryGridCard
                                key={project.id}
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
                    {!loadNotice && inView.length === 0 && (hasMore || !!query || kidsOnly || !!topic) && <div className="library-empty"><BookOpen aria-hidden /><h3>{hasMore ? 'Keep exploring the Library.' : query ? 'No matching comics.' : kidsOnly ? 'No kids-friendly comics yet.' : 'Nothing here right now.'}</h3><p>{hasMore ? 'No readable comics appeared in this batch. Load the next comics below.' : query ? 'Try another title.' : kidsOnly ? 'Only published comics rated G or PG show here.' : 'Its comics are no longer in the Library.'}</p>{query ? <Button variant="outline" onClick={clearSearch}>Clear search</Button> : kidsAdded && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}</div>}
                    {!loadNotice && shownProjects.length === 0 && finishedHidden > 0 && <div className="library-empty"><BookOpen aria-hidden /><h3>You have finished every comic here.</h3><p>Finished comics are hidden, as you arranged it.</p><Button variant="outline" onClick={() => changeLayout({ ...layout, hideFinished: false })}>Show finished comics</Button></div>}
                    {loadNotice && <div role="alert" className="library-load-error"><p className="[overflow-wrap:anywhere]">{loadNotice}</p><p>{showSamples && isShown(layout, 'samples') ? 'Studio samples are still available below.' : 'Check your connection and try again.'}</p><Button variant="outline" onClick={retryLoad}>Try again</Button></div>}
                    {hasMore && !loadNotice && <div className="library-more"><Button ref={moreButton} type="button" variant="outline" loading={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading more comics…' : 'Load more comics'}{!loadingMore && <ArrowRight aria-hidden />}</Button><p>{counted === null ? `Showing ${shownProjects.length} so far.` : `Showing ${shownProjects.length} of ${shownCount} comics.`}</p></div>}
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
            {plan.browse.length > 0 && <LibraryStyles styles={plan.browse} counted={homeWhole} onOpen={(style, from) => openTopic({ kind: 'style', style }, from)} />}
            {plan.styles.map((row) => shelf(row.name, row, { kind: 'style', style: row.name }))}
        </div>,
        all: comicsSection,
        samples: showSamples && <LibrarySamples onNavigate={navigateSample} />
    };
    // Coming soon and the series load for themselves and say whether they have something. In a small Library For you is the
    // head of All comics.
    const empty = new Set(LIBRARY_SECTION_IDS.filter(id => homeReady && isShown(layout, id) && !(id === 'picks' && leads.length > 0) && (id === 'soon' ? !soonShows : id === 'series' ? !seriesShows : !sections[id])));

    return (
        <main data-comics-library="" data-comic-theme={theme} data-large-text={largeText ? '' : undefined} className="comics-library">
            <div className="comics-shell-width library-content" data-covers={layout.covers} data-arranging={arranging && !sample ? '' : undefined}>
                {sample && <LibrarySampleReader sample={sample} titleRef={sampleTitle} onNavigate={navigateSample} />}
                <div hidden={!!sample}>
                    {/* With a keyboard, every shelf stands before the grid. */}
                    {!results && homeReady && showComics && <a className={cn('library-skip', FOCUS_RING)} href="#library-community-title" onClick={(event) => { event.preventDefault(); topicTitleRef.current?.focus({ preventScroll: true }); showSection('all'); }}>Skip to All comics</a>}
                    <header className="library-heading">
                        <div className="library-heading-words">
                            <h1 ref={libraryTitle} tabIndex={-1}>Library</h1>
                            <p className="library-reading-note"><BookOpen aria-hidden /> Free to read. No account needed.</p>
                        </div>
                        {showTools ? <LibrarySearch fieldRef={searchField} value={search} finds={originals.length > 0 ? 'formats' : homeCards.some(card => card.styleName) ? 'styles' : 'titles'} onChange={changeSearch} onSubmit={() => setQuery(search.trim())} onClear={() => { setSearch(''); setQuery(''); }} />
                            : !homeReady && <Skeleton className="library-search-waiting" />}
                        <Button ref={arrangeButton} type="button" variant="ghost" className="library-arrange-open" aria-haspopup="dialog" aria-expanded={arranging} onClick={() => setArranging((open) => !open)}><SlidersHorizontal aria-hidden />Arrange</Button>
                    </header>
                    <div ref={sectionList} className="library-sections">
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
                    onClose={() => { const back = useLook.anchor?.isConnected ? useLook.anchor : libraryTitle.current; setUseLook(null); back?.focus({ preventScroll: true }); }}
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
                    onChange={changeLayout}
                    onTouched={showSection}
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
