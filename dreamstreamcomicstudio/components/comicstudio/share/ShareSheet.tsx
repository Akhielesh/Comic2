// The Share sheet (sharing.md §7.3/§7.4): status, visibility, the read-only link, a live
// link-preview mock, QR, embed, stats and the danger zone (new link / unpublish).
//
// Presentation by form factor:
//   phone portrait (< 640 px)   bottom sheet, drag handle (swipe down to close), sticky Copy/Share
//   short landscape (≤ 480 high) right side sheet, so it never covers the whole short viewport
//   640–1023                     centred dialog, one column, QR shown
//   ≥ 1024                       760 px dialog, two columns (preview + QR | controls)
//   dual-screen foldables        placed in the right segment, avoiding the hinge
// role="dialog" aria-modal, focus trap, Esc closes, focus returns to the trigger, body scroll
// locked; reduced motion disables the slide. No horizontal overflow from 320 px.
//
// A handmade book (doc.handmade): the link choice reads "Family link" and is preselected on a comic that was never
// published (read-only, downloads on: PUBLISH_DEFAULTS, untouched); the publish panel carries the artist's name (hidden
// on the cover by default, with a preview), an optional dedication and "Names in this story" (HandmadeShare), and
// Publish waits for a box over the name and for an explicit choice when the name is in the words. "Library + link"
// stays an explicit choice: "Anyone can find it in the Library." The same hold holds "List it in the Library" on a
// published link, Update and adding languages: each reaches readers the family hasn't checked the name for yet.
// The handmade part is its own chunk, loaded only once the sheet sees a handmade book (useHandmadeKit), so every other
// comic's sheet, and the public reader's Share button, never download the by-line card or its model; until it is here,
// Publish stays held ("Getting the artist's name…").
//
// A young creator (caps.youngCreator; KID-4, simple-creation.md § Sharing): publishDefaultsFor gives the same family link,
// preselected on a comic never published, the creator's name kept off (no "Show my username"), and one more step before
// the Library, on a first publish too: "Everyone can read this. Check with a grown-up first."
//
// The Publish sheet (PUB-1, docs/features/publishing-releases.md): a comic never published opens on "Who can read it?",
// two picture tiles over the same visibility values ("Anyone with the link" / "Family & friends", and "Everyone",
// checked for PG-13 before it's listed; a kid's say "Share with my family" and "Put it in the Library"), then "Make it look
// great", which designs the cover title and the link card from this comic's own art (free; folded to one "Look · …" row;
// a kid's sheet offers "Pick your favourite picture" instead), the readiness as ONE line with its fix, "More options"
// (adults: every readiness row, languages, the switches) and one ink button ("Send to family" on a family link, else
// "Publish"). A kid reaches a family link in two taps (Share, Send to family); anyone else in three. A live comic keeps
// the three-way choice and the "Look · …" row ("Change" reopens it; readers see a change after Update). The first publish
// ends on the published moment: the cover on a shelf in its art's colour, WhatsApp and Email beside the link card. The
// publish folder's designers load on first use (no first-load weight).

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Languages, LayoutGrid, Link2Off, QrCode as QrIcon, RefreshCw, X } from 'lucide-react';
import { ratedDescription, type PublicationOwnerView, type PublishRequest } from '../../../shared/comic/publication';
import { publishComic, regeneratePublicationLink, unpublishComic, updatePublication } from '../studioApi';
import type { StudioController } from '../types';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import { pagePicture } from '../../../shared/comic/stage';
import { ACCENT_BG, ACCENT_BG_HOVER, CONTROL_BTN, DANGER_FILL, DANGER_FILL_HOVER, DIALOG_TITLE, FOCUS_RING, FOCUS_RING_FLUSH, ON_ACCENT_TEXT, OVERLINE, RADIUS_CONTROL, SEGMENTED_ACTIVE, STATUS_SURFACE, TONE_TEXT } from '../../chat/studioDesign';
import { cx } from '../conversation/ui';
import { useBackLayer } from '../mobile/backStack';
import { useAuth } from '../../../contexts/AuthContext';
import { EmbedSnippet } from './EmbedSnippet';
import { LinkPreviewMock } from './LinkPreviewMock';
import { CheckFailed, PublishPanel, Toggle } from './PublishPanel';
import { QrCode } from './QrCode';
import { ShareLinkCard } from './ShareLinkCard';
import { ShareStats } from './ShareStats';
import { ReleaseKit } from './ReleaseKit';
import { withVia } from './shareTargets';
import { audienceOf, comicTitle, editionOnLinkOn, INTENT_CHANNELS, CHANNEL_LABEL, intentUrl, languageNameList, languageNames, LIBRARY_HREF, pageIdsFor, readyOffLink, shareLinkFor, statusLine, VISIBILITY_HINT } from './shareModel';
import { ChangesSincePublishLink } from '../history/ChangesSincePublishLink';
import { namesCheck } from '../../../shared/comic/handmade/privacy';
import { useFormFactor } from '../mobile/useFormFactor';
import { WhoTiles } from '../publish/WhoTiles';
import { deviceZone } from './WhenPicker';
import { normalizeRhythm } from '../../../shared/comic/release/schedule';
import { ReleaseRow } from './ReleaseRow';

const LookDesigner = React.lazy(() => import('../publish/LookDesigner'));
const KidsPicturePick = React.lazy(() => import('../publish/KidsPicturePick'));
const PublishedMoment = React.lazy(() => import('../publish/PublishedMoment'));
const SeriesShareRow = React.lazy(() => import('../sets/SeriesShareRow'));
const FamilyShelfRow = React.lazy(() => import('../sets/FamilyShelfRow'));
const OwnerPrintKeep = React.lazy(() => import('./OwnerPrintKeep'));
const ExtrasRow = React.lazy(() => import('../publish/ExtrasRow'));

// Review my comic (dr-eye): a free look over the whole comic before it goes to the Library, its own chunk on first use.
const ReviewScreen = React.lazy(() => import('../review/ReviewScreen'));

export interface ShareSheetProps {
  studio: StudioController;
  open: boolean;
  onClose(): void;
  /** 'library': open on the Library choice (the premiere End card's "Publish to the Library"), as a tap on
   *  "Library + link" would: a young creator's grown-up check and a live comic's ask-first still come first.
   *  'extras': open with the Extras row unfolded (PUB-4: a board's Extras clip, "Change the Extras"). */
  start?: 'library' | 'extras';
}

type Layout = 'bottom' | 'side' | 'dialog' | 'wide';

const query = (q: string) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;

