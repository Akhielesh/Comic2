// Read tab: the finished comic in the inline reader, the immersive full-screen reader, the
// language switch, the creator's "reader look", and one "Share & export" sheet with honest
// progress and failure reporting for every export —
//   • Print   — the browser print view (crisp vector lettering, choose "Save as PDF")
//   • PDF      — a print-ready PDF downloaded directly, no dialog (@cantoo/pdf-lib)
//   • PNG      — a ZIP of lettered PNG pages
//   • Motion   — an animated "motion comic" video (9:16 / 1:1 / 16:9) for social/sharing
//   • Pitch deck (.pptx) — a slide per page with the script as speaker notes (export/pitchDeck.ts). Shown only
//     while the shared platform is on for this viewer: VITE_PLATFORM_DOCS 'on' and the stage admits them
//     (platformDocsVisible(useIsAdmin()); admins only in wave 1). Its code loads on first use, so nobody else
//     downloads it.
// Exports use the language picked in the switch (i18n.md §10.2), so "Download the Telugu PDF"
// is one tap: the SOURCE doc goes to the exporter with `{ lang }`, so files are named "…-te.pdf" and
// the script's lettering faces load for that language. "All languages (ZIP)" puts every published
// edition (or, before publishing, every ready one) in one ZIP, a folder each — sized to the device's
// memory first (export/zipMemory.ts). Every result's `notice` (a lettering font that didn't load, images
// saved smaller to fit) is shown, never swallowed. Sharing: the full Share sheet, "Copy link" once
// published, and "Preview as reader" (the live /c/ link when published — a full
// navigation, as the enforced reader CSP requires — otherwise the owner preview with the cover intro).
//
// Wave 2 (P2-BOARD): "Read full screen" opens <ImmersiveReader> straight from the click (the
// Fullscreen API needs that user gesture); a chip, card or the director opening the reader
// (studio.readerRequest) opens it too, in Guided View when asked. The root fills the board
// (`h-full min-h-0`, no 520 px floor), so a landscape phone never scrolls the reader inside the board.
//
// One full-screen entry (declutter DC-1, F1): "Read full screen" is the only one. The inline reader's own
// browser full-screen icon is off at every height (it did a different thing with the same icon), and the
// Share & export sheet no longer repeats it. `data-action` ids (read, share) let the clutter probe count
// duplicate homes (docs/design/clean-and-smooth.md, C2).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Clapperboard, Copy, Expand, Eye, FileArchive, FileDown, Flag, Images, Languages, LayoutTemplate, ListChecks, PartyPopper, Presentation, Printer, Share2, SlidersHorizontal, X } from 'lucide-react';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { kidsFinishFor } from '../../../shared/comic/voiceDoc';
import { creatorTurnOf, readAloudOf, readerOf, readerShowsParts, type ComicDoc, type PageTurnStyle, type ReaderSettings } from '../../../shared/comic/doc';
import { creditLinesOf } from '../../../shared/comic/book';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { SHARE_PATH } from '../../../shared/comic/publication';
import { sameLanguage } from '../../../shared/comic/languages';
import { languageName } from '../../../shared/appLanguage';
import { tableReadMessage } from '../../../shared/comic/reviewNotes';
import { unlockSpeech, useHasVoice } from '../../../services/speech';
import { useTableReadFlags } from '../../../services/tableReadFlags';
import { openReaderInApp, readerOpensInApp } from '../../../services/appBridge';
import { composeInStudio } from '../conversation/composerBus';
import type { ReaderRequest, StudioController } from '../types';
import { useIsAdmin } from '../../../hooks/useIsAdmin';
import { platformDocsVisible } from '../../../services/platformFlags';
import { ExportError, friendlyExportError } from '../export/errors';
import type { PitchDeckResult } from '../export/pitchDeck';
import { openPrintView } from '../export/printView';
import { exportLanguagesZip, exportPngZip } from '../export/zipExport';
import { collectExportSlots, exportLanguages, hasFinishedPageArt } from '../export/sequence';
import { oneLanguageZipFits, planZipMemory } from '../export/zipMemory';
import { plateWidthFor } from '../export/batch';
import { exportComicPdf } from '../export/pdfExport';
import { exportMotionComic, MOTION_SIZES, type MotionAspect } from '../export/motionComic';
import { ImmersiveReader } from '../immersive/ImmersiveReader';
import { TableReadSheet } from '../tableRead/TableReadSheet';
import { actOutcomeOf } from '../actOutcome';
import { clipLookup, redoQuote, tableReadAvailable, tableReadNoKey } from '../tableRead/tableReadModel';
import { tableReadStatus } from '../../../shared/comic/tableRead';
import { useCostFormat } from '../conversation/cost';
import { PAGE_TURN_OPTIONS } from '../immersive/readerPrefs';
import { LanguageSwitch, languageSwitchOptions } from '../i18n/LanguageSwitch';
import { useReaderLanguage } from '../i18n/readerLanguage';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { useFormFactor } from '../mobile/useFormFactor';
import { ComicReaderView } from '../reader/ComicReaderView';
import { ShareSheet } from '../share/ShareSheet';
import { useShareCapabilities } from '../share/useShareCapabilities';
import { FOCUS_ITEM, FOCUS_RING, OVERLINE, RADIUS_CONTROL, SHADOW_SOFT, STATUS_SURFACE } from '../../chat/studioDesign';
import { hasReadablePage } from '../reader/readerModel';
import { storyboardOffered } from '../confidence/storyboardModel';
import { OwnerPremiereSteps } from '../premiere/OwnerPremiereSteps';
import { useVoice } from '../voice/useVoice';
import { CLEAR } from './boardModel';
import { readerStartOf } from './readerStart';
import { GhostButton, InlineField, PrimaryButton, Segmented, Surface, SwitchRow, cx } from './ui';

// "Read the plan" (dr-storyboard): the owner's Storyboard reader loads on first use (its wireframes, panel sheet and
// Approve page are nobody else's download).
const StoryboardReader = React.lazy(() => import('../confidence/StoryboardReader'));
const OwnerPrintKeep = React.lazy(() => import('../share/OwnerPrintKeep'));
// Review my comic (dr-eye): the free whole-comic review, its own chunk on first use.
const ReviewScreen = React.lazy(() => import('../review/ReviewScreen'));
// "Replay premiere" (fn-premiere): "Your comic is ready" again, loaded only when asked for.
const PremiereLayer = React.lazy(() => import('../premiere/PremiereLayer'));

const LARGE_PNG_EDGE = 3840;

const MOTION_ASPECTS: { aspect: MotionAspect; label: string }[] = [
  { aspect: '9:16', label: 'Portrait' },
  { aspect: '1:1', label: 'Square' },
  { aspect: '16:9', label: 'Wide' }
];

type ExportState =
  | { kind: 'idle' }
  | { kind: 'working'; label: string; done?: number; total?: number }
  | { kind: 'done'; text: string; tone: 'success' | 'warn' }
  | { kind: 'error'; text: string };

