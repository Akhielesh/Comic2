// The public reader (sharing.md §7.2, reader.md §2.1). Two sources:
//
//   slug    — `/c/<slug>[/embed]`: the frozen, allow-listed publication snapshot from the edge. It paints
//             at once from the server-injected boot card (#ds-share-boot), then shows the cover card
//             (Read → the immersive reader with its cover intro; Guided → panel by panel), or the inline
//             reader straight away for a deep link (?p=) and in embeds. Language picker (?lang=), Share,
//             Download (only when the author allows it; made in the browser from the public images),
//             Report (never for the owner), the "Make your own" call to action, and one honest
//             "This link isn't active" for unknown, revoked, unpublished and suspended links alike.
//   project — the legacy `/?view=read&id=` link and the owner's preview: /api/comic/public/:id
//             (signed links that expire mid-read are refreshed quietly). Anyone but the owner moves on to the
//             comic's `/c/<slug>` page (keeping ?p and ?lang), the full reader above.
//
// READ-ONLY by construction: this file only GETs the snapshot, posts anonymous view/complete/share
// events and the report form. Nothing here can edit, spend or reach anything but the published comic.
// Share-link downloads go through export/publicDownload (downloadPublicComic): the author's switch is
// enforced there too, only `pub/` public images are fetched (https, no credentials), and only PUBLISHED
// languages are ever exported — a reader looking at an unpublished source language is offered the
// published edition, by name. Every export's `notice` (fonts, smaller images) is shown.
// Links out of /c/* are full navigations (its enforced CSP must not carry over into the app).

import { isOriginalSlug } from '../../shared/comic/originals';
import { lookActionHrefs, originalDesign, publishedOriginalKey } from './library/originalLooks';
import { useComposedPagesCaps } from './library/useComposedPagesCaps';
import { openFeedbackReport } from '../../services/openFeedbackReport';
import { isProtectedStudioPath, directDisplayUrl, mergeUrls, type UrlEntry } from './signedAssets';
import { usePrivateUrlRenewal } from './usePrivateUrlRenewal';
import { createReadingRecorder } from '../../services/libraryReadingSync';
import { rememberLibraryPage } from '../../services/libraryDiscovery';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Download, ExternalLink, FileArchive, FileText, Flag, Home, Languages, Printer, RotateCcw, Scissors, X } from 'lucide-react';
import type { AssetRef, ComicDoc } from '../../shared/comic/doc';
import { buildShareUrl, SHARE_PATH, SLUG_RE, type PublicPublicationInfo, type ShareChannel } from '../../shared/comic/publication';
import { canServeToOwner, isContentRating, type ContentRating } from '../../shared/comic/safety';
import { dirOf, languageSpec, sameLanguage } from '../../shared/comic/languages';
import { COMIC_STUDIO_SKIN, COMICS_ORIGIN, comicsUrl } from '../../services/productHost';
import { useComicTheme } from './useComicTheme';
import { CANVAS_BG, FOCUS_RING } from '../chat/studioDesign';
import { Skeleton } from '../studio/kit/Shimmer';
import { GhostButton, IconButton, cx } from './board/ui';
import { aspectNumber } from './board/balloonGeometry';
import { ReaderLanguagePicker } from './i18n/ReaderLanguagePicker';
import { nextLanguage, readUrlLang, useReaderLanguage } from './i18n/readerLanguage';
import { readerLangTag, readerString } from './i18n/readerStrings';
import { ImmersiveReader } from './immersive/ImmersiveReader';
import { connectionHints, pageImageCache } from './immersive/pageImageCache';
import { slotStandIn } from './immersive/ReaderSlot';
import { ExportError } from './export/errors';
import { publicExportLanguage, publicExportLanguages } from './export/publicLanguages';
import { EmptyArt } from './library/procedural/EmptyArt';
import { useFormFactor } from './mobile/useFormFactor';
import { ComicReaderView, ReaderMenu, type ReaderMenuItem } from './reader/ComicReaderView';
import { ReaderCoverCard } from './reader/ReaderCoverCard';
import { legacyShareHref, readerStartFromSearch, type PublicReaderStart } from './reader/publicComicRoute';
import { coverAltOf, fieldLanguage, readerItems, resolvePageN } from './reader/readerModel';
import { RatingBadge } from './safety/RatingBadge';
import { ReportDialog } from './safety/ReportDialog';
import { ShareButton } from './share/ShareButton';
import type { ReaderShareChannel } from './share/ReaderShare';
import { copyText } from './share/useShareCapabilities';
import { LIBRARY_HREF } from './share/shareModel';
import { usePublicComic, type ShareBoot } from './share/usePublicComic';
import { loadPublicComic } from './studioApi';
import { rememberSeriesPlace, takeInParam, useNextIssue, useStoryPlace } from './reader/sets/seriesReader';
import { readPublicPointer } from '../../shared/comic/release/set';

const SeriesPage = React.lazy(() => import('./reader/sets/SeriesPage'));
const ReaderPrintKeep = React.lazy(() => import('./share/ReaderPrintKeep'));
const CollectionPage = React.lazy(() => import('./reader/sets/CollectionPage'));
const ScheduledCover = React.lazy(() => import('./reader/sets/ScheduledCover'));

export type PublicComicSource =
  | { kind: 'slug'; slug: string; embed?: boolean }
  | { kind: 'project'; projectId: string };

export interface PublicComicReaderProps {
  source?: PublicComicSource;
  /** Legacy form of `source: { kind: 'project', projectId }`. */
  projectId?: string;
  onClose?: () => void;
  /** The signed-in viewer owns this comic: no Report, no analytics. */
  isOwner?: boolean;
  /** Owner detection has settled (analytics wait for it, so an owner's own view is never counted). */
  identityReady?: boolean;
  /** A member on this device, or a guest in this tab. Omitted for non-app readers. */
  libraryReaderId?: string | null;
  /** Where the reader starts (default: read from the address bar: ?p= ?guided=1 ?panel=). */
  start?: PublicReaderStart;
  /**
   * How a legacy link (`project`) moves to the comic's `/c/<slug>` page: a full navigation that replaces the entry
   * (default location.replace). A host with a history layer of its own pops it first, so Back never lands on the old
   * link (which would move again).
   */
  navigate?: (href: string) => void;
}

type Status = 'loading' | 'ready' | 'not_found' | 'error';

/** Don't refresh links more often than this when images fail (project mode: signed links). */
const RELINK_COOLDOWN_MS = 60_000;

/** Where the cover card's "Made with Comic Studio" line goes: Comic Studio's own front page (a full navigation, never in-app). */
const MAKE_YOUR_OWN_HREF = '/';