export function sheetLayout(): Layout {
  if (query('(max-height: 480px) and (orientation: landscape)')) return 'side';
  if (query('(max-width: 639px)')) return 'bottom';
  if (query('(min-width: 1024px)')) return 'wide';
  return 'dialog';
}

/** Dual-screen foldable: the right segment's left edge (px), else null. */
const rightSegmentLeft = (): number | null => {
  const segs = (window as unknown as { viewport?: { segments?: DOMRect[] } }).viewport?.segments;
  if (Array.isArray(segs) && segs.length === 2 && segs[1].left > segs[0].left) return segs[1].left;
  return query('(horizontal-viewport-segments: 2)') ? Math.round(window.innerWidth / 2) : null;
};

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

type Confirm = null | 'unpublish' | 'regenerate' | 'public' | 'grownup';

/** A young creator's step before the Library (owner decision: a grown-up checks first). */
export const YOUNG_LIBRARY_CONFIRM = 'Everyone can read this. Check with a grown-up first.';

export interface PublishDefaults {
  /** The link choice reads "Family link" (a handmade book, or a young creator's comic). */
  familyLink: boolean;
  /** A comic never published opens on the family link. */
  preselectLink: boolean;
  /** "Library + link" asks for a grown-up first (YOUNG_LIBRARY_CONFIRM), before a first publish too. */
  grownUpFirst: boolean;
  /** The creator's name stays off: no "Show my username", and a publish sends showCreator false. */
  bylineOff: boolean;
}

/** How the sheet starts for this comic and this person (pure; KID-4). Every other comic keeps the sheet as it was. */
export const publishDefaultsFor = (doc: Pick<ComicDoc, 'handmade'> | null | undefined, caps: Pick<StudioCaps, 'youngCreator'> | null | undefined): PublishDefaults => {
  const young = caps?.youngCreator === true;
  const family = !!doc?.handmade || young;
  return { familyLink: family, preselectLink: family, grownUpFirst: young, bylineOff: young };
};

/**
 * A young creator's one extra step before the Library (YOUNG_LIBRARY_CONFIRM): the Share sheet and the chat's publish
 * card both show this one box, so the two ways to publish say the same thing. "Keep the family link" goes back to the
 * family link (nothing is published); "A grown-up said yes" goes on to the Library.
 */
export const GrownUpConfirm: React.FC<{ busy?: boolean; onKeep(): void; onYes(): void }> = ({ busy, onKeep, onYes }) => {
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  // It takes focus on its safe choice, as every confirmation in the sheet does.
  useEffect(() => keep.current?.focus(), []);
  return (
    <div role="alertdialog" aria-label="Check with a grown-up" aria-describedby={id} className={cx('border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-3', RADIUS_CONTROL)}>
      <p id={id} className="m-0 text-[13px] text-[var(--ds-ink)]">
        {YOUNG_LIBRARY_CONFIRM}
      </p>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <button ref={keep} type="button" onClick={onKeep} className={cx('min-h-[44px] px-4 text-[14px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
          Keep the family link
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onYes}
          className={cx('min-h-[44px] px-4 text-[14px] font-semibold disabled:opacity-50', ACCENT_BG, ACCENT_BG_HOVER, ON_ACCENT_TEXT, RADIUS_CONTROL, FOCUS_RING)}
        >
          A grown-up said yes
        </button>
      </div>
    </div>
  );
};

// AH-2: the two buttons of "a finished language is ready" (add it, or update without it). Tokens and recipes only.
const ADD_LANGUAGE_BTN = cx('min-h-[44px] px-3 font-semibold disabled:opacity-50 touch-manipulation', ACCENT_BG, ACCENT_BG_HOVER, ON_ACCENT_TEXT, RADIUS_CONTROL, FOCUS_RING);
const PLAIN_UPDATE_BTN = cx('min-h-[44px] px-3 font-semibold text-[var(--ds-ink)] disabled:opacity-50 touch-manipulation', CONTROL_BTN, FOCUS_RING);

/**
 * Language names in a line, each named in the app's language (shareModel languageNameList: "Urdu", never اردو). Each sits
 * in a <bdi>, so a name the app does not know (shown as its code) never reorders the words and punctuation around it.
 * `short` is the button label: past two names it is a count, and the full list sits beside it.
 */
const Names: React.FC<{ langs: readonly string[]; short?: boolean }> = ({ langs, short }) => {
  const names = languageNameList(langs);
  if (short && names.length > 2) return <>{languageNames(langs)}</>;
  return (
    <>
      {names.map((n, i) => (
        <React.Fragment key={`${i}-${n}`}>
          {i > 0 && (i === names.length - 1 ? ' and ' : ', ')}
          <bdi>{n}</bdi>
        </React.Fragment>
      ))}
    </>
  );
};

type HandmadeShareKit = typeof import('../handmade/HandmadeShare');
let handmadeKit: HandmadeShareKit | null = null;
let handmadeKitLoad: Promise<HandmadeShareKit> | null = null;
/** The handmade part of the sheet, fetched once per page load (a failed fetch is tried again on the next ask). */
const loadHandmadeKit = (): Promise<HandmadeShareKit> =>
  (handmadeKitLoad ??= import('../handmade/HandmadeShare').then(
    (kit) => (handmadeKit = kit),
    (err: unknown) => {
      handmadeKitLoad = null;
      throw err;
    }
  ));

/**
 * The handmade part once it is here. It starts loading as soon as the sheet sees a handmade book (the header's Share
 * button mounts the sheet closed, so it is usually here before the family opens it); `retry` asks again after a failure.
 */
function useHandmadeKit(on: boolean): { kit: HandmadeShareKit | null; failed: boolean; retry(): void } {
  const [kit, setKit] = useState<HandmadeShareKit | null>(handmadeKit);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!on || kit) return;
    let live = true;
    setFailed(false);
    loadHandmadeKit().then(
      (loaded) => live && setKit(loaded),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [on, kit, attempt]);
  return { kit, failed, retry: () => setAttempt((n) => n + 1) };
}