const STUDIO_LANGUAGE_ENV = { search: '', stored: null, navigatorLanguages: [] as string[] };

/** "Done" text plus the honest extras: what was left out, and the export's own notice. */
export const exportDoneState = (text: string, leftOut: string[], notice?: string, extra?: string): ExportState => {
  const parts = [text];
  if (leftOut.length) parts.push(`Left out — ${leftOut.join('; ')}.`);
  if (extra) parts.push(extra);
  if (notice) parts.push(notice);
  return { kind: 'done', tone: leftOut.length || notice || extra ? 'warn' : 'success', text: parts.join(' ') };
};

/** English names, "English, Telugu and Hindi". */
const languageList = (codes: readonly string[]): string => {
  const names = codes.map((c) => languageName(c));
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

/** The pitch deck maker (export/pitchDeck.ts and, through it, the PowerPoint renderer), loaded on first use. */
const loadPitchDeck = () =>
  import('../export/pitchDeck').catch(() => {
    throw new ExportError('Couldn’t load the pitch deck maker. Check your connection and try again.');
  });

/** Reader requests already answered (a request object opens the reader once, even across remounts). */
const answeredRequests = new WeakSet<ReaderRequest>();

/** The live share link for a published comic, else undefined. */
export const liveShareUrl = (studio: Pick<StudioController, 'doc' | 'publication'>): string | undefined => {
  const m = studio.doc?.publication;
  if (!m || m.status !== 'live' || !m.slug) return undefined;
  // Only an http(s) link is ever opened or copied (never a javascript:/data: URL, whatever the payload says).
  const given = studio.publication?.url;
  if (given && /^https?:\/\//i.test(given)) return given;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${origin}${SHARE_PATH(m.slug)}`;
};

const SHEET_ROW =
  `flex min-h-[44px] w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_ITEM}`;

const SheetRow: React.FC<{ icon: React.ReactNode; label: React.ReactNode; hint?: React.ReactNode; onClick: () => void; disabled?: boolean }> = ({ icon, label, hint, onClick, disabled }) => (
  <button type="button" className={SHEET_ROW} onClick={onClick} disabled={disabled}>
    <span className="shrink-0 text-[var(--ds-muted)]" aria-hidden>
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium">{label}</span>
      {hint && <span className="block text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{hint}</span>}
    </span>
  </button>
);

/**
 * "Pitch deck (.pptx)": a shared-platform surface, so it needs BOTH the build's kill switch and the stage
 * (shared/platform/flags.ts): platformDocsVisible(useIsAdmin()). Mounted only when the switch could admit anyone
 * (`platformDocsVisible(true)`), so with VITE_PLATFORM_DOCS unset nothing changes, not even an admin probe.
 */
const PitchDeckRow: React.FC<{ onClick: () => void; disabled?: boolean }> = ({ onClick, disabled }) =>
  platformDocsVisible(useIsAdmin()) ? (
    <SheetRow
      icon={<Presentation className="h-4 w-4" />}
      label="Pitch deck (.pptx)"
      hint="A slide per page, your script as speaker notes — for PowerPoint, Keynote or Google Slides"
      onClick={onClick}
      disabled={disabled}
    />
  ) : null;

/**
 * The creator's reader defaults (doc.reader): viewers can still override them locally. Editing them costs nothing, and
 * nothing beside them costs, so the panel carries no price word (declutter F9, rubric C5).
 */
export const ReaderLookPanel: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const r = readerOf(doc);
  // A comic made with all its parts: the End card says the credits of its last page (shared/comic/book.ts creditLinesOf).
  const whole = readerShowsParts(doc);
  const ownCredits = whole && Array.isArray(doc.book?.credits);
  const endCardLine = (whole && !r.credits && creditLinesOf(doc).map((l) => l.text).join(' · ')) || 'Story and pictures by the Rao family';
  const castTableReadOn = studio.caps?.tableRead === true;
  const castAudioOn = r.castAudio === true;
  const hasRecordings = Object.values(doc.tableRead?.editions ?? {}).some((e) => Object.keys(e.clips).length > 0);
  const set = (patch: Partial<ReaderSettings>, label = 'Change reader look') => void studio.patch([{ op: 'reader', patch }], { label });
  const text = (v: string) => (v.trim() ? v.trim() : CLEAR);
  return (
    // Capped and scrollable: on a short board (a landscape phone) the panel never pushes the reader
    // out of view or gets clipped by the pane (the Read tab has no outer scroller).
    <Surface className="mx-3 mt-2 max-h-[55%] shrink-0 overflow-y-auto overscroll-contain p-3" aria-label="Reader look">
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className={OVERLINE}>Reader look</p>
        <span className="text-[11px] text-[var(--ds-muted)]">Readers can still change it for themselves</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-2">
        <span className="text-[12px] text-[var(--ds-muted)]">Page turn</span>
        {/* The creator's choice for every reader of this comic (a reader can still pick their own). A comic that never
            chose flips; picking marks the choice, so it sticks (doc.ts creatorTurnOf). Tapping the style readers already
            get stores nothing, as the director's set_reader_options does: no undo step, and a published comic never
            looks changed for an Update nobody would see. */}
        <Segmented<PageTurnStyle>
          label="Page turn"
          size="xs"
          value={creatorTurnOf(r)}
          onChange={(turn) => {
            if (turn !== creatorTurnOf(r)) set({ turn, turnChosen: true }, 'Change page turn');
          }}
          options={PAGE_TURN_OPTIONS.map(({ value, label, creatorTitle }) => ({ value, label, title: creatorTitle }))}
        />
      </div>
      <div className="mt-1 grid gap-0.5 md:grid-cols-2">
        <SwitchRow label="Paper texture" description="A subtle paper grain under the art" checked={r.paperTexture} onChange={(on) => set({ paperTexture: on })} />
        <SwitchRow label="Ambient room" description="The room glows with each page’s colors" checked={r.ambient} onChange={(on) => set({ ambient: on })} />
        {/* Read to me (fn-readaloud): the reader opens with the Read to me bar ready; Play waits for a tap, and the
            reader's own device does the reading. Storybooks start on. Readers can always choose it from the controls. */}
        <SwitchRow
          label="Read to me"
          description="Open with the read-aloud controls ready, in the voices of the reader’s device"
          checked={readAloudOf(doc)}
          onChange={(on) => set({ readAloud: on }, on ? 'Turn on Read to me' : 'Turn off Read to me')}
        />
        {/* Readers hear the cast (TR-1): owner-only, off unless turned on; with the cast Table read on. Shared and public
            links play the cast's recording of the edition they read when the comic is published (or updated) with it
            on; a line the cast has not recorded is read by the reader's device. Free: the recordings already exist. */}
        {castTableReadOn && (
          <SwitchRow
            label="Readers hear the cast"
            description={
              castAudioOn && !hasRecordings
                ? 'Make a Table read first: readers then hear its cast when you publish or update'
                : 'Read to me in shared and public links plays your Table read’s cast. It reaches readers when you publish or update'
            }
            checked={castAudioOn}
            onChange={(on) => set({ castAudio: on ? true : CLEAR }, on ? 'Let readers hear the cast' : 'Readers hear the device’s voice')}
          />
        )}
      </div>
      <div className="mt-1 grid gap-x-2 md:grid-cols-2">
        <InlineField
          label="Dedication (inside the cover)"
          showLabel
          multiline
          rows={1}
          submitOnEnter
          maxLength={DOC_LIMITS.readerTextChars}
          value={r.dedication || ''}
          placeholder="For Amma, who read me every comic twice"
          onCommit={(v) => set({ dedication: text(v) })}
        />
        {ownCredits ? (
          // The person wrote the credits of the book: the End card shows those, so a line here would show nowhere.
          <p className="m-0 self-end px-2 pb-2 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">The End card shows your credits. Change them in Pages, under Book.</p>
        ) : (
          <InlineField
            label="End card line"
            showLabel
            multiline
            rows={1}
            submitOnEnter
            maxLength={DOC_LIMITS.readerTextChars}
            value={r.credits || ''}
            placeholder={endCardLine}
            onCommit={(v) => set({ credits: text(v) })}
          />
        )}
      </div>
    </Surface>
  );
};

export const ReaderTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const [state, setState] = useState<ExportState>({ kind: 'idle' });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // The premiere End card's "Publish to the Library" opens the Share sheet on its Library choice.
  const [shareStart, setShareStart] = useState<'library' | undefined>(undefined);
  const [lookOpen, setLookOpen] = useState(false);
  // `readAloud`: open reading aloud (a Read to me chip, Table read). `tableRead`: the owner's Table read ("Flag this line").
  // `premiere` (fn-premiere): the cover intro once more, ending on the owner's next steps.
  // `page`: the page number it opens at ("Read from here"); without it the book opens as it always has.
  const [immersive, setImmersive] = useState<{ intro: boolean; readAloud?: boolean; tableRead?: boolean; premiere?: boolean; page?: number } | null>(null);
  // A reader that starts over in place (the premiere's Read to me, Read from here) gets a fresh instance: it reads its
  // opening props once.
  const [readerRun, setReaderRun] = useState(0);
  // "Replay premiere": the layer again (nothing is written).
  const [replay, setReplay] = useState(false);
  // PUB-4: Print & keep from the owner's End card.
  const [printOpen, setPrintOpen] = useState(false);
  const voice = useVoice(studio);
  // "Read the plan": the owner's Storyboard reader (every planned page, drawn or not, in the real reader).
  const [storyboard, setStoryboard] = useState(false);
  // "Review my comic" (dr-eye): the free review screen over the studio.
  const [reviewing, setReviewing] = useState(false);
  // The cast Table read's sheet (TR-1): the cast, the cost and Approve; Listen opens the reader playing the recording.
  const [tableReadOpen, setTableReadOpen] = useState(false);
  /** Listen while a planned page is still to draw: the plan reader opens reading aloud, with the recording and flags. */
  const [storyboardListen, setStoryboardListen] = useState(false);
  const tableReadAnchor = useRef<HTMLSpanElement>(null);
  const sheetAnchor = useRef<HTMLSpanElement>(null);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const shareCaps = useShareCapabilities();
  // Phone landscape (ui-findings 2026-10-29, board/read at 734×343): the board pane is ~100 px tall,
  // so this tab's action row plus the reader's toolbar left the toolbar clipped under the pane. At a
  // compact height the actions fold into the reader's own toolbar (one row).
  const compactH = useFormFactor().heightClass === 'compact';
  // The studio preview offers draft editions too (marked by their percentage), always opens in the
  // comic's own language (never the browser's or a reader's stored choice) and never touches the URL.
  const L = useReaderLanguage({ doc, includeDrafts: true, persist: false, env: STUDIO_LANGUAGE_ENV });
  const localized = L.localized ?? doc;
  const source = doc.format.language || 'en';
  // Whether this device has a voice for the edition on screen, and for the comic's own language (Read to me, Table read).
  const editionHasVoice = useHasVoice(L.lang);
  const sourceHasVoice = useHasVoice(source);
  const editionName = sameLanguage(L.lang, source) ? '' : languageName(L.lang);
  const switchOptions = languageSwitchOptions(doc);
  const shareUrl = liveShareUrl(studio);
  // Handmade Books: page → the handwritten pages its words came from (none once the photos are removed). Its module
  // loads only for a handmade book (no other comic's studio download carries the story source builder), and the map
  // is worked out again only when the book or the pages change.
  const handmade = doc.handmade;
  const pages = doc.pages;
  const [theirModule, setTheirModule] = useState<typeof import('../handmade/theirPages') | null>(null);
  useEffect(() => {
    if (!handmade || theirModule) return;
    let live = true;
    import('../handmade/theirPages')
      .then((m) => live && setTheirModule(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [handmade, theirModule]);
  const theirPages = useMemo(() => {
    if (!handmade || !theirModule) return undefined;
    const map = theirModule.theirPagesMap({ handmade, pages });
    return Object.keys(map).length ? map : undefined;
  }, [handmade, pages, theirModule]);

  useEffect(() => {
    // Set on every mount: StrictMode's dev re-mount runs the cleanup once, and a ref left false
    // would silently drop every export status after it.
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);

  // The premiere's Read it (and Replay's): the reader from its cover intro, ending on the owner's next steps. A fresh
  // instance (readerRun), so a reader already open (the owner reading while the last page drew) starts over on the
  // cover instead of taking the premiere as a prop change on the page it was on; the plan reader gives way to it.
  const openPremiere = () => {
    setStoryboard(false);
    setStoryboardListen(false);
    setImmersive({ intro: true, premiere: true });
    setReaderRun((n) => n + 1);
  };

  // Inside a v2 iPhone app that offers it (bridge `reader.open`), the owner's reader and the cast Table read's Listen open
  // in the app's own reader (it keeps reading on the lock screen); the web reader opens only if the app could not. With
  // a v1 app or outside the app the web reader opens in the tap, as before. Only this comic, the person's own.
  const readInApp = (open: { mode: 'read' | 'tableRead'; page?: number }, web: () => void) => {
    if (!readerOpensInApp()) {
      web();
      return;
    }
    void openReaderInApp({ comicId: doc.id, lang: L.lang, ...open }).then((outcome) => {
      if (outcome === 'web' && mounted.current) web();
    });
  };

  // Older action cards with guided=true still open the full-screen reader; "Publish…", the stage strip's and My comics'
  // "Publish your changes" open the Share sheet.
  const request = studio.readerRequest;
  useEffect(() => {
    if (!request || answeredRequests.has(request)) return;
    answeredRequests.add(request);
    // A handmade book just drawn opens on its cover intro: the child's real cover, then page 1.
    // "Read to me" (a done chip): straight into the book, reading aloud (the chip's click unlocked speech).
    // "Read the plan" (a plan card, the Pages tab): the Storyboard reader, while a planned page is still to draw (once
    // every page is drawn, the tab itself shows the finished book).
    if (request.tableRead) {
      // The Director's "Hear a table read" chip, the run's end message: the sheet (nothing is made until Approve there).
      if (tableReadAvailable(doc, studio.caps)) setTableReadOpen(true);
    } else if (request.storyboard) {
      if (storyboardOffered(doc)) {
        setStoryboardListen(false);
        setStoryboard(true);
      }
    } else if (request.premiere) openPremiere();
    else if (request.premiereAgain) setReplay(true);
    else if (request.immersive || request.guided) {
      // Read to me (a done chip, offered where this device has a voice for the comic's language) on an edition this
      // device cannot voice: the book opens in its own language instead, so the tap reads aloud as it promised.
      if (request.readAloud && !editionHasVoice && sourceHasVoice && !sameLanguage(L.lang, source)) L.setLang(source);
      // Read to me stays the web's (the device's voice); a plain read may open in the app's reader.
      if (request.readAloud) setImmersive({ intro: false, readAloud: true });
      else if (request.pageId) {
        // "Read from here": straight to that page, in whichever reader opens. A page that is gone or not drawn opens the
        // book where the person left off (the app keeps its own place, so it is told no page then).
        const start = readerStartOf(doc, request.pageId);
        const page = start.page === undefined ? {} : { page: start.page };
        readInApp({ mode: 'read', ...(start.asked ? page : {}) }, () => {
          setImmersive({ intro: false, ...page });
          setReaderRun((n) => n + 1);
        });
      } else readInApp({ mode: 'read', ...(request.intro ? { page: 0 } : {}) }, () => setImmersive({ intro: !!request.intro }));
    }
    else if (request.share) setShareOpen(true);
    // The doc is read once, for this request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const set = (s: ExportState) => mounted.current && setState(s);
  const working = state.kind === 'working';
  const drawn = !!doc.cover.render.asset?.path || doc.pages.some(hasReadablePage);
  // A planned page is not drawn yet: the plan can be read (free) in the reader.
  const planOffered = storyboardOffered(doc);
  const gifReady = doc.pages.filter(hasFinishedPageArt).length >= 2;
  const exportLabel = editionName ? ` (${editionName})` : '';
  // The exporters get the SOURCE doc and the edition's code: "-te" file names, that script's faces.
  const exportLang = L.lang;
  // A draft edition still shows some lines in the original language — the download says so too.
  const draftNote =
    editionName && L.fallback.length
      ? `${L.fallback.length} ${L.fallback.length === 1 ? 'line is' : 'lines are'} still in ${languageName(source)} in this edition.`
      : undefined;

  // "All languages (ZIP)": the published editions once live, else every ready edition (never drafts).
  const live = doc.publication?.status === 'live' ? doc.publication : undefined;
  const allLanguages = useMemo(() => {
    const wanted = live?.languages?.length ? live.languages : switchOptions.filter((o) => !o.draft).map((o) => o.code);
    return exportLanguages(doc, wanted);
    // switchOptions is derived from doc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, live?.languages?.join(',')]);
  // Sized to this device before anything is drawn (only while the sheet is open), exactly as the
  // exporter will size it (same slots, same plate width), so the row never promises what it refuses.
  const allZipPlan = useMemo(() => {
    if (!sheetOpen || allLanguages.length < 2) return null;
    try {
      const { slots } = collectExportSlots(doc, studio.urlFor);
      const plateWidth = plateWidthFor(slots);
      const plan = planZipMemory(slots, allLanguages.length, { plateWidth });
      // When it can't fit, is one language at a time a real way out (or only the PDF)?
      return { ...plan, oneFits: plan.fits || oneLanguageZipFits(slots, { plateWidth, budget: plan.budget }) };
    } catch {
      return null;
    }
  }, [sheetOpen, allLanguages, doc, studio.urlFor]);

  /** Shared plumbing for the cancellable exports: progress, honest failure, cleanup. */
  const run = <R,>(label: string, task: (signal: AbortSignal, onProgress: (p: { done: number; total: number; label: string }) => void) => Promise<R>, done: (r: R) => ExportState, fallback: string) => {
    setSheetOpen(false);
    const controller = new AbortController();
    abort.current = controller;
    set({ kind: 'working', label });
    task(controller.signal, (p) => set({ kind: 'working', label: p.label, done: p.done, total: p.total }))
      .then((r) => set(done(r)))
      .catch((err: Error) => set({ kind: 'error', text: err?.message || fallback }))
      .finally(() => {
        if (abort.current === controller) abort.current = null;
      });
  };

  const print = () => {
    setSheetOpen(false);
    set({ kind: 'working', label: 'Opening the print view…' });
    // Opened synchronously inside the click so pop-up blockers allow it.
    openPrintView(doc, studio.urlFor, { lang: exportLang, onStatus: (label) => set({ kind: 'working', label }) })
      .then((r) => {
        const notes = [...r.skipped, ...r.failedImages.map((f) => `${f} (didn’t load)`)];
        set(
          exportDoneState(
            notes.length ? `Print view ready with ${r.pages} pages.` : `Print view ready — choose “Save as PDF” in the dialog for a PDF.`,
            notes,
            r.notice,
            draftNote
          )
        );
      })
      .catch((err: Error) => set({ kind: 'error', text: err?.message || 'Couldn’t open the print view.' }));
  };

  const zip = (longEdge?: number) =>
    run(
      `Preparing ${longEdge ? 'large PNG ' : ''}pages${exportLabel}…`,
      (signal, onProgress) => exportPngZip(doc, studio.urlFor, { lang: exportLang, ...(longEdge ? { longEdge, large: true } : {}), signal, onProgress }),
      (r) => exportDoneState(`Downloaded ${r.fileName} (${r.files} images).`, [...r.failed.map((f) => `${f.label}: ${f.message}`), ...r.skipped], r.notice, draftNote),
      'Export failed.'
    );

  const zipAll = () =>
    run(
      `Preparing ${allLanguages.length} languages…`,
      (signal, onProgress) => exportLanguagesZip(doc, studio.urlFor, { languages: allLanguages, signal, onProgress }),
      (r) =>
        exportDoneState(
          `Downloaded ${r.fileName} — ${languageList(r.languages ?? allLanguages)}, a folder each (${r.files} images).`,
          [...r.failed.map((f) => `${f.label}: ${f.message}`), ...r.skipped],
          r.notice
        ),
      'Export failed.'
    );

  const pdf = () =>
    run(
      `Preparing the PDF${exportLabel}…`,
      (signal, onProgress) => exportComicPdf(doc, studio.urlFor, { lang: exportLang, signal, onProgress }),
      (r) => exportDoneState(`Downloaded ${r.fileName} (${r.pages} pages).`, [...r.failed.map((f) => `${f.label}: ${f.message}`), ...r.skipped], r.notice, draftNote),
      'PDF export failed.'
    );

  const pitchDeck = () =>
    run(
      `Preparing the pitch deck${exportLabel}…`,
      (signal, onProgress) =>
        loadPitchDeck()
          .then((m) => m.exportComicPitchDeck(doc, studio.urlFor, { lang: exportLang, signal, onProgress }))
          .catch((err: unknown) => {
            // Every failure reads as the export's own sentence (a cap, a cancel, a chunk that wouldn't load).
            throw new ExportError(friendlyExportError(err));
          }),
      (r: PitchDeckResult) =>
        exportDoneState(`Downloaded ${r.fileName} (${r.slides} slides).`, [...r.failed.map((f) => `${f.label}: ${f.message}`), ...r.skipped], r.notice, draftNote),
      'Pitch deck export failed.'
    );

  const gif = () =>
    run(
      `Preparing the GIF preview${exportLabel}…`,
      async (signal, onProgress) => {
        const { exportComicGif } = await import('../export/gifExport');
        return exportComicGif(doc, studio.urlFor, { lang: exportLang, signal, onProgress });
      },
      (r) => exportDoneState(`Downloaded ${r.fileName} (${r.frames} pages).`, r.skipped, r.notice, draftNote),
      'GIF export failed.'
    );

  const motion = (aspect: MotionAspect) => {
    const { width, height } = MOTION_SIZES[aspect];
    run(
      `Building a ${aspect} motion comic (${width}×${height})${exportLabel}…`,
      (signal, onProgress) => exportMotionComic(doc, studio.urlFor, { aspect, lang: exportLang, signal, onProgress }),
      (r) => exportDoneState(`Downloaded ${r.fileName} — ${Math.round(r.durationMs / 100) / 10}s, ${aspect}.`, r.skipped, r.notice, draftNote),
      'Motion export failed.'
    );
  };

  const openFullScreen = (intro = false) => {
    setSheetOpen(false);
    // The cover intro is the reader's cover (`page: 0`, the `?p=` locator).
    readInApp({ mode: 'read', ...(intro ? { page: 0 } : {}) }, () => setImmersive({ intro }));
  };
  // The premiere (fn-premiere): its End card offers the owner's next steps, the kids' three for a young creator or the
  // simple voice. Never a shared or public reader: only this tab passes them.
  const premiereKids = kidsFinishFor(youngCreatorOf(studio.caps), doc, voice.voice);
  const premiered = typeof doc.book?.premieredAt === 'number';
  const readPremiere = () => {
    setReplay(false);
    setSheetOpen(false);
    openPremiere();
  };
  // Table read: the cast reading (TR-1, owner decision 23) when it is on for this person and the story is settled — its
  // sheet shows the cast and the cost, and nothing is recorded until Approve. With the cast switched off (the kill
  // switch), the device reads aloud as before (fn-readaloud, free). Either way the owner flags lines that sound wrong.
  const castTableRead = tableReadAvailable(doc, studio.caps);
  const canTableRead = castTableRead || editionHasVoice;
  // No voice key can record for this person: the sheet says why and offers the free reading; nothing paid is offered.
  const tableReadKeyless = castTableRead && tableReadNoKey(studio.caps);
  // Young and simple creators read the entry in plain words (brief item 1); the sheet does too.
  const plainWords = voice.voice === 'simple' || voice.voice === 'young';
  const tableFlags = useTableReadFlags(doc);
  const costFmt = useCostFormat(studio);
  // The flags heard in the edition on screen (a flag remembers its edition): the ones "Do these lines again" offers.
  const flaggedKeys = useMemo(
    () => tableFlags.flags.filter((f) => (f.lang === undefined ? sameLanguage(L.lang, source) : sameLanguage(f.lang, L.lang))).map((f) => f.lineId),
    [tableFlags.flags, L.lang, source]
  );
  // The edition's table read (the script walked, cast, hashed) only while something here reads it: a reader opened to
  // listen, or flags to offer again. Never on every change while the sheet is closed and nobody listens (the sheet works
  // out its own view only while it is open).
  const listening = !!immersive?.tableRead || (storyboard && storyboardListen);
  const needStatus = castTableRead && (listening || flaggedKeys.length > 0);
  const editionStatus = useMemo(() => (needStatus ? tableReadStatus(doc, L.lang) : null), [needStatus, doc, L.lang]);
  // The reader's lookup of the cast's recordings. Only while a reader opened to listen is open, and it asks the signer for
  // one line's link at a time, just ahead of it: only what is being listened to is signed and renewed.
  const clips = editionStatus && listening ? clipLookup(doc, editionStatus, studio.urlFor, studio.isUnsignable) : null;
  const openStoryboard = () => {
    setSheetOpen(false);
    setStoryboardListen(false);
    setStoryboard(true);
  };
  // `label`: 'dense' (a compact toolbar: the icon, named for screen readers), 'wide' (the toolbar: the words from sm up)
  // or 'always' (the empty reader, where it is the one action on screen: the words at every width).
  const readPlanButton = (label: 'dense' | 'wide' | 'always') => (
    <GhostButton
      size="sm"
      onClick={openStoryboard}
      aria-label="Read the plan"
      title="Read every planned page in the reader before it is drawn. Free."
      data-action="read-plan"
    >
      <LayoutTemplate className="h-3.5 w-3.5" aria-hidden />{' '}
      <span className={label === 'dense' ? 'sr-only' : label === 'wide' ? 'hidden sm:inline' : undefined} data-read-plan-label="">
        Read the plan
      </span>
    </GhostButton>
  );
  // The device's Table read (the cast switched off), and Listen on the cast's sheet: the reader reading aloud.
  const listenTableRead = () => {
    unlockSpeech();
    setSheetOpen(false);
    setTableReadOpen(false);
    // A planned page still to draw: the plan reader reads every page, drawn or not, so the cast's recording of the whole
    // script plays (the normal reader holds only the drawn pages). With the cast switched off the device's Table read
    // keeps to the drawn book, as before.
    if (planOffered && (castTableRead || !drawn)) {
      setStoryboardListen(true);
      setStoryboard(true);
      return;
    }
    const listenHere = () => setImmersive({ intro: false, readAloud: true, tableRead: true });
    // The cast's recording of this edition, in a v2 iPhone app: the app's reader plays it (the device's own reading of a
    // book with nothing recorded stays the web's).
    if (castTableRead && readerOpensInApp() && tableReadStatus(doc, L.lang).current.length > 0) readInApp({ mode: 'tableRead' }, listenHere);
    else listenHere();
  };
  const openTableRead = () => {
    if (castTableRead) {
      setSheetOpen(false);
      setTableReadOpen(true);
    } else listenTableRead();
  };
  // A flag remembers the edition it was heard in (not the comic's own language), so the message quotes those words.
  // A line the cast's current recording read also remembers that take: once the line is recorded again, the flag leaves.
  const flagHeard = (line: { lineId?: string; pageId?: string }) => {
    const key = line.lineId;
    const take = key && editionStatus?.current.includes(key) ? doc.tableRead?.editions[editionStatus.lang]?.clips[key]?.at : undefined;
    tableFlags.toggle(line, sameLanguage(L.lang, source) ? undefined : L.lang, take);
  };
  // One message carries at most TABLE_READ_MESSAGE_LINES lines; only those are let go, the rest stay for the next one.
  const sendFlags = () => {
    const { text, sent } = tableReadMessage(doc, tableFlags.flags);
    if (!text) return;
    composeInStudio({ text, focus: true });
    tableFlags.remove(sent.map((f) => f.lineId));
  };
  const preview = () => {
    setSheetOpen(false);
    if (shareUrl) {
      // Load the published reader under its own CSP. Browser Back returns to this comic.
      window.location.assign(shareUrl);
      return;
    }
    openFullScreen(true);
  };
  const copyLink = async () => {
    if (!shareUrl) return;
    setSheetOpen(false);
    const ok = await shareCaps.copy(shareUrl);
    set(ok ? { kind: 'done', tone: 'success', text: 'Link copied — anyone with it can read (never edit) this comic.' } : { kind: 'error', text: `Couldn’t copy the link. Here it is: ${shareUrl}` });
  };

  // `label` as readPlanButton's: the toolbar folds it to its icon on a phone; the empty reader shows its words.
  const tableReadButton = (label: 'dense' | 'wide' | 'always') => (
        <span ref={tableReadAnchor} className="inline-flex shrink-0">
          <GhostButton
            size="sm"
            onClick={openTableRead}
            aria-label={plainWords ? 'Hear your story' : 'Table read'}
            title={
              castTableRead
                ? plainWords
                  ? 'Hear your story read by a cast of voices'
                  : 'Hear a cast of voices perform the script'
                : plainWords
                  ? 'Hear your story read aloud on this device'
                  : 'Hear it read aloud on this device and flag lines to fix'
            }
            data-action="table-read"
          >
            <AudioLines className="h-3.5 w-3.5" aria-hidden />{' '}
            <span className={label === 'dense' ? 'sr-only' : label === 'wide' ? 'hidden md:inline' : undefined}>{plainWords ? 'Hear your story' : 'Table read'}</span>
          </GhostButton>
        </span>
  );
  // The actions: their own row at regular heights; icon-only inside the reader's toolbar at a compact height.
  const actions = (dense: boolean) => (
    <>
      <PrimaryButton
        size="sm"
        onClick={() => openFullScreen(false)}
        aria-label="Read full screen"
        title="Read full screen"
        data-action="read"
      >
        <Expand className="h-3.5 w-3.5" aria-hidden /> <span className={dense ? 'sr-only' : 'hidden sm:inline'}>Read full screen</span>
      </PrimaryButton>
      {planOffered && readPlanButton(dense ? 'dense' : 'wide')}
      {drawn && (
        <GhostButton size="sm" onClick={() => setReviewing(true)} aria-label="Review my comic" title="The studio's notes on the whole comic and how it reads on a phone, a tablet and a desktop. Free." data-action="review-comic">
          <ListChecks className="h-3.5 w-3.5" aria-hidden /> <span className={dense ? 'sr-only' : 'hidden md:inline'}>Review</span>
        </GhostButton>
      )}
      {canTableRead && tableReadButton(dense ? 'dense' : 'wide')}
      {premiered && (
        <GhostButton size="sm" onClick={() => setReplay(true)} aria-label="Replay premiere" title="See “Your comic is ready” again" data-action="replay-premiere">
          <PartyPopper className="h-3.5 w-3.5" aria-hidden /> <span className={dense ? 'sr-only' : 'hidden lg:inline'}>Replay premiere</span>
        </GhostButton>
      )}
      <span ref={sheetAnchor} className="inline-flex shrink-0">
        <GhostButton
          size="sm"
          onClick={() => setSheetOpen((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          aria-label="Share & export"
          disabled={working}
          data-action="share"
        >
          <Share2 className="h-3.5 w-3.5" aria-hidden /> <span className={dense ? 'sr-only' : 'hidden sm:inline'}>Share &amp; export</span>
        </GhostButton>
      </span>
      <GhostButton size="sm" onClick={() => setLookOpen((v) => !v)} aria-expanded={lookOpen} aria-label="Reader look" title="How readers see your comic">
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden /> <span className={dense ? 'sr-only' : 'hidden md:inline'}>Reader look</span>
      </GhostButton>
      {switchOptions.length > 1 && (
        // Dense (inside the reader's one-row toolbar): a fixed share of the row, never squeezed to nothing.
        <LanguageSwitch className={dense ? 'max-w-[9rem] shrink-0' : 'ml-auto min-w-0 max-w-[60%]'} options={switchOptions} value={L.lang} onChange={L.setLang} label="Reading language" />
      )}
    </>
  );

  // The draft-edition line and the export status. At a compact height (a landscape phone: a ~127 px pane
  // with a ~57 px toolbar) one of them stacked above the reader left a 16 px page and two pushed the
  // toolbar out of the pane — there they float over the bottom of the page area instead (the reader's
  // `overlay`, on a solid backing so they read over the art), and the toolbar stays the first row.
  const fallbackNotice =
    L.fallback.length > 0 ? (
      <p className={cx(`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-1.5 text-[12px] text-[var(--ds-ink)] ${STATUS_SURFACE.attention}`, !compactH && 'mx-3 mt-2')} role="status">
        <span className="min-w-0">
          {L.fallback.length} {L.fallback.length === 1 ? 'line is' : 'lines are'} still shown in {languageName(source)} — not translated yet.
        </span>
        <button
          type="button"
          onClick={() => studio.setTab('languages')}
          className={`tap-target rounded-lg px-1.5 font-medium text-[var(--ds-accent)] hover:underline ${FOCUS_RING}`}
        >
          Open Languages
        </button>
      </p>
    ) : null;
  const statusNotice =
    state.kind !== 'idle' ? (
      <div
        role={state.kind === 'error' ? 'alert' : 'status'}
        className={cx(
          'flex shrink-0 items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px] leading-snug text-[var(--ds-ink)]',
          !compactH && 'mx-3 mt-2',
          state.kind === 'error'
            ? STATUS_SURFACE.error
            : state.kind === 'done' && state.tone === 'warn'
              ? STATUS_SURFACE.attention
              : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]'
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="[overflow-wrap:anywhere]">{state.kind === 'working' ? state.label : state.text}</p>
          {state.kind === 'working' && state.total ? (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--ds-well-strong)]" aria-hidden>
              <div className="h-full rounded-full bg-[var(--ds-accent)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${((state.done || 0) / state.total) * 100}%` }} />
            </div>
          ) : null}
        </div>
        {state.kind === 'working' && abort.current ? (
          <GhostButton size="xs" onClick={() => abort.current?.abort()}>
            Cancel
          </GhostButton>
        ) : state.kind !== 'working' ? (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => set({ kind: 'idle' })}
            className={`tap-target grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
    ) : null;
  // Table read flags (kept on this device): one message for the Director, put in the message box, never sent by itself.
  const flagCount = tableFlags.flags.length;
  // The cast Table read: the flagged lines the cast recorded can be done again (a small direct ask that states its cost;
  // the balance check still stops it). Only the flags heard in the edition on screen. Before it asks, each flag is
  // stamped with the take it replaces, and the ask carries those takes: a flag leaves once the doc shows its line
  // recorded again (useTableReadFlags), so a line that could not be recorded stays flagged, a refusal (no credit, no key)
  // or a wait for an approval in the chat keeps them with the reason on the strip, and a dropped connection is no
  // problem at all (the redo may well have run: the catch-up shows it, the flags leave, and the server never records a
  // take that was already replaced, so nothing is paid twice).
  const [redoBusy, setRedoBusy] = useState(false);
  const [redoProblem, setRedoProblem] = useState<string | null>(null);
  // The reason belongs to that tap: a flag added or let go since makes it stale.
  useEffect(() => setRedoProblem(null), [flagCount]);
  const redo = castTableRead && !tableReadKeyless && editionStatus && flaggedKeys.length ? redoQuote(doc, editionStatus, flaggedKeys, !!studio.caps?.byok, studio.caps?.tableReadModel) : null;
  const redoFlagged = async () => {
    if (!redo || !editionStatus || !redo.keys.length || redoBusy) return;
    setRedoBusy(true);
    setRedoProblem(null);
    try {
      const recorded = doc.tableRead?.editions[editionStatus.lang]?.clips ?? {};
      const takes: Record<string, number> = {};
      for (const k of redo.keys) if (recorded[k]) takes[k] = recorded[k].at;
      tableFlags.stamp(takes);
      const out = actOutcomeOf(await studio.act({ type: 'table_read_redo', lang: editionStatus.lang, keys: redo.keys, takes, quotedUsd: redo.usd }));
      if (out?.ok && out.gated) setRedoProblem('This waits for your approval in the chat, with its cost. Your flags stay.');
      else if (out && !out.ok && !out.aborted && !out.lost) setRedoProblem(out.error || 'Those lines couldn’t be recorded again just now. Nothing was spent.');
    } catch {
      setRedoProblem('Those lines couldn’t be recorded again just now. Nothing was spent.');
    } finally {
      setRedoBusy(false);
    }
  };
  const tableReadNotice =
    flagCount > 0 ? (
      <div
        role="status"
        data-testid="table-read-flags"
        className={cx('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 py-1.5 text-[12.5px] text-[var(--ds-ink)]', !compactH && 'mx-3 mt-2')}
      >
        <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          {flagCount} {flagCount === 1 ? 'line' : 'lines'} flagged in your Table read
        </span>
        {redo && redo.keys.length > 0 && (
          <GhostButton size="xs" onClick={() => void redoFlagged()} disabled={redoBusy} data-action="table-read-redo" aria-label={`Do ${redo.keys.length === 1 ? 'this line' : `these ${redo.keys.length} lines`} again, ${costFmt.spoken(redo.usd)}`}>
            {redo.keys.length === 1 ? 'Do this line again' : `Do these ${redo.keys.length} lines again`} · {costFmt.approx(redo.usd)}
          </GhostButton>
        )}
        <GhostButton size="xs" onClick={sendFlags}>
          Send to the Director
        </GhostButton>
        <GhostButton size="xs" onClick={tableFlags.clear}>
          Clear
        </GhostButton>
        {redoProblem && (
          <span className="basis-full text-[12px] [overflow-wrap:anywhere]" data-testid="table-read-redo-problem">
            {redoProblem}
          </span>
        )}
      </div>
    ) : null;
  const floated = (notice: React.ReactNode) => notice && <div className={cx('bg-[var(--ds-surface-strong)]', RADIUS_CONTROL, SHADOW_SOFT)}>{notice}</div>;
  const overlay = compactH && (fallbackNotice || statusNotice || tableReadNotice) ? (
    <>
      {floated(fallbackNotice)}
      {floated(statusNotice)}
      {floated(tableReadNotice)}
    </>
  ) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col" data-reader-tab>
      {drawn && !compactH && (
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 px-3 pt-2" role="toolbar" aria-label="Reader actions">
          {actions(false)}
        </div>
      )}
      {!compactH && fallbackNotice}
      {lookOpen && <ReaderLookPanel studio={studio} doc={doc} />}
      {!compactH && statusNotice}
      {!compactH && tableReadNotice}
      <div className="min-h-0 flex-1">
        <ComicReaderView
          doc={localized}
          urlFor={studio.urlFor}
          autoFocus={false}
          toolbarExtra={drawn && compactH ? actions(true) : undefined}
          // Nothing drawn yet but the pages are planned: the empty reader offers the plan (the owner's Read tab only).
          // The cast Table read is offered from the plan too (the story is settled before a page is drawn).
          emptyAction={
            !drawn && planOffered ? (
              castTableRead ? (
                <span className="inline-flex flex-wrap items-center justify-center gap-2">
                  {readPlanButton('always')}
                  {tableReadButton('always')}
                </span>
              ) : (
                readPlanButton('always')
              )
            ) : undefined
          }
          // One full-screen entry (declutter F1): "Read full screen" above (or folded into this toolbar at a compact
          // height) opens the immersive reader; the inline reader's own browser full-screen icon stays off.
          fullscreenControl={false}
          overlay={overlay}
          // The owner's working status ("6 of 12 pages drawn · 1 out of date"): here only, never on a shared reader.
          showDrawnStatus
          // Handmade Books: "Their page" (the owner's reader only, never a shared one): each page's handwritten pages.
          {...(theirPages ? { theirPages } : {})}
        />
      </div>

      <AdaptiveSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        label="Share & export"
        title="Share & export"
        anchorRef={sheetAnchor}
        placement="below"
        align="start"
        strategy="fixed"
        detents={['content']}
        className="w-[min(340px,calc(100vw-24px))]"
      >
        <div className="p-1.5" data-testid="share-export-sheet">
          <p className={cx('px-2.5 pb-1 pt-1.5', OVERLINE)}>Share</p>
          <SheetRow
            icon={<Share2 className="h-4 w-4" />}
            label="Share…"
            hint={shareUrl ? 'Link, QR code, languages, start page and stats' : 'Publish a read-only link people can open and download'}
            onClick={() => {
              setSheetOpen(false);
              setShareOpen(true);
            }}
          />
          {shareUrl && <SheetRow icon={<Copy className="h-4 w-4" />} label="Copy link" hint="Read-only: nobody can edit through it" onClick={() => void copyLink()} />}
          <SheetRow
            icon={<Eye className="h-4 w-4" />}
            label="Preview as reader"
            hint={shareUrl ? 'Opens the published comic. Back returns to the studio.' : 'Full screen with the cover intro, as readers will see it'}
            onClick={preview}
          />
          <p className={cx('px-2.5 pb-1 pt-3', OVERLINE)}>
            Download{editionName ? ` · ${editionName} edition` : ''}
          </p>
          <SheetRow icon={<Printer className="h-4 w-4" />} label="Print" hint="Crisp vector lettering — choose “Save as PDF” there" onClick={print} disabled={working} />
          <SheetRow icon={<FileDown className="h-4 w-4" />} label="PDF" hint="A print-ready PDF, downloaded directly" onClick={pdf} disabled={working} />
          <SheetRow icon={<FileArchive className="h-4 w-4" />} label="PNG pages (ZIP)" hint="Every page as a lettered image" onClick={() => zip()} disabled={working} />
          <SheetRow
            icon={<FileArchive className="h-4 w-4" />}
            label="Large PNG pages"
            hint="Resize up to 3,840 px on your device. Lettering stays sharp."
            onClick={() => zip(LARGE_PNG_EDGE)}
            disabled={working}
          />
          {allLanguages.length > 1 && (
            <SheetRow
              icon={<Languages className="h-4 w-4" />}
              label="All languages (ZIP)"
              hint={
                allZipPlan && !allZipPlan.fits
                  ? allZipPlan.oneFits
                    ? 'Too big for one ZIP on this device — pick one language with the language switch and download its PNG pages'
                    : 'Too big to zip on this device, even one language at a time — download each language’s PDF instead'
                  : allZipPlan?.maxEdge
                    ? `${languageList(allLanguages)} · saved smaller to fit this device (up to ${allZipPlan.maxEdge.toLocaleString('en-US')} px)`
                    : `${languageList(allLanguages)} — a folder each`
              }
              onClick={zipAll}
              disabled={working || (!!allZipPlan && !allZipPlan.fits)}
            />
          )}
          {platformDocsVisible(true) && <PitchDeckRow onClick={pitchDeck} disabled={working} />}
          <SheetRow
            icon={<Images className="h-4 w-4" />}
            label="GIF preview"
            hint="Loop up to 12 finished pages"
            onClick={gif}
            disabled={working || !gifReady}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-2.5 py-2">
            <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-[var(--ds-ink)]">
              <Clapperboard className="h-4 w-4 shrink-0 text-[var(--ds-muted)]" aria-hidden /> Motion comic
            </span>
            <span className="flex flex-wrap gap-1.5" role="group" aria-label="Motion comic format">
              {MOTION_ASPECTS.map(({ aspect, label }) => (
                <GhostButton key={aspect} size="xs" disabled={working} onClick={() => motion(aspect)} aria-label={`Motion comic, ${label} ${aspect}`}>
                  {label} <span className="tabular-nums text-[var(--ds-muted)]">{aspect}</span>
                </GhostButton>
              ))}
            </span>
          </div>
          <p className="px-2.5 pb-1.5 text-[11px] leading-snug text-[var(--ds-muted)]">Made on your device — free, no AI cost.</p>
        </div>
      </AdaptiveSheet>
      <ShareSheet
        studio={studio}
        open={shareOpen}
        start={shareStart}
        onClose={() => {
          setShareOpen(false);
          setShareStart(undefined);
        }}
      />
      {immersive && (
        <ImmersiveReader
          key={readerRun}
          doc={doc}
          urlFor={studio.urlFor}
          {...(theirPages ? { theirPages } : {})}
          intro={immersive.intro}
          {...(immersive.page === undefined ? {} : { initialPage: immersive.page })}
          language={L.slot}
          endCard={shareUrl ? { shareUrl } : undefined}
          readAloudOnOpen={!!immersive.readAloud}
          // The owner's Table read only: shared and public readers never get "Flag this line" (they only read).
          tableRead={immersive.tableRead ? { flagged: tableFlags.flagged, onFlag: flagHeard, ...(clips && clips.count ? { clips } : {}) } : undefined}
          premiere={
            immersive.premiere
              ? {
                  steps: ({ readAgain }) => (
                    <OwnerPremiereSteps
                      studio={studio}
                      doc={doc}
                      kids={premiereKids}
                      // The done chips' order (chipPolicy doneSteps): the simple voice reads first, a young person hears it first.
                      voice={voice.voice === 'simple' ? 'simple' : 'young'}
                      readAgain={readAgain}
                      onShare={() => {
                        setImmersive(null);
                        setShareStart(undefined);
                        setShareOpen(true);
                      }}
                      onPublish={() => {
                        setImmersive(null);
                        setShareStart('library');
                        setShareOpen(true);
                      }}
                      onReadToMe={
                        canTableRead
                          ? () => {
                              // Inside this tap (iOS lets only a gesture start speech), then the book again, read aloud.
                              unlockSpeech();
                              setImmersive({ intro: false, readAloud: true });
                              setReaderRun((n) => n + 1);
                            }
                          : undefined
                      }
                      onLeave={() => setImmersive(null)}
                      onPrint={() => {
                        setImmersive(null);
                        setPrintOpen(true);
                      }}
                    />
                  )
                }
              : undefined
          }
          onExit={() => setImmersive(null)}
        />
      )}
      {printOpen && (
        <React.Suspense fallback={null}>
          <OwnerPrintKeep
            studio={studio}
            doc={doc}
            open
            onClose={() => setPrintOpen(false)}
            kids={premiereKids}
            link={shareUrl || undefined}
            onShareFirst={() => {
              setPrintOpen(false);
              setShareStart(undefined);
              setShareOpen(true);
            }}
          />
        </React.Suspense>
      )}
      {replay && (
        <React.Suspense fallback={null}>
          <PremiereLayer doc={doc} urlFor={studio.urlFor} onRead={readPremiere} onClose={() => setReplay(false)} />
        </React.Suspense>
      )}
      {reviewing && (
        <React.Suspense fallback={null}>
          <ReviewScreen studio={studio} doc={doc} onClose={() => setReviewing(false)} />
        </React.Suspense>
      )}
      {castTableRead && (
        <TableReadSheet
          studio={studio}
          doc={doc}
          lang={L.lang}
          editionName={editionName || undefined}
          open={tableReadOpen}
          onClose={() => setTableReadOpen(false)}
          anchorRef={tableReadAnchor}
          onListen={listenTableRead}
          deviceVoice={editionHasVoice}
          simple={plainWords}
        />
      )}
      {storyboard && (
        <React.Suspense fallback={null}>
          <StoryboardReader
            studio={studio}
            directStudio={studio}
            doc={doc}
            language={L.slot}
            // Opened to listen (the Table read's Listen): the cast's recording plays and Flag this line is there. Plain "Read
            // the plan" stays as it was: the device reads, no flags.
            {...(storyboardListen ? { tableRead: { flagged: tableFlags.flagged, onFlag: flagHeard, ...(clips && clips.count ? { clips } : {}) } } : {})}
            readAloudOnOpen={storyboardListen}
            onExit={() => {
              setStoryboard(false);
              setStoryboardListen(false);
            }}
            // Every planned page got drawn while reading: the finished book, in the normal reader (still the Table read, with
            // its recording and flags, when it was opened to listen).
            onReadDrawn={() => {
              setStoryboard(false);
              setImmersive(storyboardListen ? { intro: false, tableRead: true } : { intro: false });
              setStoryboardListen(false);
            }}
          />
        </React.Suspense>
      )}
    </div>
  );
};