const urlForMap = (urls: Record<string, string> | null) => (asset?: AssetRef | string | null): string | undefined => {
  if (!asset || !urls) return undefined;
  const path = typeof asset === 'string' ? asset : asset.path;
  if (!path) return undefined;
  if (/^(https?:|data:|blob:)/i.test(path)) return directDisplayUrl(path);
  return urls[path];
};

/** The rating the publish gate assigned (publication info when the edge sends it; the owner's own gate result otherwise). */
const ratingOf = (publication: PublicPublicationInfo | null | undefined, doc: ComicDoc | null): ContentRating | undefined => {
  const fromPub: unknown = publication?.rating;
  if (isContentRating(fromPub)) return fromPub;
  const gate = doc?.safety?.publish;
  return gate?.ok && isContentRating(gate.rating) ? gate.rating : undefined;
};

const parseAspect = (a?: string): number | undefined => {
  if (!a) return undefined;
  const n = aspectNumber(a as never);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

type DownloadKind = 'pdf' | 'zip' | 'zip_all';

/** What a finished download says: what came out, what was left out, and the export's own notice. */
export const downloadDoneText = (
  kind: DownloadKind,
  res: { pages?: number; files?: number; failed: unknown[]; skipped: string[]; notice?: string; languages?: string[] },
  langName?: string
): string => {
  const left = res.skipped.length + res.failed.length;
  const edition = langName ? ` (${langName})` : '';
  let text: string;
  if (kind === 'pdf') {
    const pages = res.pages ?? 0;
    text = left ? `Downloaded ${pages} page${pages === 1 ? '' : 's'}${edition} — ${left} couldn’t be included.` : `Downloaded the PDF${edition}.`;
  } else if (kind === 'zip') {
    text = left ? `Downloaded the page images${edition} — ${left} couldn’t be included.` : `Downloaded the page images${edition}.`;
  } else {
    const n = res.languages?.length ?? 0;
    text = left ? `Downloaded ${n} languages, a folder each — ${left} images couldn’t be included.` : `Downloaded ${n} languages, a folder each.`;
  }
  return res.notice ? `${text} ${res.notice}` : text;
};

/**
 * A calm line for a download that failed: an export's own message (ExportError) is written for the
 * reader; anything else (a network TypeError, a decoder crash) never shows raw.
 */
export const downloadFailedText = (err: unknown): string =>
  err instanceof ExportError && err.message.trim() ? `Couldn’t prepare the download: ${err.message.trim()}` : 'Couldn’t prepare the download. Please try again.';

const englishName = (code: string) => languageSpec(code)?.english || code;

interface ShellProps {
  mode: 'slug' | 'project';
  status: Status;
  errorMessage?: string | null;
  onRetry(): void;
  doc: ComicDoc | null;
  urls: Record<string, string> | null;
  onImageError?: () => void;
  boot: ShareBoot | null;
  slug?: string;
  publication?: PublicPublicationInfo | null;
  embed: boolean;
  start: PublicReaderStart;
  isOwner: boolean;
  identityReady: boolean;
  libraryReaderId?: string | null;
  onClose?: () => void;
  track?: (type: 'view' | 'complete' | 'share', lang?: string, channel?: ShareChannel) => void;
}

const ReaderShell: React.FC<ShellProps> = ({
  mode,
  status,
  errorMessage,
  onRetry,
  doc,
  urls,
  onImageError,
  boot,
  slug,
  publication,
  embed,
  start,
  isOwner,
  identityReady,
  libraryReaderId,
  onClose,
  track
}) => {
  const ff = useFormFactor();
  const { theme } = useComicTheme();
  const urlFor = useMemo(() => urlForMap(urls), [urls]);
  const published = mode === 'slug' ? publication?.languages : undefined;
  const [linkLanguage] = useState(readUrlLang);
  const suggestedLanguage = linkLanguage ?? (mode === 'slug' ? publication?.defaultLang || boot?.lang : undefined);
  const langEnv = useMemo(() => ({ search: suggestedLanguage ? `?lang=${encodeURIComponent(suggestedLanguage)}` : '' }), [suggestedLanguage]);
  const L = useReaderLanguage({ doc, published, persist: false, env: langEnv });
  const lang = L.lang;
  const [languageConfirmed, setLanguageConfirmed] = useState(false);
  const chooseBeforeReading = mode === 'slug' && !embed && !!L.slot && !languageConfirmed;
  // The reader's chrome speaks the reading language (readerStrings; English fills a gap).
  const t = useCallback((key: Parameters<typeof readerString>[1], vars?: Record<string, string | number>) => readerString(lang, key, vars), [lang]);
  const localized = L.localized;
  const source = doc?.format.language || 'en';
  // The page declares the reading language while the reader is open (the chrome is in it; screen readers pick the
  // voice from <html lang>), and gives the app's back on the way out.
  useEffect(() => {
    if (typeof document === 'undefined' || !lang) return;
    const html = document.documentElement;
    const prev = html.getAttribute('lang');
    html.setAttribute('lang', readerLangTag(lang));
    return () => {
      if (prev === null) html.removeAttribute('lang');
      else html.setAttribute('lang', prev);
    };
  }, [lang]);
  // A share link follows the author's switch; a legacy link carries the live publication's own (the owner's preview
  // has none: their own comic downloads).
  const allowDownload = mode === 'slug' ? !!(publication?.allowDownload ?? boot?.allowDownload) : publication ? !!publication.allowDownload : isOwner;
  const rating = ratingOf(publication, doc);
  // Never offered to the owner — not even for the moment before their identity is known.
  const editorial = !!slug && isOriginalSlug(slug);
  const canReport = mode === 'slug' && !!slug && SLUG_RE.test(slug) && !isOwner && identityReady;

  // ── View: the cover card, the inline reader, or the immersive reader over either ──
  const deepLinked = start.page !== undefined;
  const [preferredView, setView] = useState<'card' | 'inline'>(() => (embed || deepLinked || mode === 'project' ? 'inline' : 'card'));
  const view = chooseBeforeReading ? 'card' : preferredView;
  const [immersive, setImmersive] = useState<{ page?: number | 'cover'; intro: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  // A notice is in the reading language (t()), except a download's result: the export writes it (and its own notice) in
  // English, and the line says so (lang="en") so a screen reader reads it in an English voice.
  const [notice, setNoticeState] = useState<{ text: string; english?: boolean } | null>(null);
  const setNotice = useCallback((text: string | null, english = false) => setNoticeState(text === null ? null : { text, english }), []);
  const warmedPage = useRef<string | undefined>(undefined);

  // Warm one small image before the reader opens. The page's slot reuses this decoded entry.
  // Wait for the current cover to load first, and skip speculative traffic on metered or slow links.
  const warmFirstPage = useCallback(() => {
    if (mode !== 'slug' || view !== 'card' || status !== 'ready' || immersive || !localized || document.hidden) return;
    const net = connectionHints();
    if (net.saveData || net.slow) return;
    const items = readerItems(localized);
    const item = start.page ? items[resolvePageN(items, start.page).index] : items.find((entry) => entry.kind === 'page');
    const src = item && slotStandIn(item, { urlFor });
    if (!src || src.url === warmedPage.current) return;
    warmedPage.current = src.url;
    void pageImageCache.ensure(src.path, src.url, 'next');
  }, [mode, view, status, immersive, localized, start.page, urlFor]);

  // ── Title ──
  const title = localized?.cover.title || localized?.brief.title || boot?.card.title || 'Comic';
  const logline = localized?.brief.logline || localized?.cover.tagline || boot?.card.description;
  useEffect(() => {
    if (typeof document === 'undefined' || status === 'not_found') return;
    const prev = document.title;
    document.title = `${title} — DreamStream`;
    return () => {
      document.title = prev;
    };
  }, [title, status]);

  // ── Analytics: never for the owner; only once identity has settled ──
  const canTrack = mode === 'slug' && !editorial && identityReady && !isOwner && !!track;
  useEffect(() => {
    if (!canTrack || status !== 'ready' || chooseBeforeReading) return;
    track!('view', lang);
  }, [canTrack, status, chooseBeforeReading, track, lang]);
  const lastPageN = useMemo(() => (doc ? Math.max(0, ...readerItems(doc).map((i) => i.page?.n ?? 0)) : 0), [doc]);
  const readingSlug = mode === 'slug' && status === 'ready' && !embed && identityReady && !isOwner &&
    publication?.visibility === 'public' && publication.slug === slug ? slug : undefined;
  const memberRecorder = useRef<ReturnType<typeof createReadingRecorder> | undefined>(undefined);
  // A member's place is synced for every public book, the Studio Originals included (the database saves an edition's
  // place once comic_reader_library_originals.sql is applied; before that it answers "not saved"). With sync on, a place
  // in an Original the account cannot save stays in this tab under the consent epoch the recorder confirmed, so the
  // Library can offer Continue reading (services/libraryDiscovery.ts MEMBER_ORIGINALS_HISTORY_PREFIX). Never with sync off.
  useEffect(() => {
    if (!readingSlug || !libraryReaderId) return;
    const recorder = createReadingRecorder(libraryReaderId, readingSlug, editorial ? {
      keepUnsaved: (read, epoch) =>
        rememberLibraryPage({ slug: readingSlug, visibility: 'public' }, read.page, read.lastPage, { owner: libraryReaderId, epoch })
    } : undefined);
    memberRecorder.current = recorder;
    return () => { recorder.close(); memberRecorder.current = undefined; };
  }, [readingSlug, libraryReaderId, editorial]);
  useEffect(() => {
    if (!readingSlug || !page) return;
    if (libraryReaderId === null) rememberLibraryPage({ slug: readingSlug, visibility: 'public' }, page, lastPageN);
    else if (libraryReaderId) void memberRecorder.current?.record(page, lastPageN);
  }, [readingSlug, libraryReaderId, page, lastPageN]);
  // PUB-2: an issue of a series keeps this device's place in it, whatever the link's visibility (a family link too), so
  // the series page can offer "Continue Issue 3 · page 5" tomorrow, in another tab. A reader who is not signed in only:
  // a member's places follow their Library history and its consent.
  const seriesIssueSlug =
    mode === 'slug' && status === 'ready' && !embed && identityReady && !isOwner && libraryReaderId === null && publication?.slug === slug && !!readPublicPointer(doc?.issueOf)
      ? slug
      : undefined;
  useEffect(() => {
    if (!seriesIssueSlug || !page || lastPageN <= 0) return;
    rememberSeriesPlace(seriesIssueSlug, page, lastPageN);
  }, [seriesIssueSlug, page, lastPageN]);

  // "Complete" means read through to the end: a link that opens on the last page (?p=, the author's
  // start page) only counts once the reader has been on an earlier page too.
  const readEarlier = useRef(false);
  const onPageChange = useCallback(
    (n: number) => {
      setPage(n);
      if (n < lastPageN) readEarlier.current = true;
      else if (canTrack && lastPageN > 0 && readEarlier.current) track!('complete', lang);
    },
    [canTrack, lastPageN, track, lang]
  );

  // ── The `L` key switches language (not while typing or inside the immersive reader) ──
  useEffect(() => {
    const slot = L.slot;
    if (!slot || chooseBeforeReading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'l' && e.key !== 'L') return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      // Works in the immersive reader too, but never inside another dialog (the report form) or an open list.
      const dialog = el?.closest?.('[role="dialog"]');
      if (dialog && dialog.getAttribute('data-testid') !== 'immersive-reader') return;
      if (el?.closest?.('[role="listbox"],[role="menu"]')) return;
      const next = nextLanguage(slot.options, slot.current);
      if (next) slot.onChange(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [L.slot, chooseBeforeReading]);

  // The reader's own language stays in this visit. A recipient gets the publication's share link.
  const shareUrl = useMemo(() => {
    if (mode !== 'slug' || !slug || !SLUG_RE.test(slug)) return undefined;
    return buildShareUrl(COMICS_ORIGIN, slug);
  }, [mode, slug]);
  const sharedTitle = publication?.card.title || boot?.card.title || doc?.cover.title || doc?.brief.title || title;
  const sharedDescription = publication?.card.description || boot?.card.description || doc?.brief.logline || doc?.cover.tagline;
  const embedOpenHref = slug && SLUG_RE.test(slug) ? `${COMICS_ORIGIN}${SHARE_PATH(slug)}` : COMICS_ORIGIN;

  // ── Downloads: made here, from the public images; withheld pages are never included ──
  // Share link: only the published languages (never an unpublished source), through downloadPublicComic.
  // No publication info (yet) on a share link ⇒ nothing is exportable: never fall back to "the language
  // on screen", which could be an unpublished source (and would arm the readers' built-in PDF).
  const exportable = useMemo(
    () => (mode === 'slug' ? (doc && publication ? publicExportLanguages({ publication, doc }) : []) : doc ? [lang] : []),
    [mode, doc, publication, lang]
  );
  // The edition a single-language download produces: the reader's own when it is published, else the
  // author's default / first published one — and the menu names it, so nobody gets a surprise language.
  const downloadLang = mode === 'slug' ? (doc && publication ? publicExportLanguage({ publication, doc }, lang) : undefined) : lang;
  const readingExportable = !!downloadLang && sameLanguage(downloadLang, lang);
  const nameDownloadLang = exportable.length > 1 || !readingExportable;
  const [downloading, setDownloading] = useState<DownloadKind | null>(null);
  // PUB-4: Print & keep for readers (Print at home, Print-ready PDF), opened from the download menu.
  const [printOpen, setPrintOpen] = useState<'home' | 'shop' | null>(null);
  const safeUrlFor = useCallback((a?: AssetRef | string | null) => (a && typeof a === 'object' && !canServeToOwner(a) ? undefined : urlFor(a)), [urlFor]);
  // Resolves the line it showed, so a reader drawn over this notice (the immersive reader, the embed's
  // full-screen view) can repeat it.
  const download = useCallback(
    async (kind: DownloadKind): Promise<string | undefined> => {
      if (!doc || downloading || !allowDownload) return undefined;
      setDownloading(kind);
      setNotice(kind === 'pdf' ? t('preparingPdf') : kind === 'zip' ? t('preparingImages') : t('preparingAll'));
      try {
        let res: Parameters<typeof downloadDoneText>[1];
        if (mode === 'slug') {
          if (!publication || !urls) throw new ExportError('the comic is still loading.');
          const { downloadPublicComic } = await import('./export/publicDownload');
          res = kind === 'pdf' ? await downloadPublicComic({ publication, doc, urls }, 'pdf', { lang }) : await downloadPublicComic({ publication, doc, urls }, kind, { lang });
        } else if (kind === 'pdf') {
          // Owner preview / legacy link: the owner's own signed images, the edition being read.
          const { exportComicPdf } = await import('./export/pdfExport');
          res = await exportComicPdf(doc, safeUrlFor, { lang });
        } else {
          const { exportPngZip } = await import('./export/zipExport');
          res = await exportPngZip(doc, safeUrlFor, { lang });
        }
        const text = downloadDoneText(kind, res, kind !== 'zip_all' && nameDownloadLang && downloadLang ? englishName(downloadLang) : undefined);
        setNotice(text, true);
        return text;
      } catch (err) {
        const text = downloadFailedText(err);
        setNotice(text, true);
        return text;
      } finally {
        setDownloading(null);
      }
    },
    [doc, downloading, allowDownload, mode, publication, urls, lang, safeUrlFor, nameDownloadLang, downloadLang, setNotice, t]
  );
  // The menu names the edition a download makes: in English chrome by its English name, otherwise by its own.
  const editionName = (code: string) => (sameLanguage(lang, 'en') ? englishName(code) : languageSpec(code)?.endonym || englishName(code));
  const edition = nameDownloadLang && downloadLang ? ` (${editionName(downloadLang)})` : '';
  const downloadItems: ReaderMenuItem[] =
    allowDownload && localized && exportable.length > 0
      ? [
          { id: 'pdf', label: downloading === 'pdf' ? t('preparing') : `${t('downloadPdf')}${edition}`, icon: <FileText className="h-4 w-4" aria-hidden />, onSelect: () => void download('pdf'), disabled: !!downloading },
          { id: 'zip', label: downloading === 'zip' ? t('preparing') : `${t('downloadImages')}${edition}`, icon: <FileArchive className="h-4 w-4" aria-hidden />, onSelect: () => void download('zip'), disabled: !!downloading },
          ...(mode === 'slug' && exportable.length > 1
            ? [
                {
                  id: 'zip_all',
                  label: downloading === 'zip_all' ? t('preparing') : t('downloadAll', { n: exportable.length }),
                  icon: <Languages className="h-4 w-4" aria-hidden />,
                  onSelect: () => void download('zip_all'),
                  disabled: !!downloading
                }
              ]
            : []),
          // PUB-4 (owner decision 18): print downloads, from the published snapshot only, while downloads are on.
          ...(mode === 'slug' && publication && urls
            ? [
                { id: 'print_home', label: 'Print at home', icon: <Printer className="h-4 w-4" aria-hidden />, onSelect: () => setPrintOpen('home'), disabled: !!downloading },
                { id: 'print_shop', label: 'Print-ready PDF', icon: <Scissors className="h-4 w-4" aria-hidden />, onSelect: () => setPrintOpen('shop'), disabled: !!downloading }
              ]
            : [])
        ]
      : [];
  // The readers' download buttons (the immersive HUD and end card, the embed's menu) are offered only
  // when the language on screen is one the author published — and they never run the readers' own
  // built-in PDF (which draws from display URLs): they call `download('pdf')` above, so a share link's
  // file always comes from downloadPublicComic (pub/ images, published languages only).
  const builtInDownload = allowDownload && (mode === 'project' || readingExportable);
  const onShared = useCallback((channel: ReaderShareChannel) => {
    if (canTrack) track!('share', lang, channel);
  }, [canTrack, track, lang]);
  const pageLinkAvailable = !!shareUrl && !!publication && !!slug;
  const copyPageLink = async (n: number): Promise<boolean> => {
    if (!pageLinkAvailable || !slug || !publication || !doc?.pages.some((item) => item.n === n)) return false;
    const publishedLang = publication.languages.find((item) => sameLanguage(item, lang));
    const link = buildShareUrl(COMICS_ORIGIN, slug, { page: n, lang: publishedLang, via: 'copy' }, { defaultLang: publication.defaultLang });
    const copied = await copyText(link);
    if (copied) onShared('copy');
    return copied;
  };
  const reportComic = () => {
    if (editorial) openFeedbackReport('feedback', `About “${title}”${page ? ', page ' + page : ''}: `);
    else setReportOpen(true);
  };
  const moreItems: ReaderMenuItem[] = canReport
    ? [{ id: 'report', label: t('report'), icon: <Flag className="h-4 w-4" aria-hidden />, onSelect: reportComic }]
    : [];

  if (pageLinkAvailable && view === 'inline' && page > 0) {
    moreItems.unshift({ id: 'page-link', label: t('copyPageLink', { n: page }), icon: <BookOpen className="h-4 w-4" aria-hidden />, onSelect: async () => {
      setNotice(await copyPageLink(page) ? t('pageLinkCopied') : t('pageLinkFailed'));
    } });
  }
  // A published Studio Original read by a signed-in reader who is not its owner (STY-5): its look actions in place of
  // register interest. They are links into the app (this page stays read-only and never reads the reader's comics).
  const lookSlug = mode === 'slug' && editorial && !embed && !isOwner && !!libraryReaderId && slug && publishedOriginalKey(slug) ? slug : undefined;
  // "Use this page design" (LAY-5) joins them when composed pages are on for this reader: the caps are asked once, when
  // the reader first reaches the last page (the End card follows it), never before and never on a timer.
  const [reachedEnd, setReachedEnd] = useState(false);
  useEffect(() => { if (lastPageN > 0 && page >= lastPageN) setReachedEnd(true); }, [page, lastPageN]);
  const composedPages = useComposedPagesCaps(libraryReaderId, !!lookSlug && reachedEnd);
  const designSlug = lookSlug && composedPages && originalDesign(lookSlug) ? lookSlug : undefined;
  // PUB-2: an issue of a series fills the End card's "Next: Issue 3" once the reader reaches its last two pages (the
  // series page is read once, on that event; never on a timer).
  const nextIssue = useNextIssue(doc, lastPageN > 0 && page >= lastPageN - 1);
  // PUB-3: a story opened from a collection page (`?in=`, taken out of the address bar at once) reads that collection once
  // on opening; only when it lists this story do "Story 2 of 4 · Contents" and "Next story" show.
  const [inSlug] = useState(() => (mode === 'slug' && !embed ? takeInParam() : null));
  const story = useStoryPlace(mode === 'slug' ? slug : undefined, inSlug);
  const endCard = useMemo(
    () => {
      const look = lookSlug ? lookActionHrefs(lookSlug) : undefined;
      return {
        ...(story?.next && !embed ? { nextStory: story.next } : {}),
        ...(nextIssue && !embed ? { nextIssue } : {}),
        authorName: boot?.card.creator,
        shareUrl,
        // The End card's one filled button when there is nothing to read next, and register interest beside it
        // (never for the owner or inside an embed).
        browseLibraryHref: embed ? undefined : LIBRARY_HREF,
        makeLikeThisHref: embed || isOwner ? undefined : comicsUrl('/#register'),
        ...(look ? { lookActions: { title: sharedTitle, startHref: look.start, useHref: look.use, ...(designSlug ? { designHref: look.design } : {}) } } : {})
      };
    },
    [boot?.card.creator, embed, isOwner, shareUrl, lookSlug, designSlug, sharedTitle, nextIssue, story]
  );

  const confirmReadingLanguage = () => {
    if (!chooseBeforeReading) return;
    setLanguageConfirmed(true);
    try {
      const url = new URL(window.location.href);
      for (const key of ['lang', 'guided', 'panel']) url.searchParams.delete(key);
      if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
    } catch {
      // Reading still works when the host prevents address changes.
    }
  };
  const startReading = () => {
    if (deepLinked) {
      confirmReadingLanguage();
      setView('inline');
      return;
    }
    confirmReadingLanguage();
    openImmersive();
  };
  const openImmersive = () => {
    if (!doc) return;
    setImmersive({
      intro: start.page === undefined,
      ...(start.page !== undefined ? { page: start.page === 0 ? 'cover' : start.page } : {})
    });
  };
  // Embeds have no header: the reader's own Share (Web Share, else copy the link).
  const shareNow = useCallback(async () => {
    if (!shareUrl) return;
    try {
      const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
      if (typeof nav.share === 'function') {
        await nav.share({ title: sharedTitle, url: shareUrl });
        onShared('native');
        return;
      }
      if (!await copyText(shareUrl)) throw new Error('Copy failed');
      onShared('copy');
      setNotice(t('linkCopied'));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setNotice(t('shareFailed'));
    }
  }, [shareUrl, onShared, sharedTitle, t, setNotice]);

  // Keep the publication's preloaded cover variant after the snapshot arrives. Only try the
  // original when the variant fails, so an ordinary share never downloads the cover twice.
  const coverAsset = doc?.cover.render.asset;
  const originalCoverUrl = coverAsset && urlFor(coverAsset);
  const shareCoverUrl = mode === 'slug' ? publication?.card.coverUrl || boot?.card.coverUrl : undefined;
  const coverUrl = shareCoverUrl || originalCoverUrl;
  const coverAspect = coverAsset?.w && coverAsset.h ? coverAsset.w / coverAsset.h : parseAspect(boot?.card.aspect) ?? (doc ? aspectNumber(doc.format.pageAspect) : undefined);
  // How many pages there are to read (the share card counts the same: a snapshot's drawn pages).
  const pageCount = doc ? readerItems(doc).filter((i) => i.kind === 'page').length : boot?.card.pageCount;
  // The language the title and logline are written in: the edition's when it translated them, else the source's.
  const titleLang = doc && localized ? fieldLanguage(doc, localized, (d) => d.cover.title || d.brief.title) : boot?.lang;
  const loglineLang = doc && localized ? fieldLanguage(doc, localized, (d) => d.brief.logline || d.cover.tagline) : boot?.lang;
  const rtl = doc?.format.readingDirection === 'rtl';
  // The cover's own description (an Original's, a handmade cover's) is English in every edition: it carries lang="en".
  const coverSource = localized ?? doc;
  const coverDescription = coverSource ? coverAltOf(coverSource, '') : undefined;
  const compact = ff.widthClass === 'compact';

  // ── States ──
  const header = !embed && (
    <header
      className="relative z-30 flex shrink-0 items-center gap-1.5 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-1.5 backdrop-blur-md"
      style={{ paddingTop: 'max(6px, var(--sa-top))', paddingLeft: 'max(10px, var(--sa-left))', paddingRight: 'max(10px, var(--sa-right))' }}
      data-testid="public-reader-header"
    >
      {onClose ? (
        <IconButton label={t('closeReader')} onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      ) : (
        <BookOpen className="ml-1 h-4 w-4 shrink-0 text-[var(--ds-accent)]" aria-hidden />
      )}
      <div className="min-w-0 flex-1 px-1">
        {doc || boot ? (
          <>
            {/* The cover card carries the page's h1; the inline reader's title is the header's. */}
            {React.createElement(
              view === 'card' && status !== 'not_found' && status !== 'error' ? 'p' : 'h1',
              { className: 'truncate text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]', ...(titleLang ? { lang: readerLangTag(titleLang), dir: dirOf(titleLang) } : {}) },
              title
            )}
            {logline && !compact && (
              <p className="truncate text-[12px] leading-snug text-[var(--ds-muted)]" {...(loglineLang ? { lang: readerLangTag(loglineLang), dir: dirOf(loglineLang) } : {})}>
                {logline}
              </p>
            )}
          </>
        ) : status === 'loading' ? (
          <div className="space-y-1.5 py-0.5" aria-hidden>
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
        ) : (
          <p className="text-[15px] font-semibold tracking-tight text-[var(--ds-ink)]">Comic</p>
        )}
      </div>
      {status === 'ready' && (
        <div className="flex shrink-0 items-center gap-0.5">
          {rating && !compact && <RatingBadge rating={rating} />}
          {L.slot && !chooseBeforeReading && <ReaderLanguagePicker {...L.slot} source={source} compact={compact} />}
          {shareUrl && (
            <ShareButton compact target={{ url: shareUrl, title: sharedTitle, text: sharedDescription || undefined, onShared }} />
          )}
          {downloadItems.length > 0 && <ReaderMenu label={t('download')} icon={<Download className="h-4 w-4" />} items={downloadItems} />}
          {moreItems.length > 0 && <ReaderMenu label={t('more')} items={moreItems} />}
        </div>
      )}
    </header>
  );

  let main: React.ReactNode;
  if (status === 'not_found') {
    main =
      mode === 'slug' ? (
        <div className="flex h-full items-center justify-center p-6">
          <div role="alert" className="max-w-md rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-6 text-center shadow-sm">
            {/* Procedural art only: a dead link must never wake the backend for decoration. */}
            <div className="mb-2 flex justify-center">
              <EmptyArt variant="reader" />
            </div>
            <p className="text-[15px] font-semibold text-[var(--ds-ink)]">This link isn’t active</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ds-muted)]">The creator may have turned this link off.</p>
            {!embed && (
              <a
                href={MAKE_YOUR_OWN_HREF}
                className={`mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
              >
                <Home className="h-4 w-4" aria-hidden /> Go to DreamStream
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-full items-center justify-center p-6">
          <div role="alert" className="max-w-md rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-6 text-center shadow-sm">
            <div className="mb-2 flex justify-center">
              <EmptyArt variant="reader" />
            </div>
            <p className="text-[15px] font-semibold text-[var(--ds-ink)]">This comic isn’t available</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ds-muted)]">{errorMessage}</p>
            {onClose && (
              <div className="mt-4 flex justify-center">
                <GhostButton size="sm" onClick={onClose}>
                  Close
                </GhostButton>
              </div>
            )}
          </div>
        </div>
      );
  } else if (status === 'error') {
    main = (
      <div className="flex h-full items-center justify-center p-6">
        <div role="alert" className="max-w-md rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-6 text-center shadow-sm">
          <div className="mb-2 flex justify-center">
            <EmptyArt variant="reader" />
          </div>
          <p className="text-[15px] font-semibold text-[var(--ds-ink)]">Couldn’t open this comic</p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ds-muted)]">{errorMessage || 'Check your connection and try again.'}</p>
          <div className="mt-4 flex justify-center gap-2">
            <GhostButton size="sm" onClick={onRetry}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Try again
            </GhostButton>
            {onClose && (
              <GhostButton size="sm" onClick={onClose}>
                Close
              </GhostButton>
            )}
          </div>
        </div>
      </div>
    );
  } else if (view === 'card' && (doc || boot)) {
    main = (
      <div className="h-full overflow-y-auto overscroll-contain">
        <ReaderCoverCard
          title={title}
          logline={logline}
          creator={publication?.card.creator || boot?.card.creator}
          {...(coverDescription?.alt ? { coverAlt: coverDescription.alt, coverAltLang: coverDescription.lang } : {})}
          coverUrl={coverUrl}
          fallbackCoverUrl={shareCoverUrl && originalCoverUrl !== shareCoverUrl ? originalCoverUrl : undefined}
          aspect={coverAspect}
          pageCount={pageCount}
          kindLabel={boot?.card.kindLabel}
          rtl={rtl}
          rating={rating}
          themeColor={boot?.card.themeColor}
          loading={status !== 'ready'}
          onCoverReady={warmFirstPage}
          onReadingIntent={warmFirstPage}
          languageChoice={chooseBeforeReading ? L.slot : undefined}
          onRead={startReading}
          onReadHere={deepLinked ? undefined : () => {
            confirmReadingLanguage();
            setView('inline');
          }}
          cta={isOwner ? undefined : { label: t('madeWith', { name: 'Comic Studio' }), href: MAKE_YOUR_OWN_HREF }}
          chromeLang={readerLangTag(lang)}
          lang={titleLang ? readerLangTag(titleLang) : undefined}
          loglineLang={loglineLang ? readerLangTag(loglineLang) : undefined}
          labels={{
            read: t('startReading'),
            readHere: t('readHere'),
            opening: t('opening'),
            readsRightToLeft: t('readsRightToLeft'),
            chooseLanguage: t('chooseLanguage'),
            byCreator: (name) => t('byCreator', { name }),
            pageCount: (n) => (n === 1 ? t('onePage') : t('pageCount', { n })),
            coverOf: (name) => t('coverOf', { title: name }),
            loadingCover: t('loadingCover'),
            coverUnavailable: t('coverUnavailable')
          }}
        />
      </div>
    );
  } else if (doc && status === 'ready') {
    main = (
      <ComicReaderView
        doc={doc}
        urlFor={urlFor}
        initialPage={start.page === 0 ? 'cover' : start.page}
        onPageChange={onPageChange}
        onCopyPageLink={pageLinkAvailable ? copyPageLink : undefined}
        onPublicShare={onShared}
        syncUrl={mode === 'slug'}
        syncLanguageInUrl={embed}
        language={L.slot}
        endCard={endCard}
        chrome={embed || compact ? 'auto-hide' : 'docked'}
        immersiveEntry
        onShare={embed && shareUrl ? () => void shareNow() : undefined}
        // The embed has no header menu: its ⋯ Download goes through the same gated public download (its
        // full-screen reader repeats the returned line over this page's notice).
        onDownload={embed && builtInDownload ? () => download('pdf') : undefined}
        // With a header (its Download menu), the inline reader adds no second menu entry — but the
        // full-screen reader its "Full screen" opens, and the End card, still offer the same gated
        // download (publish-share-reader-05: a ?p= deep link → Full screen had none).
        readerDownload={!embed && builtInDownload ? () => download('pdf') : undefined}
        onReport={
          embed && canReport
            ? (n) => {
                setPage(n);
                reportComic();
              }
            : undefined
        }
        // The header carries the badge from tablet width up; phones and embeds show it in the toolbar.
        rating={embed || compact ? rating : undefined}
        onImageError={onImageError}
        toolbarExtra={
          embed ? (
            <a
              href={embedOpenHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-[12px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:h-11 coarse:min-w-[44px]`}
            >
              {/* Icon-only in a narrow frame (the name stays for screen readers). Measured in JS: this
                  app's raw `screens` disable Tailwind's max-[…] variants (they emit nothing). */}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden /> <span className={cx(ff.width > 0 && ff.width <= 400 && 'sr-only')}>Open on DreamStream</span>
            </a>
          ) : undefined
        }
      />
    );
  } else {
    main = (
      <div className="flex h-full items-center justify-center p-6" role="status" aria-live="polite">
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="aspect-[2/3] w-full rounded-xl" />
          <p className="text-center text-[13px] text-[var(--ds-muted)]">Opening the comic…</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cx('flex h-full min-h-0 flex-col', CANVAS_BG)}
      style={embed ? undefined : { paddingBottom: view === 'inline' ? 'var(--sa-bottom)' : undefined }}
      data-testid="public-comic-reader"
      data-view={view}
      data-embed={embed ? 'true' : undefined}
      // The public reader renders in the Atlas design language wherever it is mounted (the comics
      // host sets the same attribute on <html>; on the apex this root is the skin's boundary).
      data-ds-skin={COMIC_STUDIO_SKIN}
      data-comic-theme={theme}
    >
      {header}
      <main
        className="relative min-h-0 flex-1"
        style={
          embed
            ? { paddingTop: 'var(--sa-top)' }
            : // The inline reader's toolbar and page edges stay clear of a landscape notch (the cover
              // card's room runs edge to edge and centres its own content).
              view === 'inline' && status === 'ready'
              ? { paddingLeft: 'var(--sa-left)', paddingRight: 'var(--sa-right)' }
              : undefined
        }
      >
        {main}
        {notice && (
          <p role="status" className="absolute inset-x-3 bottom-3 z-30 mx-auto flex w-fit max-w-[calc(100%-24px)] items-center gap-1.5 rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] py-1 pl-3 pr-1 text-[12px] text-[var(--ds-ink)] shadow-sm backdrop-blur-md">
            <span className="min-w-0 [overflow-wrap:anywhere]" {...(notice.english ? { lang: 'en', dir: 'ltr' } : { dir: dirOf(lang) })}>
              {notice.text}
            </span>
            <IconButton size="sm" label={t('dismiss')} onClick={() => setNotice(null)}>
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </p>
        )}
      </main>

      {immersive && doc && (
        <ImmersiveReader
          doc={doc}
          urlFor={urlFor}
          language={L.slot}
          endCard={endCard}
          storyPlace={story}
          intro={immersive.intro}
          initialPage={immersive.page}
          allowDownload={builtInDownload}
          // The host's gated download replaces the immersive reader's built-in PDF (onDownload wins).
          onDownload={builtInDownload ? () => download('pdf') : undefined}
          syncUrl={mode === 'slug'}
          syncLanguageInUrl={embed}
          onImageError={onImageError}
          onPageChange={onPageChange}
          onCopyPageLink={pageLinkAvailable ? copyPageLink : undefined}
          onPublicShare={onShared}
          onExit={() => setImmersive(null)}
        />
      )}
      {printOpen && doc && publication && urls && (
        <React.Suspense fallback={null}>
          <ReaderPrintKeep src={{ publication, doc, urls }} lang={downloadLang} initial={printOpen} onClose={() => setPrintOpen(null)} />
        </React.Suspense>
      )}
      {canReport && !editorial && slug && <ReportDialog slug={slug} page={page || undefined} open={reportOpen} onClose={() => setReportOpen(false)} title={t('report')} />}
    </div>
  );
};

/** `/c/<slug>`: the edge snapshot + boot card. */
const SlugReader: React.FC<{ slug: string; embed: boolean; isOwner: boolean; identityReady: boolean; libraryReaderId?: string | null; start: PublicReaderStart; onClose?: () => void }> = ({
  slug,
  embed,
  isOwner,
  identityReady,
  libraryReaderId,
  start,
  onClose
}) => {
  const pc = usePublicComic(slug, { isOwner });
  const embedMode = embed || !!pc.boot?.embed;
  const bootStart = pc.boot?.page !== undefined && start.page === undefined ? { ...start, page: pc.boot.page } : start;
  const { track: rawTrack } = pc;
  const track = useCallback((type: 'view' | 'complete' | 'share', lang?: string, channel?: ShareChannel) => rawTrack(type, channel, lang), [rawTrack]);
  // PUB-5: a link still to come is its Coming soon page (the edge sent no pages). The boot card paints it at once when the
  // edge's clock said so; the answer from the API decides after that.
  const teaser = pc.status === 'teaser' ? pc.teaser : null;
  const bootTeaser = !teaser && pc.status === 'loading' && pc.boot?.releaseAt !== undefined && pc.boot.releaseAt > Date.now() ? pc.boot : null;
  if (teaser || bootTeaser) {
    const card = teaser ? teaser.publication.card : bootTeaser!.card;
    const releaseAt = teaser ? teaser.publication.releaseAt : bootTeaser!.releaseAt!;
    return (
      <React.Suspense fallback={null}>
        <ScheduledCover
          slug={slug}
          title={card.title || 'Comic'}
          {...(card.description ? { description: card.description } : {})}
          {...(card.coverUrl ? { coverUrl: card.coverUrl } : {})}
          {...(card.kindLabel ? { kindLabel: card.kindLabel } : {})}
          {...(teaser?.publication.rating ? { rating: teaser.publication.rating } : {})}
          releaseAt={releaseAt}
          {...(teaser?.issueOf ? { issueOf: teaser.issueOf } : {})}
          embed={embedMode}
          onReadNow={pc.retry}
          {...(onClose ? { onClose } : {})}
        />
      </React.Suspense>
    );
  }
  // PUB-2: a series link is its series page (its issues, Start or Continue, Follow), never a reader of its own; it keeps
  // the public pages' way home, Library link and Report.
  if (pc.data?.doc?.series?.kind === 'collection') {
    return (
      <React.Suspense fallback={null}>
        <CollectionPage
          doc={pc.data.doc}
          urls={pc.data.urls ?? null}
          slug={slug}
          rating={pc.data.publication?.rating}
          kindLabel={pc.data.publication?.card?.kindLabel}
          publication={pc.data.publication}
          embed={embedMode}
          canReport={!isOwner && identityReady && SLUG_RE.test(slug)}
          onClose={onClose}
        />
      </React.Suspense>
    );
  }
  if (pc.data?.doc?.series) {
    return (
      <React.Suspense fallback={null}>
        <SeriesPage
          doc={pc.data.doc}
          urls={pc.data.urls ?? null}
          slug={slug}
          rating={pc.data.publication?.rating}
          embed={embedMode}
          canReport={!isOwner && identityReady && SLUG_RE.test(slug)}
          onClose={onClose}
        />
      </React.Suspense>
    );
  }
  return (
    <ReaderShell
      mode="slug"
      status={pc.status === 'teaser' ? 'loading' : pc.status}
      errorMessage={pc.error}
      onRetry={pc.retry}
      doc={pc.data?.doc ?? null}
      urls={pc.data?.urls ?? null}
      boot={pc.boot}
      slug={slug}
      publication={pc.data?.publication ?? null}
      embed={embedMode}
      start={bootStart}
      isOwner={isOwner}
      identityReady={identityReady}
      libraryReaderId={libraryReaderId}
      onClose={onClose}
      track={track}
    />
  );
};

/** How a legacy link leaves for the comic's own page: a full navigation that replaces this history entry. */
const replaceLocation = (href: string) => {
  window.location.replace(href);
};

/**
 * `/?view=read&id=` and the owner preview: /api/comic/public/:id with quiet relinking.
 *
 * Anyone but the owner gets the live public publication with it (the server sends `publication` only to them): the
 * link moves to `/c/<slug>` (keeping ?p and ?lang), the full share-link reader with Download, Share, Report, the
 * rating and its view count. The owner stays on their preview. The preview's five-minute private links renew while
 * the owner is here (usePrivateUrlRenewal, never on a clock). A renewal that fails for any reason but lost access keeps
 * the pages on screen and is asked again the way the hook backs off: by the owner's input after 15 s, then 30 s, then
 * only when they come back (focus, the tab turning visible, the network returning) — so a cold start that answers a
 * moment later recovers at the next press, and a failing backend is never asked per press. Failing images ask nothing
 * meanwhile (each would be one more reload of the whole comic).
 */
const ProjectReader: React.FC<{ projectId: string; isOwner: boolean; start: PublicReaderStart; onClose?: () => void; navigate: (href: string) => void }> = ({
  projectId,
  isOwner,
  start,
  onClose,
  navigate
}) => {
  type LoadState =
    | { kind: 'loading' }
    | { kind: 'moving' }
    | { kind: 'ready'; doc: ComicDoc; urls: Record<string, UrlEntry>; publication?: PublicPublicationInfo }
    | { kind: 'error'; message: string; notFound: boolean };
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const abortRef = useRef<AbortController | null>(null);
  const lastRelink = useRef(0);
  /** A quiet reload failed (not lost access): failing images ask nothing until a reload lands (the hook retries). */
  const renewHeld = useRef(false);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const ownerRef = useRef(isOwner);
  ownerRef.current = isOwner;

  const load = useCallback(
    async (quiet = false) => {
      if (quiet && abortRef.current) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (!quiet) setState({ kind: 'loading' });
      try {
        const res = await loadPublicComic(projectId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        renewHeld.current = false;
        const moveTo = !quiet && !ownerRef.current && !res.preview ? legacyShareHref(res.publication, typeof window === 'undefined' ? '' : window.location.search) : null;
        if (moveTo) {
          // The share link's own reader, in place of this one (Back returns to where the link was opened from).
          setState({ kind: 'moving' });
          navigateRef.current(moveTo);
          return;
        }
        setState((prev) => {
          const next = mergeUrls(prev.kind === 'ready' ? prev.urls : {}, res.urls, Date.now());
          return {
            kind: 'ready',
            doc: res.doc,
            urls: Object.fromEntries(Object.keys(res.urls || {}).filter((path) => next[path]).map((path) => [path, next[path]])),
            ...(res.publication ? { publication: res.publication } : {})
          };
        });
      } catch (err) {
        if (controller.signal.aborted || (err as { kind?: string })?.kind === 'aborted') return;
        const e = (err && typeof err === 'object' ? err : {}) as { kind?: string; status?: number; message?: string };
        const notFound = e.kind === 'not_found' || e.status === 404 || e.kind === 'forbidden' || e.status === 403 || e.status === 401;
        if (quiet && !notFound) {
          // The backend is waking up or failing: keep what is on screen. The renewal hook asks again (input after its
          // back-off, or the person's return); image errors wait for that.
          renewHeld.current = true;
          return;
        }
        setState({
          kind: 'error',
          notFound,
          message: notFound ? "This comic isn't published, or its creator made it private." : e.message || 'Couldn’t load this comic. Check your connection and try again.'
        });
      } finally {
        if (controller === abortRef.current) abortRef.current = null;
      }
    },
    [projectId]
  );

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  // Signed links expire: when an image fails, refetch quietly (rate-limited; held after a failed reload).
  const onImageError = useCallback(() => {
    const now = Date.now();
    if (renewHeld.current || now - lastRelink.current < RELINK_COOLDOWN_MS) return;
    lastRelink.current = now;
    void load(true);
  }, [load]);

  const [expiryRevision, setExpiryRevision] = useState(0);
  const links = useMemo(() => state.kind === 'ready' ? state.urls : {}, [state]);
  // The reload re-signs every link (`void`: every due path is asked for; the hook spaces the asks that do not land).
  const renew = useCallback(() => {
    void load(true);
  }, [load]);
  usePrivateUrlRenewal(links, renew, () => setExpiryRevision((n) => n + 1));
  const displayed = useMemo(() => Object.fromEntries(Object.entries(links)
    .filter(([path, entry]) => !isProtectedStudioPath(path) || entry.expiresAt > Date.now())
    .map(([path, entry]) => [path, entry.url])), [links, expiryRevision]);

  const status: Status = state.kind === 'loading' || state.kind === 'moving' ? 'loading' : state.kind === 'ready' ? 'ready' : state.notFound ? 'not_found' : 'error';
  return (
    <ReaderShell
      mode="project"
      status={status}
      errorMessage={state.kind === 'error' ? state.message : null}
      onRetry={() => void load()}
      doc={state.kind === 'ready' ? state.doc : null}
      urls={state.kind === 'ready' ? displayed : null}
      onImageError={onImageError}
      boot={null}
      publication={state.kind === 'ready' ? state.publication ?? null : null}
      embed={false}
      start={start}
      isOwner={isOwner}
      identityReady
      onClose={onClose}
    />
  );
};

export const PublicComicReader: React.FC<PublicComicReaderProps> = ({ source, projectId, onClose, isOwner = false, identityReady = true, libraryReaderId, start, navigate = replaceLocation }) => {
  const resolved: PublicComicSource | null = source ?? (projectId ? { kind: 'project', projectId } : null);
  const [startFromUrl] = useState<PublicReaderStart>(() => start ?? (typeof window !== 'undefined' ? readerStartFromSearch(window.location.search) : {}));
  if (!resolved) return null;
  if (resolved.kind === 'slug') {
    return <SlugReader key={`${resolved.slug}:${!!resolved.embed}`} slug={resolved.slug} embed={!!resolved.embed} isOwner={isOwner} identityReady={identityReady} libraryReaderId={libraryReaderId} start={startFromUrl} onClose={onClose} />;
  }
  return <ProjectReader key={resolved.projectId} projectId={resolved.projectId} isOwner={isOwner} start={startFromUrl} onClose={onClose} navigate={navigate} />;
};

export default PublicComicReader;