export const ShareSheet: React.FC<ShareSheetProps> = ({ studio, open, onClose, start }) => {
  const doc = studio.doc;
  const { user } = useAuth();
  const view = studio.publication;
  const [layout, setLayout] = useState<Layout>(() => (typeof window === 'undefined' ? 'dialog' : sheetLayout()));
  const [segmentLeft, setSegmentLeft] = useState<number | null>(null);
  const [publishAs, setPublishAs] = useState<null | 'unlisted' | 'public'>(null);
  // PUB-5: the When step's chips (and a scheduled link's Change chips) are worked out from the moment the sheet opened
  // or the person picked who reads it: the sheet stays mounted between opens, so an old "now" never offers yesterday.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new "now" on each open and each pick of who reads it
  const whenNow = useMemo(() => Date.now(), [publishAs, open]);
  const whenTz = useMemo(deviceZone, []);
  // An issue's series rhythm (the owner view carries it): its usual day comes first in the When chips.
  const seriesRhythm = useMemo(() => normalizeRhythm(view?.seriesRhythm), [view?.seriesRhythm]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [reviewing, setReviewing] = useState(false);
  // While Review my comic is open over the sheet, the review owns the keyboard (its own Escape, Back and focus).
  const reviewingRef = useRef(false);
  reviewingRef.current = reviewing;
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [dragY, setDragY] = useState(0);
  // Where the fetch of the owner view stands, so the sheet never guesses: on its way, here, or failed.
  const [check, setCheck] = useState<'loading' | 'ok' | 'error'>('loading');
  // AH-2: the "add a finished language" republish is under way (its own button says so; `busy` covers every action).
  const [adding, setAdding] = useState(false);
  // A handmade book: the family said "Share with the name in it" (this time the sheet is open).
  const [nameOk, setNameOk] = useState(false);
  // PUB-1: the first publish just landed (the published moment shows until Done or the sheet closes).
  const [moment, setMoment] = useState(false);
  // PUB-4: Print & keep, opened from the published moment and the live sheet.
  const [printOpen, setPrintOpen] = useState(false);
  // PUB-1: the readiness line's "Pick a picture" opens the cover picker (a count, so every tap opens it again).
  const [lookReveal, setLookReveal] = useState(0);
  const preselected = useRef(false);
  const ff = useFormFactor();
  const checkSeq = useRef(0);
  // Try again unmounts the alert that holds it: keep keyboard and screen-reader focus inside the sheet.
  const refocusAfterCheck = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const dragStart = useRef<number | null>(null);
  // Parents often pass an inline onClose; keep the latest in a ref so a parent re-render (the
  // conversation streams constantly) never re-runs the focus effect and yanks focus to Close.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hintId = useId();
  // The browser's or the phone's Back closes the sheet (one history entry while it is open) instead of leaving the app.
  useBackLayer(open, onClose, 'share-sheet');

  // Layout follows the viewport (rotation, foldable posture, window resize).
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      setLayout(sheetLayout());
      setSegmentLeft(rightSegmentLeft());
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  // Fetch the owner view and record how it went (only the latest fetch counts). A failure is said, with Try again,
  // instead of leaving the sheet on what it would say for a comic that was never published.
  const checkComic = () => {
    const seq = (checkSeq.current += 1);
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    refocusAfterCheck.current = !!active && !!panelRef.current?.contains(active) && !!active.closest('[role="alert"]');
    setCheck('loading');
    studio.refreshPublication().then(
      () => seq === checkSeq.current && setCheck('ok'),
      () => seq === checkSeq.current && setCheck('error')
    );
  };

  // Fresh owner view each time the sheet opens (stats load after it opens).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirm(null);
    setFallbackUrl(null);
    setNameOk(false);
    setMoment(false);
    preselected.current = false;
    checkComic();
    return () => {
      // Closed: an answer still on its way no longer counts, and the next open starts from "checking".
      checkSeq.current += 1;
      setCheck('loading');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // After Try again: the "Checking your comic…" line if the sheet shows one, else the sheet itself (never <body>).
  // When the check fails again, that line unmounts too: the new alert's Try again takes the focus back, so a keyboard
  // or screen-reader user offline can press it again without hunting for it. (A fast failure can land in the same
  // render as the retry, so 'error' is handled whether or not 'loading' was ever drawn.)
  const retryFocusPending = useRef(false);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (refocusAfterCheck.current && check === 'loading') {
      refocusAfterCheck.current = false;
      retryFocusPending.current = true;
      (panel.querySelector<HTMLElement>('[data-check-status]') ?? panel).focus();
      return;
    }
    if ((refocusAfterCheck.current || retryFocusPending.current) && check !== 'loading') {
      refocusAfterCheck.current = false;
      retryFocusPending.current = false;
      const retry = check === 'error' ? panel.querySelector<HTMLElement>('[role="alert"] button') : null;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (retry) retry.focus();
      else if (!active || !panel.contains(active)) panel.focus();
    }
  }, [check]);

  // Focus management, Esc, scroll lock.
  useEffect(() => {
    if (!open) return;
    returnFocus.current = (document.activeElement as HTMLElement) || null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus() ?? panelRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (reviewingRef.current) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      returnFocus.current?.focus?.();
    };
  }, [open]);

  // A confirmation (unpublish / new link / go public) takes focus on its SAFE choice ("Keep it…"),
  // so keyboard and screen-reader users hear the question instead of tabbing past it.
  useEffect(() => {
    if (!open || !confirm) return;
    panelRef.current?.querySelector<HTMLElement>('[role="alertdialog"] button')?.focus();
  }, [open, confirm]);

  const after = useCallback(
    async (next: PublicationOwnerView | null) => {
      // A fetch that lands also answers an earlier failed check.
      await studio.refreshPublication().then(
        () => setCheck('ok'),
        () => undefined
      );
      // The server committed the doc mirror (and a notice): pull them in.
      await studio.refresh().catch(() => undefined);
      return next;
    },
    [studio]
  );

  const run = useCallback(
    async (work: () => Promise<PublicationOwnerView | null>): Promise<boolean> => {
      if (!doc) return false;
      setBusy(true);
      setError(null);
      try {
        await after(await work());
        setPublishAs(null);
        setConfirm(null);
        return true;
      } catch (err) {
        setError((err as Error)?.message || 'That didn’t work. Nothing changed — try again.');
        // A refusal can still teach us something (the safety check records which page it
        // blocked): refresh readiness so "Publish without page N" can appear right away.
        studio.refreshPublication().catch(() => undefined);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [after, doc]
  );

  // A handmade book (or a young creator's comic) never published opens on its family link, once the sheet knows it was
  // never published and, for a handmade book, its handmade part is here (so the family link never opens without the
  // artist's name and the names check under it).
  const handmade = !!doc?.handmade;
  const defaults = publishDefaultsFor(doc, studio.caps);
  const { kit: handmadeKit, failed: handmadeKitFailed, retry: retryHandmadeKit } = useHandmadeKit(handmade);
  // The names check and the by-line, once per doc (never on each render: the sheet re-renders while it is dragged).
  const handmadeCheck = useMemo(() => (doc?.handmade ? namesCheck(doc) : null), [doc]);
  const handmadeByline = useMemo(() => (doc?.handmade && handmadeKit ? handmadeKit.bylineViewOf(doc) : null), [doc, handmadeKit]);
  // Opened on the Library (`start`): once the sheet knows where the comic stands, the same step a tap on "Library +
  // link" takes (`choose`, set below each render), in place of the family link's preselect.
  const libraryStart = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!open || start !== 'library' || (handmade && !handmadeKit) || preselected.current || check !== 'ok') return;
    preselected.current = true;
    libraryStart.current?.();
  }, [open, start, handmade, handmadeKit, check]);
  useEffect(() => {
    if (!open || !defaults.preselectLink || (handmade && !handmadeKit) || preselected.current || check !== 'ok') return;
    preselected.current = true;
    if (!studio.publication?.slug && !doc?.publication) setPublishAs((cur) => cur ?? 'unlisted');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaults.preselectLink, handmade, handmadeKit, check]);

  // PUB-2: an issue's series page follows its publish ("Also update the series page", on), at the issue's visibility or more.
  const [alsoUpdateSeries, setAlsoUpdateSeries] = useState(true);
  const [seriesNote, setSeriesNote] = useState<string | null>(null);
  if (!open || !doc || typeof document === 'undefined') return null;

  const title = comicTitle(doc);
  // A handmade book: what holds Publish (no box over the artist's name, or the name in the words and not chosen yet).
  // Until the handmade part is here, Publish waits for it: the box and the names check are what it holds on.
  const hold = !handmadeCheck
    ? null
    : handmadeKit
      ? handmadeKit.handmadeShareHold(handmadeByline, handmadeCheck, nameOk)
      : handmadeKitFailed
        ? 'Publishing waits for the artist’s name and the names check.'
        : 'Getting the artist’s name and the names check…';
  const handmadePart = (live: boolean) => {
    if (!handmadeCheck) return null;
    if (handmadeKit) {
      const { HandmadeShare } = handmadeKit;
      return <HandmadeShare studio={studio} doc={doc} check={handmadeCheck} coarse={ff.coarse} live={live} acknowledged={nameOk} onAcknowledge={() => setNameOk(true)} />;
    }
    // Still on its way (`hold` says so and keeps Publish waiting), or it could not be fetched: say so, with a way back.
    return handmadeKitFailed ? (
      <div role="alert" className={cx('flex min-w-0 flex-wrap items-center justify-between gap-2 border px-3 py-2 text-[13px] text-[var(--ds-ink)]', RADIUS_CONTROL, STATUS_SURFACE.error)}>
        <span className="min-w-0">Couldn’t load the artist’s name and the names check.</span>
        <button type="button" onClick={retryHandmadeKit} className={cx('min-h-[44px] px-3 text-[13px] font-semibold text-[var(--ds-ink)] touch-manipulation', CONTROL_BTN, FOCUS_RING)}>
          Try again
        </button>
      </div>
    ) : null;
  };
  const publishedTitle = view?.card?.title || 'Read this comic';
  const publishedDescription = ratedDescription(view?.card?.description || '', view?.rating);
  const live = !!view?.slug && view.status === 'live';
  // Until the owner view arrives (or when it could not be fetched), the doc's own mirror says whether the comic is
  // published, as the header's Share button reads it: a published comic never shows as "Private" in between. Once the
  // server has answered, its answer wins: no owner view means not published, however stale the mirror is.
  const mirror = view || check === 'ok' ? null : doc.publication || null;
  const suspended = view ? view.status === 'suspended' : mirror?.status === 'suspended';
  const published = live || mirror?.status === 'live';
  // Only the sheet's own check (on open, or Try again) reads as checking: a later refetch never holds up Publish.
  const checking = !view && check === 'loading';
  const checkFailed = !view && !checking && check === 'error';
  const status = statusLine(view, mirror);
  // Pages with no picture, by the stage strip's own test, so the two never disagree; a changed page has its picture.
  const pagesLeft = doc.pages.filter((p) => pagePicture(p.render) !== 'drawn').length;
  const url = shareLinkFor(view) || '';
  const current: 'private' | 'unlisted' | 'public' = view && (live || suspended) ? (view.visibility as 'unlisted' | 'public') : mirror ? mirror.visibility : 'private';
  // Languages can only change through a republish (the snapshot must carry the edition): the panel.
  const hasEditions = Object.keys(doc.i18n?.editions || {}).length > 0 || (view?.languages.length ?? 0) > 1;

  const choose = (v: 'private' | 'unlisted' | 'public') => {
    setError(null);
    if (v === current) {
      setConfirm(null);
      return setPublishAs(null);
    }
    if (v === 'private') return setConfirm('unpublish');
    // A young creator: a grown-up checks before the Library, on a first publish too.
    if (v === 'public' && defaults.grownUpFirst) return setConfirm('grownup');
    if (!published) return setPublishAs(v);
    // Listing a live comic in the public gallery is a privacy step (kids' comics): ask first.
    if (v === 'public') return setConfirm('public');
    setConfirm(null);
    void run(() => updatePublication(doc.id, { visibility: v }));
  };
  // Already in the Library: the sheet shows it as it is.
  libraryStart.current = () => {
    if (current !== 'public') choose('public');
  };
  // Publishing reads the comic as the server has it: an edit still on its way (a kicker or a card line typed a moment
  // ago, saved when its field was left) is sent first, so it goes out with this publish.
  const publishSaved = (request: PublishRequest) =>
    run(async () => {
      await studio.whenSaved?.();
      return publishComic(doc.id, request);
    });
  // A first publish (never live before) ends on the published moment.
  const seriesPointer = doc?.memberOf?.find((p) => p.kind === 'series');
  const publish = (request: PublishRequest) => {
    const first = !published && !view?.slug;
    void publishSaved(request).then((ok) => {
      if (ok && first) setMoment(true);
      if (!ok || !seriesPointer || !alsoUpdateSeries) return;
      setSeriesNote('Updating the series page…');
      void import('../sets/seriesApi')
        .then(({ updateSeriesPage }) => updateSeriesPage(seriesPointer.setId, request.visibility === 'public' ? 'public' : 'unlisted'))
        .then(() => setSeriesNote(`The ${seriesPointer.title} series page is updated.`))
        .catch((err: unknown) => setSeriesNote(`The series page wasn’t updated: ${(err as Error)?.message || 'try again from the series.'}`));
    });
  };
  const castFaces = (doc?.cast ?? [])
    .filter((c) => c.tier !== 'extra')
    .slice(0, 4)
    .map((c) => ({ name: c.name, url: c.sheet?.status === 'ready' || c.sheet?.status === 'stale' ? studio.urlFor(c.sheet.asset, { width: 480 }) : undefined }));
  const kid = audienceOf(studio.caps) === 'kid';
  // PUB-5: the When step, once scheduling is on (never on a series page: it comes out with its issues). Its chips are
  // worked out from when the sheet opened or the person picked who reads it; an issue's usual day comes first.
  const when =
    studio.caps?.releaseScheduling && doc?.set?.kind !== 'series'
      ? { now: whenNow, tz: whenTz, kids: kid, rhythm: seriesRhythm }
      : undefined;
  // Never published (no link, live or paused, and no mirror saying so): the Publish sheet's first-publish form.
  const firstPublish = !published && !suspended && !mirror && !view?.slug;
  // A kid's sheet keeps its picture pick before and after publishing (no templates, no prices); everyone else gets the
  // folded "Make it look great" row.
  // PUB-4: the Extras section (grown-ups; never a set, never a handmade book: ExtrasRow says nothing then).
  const extrasPart = () =>
    suspended ? null : (
      <React.Suspense fallback={null}>
        <ExtrasRow studio={studio} doc={doc} view={view} disabled={busy} reveal={start === 'extras'} />
      </React.Suspense>
    );
  const lookPart = () =>
    suspended ? null : (
      <React.Suspense fallback={null}>
        {kid ? <KidsPicturePick studio={studio} doc={doc} view={view} disabled={busy} reveal={lookReveal} /> : <LookDesigner studio={studio} doc={doc} view={view} disabled={busy} reveal={lookReveal} />}
      </React.Suspense>
    );
  // The readiness line's fix: the cover picker opens in the sheet; the pages are on the Pages tab (the sheet closes).
  const onFix = (fix: 'cover' | 'pages') => {
    if (fix === 'cover') return setLookReveal((n) => n + 1);
    studio.setTab('pages');
    onClose();
  };
  // Pages the owner already left out (consented exclusions) stay out of an Update while publishing would
  // still refuse them (blocked, or listed as not publishable): the gate keeps a blocked verdict. A page
  // redrawn since (clean or not checked yet) goes back in, and the gate decides on the redraw.
  const stillOutNs = new Set([...(view?.readiness.safety.blockedPages || []), ...(view?.readiness.missing || []).flatMap((m) => (m.kind === 'page' && typeof m.n === 'number' ? [m.n] : []))]);
  const excluded = (view?.excludedPageIds || []).filter((id) => doc.pages.some((p) => p.id === id && stillOutNs.has(p.n)));
  // Pages blocked since publishing (not yet excluded): the honest next step is "Publish without page N".
  const newlyBlockedIds = live && view?.readiness.safety.status === 'blocked' ? pageIdsFor(doc, view.readiness.safety.blockedPages).filter((id) => !excluded.includes(id)) : [];
  const newlyBlockedNs = doc.pages.filter((p) => newlyBlockedIds.includes(p.id)).map((p) => p.n);
  // AH-2 (EDITION_ON_LINK): finished languages the live link does not carry yet. They go on the link in one tap of
  // their own button; the plain Update never adds one.
  const editionsOn = editionOnLinkOn(studio.caps?.admin);
  const readyLangs = editionsOn && live ? readyOffLink(view, doc) : [];
  const updateRequest = (alsoExclude: string[] = [], alsoLanguages: string[] = []): PublishRequest | null => {
    if (!view) return null;
    const excludePageIds = [...new Set([...excluded, ...alsoExclude])];
    const languages = alsoLanguages.length ? [...view.languages, ...alsoLanguages] : view.languages;
    return { visibility: view.visibility === 'public' ? 'public' : 'unlisted', languages, ...(excludePageIds.length ? { excludePageIds } : {}) };
  };
  const addReady = () => {
    const request = updateRequest([], readyLangs);
    if (!request) return;
    setAdding(true);
    void publishSaved(request).finally(() => setAdding(false));
  };
  const updateNow = () => {
    const request = updateRequest();
    if (request) void publishSaved(request);
  };
  const updateWithout = () => {
    const request = updateRequest(newlyBlockedIds);
    if (request) void publishSaved(request);
  };

  const frame =
    layout === 'bottom'
      ? 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl pb-[max(16px,env(safe-area-inset-bottom))]'
      : layout === 'side'
        ? 'inset-y-0 right-0 w-[min(420px,100vw)] rounded-l-2xl pb-[max(12px,env(safe-area-inset-bottom))]'
        : layout === 'wide'
          ? publishAs && !live
            ? 'left-1/2 top-1/2 max-h-[85dvh] w-[min(960px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl'
            : 'left-1/2 top-1/2 max-h-[85dvh] w-[min(760px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl'
          : 'left-1/2 top-1/2 max-h-[85dvh] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl';
  const segmentStyle: React.CSSProperties | undefined =
    segmentLeft !== null && layout !== 'bottom' ? { left: segmentLeft + 16, right: 16, width: 'auto', transform: 'translateY(-50%)', top: '50%' } : undefined;
  const dragStyle: React.CSSProperties | undefined = layout === 'bottom' && dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined;

  const visibilityControl = (
    <div role="radiogroup" aria-label="Who can read it" className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--ds-segment-track)] p-1">
      {(
        [
          ['private', 'Private'],
          ['unlisted', defaults.familyLink ? 'Family link' : 'Link only'],
          ['public', 'Library + link']
        ] as const
      ).map(([v, label]) => {
        const on = (publishAs ?? current) === v;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            aria-describedby={v === 'private' ? undefined : `${hintId}-${v}`}
            disabled={busy || (suspended && v !== 'private')}
            onClick={() => choose(v)}
            className={cx(
              `min-h-[44px] min-w-0 rounded-[10px] px-1.5 text-[12px] font-medium leading-tight touch-manipulation ${FOCUS_RING_FLUSH} disabled:opacity-50`,
              on ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
  // What the chosen way means, under the choices. Each hint also describes its own radio (aria-describedby reads a hidden hint too).
  const visibilityHints = (['unlisted', 'public'] as const).map((v) => (
    <p key={v} id={`${hintId}-${v}`} hidden={(publishAs ?? current) !== v} className="m-0 !mt-1.5 text-[12px] text-[var(--ds-muted)]">
      {defaults.familyLink && v === 'public' ? 'Anyone can find it in the Library.' : VISIBILITY_HINT[v]}
    </p>
  ));

  const confirmBox =
    confirm === 'grownup' ? (
      <GrownUpConfirm
        busy={busy}
        onKeep={() => setConfirm(null)}
        onYes={() => {
          setError(null);
          if (published) return setConfirm('public');
          setConfirm(null);
          setPublishAs('public');
        }}
      />
    ) : confirm === 'public' ? (
      <div role="alertdialog" aria-label="List it in the Library?" className="rounded-xl border border-[color:color-mix(in_srgb,var(--ds-accent)_35%,transparent)] bg-[var(--ds-accent-soft)] p-3">
        <p className="m-0 text-[13px] text-[var(--ds-ink)]">
          List it in the Library? Anyone can find and read it there, not just people with the link. The link keeps working, and readers still can’t edit. A quick safety check runs first.
        </p>
        {/* A handmade book's hold (the artist's name) holds the Library too: it reaches more people than the link. */}
        {hold && (
          <p id={`${hintId}-library-hold`} className="m-0 mt-2 text-[12px] text-[var(--ds-ink)]" role="status">
            {hold}
          </p>
        )}
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => setConfirm(null)} className="min-h-[44px] rounded-xl px-4 text-[14px] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)]">
            Keep it link only
          </button>
          <button
            type="button"
            disabled={busy || !!hold}
            aria-describedby={hold ? `${hintId}-library-hold` : undefined}
            onClick={() => void run(() => updatePublication(doc.id, { visibility: 'public' }))}
            className="min-h-[44px] rounded-xl bg-[var(--ds-accent-fill)] px-4 text-[14px] font-semibold text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] disabled:opacity-50"
          >
            {busy ? 'Working…' : 'List it in the Library'}
          </button>
        </div>
        {/* dr-eye: a free look over the whole comic (the studio's own checks, three screens) before it goes out. */}
        <p className="m-0 mt-1 text-right text-[12px] text-[var(--ds-muted)]">
          Not sure yet?{' '}
          <button type="button" onClick={() => setReviewing(true)} data-action="review-comic" className={`min-h-[44px] rounded-lg px-1 font-medium text-[var(--ds-ink)] underline underline-offset-2 ${FOCUS_RING}`}>
            Review my comic first
          </button>{' '}
          (free)
        </p>
      </div>
    ) : (
      confirm && (
        <div role="alertdialog" aria-label={confirm === 'unpublish' ? 'Unpublish?' : 'Get a new link?'} className={`rounded-xl border ${STATUS_SURFACE.error} p-3`}>
          <p className="m-0 text-[13px] text-[var(--ds-ink)]">
            {confirm === 'unpublish'
              ? 'Unpublish? The link stops working for everyone. Publishing again creates a new link.'
              : 'Get a new link? The current link stops working for everyone right away.'}
          </p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="min-h-[44px] rounded-xl px-4 text-[14px] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)]">
              Keep it
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => (confirm === 'unpublish' ? unpublishComic(doc.id) : regeneratePublicationLink(doc.id)))}
              className={`min-h-[44px] rounded-xl px-4 text-[14px] font-semibold ${DANGER_FILL} ${DANGER_FILL_HOVER} ${FOCUS_RING} disabled:opacity-50`}
            >
              {busy ? 'Working…' : confirm === 'unpublish' ? 'Unpublish' : 'Get new link'}
            </button>
          </div>
        </div>
      )
    );

  const fallback = fallbackUrl && fallbackUrl.split('?')[0] === url && (
    <div className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-3">
      <p className="m-0 mb-2 text-[13px] text-[var(--ds-muted)]">Share it with:</p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {INTENT_CHANNELS.map((ch) => (
          <li key={ch}>
            <a
              href={intentUrl(ch, withVia(fallbackUrl, ch), publishedTitle)}
              target={ch === 'email' ? undefined : '_blank'}
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--ds-hairline)] px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]"
            >
              {CHANNEL_LABEL[ch]}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );

  const qr = url && (
    <div className="min-w-0">
      {layout === 'bottom' && !showQr ? (
        <button type="button" onClick={() => setShowQr(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-1 text-[13px] font-medium text-[var(--ds-muted)] hover:text-[var(--ds-ink)]">
          <QrIcon className="h-4 w-4" aria-hidden /> Show QR code
        </button>
      ) : (
        <QrCode value={shareLinkFor(view, { via: 'qr' }) || url} title={publishedTitle} size={layout === 'bottom' ? 168 : 176} downloadable />
      )}
      <p className="m-0 mt-1 text-center text-[12px] text-[var(--ds-muted)]">Let someone scan it from your screen.</p>
    </div>
  );

  // "This is what people see before they tap": the FROZEN card (title, description, rating, cover
  // fallback), never the live doc's text — edits stay private until Update (functions/_shared/shareHead.ts).
  const preview = live && view && (
    <LinkPreviewMock
      title={publishedTitle}
      description={publishedDescription || undefined}
      imageUrl={view.ogImageUrl || view.card?.coverUrl}
      url={url}
    />
  );

  // Published: the link comes first (copy, QR, Share…), and a listed comic also links to its shelf in the Library.
  // The wide dialog keeps its QR in the left column; every other layout shows it here, ahead of the choices.
  // PUB-5: a scheduled link: Release now publishes it now (checked again, with its link settings as they are), built
  // like Update so the pages the owner already chose to leave out stay out (else the gate refuses them again).
  const releaseNow = () => {
    const base = updateRequest();
    if (!view || !base) return;
    void publishSaved({
      ...base,
      ...(view.defaultLang ? { defaultLang: view.defaultLang } : {}),
      allowDownload: view.allowDownload,
      allowEmbed: view.allowEmbed,
      showCreator: defaults.bylineOff ? false : view.showCreator,
      releaseAt: null
    });
  };
  const linkFirst = live && view && !publishAs && (
    <>
      <ReleaseRow
        view={view}
        tz={whenTz}
        now={whenNow}
        kids={kid}
        busy={busy}
        onReleaseNow={releaseNow}
        onChange={(at) => void run(() => updatePublication(doc.id, { releaseAt: at, releaseTz: whenTz }))}
        onCancel={() => choose('private')}
      />
      <ShareLinkCard view={view} title={publishedTitle} description={publishedDescription} onFallback={setFallbackUrl} pageCount={view.card?.pageCount} />
      {fallback}
      {layout !== 'wide' && qr}
      {current === 'public' && (
        <a
          href={LIBRARY_HREF}
          className={`!mt-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-1 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] touch-manipulation ${FOCUS_RING}`}
        >
          <LayoutGrid className="h-4 w-4" aria-hidden /> See it in the Library
        </a>
      )}
    </>
  );

  const controls = (
    <div className="min-w-0 space-y-4">
      {moment && live && view && !publishAs && (
        <React.Suspense fallback={null}>
          <PublishedMoment view={view} title={publishedTitle} coverUrl={view.card?.coverUrl} shelfColour={doc.style?.palette?.[0]} family={defaults.familyLink && current !== 'public'} linkButtons={false} onDone={() => setMoment(false)} {...(!doc.set ? { onPrint: () => setPrintOpen(true), kids: kid } : {})} />
        </React.Suspense>
      )}
      {/* PUB-3: shared by link and the person keeps a family shelf: one tap puts it there ("Add to Maya's shelf"). */}
      {moment && live && view && !publishAs && current !== 'public' && !doc.set && (
        <React.Suspense fallback={null}>
          <FamilyShelfRow studio={studio} />
        </React.Suspense>
      )}
      {linkFirst}
      {(live || !!seriesPointer) && !publishAs && (
        <React.Suspense fallback={null}>
          <SeriesShareRow doc={doc} live={live} kids={kid} faces={castFaces} alsoUpdate={alsoUpdateSeries} onAlsoUpdate={setAlsoUpdateSeries} note={seriesNote} disabled={busy} />
        </React.Suspense>
      )}
      {firstPublish ? (
        <WhoTiles value={publishAs} onChange={choose} family={defaults.familyLink} kid={kid} grownUpFirst={defaults.grownUpFirst} disabled={busy} />
      ) : (
        <>
          {visibilityControl}
          {visibilityHints}
        </>
      )}
      {suspended && view?.suspendedReason && (
        <p className={`m-0 rounded-xl border px-3 py-2 text-[13px] text-[var(--ds-ink)] ${STATUS_SURFACE.attention}`}>{view.suspendedReason}</p>
      )}
      {(confirm === 'unpublish' || confirm === 'public' || confirm === 'grownup') && confirmBox}
      {(firstPublish || (publishAs && !live)) && lookPart()}
      {(firstPublish || (publishAs && !live)) && !kid && extrasPart()}
      {publishAs ? (
        <PublishPanel
          doc={doc}
          view={view}
          visibility={publishAs}
          busy={busy}
          error={error}
          check={checking ? 'loading' : checkFailed ? 'error' : undefined}
          onRetry={checkComic}
          tickReady={editionsOn}
          onPublish={publish}
          onCancel={() => setPublishAs(null)}
          handmade={handmadePart(false)}
          hold={hold}
          bylineOff={defaults.bylineOff}
          {...(when ? { when } : {})}
          {...(firstPublish ? { first: { kid, onFix }, ...(publishAs === 'unlisted' && defaults.familyLink ? { publishLabel: 'Send to family' } : {}) } : {})}
        />
      ) : (
        <>
          {live && view?.behind && (
            <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[13px] text-[var(--ds-ink)] ${STATUS_SURFACE.attention}`}>
              <span className="min-w-0">You’ve made changes since publishing. Readers still see the published version.</span>
              <ChangesSincePublishLink studio={studio} />
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {newlyBlockedNs.length > 0 && (
                  <button
                    type="button"
                    disabled={busy || !!hold || doc.pages.length <= excluded.length + newlyBlockedIds.length}
                    onClick={updateWithout}
                    className="min-h-[44px] rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:opacity-45"
                  >
                    Publish without page {newlyBlockedNs.join(', ')}
                  </button>
                )}
                {readyLangs.length > 0 && (
                  <button
                    type="button"
                    disabled={busy || !!hold}
                    aria-busy={adding || undefined}
                    aria-describedby={readyLangs.length > 2 ? `${hintId}-ready` : undefined}
                    onClick={addReady}
                    className={ADD_LANGUAGE_BTN}
                  >
                    {adding ? 'Updating…' : <>Update with <Names short langs={readyLangs} /></>}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || !!hold}
                  onClick={updateNow}
                  title={hold ?? undefined}
                  aria-describedby={readyLangs.length > 0 ? `${hintId}-update` : undefined}
                  className={readyLangs.length > 0 ? PLAIN_UPDATE_BTN : 'min-h-[44px] rounded-xl bg-[var(--ds-accent-fill)] px-3 font-semibold text-[var(--ds-on-accent)] disabled:opacity-50'}
                >
                  {busy && !adding ? 'Updating…' : 'Update'}
                </button>
              </div>
              {readyLangs.length > 2 && (
                <p id={`${hintId}-ready`} className="m-0 w-full text-right text-[12px] text-[var(--ds-muted)]">
                  <Names langs={readyLangs} /> are ready.
                </p>
              )}
              {readyLangs.length > 0 && (
                <p id={`${hintId}-update`} className="m-0 w-full text-right text-[12px] text-[var(--ds-muted)]">
                  Readers still get <Names langs={view.languages} /> only
                </p>
              )}
            </div>
          )}
          {live && !view?.behind && readyLangs.length > 0 && (
            <div
              role="group"
              aria-label="Languages ready for your link"
              className={cx('flex min-w-0 flex-wrap items-center justify-between gap-2 border px-3 py-2 text-[13px] text-[var(--ds-ink)]', RADIUS_CONTROL, STATUS_SURFACE.healthy)}
            >
              <span id={`${hintId}-ready`} className="min-w-0">
                <Names langs={readyLangs} /> {readyLangs.length === 1 ? 'is' : 'are'} ready. Readers of your link still get <Names langs={view?.languages || []} /> only.
              </span>
              <button type="button" disabled={busy || !!hold} aria-busy={adding || undefined} aria-describedby={`${hintId}-ready`} onClick={addReady} className={ADD_LANGUAGE_BTN}>
                {adding ? 'Adding…' : <>Add <Names short langs={readyLangs} /> to the link</>}
              </button>
            </div>
          )}
          {live && view && !moment && lookPart()}
          {live && view && !moment && !kid && extrasPart()}
          {live && view && !doc.set && (
            <button type="button" onClick={() => setPrintOpen(true)} data-part="print-keep-row" className={cx('flex min-h-11 w-full items-center justify-between gap-3 text-left text-[14px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
              <span className="min-w-0 truncate">
                <span className={cx(OVERLINE, 'mr-1.5')}>{kid ? 'Print my book' : 'Print & keep'}</span> {handmade ? 'Booklet and QR cards' : 'Booklet, print shop PDF, keepsake cards'}
              </span>
              <span className="shrink-0 text-[13px] font-medium">Open</span>
            </button>
          )}
          {live && view && (
            // Settings the server changes in place (PATCH): the link, the snapshot and readers' places stay.
            <section aria-label="Link settings" className="min-w-0">
              <div className={cx('mb-1', OVERLINE)}>Link settings</div>
              <div className="divide-y divide-[var(--ds-hairline-soft)]">
                <Toggle label="Readers can download" hint="PDF and page images of the published version" checked={view.allowDownload} disabled={busy} onChange={(v) => void run(() => updatePublication(doc.id, { allowDownload: v }))} />
                <Toggle label="Allow embedding" hint="Lets websites show it in a frame" checked={view.allowEmbed} disabled={busy} onChange={(v) => void run(() => updatePublication(doc.id, { allowEmbed: v }))} />
                {/* A young creator's name stays off (the switch shows only to turn an older "on" off). */}
                {(!defaults.bylineOff || view.showCreator) && (
                  <Toggle label="Show my username" hint="Off keeps you anonymous to readers" checked={view.showCreator} disabled={busy || (defaults.bylineOff && !view.showCreator)} onChange={(v) => void run(() => updatePublication(doc.id, { showCreator: defaults.bylineOff ? false : v }))} />
                )}
              </div>
              {handmade && <div className="mt-3 border-t border-[var(--ds-hairline-soft)] pt-3">{handmadePart(true)}</div>}
              {hold && (
                <p className="m-0 mt-2 text-[12px] text-[var(--ds-ink)]" role="status">
                  {hold}
                </p>
              )}
              {hasEditions && current !== 'private' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPublishAs(current)}
                  className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-1 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:opacity-50"
                >
                  <Languages className="h-4 w-4" aria-hidden /> Edit languages…
                </button>
              )}
            </section>
          )}
          {!live && !suspended && !mirror && (
            <p className="m-0 text-[13px] text-[var(--ds-muted)]">
              Pick who gets to read it.{pagesLeft > 0 && ` ${pagesLeft === 1 ? '1 page has' : `${pagesLeft} pages have`} no picture yet.`}
            </p>
          )}
          {checking && (
            <p role="status" tabIndex={-1} data-check-status className="m-0 text-[13px] text-[var(--ds-muted)] focus:outline-none">
              Checking your comic…
            </p>
          )}
          {checkFailed && <CheckFailed onRetry={checkComic} />}
          {error && (
            <p role="alert" className={`m-0 rounded-xl border ${STATUS_SURFACE.error} px-3 py-2 text-[13px] text-[var(--ds-ink)]`}>
              {error}
            </p>
          )}
          {live && view?.allowEmbed && <EmbedSnippet url={url} title={publishedTitle} aspect={doc.format?.pageAspect} />}
          {live && view && <ReleaseKit projectId={doc.id} ownerId={user?.id ?? null} view={view} />}
          {live && (
            <section aria-label="Reader stats" className="min-w-0">
              <div className={cx('mb-1.5', OVERLINE)}>Readers</div>
              <ShareStats stats={view?.stats} />
            </section>
          )}
          {(live || suspended) && (
            <section aria-label="Danger zone" className="space-y-2 border-t border-[var(--ds-hairline-soft)] pt-3">
              {confirm === 'regenerate' && confirmBox}
              <div className="flex flex-wrap gap-2">
                {live && (
                  <a
                    href={url}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden /> Preview as reader
                  </a>
                )}
                {live && (
                  <button type="button" onClick={() => setConfirm('regenerate')} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]">
                    <RefreshCw className="h-4 w-4" aria-hidden /> Get a new link
                  </button>
                )}
                <button type="button" onClick={() => setConfirm('unpublish')} className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium ${TONE_TEXT.danger} hover:bg-[var(--ds-status-error-tint)]`}>
                  <Link2Off className="h-4 w-4" aria-hidden /> Unpublish
                </button>
              </div>
              {live && <p className="m-0 text-[12px] text-[var(--ds-muted)]">Changed the cover? Apps that already showed the link may keep the old preview for a while.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );

  const body =
    layout === 'wide' && live && !publishAs ? (
      <div className="grid min-w-0 grid-cols-[minmax(0,300px)_minmax(0,1fr)] gap-6">
        <div className="min-w-0 space-y-4">
          {preview}
          {qr}
        </div>
        {controls}
      </div>
    ) : (
      <div className="min-w-0 space-y-4">
        {controls}
        {!publishAs && preview}
      </div>
    );

  const onHandleDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onHandleMove = (e: React.PointerEvent) => {
    if (dragStart.current !== null) setDragY(Math.max(0, e.clientY - dragStart.current));
  };
  const onHandleUp = () => {
    if (dragY > 90) onClose();
    dragStart.current = null;
    setDragY(0);
  };

  const printSheet = printOpen ? (
    <React.Suspense fallback={null}>
      <OwnerPrintKeep studio={studio} doc={doc} open onClose={() => setPrintOpen(false)} kids={kid} link={live ? url : undefined} onShareFirst={() => setPrintOpen(false)} />
    </React.Suspense>
  ) : null;

  return createPortal(
    <div className="fixed inset-0 z-[70]" data-share-layout={layout}>
      {printSheet}
      <div className="absolute inset-0 bg-black/40 motion-safe:transition-opacity" aria-hidden onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-share-title"
        tabIndex={-1}
        className={cx(
          'absolute flex flex-col overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface)] shadow-[0_12px_48px_rgba(0,0,0,0.28)] focus:outline-none',
          frame
        )}
        style={{ ...segmentStyle, ...dragStyle }}
      >
        {layout === 'bottom' && (
          <div
            className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center"
            data-testid="share-drag-handle"
            aria-hidden
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
          >
            <span className="h-1.5 w-10 rounded-full bg-[var(--ds-hairline)]" />
          </div>
        )}
        <header className="flex shrink-0 items-start justify-between gap-3 px-4 pb-2 pt-3 sm:px-5">
          <div className="min-w-0">
            <h2 id="ds-share-title" className={cx('m-0 truncate text-[var(--ds-ink)]', layout === 'dialog' || layout === 'wide' ? DIALOG_TITLE : 'text-[16px] font-semibold')}>
              Share “{title}”
            </h2>
            <p
              className={cx(
                'm-0 mt-0.5 truncate text-[12px]',
                status.tone === 'public' ? TONE_TEXT.success : status.tone === 'unlisted' ? TONE_TEXT.info : status.tone === 'warn' ? TONE_TEXT.warning : 'text-[var(--ds-muted)]'
              )}
            >
              {status.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-autofocus
            aria-label="Close"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-4 sm:px-5">{body}</div>
      </div>
      {reviewing && (
        <React.Suspense fallback={null}>
          {/* Look closer and a fix that opens a tab hand over to the studio: the sheet closes with the review, so the
              reply (and the tab) are in sight. */}
          <ReviewScreen studio={studio} doc={doc} onClose={() => setReviewing(false)} onLeave={onClose} />
        </React.Suspense>
      )}
    </div>,
    document.body
  );
};

export default ShareSheet;
