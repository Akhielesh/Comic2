// Comic Studio shell: header + conversation | board, on every form factor (mobile.md §3; contract §13.4).
//
// `ComicStudioShell({ studio, onBack })` renders a loaded (or loading) controller — the QA harness
// mounts it with a fixture controller — and `ComicStudio` wires it to `useStudio(projectId)`.
// One form factor (useFormFactor) decides the layout (mobile/shell/StudioLayout.tsx):
//   single       phones portrait (< 720 wide): one pane at a time + a bottom tab bar (Chat · Board · Read)
//   single-rail  phones landscape (< 480 tall): the same with a left navigation rail
//   split        tablets ≥ 720 and desktop: resizable conversation | board (+ Chat | Both | Board switcher)
//   dual-screen  foldables spanning two segments: chat and board each in their own segment
// Both panes stay mounted (the hidden one is `inert`), so scroll, drafts and tab scroll survive.
//
// The header carries back, the editable title, the truthful spend chip (with a by-kind breakdown, the
// savings and the BYOK note) and the ⋯ menu (settings, resync, install). On phones it keeps only
// Back · Title · Share · $ · ⋯ — everything else moves into ⋯, a thumb-reachable bottom sheet (with Comic History on,
// headers narrower than HISTORY_HEADER_ICON_MIN_WIDTH carry History there too). The Director is not in a phone's header:
// while the Board shows, the Director Dock sits in the thumb zone above the tab bar (a pill at the foot of the rail when
// the phone is held sideways) and opens the ask sheet (mobile/shell/DirectorDock.tsx; dr-dock).
// One home per action (declutter DC-1, PROGRAM3 D22; docs/design/clean-and-smooth.md C2):
//  - Read shows only while the board (whose Read tab is the reader) is out of sight, and only once a page is drawn;
//  - the quality chip shows only below HEADER_QUALITY_CHIP_BELOW (1024 px), where the composer's own chip steps
//    aside for room; from 1024 the composer chip is the home, with a ⋯ Quality row as the always-there fallback;
//  - "Saved" in the header means the save state only: money saved by software lives in the Spending sheet.
// Feature controls (Share, Easy/Pro, savings, a model-status pill) join through the header slot
// registry (features.ts, contract §13.2) interleaved by `order`; slots ordered ≥ 1000 render as a
// full-width calm banner strip under the header (mobile/headerSlots.ts).
// Keyboard-safe: the root follows the visible height (--app-h from useKeyboardInset), safe areas are
// tokens (--sa-*), and the back gesture closes the top layer (reader, sheets) before the studio.

import { consumeTaskTarget, premiereTaskOf, TASK_TARGET_EVENT } from './home/workspaceTaskTarget';
import { useAuth } from '../../contexts/AuthContext';
import { useConsumeDirectorSeed, useDirectorSeed } from '../../services/assistantStory';
import { DraftOwnerContext } from '../../services/composerDrafts';
import { SourceProjectsContext } from './style/useAdopt';
import { PendingLookAdopt } from './style/PendingLookAdopt';
import { identityKey } from '../../services/sessionIdentity';
import React, { Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  Download,
  History as HistoryIcon,
  LayoutGrid,
  Lock,
  MessageSquare,
  PanelLeft,
  MoreHorizontal,
  RefreshCw,
  Settings2,
  Share2,
  Sparkles,
  Wallet
} from 'lucide-react';
import { confirmPolicyFor, type ClientAction, type ComicDoc, type ConfirmPolicy, type NextStep, type SpendKind } from '../../shared/comic/doc';
import type { DocOp } from '../../shared/comic/ops';
import { PLATFORM_MARKUP, TIER_PRESETS, getImageModel, resolveImageJob } from '../../shared/comic/models';
import { deriveLock } from '../../shared/comic/modelLock';
import { historyEnabled, youngCreatorOf, type StudioCaps } from '../../shared/comic/capabilities';
import { youngPersonIn } from '../../shared/comic/voiceDoc';
import { RememberDefaults } from './creatorDefaults';
import { CountUp } from '../studio/kit/streamMotion';
import { Skeleton } from '../studio/kit/Shimmer';
import { CANVAS_BG, FOCUS_RING, HAIRLINE, OVERLINE, RADIUS_CONTROL, STATUS_DOT, TONE_CHIP, TRANSITION } from '../chat/studioDesign';
import { initTheme } from '../../services/theme';
import { COMIC_STUDIO_SKIN, isComicsHost } from '../../services/productHost';
import { useComicThemeScope } from './useComicTheme';
import { AppearanceSegmented } from '../account/AppearanceControl';
import { headerShowsQualityChip } from './qualityHome';
import { BoardPane, GateBanner } from './board/BoardPane';
import { registerStudioRefresh } from './board/ui';
import { hasReadablePage } from './reader/readerModel';
import { SPEND_KIND_LABEL, pageProgress } from './board/boardModel';
import { ConversationPane, type ConversationRevealHandle, type ConversationRevealTarget } from './conversation/ConversationPane';
import type { ComposerSeed, StudioComposerHandle } from './conversation/StudioComposer';
import { COMPOSE_EVENT } from './conversation/composerBus';
import { QualityPanel } from './conversation/panels/QualityPanel';
import { costFormat, useCostContext, useCostFormat, type CostDisplayContext, type CostFormat } from './conversation/cost';
import { amountInSentence, compactUsageShare } from '../../services/costDisplay';
import { LETTERING_OPTIONS } from './conversation/panels/FormatPanel';
import { GhostButton, PrimaryButton, Segmented, SectionLabel, cx, plural } from './conversation/ui';
import { renderingPageCount } from './studioReducer';
import { useStudio, type ComicStudioController } from './useStudio';
import type { BoardTab, StudioTab } from './types';
import { BUILTIN_HEADER_ORDER, registeredHeaderSlots, type HeaderSlotRegistration } from './features';
import { headerVariantFor, isPhoneLayout, showsPaneSwitcher, type FormFactor, type HeaderVariant } from './mobile/formFactor';
import { useFormFactor } from './mobile/useFormFactor';
import { useKeyboardInset } from './mobile/useKeyboardInset';
import { useThemeColor } from './mobile/useThemeColor';
import { feel, saveDataOn } from './mobile/feedback';
import { CountUp as DsCountUp } from '../ds/CountUp';
import { useBackLayer } from './mobile/backStack';
import { HEADER_BANNER_MIN_ORDER } from './mobile/headerSlots';
import { ModeToggle } from './mobile/ModeToggle';
import { SavingsBreakdown, savedTotal } from './mobile/SavingsChip';
import { KeyBalanceSheetLine } from './usage/KeyBalanceSheetLine';
import { AdaptiveSheet } from './mobile/sheets/AdaptiveSheet';
import { SideSheet } from './mobile/sheets/SideSheet';
import { StudioLayout, SPLIT_STORAGE_KEY } from './mobile/shell/StudioLayout';
import { DirectorDock, DirectorSheet, askSheetDetentFor } from './mobile/shell/DirectorDock';
import { phoneChromeVars } from './mobile/shell/phoneChrome';
import { HeaderFitContext, phoneHeaderFit, walletWidth } from './mobile/shell/headerFit';
import { keyBalanceInHeader } from './usage/KeyBalanceSlot';
import { getLastAllowanceStatus, showsUsageMeter, subscribeAllowanceStatus } from '../../services/usageAllowance';
import { openShareSheet, shareStatus } from './share/ShareButton';
import { ComicSidePanel, PANEL_ID, PANEL_LABEL, type ComicPanelLinks } from './panel/ComicSidePanel';
import { CoachLine } from './guide/CoachLine';
import { StudioGuideSheet } from './guide/StudioGuideSheet';
import { useCoach } from './guide/useCoach';
import { EditorCoachTipContext } from './guide/editorTip';
import { useVoice } from './voice/useVoice';
import { ComicSection } from './panel/ComicSection';
import { studioPanelDocksOpen, usePanelOpen } from './panel/panelPreference';
import { BOARD_PANEL_ID, revealBoardTop, revealPart, useBoardPartTracker } from './board/boardPart';
import { storyboardOffered } from './confidence/storyboardModel';
import { tableReadAvailable } from './tableRead/tableReadModel';
import { partInTab, partLabelOf, partTab, type BoardPart } from './panel/partsModel';
import { boardTabsFor } from './board/boardNavigation';
import { LiveStudioBreadcrumb, type StudioTrail, type StudioTrailSource, type TitleNext } from './breadcrumb/StudioBreadcrumb';
import { BREADCRUMB_TRAIL_MIN_WIDTH } from './breadcrumb/breadcrumbModel';
import type { StudioNavItem } from './mobile/shell/MobileTabBar';
import { PaneSwitcher, readPaneMode, writePaneMode, type PaneMode } from './mobile/shell/PaneSwitcher';
import { CompactHeaderMenu, useInstallPrompt, type MenuRow } from './mobile/shell/CompactHeaderMenu';
import { inAppWebView, thisPlace } from '../../services/appHost';
import { useOpenSettingsRequests } from './openSettings';
import { useNewComicRequests } from './newComic';
import { useOpenComicRequests } from './sets/openComic';
import { isCollectionDoc, isSetDoc } from '../../shared/comic/release/set';

const SeriesStudio = React.lazy(() => import('./sets/SeriesStudio'));
const CollectionStudio = React.lazy(() => import('./sets/CollectionStudio'));
import { HISTORY_HEADER_ICON_MIN_WIDTH, requestOpenHistory } from './history/index';
import { HANDMADE_HEADER_ICON_MIN_WIDTH, openHandmadeBench } from './handmade/openBench';
import { INSIGHTS_KIND_ORDER } from '../../shared/comic/modelInsights';
import { recentLabel } from './insights/copy';
import { spendSummary } from './insights/insightsModel';
import { SpendByKindList } from './insights/OverviewTab';
import { StageStrip, stageStripOneRow } from './stage/StageStrip';
import { bookAtRest, phoneStep, PLACE_HINT } from './stage/stageMarks';
import { RemovePhotos } from './handmade/RemovePhotos';
import { stageFacts, stageView, type StagePlace } from '../../shared/comic/stage';
import { summarizeComicWork } from '../../shared/comic/workspaceActivity';
import { buildStudioHint, lastPointerType, viewingOf, type StudioHintSource } from './voice/studioHint';
import { voiceChoiceOp, voiceMenuRows } from './voice/voiceMenu';
import { loadComicVoicePrefs, voicePreferenceOf } from '../../services/comicVoicePrefs';

export { SPLIT_STORAGE_KEY };

// The full-screen reader is a heavy engine (page flip, guided view): loaded the first time it opens.
const ImmersiveReader = React.lazy(() => import('./immersive/ImmersiveReader').then((m) => ({ default: m.ImmersiveReader })));

// The header's quality chip shows only below HEADER_QUALITY_CHIP_BELOW (qualityHome.ts; PROGRAM3 D22, declutter F2).
export { HEADER_QUALITY_CHIP_BELOW } from './qualityHome';
/** The full-screen reader re-signs image URLs after an image error at most this often. */
export const READER_REFRESH_MS = 30_000;

// ── Header pieces ────────────────────────────────────────────────────────────

/** Spend kind names — one vocabulary for every Spending view (the board's, the breakdown card's, this sheet's). */
export const SPEND_KIND_LABELS: Record<SpendKind, string> = SPEND_KIND_LABEL;

/**
 * Every kind with spend, in display order (the shared insights order — Translate included) — a kind this build
 * doesn't know yet still shows (never a silent gap).
 */
export const spendKindsShown = (byKind: Partial<Record<string, number>>): string[] => {
  const positive = (k: string) => {
    const v = byKind[k];
    return typeof v === 'number' && Number.isFinite(v) && v > 0;
  };
  const known = INSIGHTS_KIND_ORDER.filter(positive);
  const other = Object.keys(byKind).filter((k) => !(INSIGHTS_KIND_ORDER as readonly string[]).includes(k) && positive(k));
  return [...known, ...other];
};

/**
 * A share for a narrow spot (the header pill, a breakdown row): "≈4%" / "<0.1%" for governed users,
 * dollars for admins and own keys. Undefined when a governed user's share isn't known yet — the
 * spot shows no figure then, never dollars.
 */
export const shortSpend = (cost: CostFormat, usd: number): string | undefined => {
  const s = cost.exact(usd);
  if (!cost.governed) return s;
  return s === 'Free' ? '0%' : compactUsageShare(s);
};

/**
 * "Spent $0.42 on this comic" / "Spent ≈4% of your usage on this comic" / "Spent some of your usage on
 * this comic" while a governed user's share isn't known yet (governed users never read dollars).
 */
export const spentLabel = (cost: CostFormat, usd: number): string =>
  usd > 0 || !cost.governed ? `Spent ${spentAmount(cost, usd)} on this comic` : 'Spent none of your usage on this comic yet';

/** A spent total that reads inside a sentence: "$0.42", "≈4% of your usage", or "some of your usage". */
const spentAmount = (cost: CostFormat, usd: number): string => amountInSentence(cost.exact(usd), 'some of your usage');

export const SpendBreakdown: React.FC<{ doc: ComicDoc; cost?: CostFormat }> = ({ doc, cost: costProp }) => {
  // Hosts pass the studio's formatter; standalone (tests, galleries) it falls back to the shared
  // usage status — and, until that loads, usage terms (fail closed: never a dollar figure by default).
  const fallback = useCostFormat({ caps: null });
  const cost = costProp ?? fallback;
  // The shared spend summary (insights/insightsModel.ts over shared/comic/modelInsights.ts): the same kinds,
  // own-key split, estimates and failed attempts the cost card and the board's Story tab show.
  const summary = useMemo(() => spendSummary(doc), [doc]);
  const spend = doc.spend;
  const byokUsd = summary.byok.usd;
  const recent = summary.exact ? '' : ` ${recentLabel(summary.recentN ?? spend.entries.length)}`;
  const budget = typeof doc.settings.budgetUsd === 'number' && doc.settings.budgetUsd > 0 ? doc.settings.budgetUsd : null;
  const pct = budget ? Math.min(100, (spend.totalUsd / budget) * 100) : 0;
  const row = (usd: number) => shortSpend(cost, usd) ?? '—';
  return (
    <div className="w-[min(20rem,calc(100vw-2rem))] p-4">
      <div className={OVERLINE}>Spent on this comic</div>
      <div className={cx('mt-1 font-semibold tracking-tight tabular-nums text-[var(--ds-ink)]', cost.governed ? 'text-[20px]' : 'text-[24px]')}>
        {spend.totalUsd > 0 || !cost.governed ? amountInSentence(cost.exact(spend.totalUsd), 'Some of your usage') : 'Nothing yet'}
      </div>
      {cost.governed && <div className="mt-0.5 text-[11.5px] text-[var(--ds-muted)]">Shown as a share of your usage.</div>}
      {budget && (
        <div className="mt-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--ds-well-strong)]">
            <div className={cx('h-full rounded-full', pct >= 90 ? 'bg-[var(--ds-warning)]' : 'bg-[var(--ds-accent)]')} style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 text-[11.5px] text-[var(--ds-muted)]">
            {cost.governed ? `${Math.round(pct)}% of this comic's spending cap` : `${cost.exact(spend.totalUsd)} of your ${cost.exact(budget)} budget`}
          </div>
        </div>
      )}
      {summary.kinds.length ? (
        <SpendByKindList rows={summary.kinds} format={row} className="mt-3 space-y-1.5 border-t border-[var(--ds-hairline-soft)] pt-3" />
      ) : (
        <p className="mt-3 text-[12.5px] text-[var(--ds-muted)]">
          {cost.governed ? 'Nothing spent yet. Planning and chatting use very little; you approve every image spend.' : 'Nothing spent yet. Planning and chatting cost cents; you approve every image spend.'}
        </p>
      )}
      {summary.failed.count > 0 && (
        <p className="mt-2 text-[11.5px] leading-snug text-[var(--ds-muted)]">
          Failed attempts: {summary.failed.count} · {summary.failed.usd > 0 ? amountInSentence(cost.exact(summary.failed.usd)) : 'nothing charged'}
        </p>
      )}
      {byokUsd > 0 && (
        <p className="mt-3 rounded-lg bg-[var(--ds-well)] px-2.5 py-2 text-[11.5px] leading-snug text-[var(--ds-muted)]">
          {cost.governed
            ? `Some of this ran on your own API key — tracked here so you see it, but not taken from your usage.${recent}`
            : `${cost.exact(byokUsd)} of this was paid with your own API key — tracked here so you see the real cost, but not billed by DreamStream.${recent}`}
        </p>
      )}
      {summary.estimated > 0 && (
        <p className="mt-2 text-[11px] leading-snug text-[var(--ds-muted)]">Some amounts are list-price estimates where the provider didn’t report a cost.</p>
      )}
    </div>
  );
};

/** A feature surface (header slot, the reader layer); a crash inside it hides it, never the studio. */
class SlotBoundary extends React.Component<{ id: string; kind?: string; children: React.ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`[comicstudio] ${this.props.kind || 'header slot'} "${this.props.id}" failed to render`, error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const HeaderSlots: React.FC<{ slots: readonly HeaderSlotRegistration[]; from: number; to: number; studio: ComicStudioController; compact: boolean }> = ({
  slots,
  from,
  to,
  studio,
  compact
}) => (
  <>
    {slots
      .filter((slot) => slot.order >= from && slot.order < to)
      .map((slot) => (
        <SlotBoundary key={slot.id} id={slot.id}>
          <slot.Component studio={studio} compact={compact} />
        </SlotBoundary>
      ))}
  </>
);

const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const QUALITY_DOT: Record<string, string> = { draft: 'bg-[var(--ds-chart-3)]', standard: 'bg-[var(--ds-chart-2)]', pro: 'bg-[var(--ds-accent)]' };

// Fine pointers keep the calm 32 px pill; touch gets a real 44 px target (mobile.md §2.4).
const headerBtn = `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 text-[12.5px] font-medium text-[var(--ds-ink)] ${TRANSITION} hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:h-11 coarse:px-3.5 press`;
const headerIconBtn = `grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] ${TRANSITION} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING} coarse:h-11 coarse:w-11 press`;
/**
 * headerIconBtn's family (borderless, no fill) for a phone control that also shows a short figure: the wallet's
 * "≈4%" or "$0.42" (declutter F4: a filled pill between two flat icons read as pressed).
 */
const headerIconTextBtn = `inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full px-1.5 text-[12.5px] font-medium text-[var(--ds-muted)] ${TRANSITION} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:h-11 coarse:min-w-11 press`;

type HeaderSheet = 'quality' | 'spend' | 'menu' | null;

export interface StudioHeaderProps {
  studio: ComicStudioController;
  doc: ComicDoc;
  ff: FormFactor;
  onBack: () => void;
  onRead: () => void;
  /** The Read entry is unavailable (nothing drawn yet) — say why instead of opening an empty reader. */
  readHint?: string;
  /**
   * The board is on screen (split "Both"/"Board", foldables): its Read tab is the reader, so the header carries
   * no Read of its own (declutter F1). Omitted: treated as out of sight.
   */
  boardVisible?: boolean;
  onOpenSettings: () => void;
  paneMode: PaneMode;
  onPaneMode: (mode: PaneMode) => void;
  navigation?: { expanded: boolean; overlay: boolean; onToggle: () => void; buttonRef: React.RefObject<HTMLButtonElement | null> };
  /** The breadcrumb past the comic's name: the board's area and the part you are on (StudioBreadcrumb). */
  trail?: StudioTrailSource;
  /** A finished book's word, under its name at every width ("Published"): it has no stage strip. */
  stage?: string;
  /** Phones: the next step under the comic's name, one tap away (the strip itself is at the top of the board). */
  nextStep?: TitleNext;
}

/**
 * The studio header. `variant` (from the form factor):
 *  - compact  phones: Back · Title · slots · $ · ⋯ (quality, spending, Read, Easy/Pro, settings in ⋯)
 *  - medium   split below 1024: icon-only quality, Easy/Pro in ⋯, pane switcher
 *  - regular  1024+: compact desktop header with pane switcher, quality in the composer and ⋯
 * Read (icon-only below regular) shows only while the board is out of sight and a page is drawn.
 */
export const StudioHeader: React.FC<StudioHeaderProps> = ({ studio, doc, ff, onBack, onRead, readHint, boardVisible = false, onOpenSettings, paneMode, onPaneMode, navigation, trail, stage, nextStep }) => {
  const [open, setOpen] = useState<HeaderSheet>(null);
  const variant: HeaderVariant = headerVariantFor(ff);
  const compact = variant !== 'regular';
  const phone = variant === 'compact';
  const slots = registeredHeaderSlots();
  const rowSlots = slots.filter((s) => s.order < HEADER_BANNER_MIN_ORDER);
  const H = BUILTIN_HEADER_ORDER;
  const slotRange = (from: number, to: number) =>
    rowSlots.length ? <HeaderSlots slots={rowSlots} from={from} to={Math.min(to, HEADER_BANNER_MIN_ORDER)} studio={studio} compact={compact} /> : null;
  const qualityRef = useRef<HTMLDivElement>(null);
  const spendRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggle = (which: Exclude<HeaderSheet, null>) => setOpen((cur) => (cur === which ? null : which));
  const close = () => setOpen(null);
  const tier = doc.settings.quality;
  const tierLabel = TIER_PRESETS[tier]?.label || 'Standard';
  // models.md §4.1 L0: the quality chip reads "{Tier} · {Model}", with a lock glyph once the comic is locked.
  const lock = deriveLock(doc);
  const chipModel = lock ? (getImageModel(lock.modelId)?.nickname ?? lock.modelId) : resolveImageJob('page', tier, doc.settings.imageModelOverride).spec.nickname;
  const qualityText = `${tierLabel} · ${chipModel}`;
  const install = useInstallPrompt();
  const saved = savedTotal(doc);
  // Governed users never see dollars (P1-LIMITS): the pill, the menu row and the sheet speak in usage.
  const cost = useCostFormat(studio);
  const pillShare = shortSpend(cost, doc.spend.totalUsd);
  // One home per action (C2): the quality chip below 1024 only (the composer chip from there, F2); Read only
  // while the board — whose Read tab is the reader — is out of sight, and only once there is a page (F1, F5).
  const showQualityChip = headerShowsQualityChip(phone, ff.width);
  const showRead = !phone && !boardVisible && !readHint;
  // The phone wallet joins the flat icon family (F4); icon-only when it shows no figure.
  const walletIconOnly = cost.governed && !(pillShare && doc.spend.totalUsd > 0);
  const showBack = ff.layout !== 'single-rail'; // the rail carries Back in phone landscape
  // The phone header's fit (mobile/shell/headerFit.ts): the comic's name keeps 96 px; the wallet, then Share, move into ⋯
  // (Spending and Share rows) as the width needs.
  const allowance = useSyncExternalStore(subscribeAllowanceStatus, getLastAllowanceStatus, getLastAllowanceStatus);
  const fit = phone
    ? phoneHeaderFit({
        width: ff.width,
        share: rowSlots.some((s) => s.id === 'share'),
        wallet: walletWidth(walletIconOnly ? null : cost.governed ? pillShare : `$${doc.spend.totalUsd.toFixed(2)}`, cost.governed),
        usage: !studio.caps?.byok && showsUsageMeter(allowance),
        history: historyEnabled(studio.caps) && ff.width >= HISTORY_HEADER_ICON_MIN_WIDTH,
        handmade: !!doc.handmade && ff.width >= HANDMADE_HEADER_ICON_MIN_WIDTH,
        keyBalance: !!studio.caps?.byok && keyBalanceInHeader(ff)
      })
    : null;
  const showSpendChip = !fit?.walletInMenu;
  const headerFit = useMemo(() => ({ shareInMenu: !!fit?.shareInMenu }), [fit?.shareInMenu]);
  // Share in ⋯: its state is the row's detail and its note ("changes not published") the row's second line; the note
  // also puts a dot on ⋯, as the Share button's own dot did, so the cue survives the move.
  const share = fit?.shareInMenu ? shareStatus(doc.publication, !!studio.publication?.behind) : null;
  const shareNoteId = useId();

  // Book-posture foldables: no control may straddle the hinge (mobile.md §3.6). Back + title end just
  // before it, a spacer covers it, and the rest of the header lives on the second screen.
  const headerRef = useRef<HTMLElement>(null);
  const hinge = ff.layout === 'dual-screen' && ff.segments.axis === 'horizontal' ? ff.segments.hinge : undefined;
  const [firstSegmentW, setFirstSegmentW] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!hinge || !el) {
      setFirstSegmentW(null);
      return;
    }
    const r = el.getBoundingClientRect();
    let pad = 0;
    try {
      pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    } catch {
      /* no layout (tests) */
    }
    // −6: the header's flex gap sits between this group and the hinge spacer.
    setFirstSegmentW(Math.max(0, Math.round(hinge.start - (r.left + pad) - 6)));
  }, [hinge, ff.width]);
  const hingeW = hinge ? Math.max(0, hinge.end - hinge.start) : 0;

  const rows: MenuRow[] = [];
  // Phones, and every header without the chip: quality stays one tap from ⋯ (a narrow or hidden chat pane hides the
  // composer's chip too, so this row is the home that is always there).
  if (!showQualityChip) {
    rows.push({
      id: 'quality',
      label: 'Quality',
      // data-action ids on ⋯ rows (C2; DC-1 wave note 9): the menu's rows count only while it is open.
      action: 'quality',
      icon: <Sparkles className="h-4 w-4" />,
      // models.md §4.1 L0 where the chip is not: "{Tier} · {Model}", with the lock glyph once the comic is locked.
      detail: lock ? (
        <span className="inline-flex max-w-full items-center gap-1">
          <span className="truncate">{qualityText}</span>
          <Lock className="h-3 w-3 shrink-0" aria-hidden />
          <span className="sr-only">, used for every picture in this comic</span>
        </span>
      ) : (
        qualityText
      ),
      opensSheet: true,
      onSelect: () => setOpen('quality')
    });
  }
  // Share, where the phone header has moved it here: the same sheet, which the Share slot still hosts.
  if (share) {
    rows.push({
      id: 'share',
      label: 'Share',
      icon: <Share2 className="h-4 w-4" />,
      detail: upperFirst(share.state),
      hint: share.note ? upperFirst(share.note) : undefined,
      opensSheet: true,
      onSelect: () => {
        // The sheet gives focus back to whatever had it when it opened: ⋯, not this row (gone with the menu).
        menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
        openShareSheet();
      }
    });
  }
  if (phone) {
    rows.push({
      id: 'spend',
      label: 'Spending',
      icon: <Wallet className="h-4 w-4" />,
      detail: cost.governed
        ? [pillShare ? `${pillShare} of your usage` : 'Your usage', saved > 0 ? 'some saved by software' : ''].filter(Boolean).join(' · ')
        : saved > 0
          ? `${cost.exact(doc.spend.totalUsd)} · saved ${cost.exact(saved)}`
          : cost.exact(doc.spend.totalUsd),
      opensSheet: true,
      onSelect: () => setOpen('spend')
    });
    rows.push({
      id: 'read',
      label: 'Read the comic',
      action: 'read',
      icon: <BookOpen className="h-4 w-4" />,
      hint: readHint,
      disabled: !!readHint,
      onSelect: onRead
    });
  }
  // Comic History on narrow headers: below HISTORY_HEADER_ICON_MIN_WIDTH the History slot shows no icon (one more 44 px
  // control overflows a 320–430 px header), so History is a row here — exactly when the icon is hidden. The slot still
  // hosts the panel and answers the open request. Nothing while History is off (caps.history false).
  if (compact && historyEnabled(studio.caps) && ff.width < HISTORY_HEADER_ICON_MIN_WIDTH) {
    rows.push({
      id: 'history',
      label: 'History',
      action: 'history',
      icon: <HistoryIcon className="h-4 w-4" />,
      hint: 'Look back and restore',
      opensSheet: true,
      onSelect: () => void requestOpenHistory({ view: 'list' })
    });
  }
  // Handmade Books on narrow headers: below HANDMADE_HEADER_ICON_MIN_WIDTH the "Handmade book" slot shows no icon (the
  // same header budget as History's), so the bench opens from here; the slot still hosts it.
  if (compact && doc.handmade && ff.width < HANDMADE_HEADER_ICON_MIN_WIDTH) {
    rows.push({
      id: 'handmade',
      label: 'Handmade book',
      action: 'handmade',
      icon: <BookOpen className="h-4 w-4" />,
      hint: 'The photos of the book',
      opensSheet: true,
      onSelect: openHandmadeBench
    });
  }
  rows.push({ id: 'settings', label: 'Settings', icon: <Settings2 className="h-4 w-4" />, opensSheet: true, onSelect: onOpenSettings });
  rows.push({ id: 'resync', label: 'Resync', icon: <RefreshCw className="h-4 w-4" />, hint: 'Reload the latest saved state', onSelect: () => void studio.refresh() });
  // Never inside the DreamStream app itself (its web view is already the app).
  if (install.canInstall && !inAppWebView()) rows.push({ id: 'install', label: 'Install the app', icon: <Download className="h-4 w-4" />, hint: 'Open the studio from your home screen', onSelect: install.install });
  // "How I talk" (simple-creation.md): this comic's own voice, one group of menuitemradio rows (free; not an undo step).
  rows.push(...voiceMenuRows({ caps: studio.caps, choice: doc.settings.voice, set: (voice) => void studio.patch([voiceChoiceOp(voice)], { undo: false }) }));

  const spendSheet = (
    <div className="mx-auto w-fit max-w-full">
      <SpendBreakdown doc={doc} cost={cost} />
      {/* Money saved by software lives here at every width, never as a "Saved" chip in the header (F3). */}
      {saved > 0 && (
        <div className="border-t border-[var(--ds-hairline-soft)]">
          <SavingsBreakdown doc={doc} cost={cost} />
        </div>
      )}
      {/* The own key's balance, where a phone header has no room for its pill (credit-safety.md MN-3). */}
      <KeyBalanceSheetLine studio={studio} />
    </div>
  );

  const lead = (
    <>
      {navigation ? (
        <button ref={navigation.buttonRef} type="button" onClick={navigation.onToggle} aria-label={navigation.overlay ? 'Open project navigation' : navigation.expanded ? 'Collapse project navigation' : 'Expand project navigation'} title="Project navigation" aria-expanded={navigation.expanded} aria-controls={!navigation.overlay || navigation.expanded ? PANEL_ID : undefined} aria-haspopup={navigation.overlay ? 'dialog' : undefined} className={`grid h-11 w-11 shrink-0 place-items-center rounded-[var(--ds-radius-control)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)]`}>
          <PanelLeft className="h-[18px] w-[18px]" aria-hidden />
        </button>
      ) : showBack && (
        <button type="button" onClick={onBack} aria-label="Back to My comics" title="My comics" className={headerIconBtn}>
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}
      {/* My comics › the comic (its name field) › the board's area › the part you are on. */}
      <LiveStudioBreadcrumb
        title={doc.brief.title || 'Untitled comic'}
        onRename={(title) => void studio.patch([{ op: 'brief', patch: { title } }])}
        onMyComics={navigation ? onBack : undefined}
        // A phone held upright has room for the name only; held sideways, the name and the trail.
        room={variant === 'regular' ? 'wide' : phone && ff.width < BREADCRUMB_TRAIL_MIN_WIDTH ? 'narrow' : 'medium'}
        trail={trail}
        stage={stage}
        next={nextStep}
      />
    </>
  );
  const switcher = showsPaneSwitcher(ff) ? <PaneSwitcher value={paneMode} onChange={onPaneMode} className="shrink-0" /> : null;
  const splitAtHinge = !!hinge && firstSegmentW !== null;

  return (
    <HeaderFitContext.Provider value={headerFit}>
    <header
      ref={headerRef}
      className="flex shrink-0 items-center gap-1.5 border-b border-[var(--ds-hairline-soft)] px-2 sm:px-3"
      style={{ height: 'var(--header-h, 56px)', paddingTop: 'var(--sa-top, 0px)', boxSizing: 'content-box' }}
      data-header={variant}
    >
      {splitAtHinge ? (
        <>
          {/* First screen: Back · title · pane switcher. It may still shrink (never overflow the header)
              if the second screen's controls ever need more than their half. */}
          <div className="flex min-w-0 items-center gap-1.5" style={{ width: firstSegmentW ?? undefined, flexShrink: 1 }} data-header-segment="0">
            {lead}
            {switcher}
          </div>
          <div aria-hidden className="shrink-0" style={{ width: hingeW }} data-header-hinge />
        </>
      ) : (
        <>
          {lead}
          {switcher}
        </>
      )}

      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1.5">
        {slotRange(-Infinity, H.quality)}
        {showQualityChip && (
          <div ref={qualityRef} className="relative">
            <button
              type="button"
              onClick={() => toggle('quality')}
              aria-haspopup="dialog"
              aria-expanded={open === 'quality'}
              aria-label={`Quality: ${qualityText}${lock ? ', used for every picture in this comic' : ''}`}
              className={headerBtn}
              title="Quality"
              data-action="quality"
            >
              <span className={cx('h-2 w-2 rounded-full', QUALITY_DOT[tier] || QUALITY_DOT.standard)} aria-hidden />
              {lock && <Lock className="h-3 w-3 shrink-0 text-[var(--ds-muted)]" aria-hidden />}
              <ChevronDown className="h-3 w-3 text-[var(--ds-muted)]" aria-hidden />
            </button>
          </div>
        )}
        {slotRange(H.quality, H.spend)}

        {showSpendChip && (
          <div ref={spendRef} className="relative">
            <button
              type="button"
              onClick={() => toggle('spend')}
              aria-haspopup="dialog"
              aria-expanded={open === 'spend'}
              aria-label={spentLabel(cost, doc.spend.totalUsd)}
              title={cost.governed ? 'What this comic has used of your usage' : undefined}
              className={cx(phone ? (walletIconOnly ? headerIconBtn : headerIconTextBtn) : headerBtn, 'tabular-nums')}
              data-wallet={phone ? 'flat' : 'pill'}
            >
              {cost.governed ? (
                <>
                  <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {pillShare && doc.spend.totalUsd > 0 && <span>{pillShare}</span>}
                </>
              ) : (
                <CountUp value={doc.spend.totalUsd} prefix="$" decimals={2} />
              )}
            </button>
          </div>
        )}
        {slotRange(H.spend, H.read)}

        {showRead && (
          <button type="button" onClick={onRead} className={headerBtn} aria-label="Read the comic" title="Read the comic" data-action="read">
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
            {variant === 'regular' && <span>Read</span>}
          </button>
        )}
        {slotRange(H.read, H.more)}

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => toggle('menu')}
            aria-haspopup="menu"
            aria-expanded={open === 'menu'}
            aria-label="More"
            aria-describedby={share?.note ? shareNoteId : undefined}
            className={headerIconBtn}
          >
            <MoreHorizontal className="h-4 w-4" />
            {/* Placed against the wrapper (relative), the button's own box: the ⋯ button keeps its icon family's class. */}
            {share?.note && <span aria-hidden data-share-attention className={cx('absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--ds-surface)]', STATUS_DOT.attention)} />}
          </button>
          {share?.note && (
            <span id={shareNoteId} hidden>
              {`Share: ${share.note}`}
            </span>
          )}
        </div>
        {slotRange(H.more, HEADER_BANNER_MIN_ORDER)}
      </div>

      <AdaptiveSheet
        open={open === 'quality'}
        onClose={close}
        label="Quality"
        title="Quality"
        anchorRef={showQualityChip ? qualityRef : menuRef}
        placement="below"
        align="end"
        className="w-[min(25rem,calc(100vw-1.5rem))]"
      >
        <QualityPanel doc={doc} patch={studio.patch} byok={studio.byok} caps={studio.caps} onDone={close} />
      </AdaptiveSheet>
      <AdaptiveSheet open={open === 'spend'} onClose={close} label="Spending" title="Spending" anchorRef={showSpendChip ? spendRef : menuRef} placement="below" align="end">
        {spendSheet}
      </AdaptiveSheet>
      <CompactHeaderMenu
        open={open === 'menu'}
        onClose={close}
        anchorRef={menuRef}
        title={doc.brief.title || 'This comic'}
        rows={rows}
        top={compact ? <ModeToggle studio={studio} variant="menu" /> : undefined}
      />
    </header>
    </HeaderFitContext.Provider>
  );
};

/** Feature banners (slots ordered ≥ 1000, e.g. a model-status line) in one calm strip under the header. */
const HeaderBanners: React.FC<{ studio: ComicStudioController; compact: boolean }> = ({ studio, compact }) => {
  const banners = registeredHeaderSlots().filter((s) => s.order >= HEADER_BANNER_MIN_ORDER);
  if (!banners.length) return null;
  return (
    <div data-header-banners className="min-w-0 shrink-0 empty:hidden">
      <HeaderSlots slots={banners} from={HEADER_BANNER_MIN_ORDER} to={Infinity} studio={studio} compact={compact} />
    </div>
  );
};

// ── Settings ─────────────────────────────────────────────────────────────────

const CONFIRM_OPTIONS: { value: ConfirmPolicy; title: string; blurb: string }[] = [
  { value: 'always', title: 'Always ask', blurb: 'Confirm every image spend, however small.' },
  { value: 'big', title: 'Ask for big spends only', blurb: 'Small jobs run right away; bigger ones wait for you.' },
  { value: 'never', title: 'Never ask', blurb: 'Only your budget cap stops spending.' }
];

/** Money field with a local draft; commits a number (or null to clear) on blur/Enter. */
const UsdField: React.FC<{
  id: string;
  value: number | undefined | null;
  placeholder: string;
  onCommit: (value: number | null) => void;
  disabled?: boolean;
  allowEmpty?: boolean;
  label: string;
}> = ({ id, value, placeholder, onCommit, disabled, allowEmpty, label }) => {
  const shown = typeof value === 'number' && value > 0 ? String(value) : '';
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const raw = draft.trim().replace(/^\$/, '');
    if (!raw) {
      if (allowEmpty) {
        if (shown) onCommit(null);
      } else setDraft(shown);
      return;
    }
    const n = Math.round(Number(raw) * 100) / 100;
    if (!Number.isFinite(n) || n < 0) {
      setDraft(shown);
      return;
    }
    if (String(n) !== shown) onCommit(n);
    setDraft(n > 0 ? String(n) : '');
  };
  return (
    <span className="inline-flex items-center rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] pl-2 focus-within:border-[var(--ds-focus)]">
      <span className="text-[13px] text-[var(--ds-muted)]">$</span>
      <input
        id={id}
        aria-label={label}
        inputMode="decimal"
        value={draft}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className="h-8 w-20 bg-transparent px-1.5 text-[13px] tabular-nums coarse:h-11 coarse:text-base text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)] disabled:opacity-50"
      />
    </span>
  );
};

/**
 * A money setting in the viewer's terms. Admins / own key: the dollar field. Governed users: the same
 * amount as a share of their usage ("5 % of your usage"), converted with the known rate — or, while the
 * rate is unknown, a calm note instead of a dollar field (fail closed).
 */
const MoneySetting: React.FC<{
  id: string;
  label: string;
  value: number | undefined | null;
  usdPlaceholder: string;
  ctx: CostDisplayContext;
  allowEmpty?: boolean;
  onCommit: (usd: number | null) => void;
}> = ({ id, label, value, usdPlaceholder, ctx, allowEmpty, onCommit }) => {
  if (!ctx.governed) return <UsdField id={id} label={label} value={value} placeholder={usdPlaceholder} allowEmpty={allowEmpty} onCommit={onCommit} />;
  const per = ctx.pctPerUsd;
  if (!(typeof per === 'number' && per > 0)) {
    return <span className="text-[12px] text-[var(--ds-muted)]">Available once your usage has loaded.</span>;
  }
  // Settings hold charged amounts (markup included); usage counts provider cost.
  const toPct = (usd: number) => Math.round(((usd / PLATFORM_MARKUP) * per) * 10) / 10;
  const toUsd = (pctValue: number) => Math.round(((pctValue / per) * PLATFORM_MARKUP) * 10000) / 10000;
  return (
    <PctField
      id={id}
      label={label}
      value={typeof value === 'number' && value > 0 ? toPct(value) : null}
      placeholder={allowEmpty ? 'No cap' : '5'}
      allowEmpty={allowEmpty}
      onCommit={(v) => onCommit(v === null ? null : toUsd(v))}
    />
  );
};

/** Percent-of-usage field with a local draft; commits a number (or null to clear) on blur/Enter. */
const PctField: React.FC<{
  id: string;
  value: number | null;
  placeholder: string;
  onCommit: (value: number | null) => void;
  allowEmpty?: boolean;
  label: string;
}> = ({ id, value, placeholder, onCommit, allowEmpty, label }) => {
  const shown = typeof value === 'number' && value > 0 ? String(value) : '';
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const raw = draft.trim().replace(/%$/, '').trim();
    if (!raw) {
      if (allowEmpty) {
        if (shown) onCommit(null);
      } else setDraft(shown);
      return;
    }
    const n = Math.round(Number(raw) * 10) / 10;
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setDraft(shown);
      return;
    }
    if (String(n) !== shown) onCommit(n > 0 ? n : allowEmpty ? null : n);
    setDraft(n > 0 ? String(n) : '');
  };
  return (
    <span className="inline-flex items-center rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] pr-2 focus-within:border-[var(--ds-focus)]">
      <input
        id={id}
        aria-label={`${label} (% of your usage)`}
        inputMode="decimal"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className="h-8 w-16 bg-transparent px-2 text-right text-[13px] tabular-nums coarse:h-11 coarse:text-base text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)]"
      />
      <span className="text-[12px] text-[var(--ds-muted)]">% of your usage</span>
    </span>
  );
};

/** The Atlas small radius (4 px) — the radio's focus ring inside its bordered row. */
const RADIUS_SM = 'rounded-[var(--ds-radius-sm)]';

export const SettingsPanel: React.FC<{
  doc: ComicDoc;
  patch: (ops: DocOp[]) => Promise<void> | void;
  /** The viewer (caps.admin / caps.byok / caps.usage) — money settings follow their terms; a young creator is always asked. */
  caps?: Pick<StudioCaps, 'byok' | 'admin' | 'usage' | 'youngCreator'> | null;
  byok?: boolean;
  /** The studio (a handmade book's "Remove the photos of the book" runs its free action). */
  studio?: ComicStudioController;
  /** dr-chatlink: the signed-in account, so "Remember for my next comics" refreshes New comic's line. */
  accountId?: string;
}> = ({ doc, patch, caps, byok, studio, accountId }) => {
  const settings = doc.settings;
  const ctx = useCostContext({ byok, caps });
  const cost = useMemo(() => costFormat(ctx), [ctx]);
  const setSettings = (p: Record<string, unknown>) => void patch([{ op: 'settings', patch: p as unknown as ComicDoc['settings'] }]);
  // On DreamStream's allowance, and for a young creator on any plan, approvals cannot be turned off: "Never ask" is not
  // offered (the server refuses it), and a comic that still stores it reads as "Ask for big spends only", the way the
  // server judges it (confirmPolicyFor with jobs.ts neverAskOffFor).
  const young = youngCreatorOf(caps);
  const neverOff = ctx.governed || young;
  const policy = confirmPolicyFor(settings, neverOff);
  const confirmOptions = neverOff ? CONFIRM_OPTIONS.filter((o) => o.value !== 'never') : CONFIRM_OPTIONS;
  return (
    <div className="space-y-7">
      <section>
        <SectionLabel>Before spending</SectionLabel>
        <div role="radiogroup" aria-label="Confirm spending" className="space-y-1.5">
          {confirmOptions.map((o) => {
            const on = policy === o.value;
            return (
              <div
                key={o.value}
                className={cx(
                  `${RADIUS_CONTROL} border px-3 py-1 ${TRANSITION}`,
                  on ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]'
                )}
              >
                {/* The whole row height is the radio (44 px on touch, the row's padding inside the target
                    instead of around it), with a visible keyboard focus ring. */}
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => !on && setSettings({ confirm: o.value })}
                  className={`flex min-h-10 w-full items-start gap-2.5 ${RADIUS_SM} py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-11`}
                  data-confirm-option={o.value}
                >
                  <span
                    aria-hidden
                    className={cx('mt-0.5 h-4 w-4 shrink-0 rounded-full border', on ? 'border-[5px] border-[var(--ds-accent)]' : 'border-[var(--ds-hairline)]')}
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-[var(--ds-ink)]">{o.title}</span>
                    <span className="block text-[11.5px] text-[var(--ds-muted)]">{o.blurb}</span>
                  </span>
                </button>
                {o.value === 'big' && on && (
                  <label htmlFor="comicstudio-big-spend" className="ml-6 mt-2 flex flex-wrap items-center gap-2 text-[12px] text-[var(--ds-muted)]">
                    Ask when a job costs more than
                    <MoneySetting
                      id="comicstudio-big-spend"
                      label="Big spend threshold"
                      value={settings.bigSpendUsd}
                      usdPlaceholder="0.50"
                      ctx={ctx}
                      onCommit={(v) => v !== null && setSettings({ bigSpendUsd: v })}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
        {neverOff && (
          <p className="mt-1.5 text-[11.5px] text-[var(--ds-muted)]" data-testid="never-ask-unavailable">
            {ctx.governed ? 'On DreamStream’s allowance' : 'For a young creator'} Comic Studio always asks before big steps. A plan of work asks once, then runs every step.
          </p>
        )}
      </section>

      <section>
        <SectionLabel htmlFor="comicstudio-budget">Budget cap for this comic</SectionLabel>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <MoneySetting
            id="comicstudio-budget"
            label="Budget cap"
            value={settings.budgetUsd}
            usdPlaceholder="No cap"
            ctx={ctx}
            allowEmpty
            onCommit={(v) => setSettings({ budgetUsd: v === null || v === 0 ? null : v })}
          />
          <span className="text-[12px] text-[var(--ds-muted)]">Spent so far: {doc.spend.totalUsd > 0 ? spentAmount(cost, doc.spend.totalUsd) : cost.governed ? 'nothing yet' : cost.exact(0)}</span>
        </div>
        <p className="mt-1.5 text-[11.5px] text-[var(--ds-muted)]">Nothing runs past this without your explicit OK. Leave empty for no cap.</p>
      </section>

      <section>
        <SectionLabel>Lettering</SectionLabel>
        <div role="radiogroup" aria-label="Lettering" className="grid gap-2">
          {LETTERING_OPTIONS.map((o) => {
            const on = doc.format.lettering === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => !on && void patch([{ op: 'format', patch: { lettering: o.value } }])}
                className={cx(
                  `${RADIUS_CONTROL} border px-3 py-2.5 text-left ${TRANSITION} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)]`,
                  on ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] hover:bg-[var(--ds-hover)]'
                )}
              >
                <span className="block text-[13px] font-semibold text-[var(--ds-ink)]">{o.title}</span>
                <span className="block text-[11.5px] text-[var(--ds-muted)]">{o.blurb}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <SectionLabel>Reading direction</SectionLabel>
        <Segmented
          label="Reading direction"
          value={doc.format.readingDirection}
          onChange={(readingDirection) => void patch([{ op: 'format', patch: { readingDirection } }])}
          options={[
            { value: 'ltr', label: 'Left → right' },
            { value: 'rtl', label: 'Right → left (manga)' }
          ]}
        />
      </section>

      <section>
        <SectionLabel>Appearance</SectionLabel>
        <AppearanceSegmented paper />
        <p className="mt-1.5 text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">Light, Dark or Paper for Comic Studio in {thisPlace()}.</p>
      </section>

      {/* dr-chatlink: never offered to a young creator (owner decision 6), by account or by an age said in this comic. */}
      {!youngPersonIn(young, doc) && (
        <section>
          <SectionLabel>For my next comics</SectionLabel>
          <RememberDefaults doc={doc} accountId={accountId} />
        </section>
      )}

      {doc.handmade && studio && <RemovePhotos studio={studio} />}
    </div>
  );
};

// ── Loading / fatal ──────────────────────────────────────────────────────────

/** `chrome`: the phone portrait header size (phoneChrome.ts), so the header doesn't jump when the comic arrives. */
const StudioSkeleton: React.FC<{ onBack: () => void; wide: boolean; chrome?: React.CSSProperties }> = ({ onBack, wide, chrome }) => (
  <div role="status" className={`flex h-full min-h-0 w-full flex-col ${CANVAS_BG}`} style={chrome} aria-busy="true" aria-label="Opening your comic">
    <header className="flex shrink-0 items-center gap-3 border-b border-[var(--ds-hairline-soft)] px-3" style={{ height: 'var(--header-h, 56px)', paddingTop: 'var(--sa-top, 0px)', boxSizing: 'content-box' }}>
      <button type="button" onClick={onBack} aria-label="Back to My comics" title="My comics" className={headerIconBtn}>
        <ArrowLeft className="h-4 w-4" />
      </button>
      <Skeleton className="h-4 w-44 max-w-[40%]" />
      <div className="ml-auto flex gap-2">
        <Skeleton pill className="h-8 w-24" />
        <Skeleton pill className="h-8 w-16" />
      </div>
    </header>
    {/* The page keeps its main landmark while the comic loads (P1-QA: no <main> during loading). */}
    <main id="studio-main" className="flex min-h-0 flex-1">
      <div className={cx('flex min-h-0 flex-col justify-end gap-4 p-6', wide ? 'w-2/5' : 'w-full')}>
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="ml-auto h-10 w-3/5 rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
      {wide && (
        <div className="grid w-3/5 grid-cols-3 content-start gap-4 border-l border-[var(--ds-hairline-soft)] bg-[var(--ds-well)] p-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[2/3] w-full rounded-xl" />
          ))}
        </div>
      )}
    </main>
  </div>
);

const FatalError: React.FC<{ message: string; onRetry: () => void; onBack: () => void; retrying: boolean }> = ({ message, onRetry, onBack, retrying }) => (
  <main id="studio-main" className={`grid h-full min-h-0 w-full place-items-center p-6 ${CANVAS_BG}`}>
    <div role="alert" className={`w-full max-w-md rounded-2xl ${HAIRLINE} bg-[var(--ds-surface)] p-6 text-center shadow-[0_8px_32px_rgba(0,0,0,0.08)]`}>
      <span className={`mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl ${TONE_CHIP.warning}`}>
        <AlertTriangle className="h-6 w-6" aria-hidden />
      </span>
      <h2 className="text-[17px] font-semibold tracking-tight text-[var(--ds-ink)]">Couldn’t open this comic</h2>
      <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ds-muted)] [overflow-wrap:anywhere]">{message}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <PrimaryButton onClick={onRetry} busy={retrying}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Try again
        </PrimaryButton>
        <GhostButton onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
        </GhostButton>
      </div>
    </div>
  </main>
);

// ── Shell ────────────────────────────────────────────────────────────────────

/** Nothing drawn yet → why Read is unavailable (undefined when it can open). */
export const readUnavailableReason = (doc: ComicDoc | null): string | undefined =>
  doc?.pages.some(hasReadablePage) ? undefined : 'Read opens once a page is drawn';

/**
 * Keeps --app-h / --kb / html.kb-open in sync while the studio is open. Its own tiny component: the
 * keyboard animates over many frames, and the shell (header, both panes) must not re-render on each.
 */
const KeyboardInsetMount: React.FC = () => {
  useKeyboardInset();
  return null;
};

interface WorkspaceProps {
  onBack: () => void;
  /** App's destinations and the comic list for the side panel (without them it shows this comic's own sections). */
  panel?: ComicPanelLinks;
  initialIdea?: ComposerSeed;
  onInitialIdeaConsumed?: (id: string) => void;
}

interface LookRequest {
  /** "Use this look" from the Library (STY-5): a Studio Original's kit key to adopt once this comic has loaded. */
  initialLook?: string;
  onInitialLookConsumed?: () => void;
}

/**
 * A reader request that opens over the whole studio (the full-screen reader, the storyboard, the premiere): the person
 * stays where they tapped it. The rest is the board's Read tab, so the board has to be on screen for it; a table read's
 * sheet opens over a phone, and beside its button on a wider screen.
 */
const opensOverTheStudio = (action: Extract<ClientAction, { type: 'open_reader' }>, doc: ComicDoc | null, caps: StudioCaps, phone: boolean): boolean => {
  if (action.tableRead) return phone && tableReadAvailable(doc, caps);
  if (action.storyboard) return storyboardOffered(doc);
  return !!(action.immersive || action.guided || action.readAloud || action.premiere || action.premiereAgain || action.pageId);
};

/** A comic that knows nothing yet: no story, no cast, no look, no pages, and no book being brought in. */
const nothingYet = (doc: ComicDoc): boolean =>
  !doc.brief.logline?.trim() && !doc.brief.premise?.trim() && !doc.cast.length && !doc.pages.length && doc.style.status !== 'locked' && !doc.style.options?.length && !doc.handmade;

/** Inside a comic the side panel starts as its icons below this width, so the pages get the room; a choice is kept. */
const PANEL_OPEN_FROM = 1680;
/** From this width the Pages tab's tools fit in the stage strip's row. */
const STRIP_TOOLS_MIN = 1280;

export const ComicStudioShell: React.FC<
  WorkspaceProps & {
    studio: ComicStudioController;
    /** Filled with the per-message hint source (voice/studioHint.ts) for useStudio; absent (fixtures, QA): no hint. */
    hintSource?: React.MutableRefObject<StudioHintSource | null>;
  }
> = ({ studio, onBack, panel, initialIdea, onInitialIdeaConsumed, hintSource }) => {
  const ff = useFormFactor();
  useComicThemeScope(!isComicsHost());
  useThemeColor();
  const { user } = useAuth();
  const phone = isPhoneLayout(ff.layout);
  // The slim rail docks from 1024 px. Below, the panel is only ever a sheet over the studio.
  const railDocked = !(phone || ff.width < 1024 || ff.layout === 'dual-screen');
  // The open panel docks only where the split keeps 900 px beside it, and on touch from a wide desktop (panelPreference.ts
  // studioPanelDocksOpen); elsewhere opening it lays the same panel over the studio, over the rail where there is one.
  const navigationOverlay = !railDocked || !studioPanelDocksOpen(ff);
  // Docked open: open by default on a wide desktop, the viewer's choice remembered. Where it cannot dock, that choice is
  // neither restored nor written (an iPad keeps the rail however the same account left a desktop).
  const [panelChoice, setNavigationExpanded] = usePanelOpen(user?.id, ff.width, PANEL_OPEN_FROM);
  const navigationExpanded = !navigationOverlay && panelChoice;
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [stageTools, setStageTools] = useState<HTMLElement | null>(null);
  const navigationButton = useRef<HTMLButtonElement | null>(null);
  const toggleNavigation = () => {
    if (navigationOverlay) setNavigationOpen((open) => !open);
    else setNavigationExpanded(!navigationExpanded);
  };
  // Turning an iPad or resizing the window moves between the sheet and the docked panel: a sheet left open would cover it.
  useEffect(() => { setNavigationOpen(false); }, [navigationOverlay]);
  useEffect(() => {
    const closeNavigation = () => setNavigationOpen(false);
    window.addEventListener('dreamstream:open-feedback-report', closeNavigation);
    return () => window.removeEventListener('dreamstream:open-feedback-report', closeNavigation);
  }, []);
  const [view, setView] = useState<'chat' | 'board'>('chat');
  const [paneModeState, setPaneModeState] = useState<PaneMode>(() => readPaneMode(ff.widthClass));
  const [settingsOpen, setSettingsOpen] = useState(false);
  // A "Raise the budget" chip (ClientAction open_settings) opens Comic settings at the budget cap.
  useOpenSettingsRequests(() => setSettingsOpen(true));
  // "Make another" (ClientAction new_comic) starts a new comic the way the side panel's New comic link does.
  useNewComicRequests(panel?.onNewComic);
  // PUB-2: the new issue after Start issue 2, or an issue from its series page, opens through App's own opener.
  useOpenComicRequests(panel?.onOpenStudioWork ?? panel?.onOpenProject);
  const [readerOpen, setReaderOpen] = useState(false);
  // The phone's ask sheet (the Director Dock opens it): open, and its detent (0 half, 1 full: the whole chat).
  const [askOpen, setAskOpen] = useState(false);
  const [askDetent, setAskDetent] = useState(0);
  const composerApi = useRef<StudioComposerHandle | null>(null);
  const conversationApi = useRef<ConversationRevealHandle | null>(null);
  const askComposer = useRef<StudioComposerHandle | null>(null);
  const { doc } = studio;
  // The card the person is on in the board (a character, a page, the cover): the parts tree's current row and the
  // breadcrumb's last crumb. Kept in a store the shell never reads, so moving between cards re-renders only those two.
  const partStore = useBoardPartTracker();
  const behind = studio.publication?.behind;
  // Where the comic stands, for the panel's own section and its row in Your comics (the strip reads the same facts).
  // A young creator reads the credit step in their words ("Ask a grown-up for more"), in the strip and the panel alike.
  const youngReader = useMemo(() => youngPersonIn(youngCreatorOf(studio.caps), doc), [studio.caps, doc]);
  const facts = useMemo(() => (doc ? stageFacts(doc, { behind, young: youngReader, planning: !!studio.writingPages }) : null), [doc, behind, youngReader, studio.writingPages]);
  // Whether this comic needs the person or is working, from the live doc (what the server saves), for its row in Your
  // comics: the saved rows lag a whole drawing run. Only while the list shows (the panel open, or its drawer).
  const listShown = !!panel && (navigationOverlay ? navigationOpen : navigationExpanded);
  const summary = useMemo(() => (listShown && doc ? summarizeComicWork(doc) : null), [listShown, doc]);

  // The pane switcher remembers its choice per window class (an iPad portrait and landscape can differ).
  useEffect(() => setPaneModeState(readPaneMode(ff.widthClass)), [ff.widthClass]);
  // Nothing to show yet: the conversation asks for the idea on its own, in one column, and the board comes in beside it
  // with the first thing the comic knows (or as soon as the person asks for it).
  const [boardWanted, setBoardWanted] = useState(false);
  const ideaFirst = ff.layout === 'split' && !!doc && nothingYet(doc) && !boardWanted;
  // A comic that began on the conversation keeps it when the board comes in: "Board only", kept from another comic, would
  // hide the answer being written and the message box. It counts again once they use the switcher here.
  const [beganOnChat, setBeganOnChat] = useState(false);
  useEffect(() => {
    if (ideaFirst) setBeganOnChat(true);
  }, [ideaFirst]);
  const chosenMode: PaneMode = beganOnChat && paneModeState === 'board' ? 'both' : paneModeState;
  const paneMode: PaneMode = !showsPaneSwitcher(ff) ? 'both' : ideaFirst ? 'chat' : chosenMode;

  // The per-message hint (simple-creation.md § The hint): what is on screen when a message or an action goes, read at
  // that moment from the latest layout (no re-render, nothing sent on its own).
  const hintView = useRef({ ff, readerOpen, boardShown: false, editorPage: null as string | null, userId: user?.id ?? null });
  hintView.current = {
    ff,
    readerOpen,
    boardShown: phone ? view === 'board' : paneMode !== 'chat',
    editorPage: studio.focusedPageId && studio.tab === 'pages' ? studio.focusedPageId : null,
    userId: user?.id ?? null
  };
  useEffect(() => {
    if (!hintSource) return;
    lastPointerType();
    const source: StudioHintSource = (input) => {
      const v = hintView.current;
      const part = partStore.get();
      const pageId = v.editorPage ?? (part?.kind === 'page' ? part.id : null);
      return buildStudioHint({
        ff: v.ff,
        viewing: viewingOf({ readerOpen: v.readerOpen, boardShown: v.boardShown, pageId }),
        voice: voicePreferenceOf(loadComicVoicePrefs(v.userId)),
        said: input === 'voice',
        lastPointer: lastPointerType()
      });
    };
    hintSource.current = source;
    return () => {
      if (hintSource.current === source) hintSource.current = null;
    };
  }, [hintSource, partStore]);
  const setPaneMode = useCallback(
    (mode: PaneMode) => {
      if (mode !== 'chat') setBoardWanted(true);
      setBeganOnChat(false);
      setPaneModeState(mode);
      writePaneMode(ff.widthClass, mode);
    },
    [ff.widthClass]
  );

  // Honor the user's light/dark preference even when the studio is opened directly.
  useEffect(() => {
    initTheme();
  }, []);

  // A render overlay stuck far past its usual time offers "Check again": a free reload of the comic.
  const refreshRef = useRef(studio.refresh);
  refreshRef.current = studio.refresh;
  useEffect(() => registerStudioRefresh(() => void refreshRef.current()), []);

  // Name the tab after the comic while it's open.
  const title = doc?.brief.title;
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const previous = document.title;
    document.title = title ? `${title} · Comic Studio` : 'Comic Studio';
    return () => {
      document.title = previous;
    };
  }, [title]);

  // Card clicks inside the conversation ("open page 3", "see the cast") reveal the board — on phones
  // by switching to it, on a collapsed split by showing both panes (this session only, not persisted).
  const { setTab, openPage, runClientAction } = studio;
  const showBoard = useCallback(() => {
    if (phone) setView('board');
    else if (paneMode === 'chat') {
      setBoardWanted(true);
      setPaneModeState('both');
    }
  }, [phone, paneMode]);
  const showChat = useCallback(() => {
    if (phone) setView('chat');
    else if (paneMode === 'board') setPaneModeState('both');
  }, [phone, paneMode]);
  // A Studio path's premiere (services/studioPaths.ts): played by the board's premiere host when due, shown again when the
  // comic premiered before; the plain studio otherwise.
  const premiereHow = doc ? premiereTaskOf(doc) : null;
  useEffect(() => {
    if (!doc?.id) return;
    const openTask = () => {
      const target = consumeTaskTarget(user?.id, doc.id);
      if (!target) return;
      setNavigationOpen(false);
      if (target === 'conversation') showChat();
      // My comics' "Publish your changes" / "See why it is paused": the header's Share sheet (one sheet), with the board shown.
      else if (target === 'share') { runClientAction({ type: 'open_share' }); showBoard(); }
      // A handmade book's next step: the Book bench, on the step the book is at (the header's slot opens it).
      else if (target === 'bench') openHandmadeBench();
      else if (target === 'premiere') {
        if (!premiereHow) return;
        if (premiereHow === 'again') runClientAction({ type: 'open_reader', premiereAgain: true });
        else setTab('read');
        showBoard();
      } else { setTab(target); showBoard(); }
    };
    openTask();
    window.addEventListener(TASK_TARGET_EVENT, openTask);
    return () => window.removeEventListener(TASK_TARGET_EVENT, openTask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, user?.id, setTab, showBoard, showChat, runClientAction]);

  // Anything that drives the composer (empty-state starters, board buttons, ⌘/Ctrl+K) while the chat
  // pane is hidden brings the chat back first, so the request is never silently swallowed.
  useEffect(() => {
    const onCompose = () => showChat();
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') showChat();
    };
    window.addEventListener(COMPOSE_EVENT, onCompose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(COMPOSE_EVENT, onCompose);
      window.removeEventListener('keydown', onKey);
    };
  }, [showChat]);

  // Chat tab dot: a director reply landed while the phone showed the board.
  const assistantCount = doc ? doc.conversation.filter((m) => m.role === 'assistant').length : 0;
  const seenAssistant = useRef(assistantCount);
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    if (!phone || view === 'chat') {
      seenAssistant.current = assistantCount;
      setUnread(false);
    } else if (assistantCount > seenAssistant.current) setUnread(true);
  }, [assistantCount, view, phone]);

  const readHint = readUnavailableReason(doc);
  const canRead = !readHint;
  // Phones read in the full-screen reader (a layer, not a pane); larger screens use the board's Read tab.
  const onRead = useCallback(() => {
    if (phone && canRead) {
      setReaderOpen(true);
      return;
    }
    setTab('read');
    showBoard();
  }, [phone, canRead, setTab, showBoard]);
  useBackLayer(readerOpen, () => setReaderOpen(false), 'reader', 'route');

  // A card in the conversation, in view and with focus on it. The conversation comes on screen first (a hidden pane
  // cannot scroll).
  const revealInChat = useCallback(
    (target: ConversationRevealTarget) => {
      flushSync(showChat);
      conversationApi.current?.reveal(target);
    },
    [showChat]
  );
  // What the conversation's cards and chips can do: the studio's own, and where a link leads to the board ("See the look",
  // "Open page 3", "Read it") the board comes on screen with it. Without that a tap on a phone changed a tab nobody saw.
  const chatStudio = useMemo<ComicStudioController>(() => {
    const go = (action: ClientAction) => {
      if (action?.type === 'show_book') return revealInChat('approval');
      const inPlace = action?.type === 'open_reader' && !opensOverTheStudio(action, doc, studio.caps, phone);
      // "Read it" is the reader itself on a phone, as the bar's Read is; on a wider screen, the board's Read tab.
      if (inPlace && phone && canRead) return onRead();
      runClientAction(action);
      if (inPlace || action?.type === 'open_tab' || action?.type === 'open_page') showBoard();
    };
    return {
      ...studio,
      pagesInView: !phone && paneMode !== 'chat' && studio.tab === 'pages',
      setTab: (tab: BoardTab) => {
        setTab(tab);
        showBoard();
      },
      openPage: (pageId: string | null) => {
        openPage(pageId);
        if (pageId) showBoard();
      },
      runClientAction: go,
      runNextStep: async (step: NextStep) => (step?.client && !step.action ? go(step.client) : studio.runNextStep(step))
    };
  }, [studio, doc, phone, paneMode, canRead, setTab, openPage, runClientAction, showBoard, onRead, revealInChat]);
  // What the board's own buttons can do: "See your book" there brings the chat on screen with the Book card in it.
  const boardStudio = useMemo<ComicStudioController>(
    () => ({ ...studio, runClientAction: (action: ClientAction) => (action?.type === 'show_book' ? revealInChat('approval') : runClientAction(action)) }),
    [studio, runClientAction, revealInChat]
  );
  // What the cards in the ask sheet can do: the studio's own, and where a link leads to the board behind it (the reader,
  // a page, a tab) the sheet stands down first. The focus goes to the board, never to the empty page, and the reader or
  // the page editor takes it from there. What a card opens itself (a panel's fixes, the versions, the whole review)
  // stays over the sheet.
  const askStudio = useMemo<ComicStudioController>(() => {
    const standDown = () => {
      flushSync(() => setAskOpen(false));
      document.getElementById(BOARD_PANEL_ID)?.focus({ preventScroll: true });
    };
    const go = (action: ClientAction) => {
      if (action?.type === 'open_reader' || action?.type === 'open_page' || action?.type === 'open_tab') standDown();
      runClientAction(action);
    };
    return {
      ...studio,
      setTab: (tab: BoardTab) => {
        standDown();
        setTab(tab);
      },
      openPage: (pageId: string | null) => {
        if (pageId) standDown();
        openPage(pageId);
      },
      runClientAction: go,
      runNextStep: async (step: NextStep) => (step?.client && !step.action ? go(step.client) : studio.runNextStep(step))
    };
  }, [studio, setTab, openPage, runClientAction]);
  // A page image that fails (an expired signed URL) asks for fresh URLs — at most once per
  // READER_REFRESH_MS. A genuinely broken image must never become an error → refresh → reload →
  // error loop that hammers /api and keeps the sleeping backend awake.
  const lastReaderRefresh = useRef(0);
  const onReaderImageError = useCallback(() => {
    const now = Date.now();
    if (now - lastReaderRefresh.current < READER_REFRESH_MS) return;
    lastReaderRefresh.current = now;
    void refreshRef.current();
  }, []);
  const readerFailed = useCallback(() => {
    setReaderOpen(false);
    setTab('read');
    showBoard();
  }, [setTab, showBoard]);

  // The Director Dock (dr-dock): a tap or a swipe up opens the ask sheet at half (at full while an approval waits, so its
  // card has the room); press, hold and let go opens it with the sheet box's mic listening, inside the release (the
  // gesture the browser needs for the microphone). Where the mic cannot start, the box takes focus instead, so the person
  // can type what they meant to say.
  const askDoc = studio.doc;
  const openAsk = useCallback(
    (dictate = false) => {
      flushSync(() => {
        setAskDetent(askSheetDetentFor(askDoc));
        setAskOpen(true);
      });
      if (!dictate) return;
      if (!askComposer.current?.dictate?.()) askComposer.current?.focus();
    },
    [askDoc]
  );
  // The sheet belongs to the dock: leaving the phone layouts (an unfolded foldable, a rotated tablet), the Board (a
  // choice that opens the chat) or opening the reader closes it, since the conversation or the comic is on screen then.
  useEffect(() => {
    if (!phone || view !== 'board' || readerOpen) setAskOpen(false);
  }, [phone, view, readerOpen]);

  const skipToComposer = () => {
    if (phone && view !== 'chat') flushSync(() => setView('chat'));
    else if (!phone && paneMode === 'board') flushSync(() => setPaneModeState('both'));
    composerApi.current?.focus();
  };

  // An approval opened while you were here (fn-feel's needs-you): one tick and, where the studio nav shows (the phone bar or
  // the rail), the Chat tab's amber dot pops in (the dot is on screen by now: it rendered with the gate). Not when a comic
  // opens with one already waiting, not on a comic switch, and never on the approval card itself (it holds the price).
  const comicId = doc?.id ?? null;
  const approvalWaiting = doc?.gate?.status === 'open';
  const approvalSeen = useRef<{ id: string; open: boolean } | null>(null);
  const chatDot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!comicId) return;
    const before = approvalSeen.current;
    approvalSeen.current = { id: comicId, open: approvalWaiting };
    if (before && before.id === comicId && !before.open && approvalWaiting) feel('needs-you', chatDot.current);
  }, [comicId, approvalWaiting]);

  // The first-comic coach (fn-coach, first-comic-coach.md): the trail line, the tip due now and the guide inside the comic.
  const { voice: coachVoice } = useVoice({ caps: studio.caps, doc });
  const coach = useCoach({
    caps: studio.caps,
    doc,
    facts,
    voice: coachVoice,
    // A young creator's coach reads everyday words and shows no tips, whatever voice they picked (the strip's `young`).
    young: youngReader,
    editorPageId: studio.focusedPageId && studio.tab === 'pages' ? studio.focusedPageId : null,
    readerOpen,
    pagesHidden: (phone ? view !== 'board' : paneMode === 'chat') || studio.tab !== 'pages',
    phoneChat: phone && view === 'chat'
  });
  const [guideOpen, setGuideOpen] = useState(false);

  if (!doc) {
    if (studio.loadError) {
      return <FatalError message={studio.loadError} onRetry={() => void studio.refresh()} onBack={onBack} retrying={studio.refreshing} />;
    }
    return <StudioSkeleton onBack={onBack} wide={!phone} chrome={phoneChromeVars(ff.layout)} />;
  }

  // PUB-2/PUB-3: a series or a collection is its own page (its issues or stories, its look and its page), never a comic
  // to plan or draw.
  if (isSetDoc(doc)) {
    return (
      <React.Suspense fallback={<StudioSkeleton onBack={onBack} wide={!phone} chrome={phoneChromeVars(ff.layout)} />}>
        {isCollectionDoc(doc) ? (
          <CollectionStudio studio={studio} onBack={onBack} projects={panel?.projects} stageRows={panel?.stageRows} onOpen={panel?.onOpenStudioWork ?? panel?.onOpenProject} />
        ) : (
          <SeriesStudio studio={studio} onBack={onBack} projects={panel?.projects} stageRows={panel?.stageRows} onOpen={panel?.onOpenStudioWork ?? panel?.onOpenProject} />
        )}
      </React.Suspense>
    );
  }

  // The stage strip's steps and next step only navigate: a board tab, the open approval or the draft (brought into
  // view, with focus on it, even when the chat is already showing), the composer, the Share sheet, or the Book bench.
  const goToStage = (place: StagePlace) => {
    if (place === 'composer') skipToComposer();
    else if (place === 'approval' || place === 'draft') {
      revealInChat(place);
    } else if (place === 'share') studio.runClientAction({ type: 'open_share' });
    // A handmade book's step: the Book bench opens on the step the book is at (the same step the strip names).
    else if (place === 'bench') openHandmadeBench();
    else {
      // Already there: back to the top of it, so the tap always does something a person sees.
      const there = studio.tab === place && (phone ? view === 'board' : paneMode !== 'chat');
      setTab(place);
      showBoard();
      if (there) revealBoardTop({ reducedMotion: ff.reducedMotion });
    }
  };
  // On a phone the next step is the line under the comic's name, from the chat as from the board, and a tap goes there.
  // A finished book at rest has no next step: its word stands there, at every width.
  const stageNow = facts && (phone || bookAtRest(facts)) ? stageView(facts) : null;
  const atRest = !!facts && bookAtRest(facts);
  const nextStep: TitleNext | undefined =
    stageNow && !atRest
      ? {
          label: phoneStep(stageNow.next, !!studio.writingPages),
          hint: PLACE_HINT[stageNow.next.place],
          onGo: () => goToStage(stageNow.next.place)
        }
      : undefined;
  // From 768 px a row under the header; on a phone, the top of the board's panel (it scrolls away with the work and
  // adds no fixed chrome: the conversation keeps its room, and its activity line already reports drawing).
  // The strip is the studio's one status row where it is one row: the Pages tab's tools stand in it on a desktop, so the
  // pages start right under it, and so does the open approval while the chat is hidden. With the chat on screen its card
  // there is the one place to say yes, so neither the strip nor the board beside it repeats the price.
  const chatShown = phone ? view === 'chat' : paneMode !== 'board';
  const gateInStrip = !phone && !chatShown && stageStripOneRow(ff) && doc.gate?.status === 'open';
  const stageStrip = (
    <StageStrip
      doc={doc}
      behind={behind}
      young={youngReader}
      planning={!!studio.writingPages}
      onGo={goToStage}
      gate={gateInStrip ? <GateBanner studio={studio} strip /> : undefined}
      chatShown={chatShown}
      toolsRef={setStageTools}
    />
  );

  // A part of the comic (the parts tree, the breadcrumb): a page opens in the page editor; a character's card or the
  // cover's comes into view in its tab, with focus on it. Only navigates.
  const openPart = (target: BoardPart) => {
    if (target.kind === 'page') {
      openPage(target.id);
      showBoard();
      return;
    }
    if (studio.focusedPageId) openPage(null);
    setTab(partTab(target));
    showBoard();
    revealPart(target, { reducedMotion: ff.reducedMotion });
  };
  const openArea = (tab: StudioTab) => {
    if (studio.focusedPageId) openPage(null);
    setTab(tab);
    showBoard();
  };

  // The one side panel (SH-C1): where you are, this comic's own section, your comics, and App's destinations. In the
  // drawer every choice closes it first; docked, it stays.
  const sidePanel = (compact: boolean, drawer: boolean, id = PANEL_ID) => {
    const closing = <A extends unknown[]>(action: (...args: A) => void) => (...args: A) => {
      if (drawer) setNavigationOpen(false);
      action(...args);
    };
    const links: ComicPanelLinks | undefined = panel && {
      ...panel,
      onNewComic: closing(panel.onNewComic),
      onImages: panel.onImages && closing(panel.onImages),
      onChat: panel.onChat && closing(panel.onChat),
      onAllComics: closing(panel.onAllComics),
      onLibrary: closing(panel.onLibrary),
      onReport: panel.onReport && closing(panel.onReport),
      onOpenProject: closing(panel.onOpenProject),
      onOpenStudioWork: panel.onOpenStudioWork && closing(panel.onOpenStudioWork)
    };
    return (
      <ComicSidePanel
        id={id}
        place="comic"
        // The Studio guide opens inside the comic (fn-coach), never leaving it for the landing page's tour.
        onGuide={closing(() => setGuideOpen(true))}
        compact={compact}
        // Docked open or as a rail on a wide screen, the header's breadcrumb is the one way back to My comics.
        backInHeader={!drawer && headerVariantFor(ff) === 'regular'}
        links={links}
        onMyComics={closing(onBack)}
        comic={{ id: doc.id, title: doc.brief.title || '', facts, summary }}
        comicSection={
          facts && (
            <ComicSection
              doc={doc}
              caps={studio.caps}
              tab={studio.tab}
              changedTabs={studio.changedTabs}
              compact={compact}
              onSelect={closing(openArea)}
              onConversation={closing(skipToComposer)}
              focusedPageId={studio.focusedPageId}
              partStore={partStore}
              onOpenPart={closing(openPart)}
            />
          )
        }
      />
    );
  };

  const pagesRendering = renderingPageCount(doc);
  const progress = pageProgress(doc);
  const pagesLeft = progress.ready < progress.total;
  const gateOpen = doc.gate?.status === 'open';
  const tabBar = ff.layout === 'single';
  const boardHiddenFromChat = phone ? view !== 'board' : paneMode === 'chat';

  // The breadcrumb past the comic's name (SH-C2): the board's area while the board is on screen, and the part you are on
  // in it (the page in the editor, else the card you are on, which the breadcrumb reads from the store itself).
  const areaLabel = boardHiddenFromChat ? undefined : boardTabsFor(doc, studio.caps, studio.tab).find((t) => t.id === studio.tab)?.label;
  const editorPage = studio.focusedPageId && studio.tab === 'pages' ? studio.focusedPageId : null;
  const buildTrail = (boardPart: BoardPart | null): StudioTrail => {
    const crumbPart: BoardPart | null = editorPage ? { kind: 'page', id: editorPage } : boardPart && partInTab(boardPart, studio.tab) ? boardPart : null;
    const crumbLabel = crumbPart ? partLabelOf(doc, crumbPart) : null;
    return {
      area: areaLabel
        ? {
            label: areaLabel,
            // Back to the top of the area: the page editor closes, the board scrolls up and takes focus.
            onGo: () => {
              if (studio.focusedPageId) openPage(null);
              showBoard();
              revealBoardTop({ reducedMotion: ff.reducedMotion });
            }
          }
        : null,
      item:
        areaLabel && crumbPart && crumbLabel
          ? {
              label: crumbLabel,
              // The page in the editor is opened again; a card you were on comes back into view with focus on it (a page's
              // card stays a card: its crumb never opens the page editor over the board).
              onGo: editorPage
                ? () => openPart(crumbPart)
                : () => {
                    showBoard();
                    revealPart(crumbPart, { reducedMotion: ff.reducedMotion });
                  }
            }
          : null
    };
  };
  const trail: StudioTrailSource = { partStore, build: buildTrail };

  // A book with every page drawn has nothing to count, and on the board itself its own strip says it.
  const boardCount = pagesLeft && (view !== 'board' || readerOpen);
  const navItems: StudioNavItem[] = [
    {
      id: 'chat',
      label: 'Chat',
      icon: <MessageSquare className="h-5 w-5" aria-hidden />,
      dot: gateOpen ? 'amber' : unread ? 'accent' : undefined,
      dotRef: chatDot,
      current: view === 'chat' && !readerOpen,
      onSelect: () => setView('chat')
    },
    {
      id: 'board',
      label: 'Board',
      icon: <LayoutGrid className="h-5 w-5" aria-hidden />,
      // Shown as words ("6 of 12"), so the spoken name starts with exactly what the tab shows.
      badge: boardCount ? `${progress.ready} of ${progress.total}` : undefined,
      // The count rises as pages land (fn-feel: CountUp from the number shown; plain under Save-Data).
      badgeNode: boardCount ? (
        <>
          {saveDataOn() ? progress.ready : <DsCountUp value={progress.ready} mode="change" />} of {progress.total}
        </>
      ) : undefined,
      badgeLabel: boardCount ? `${progress.ready} of ${plural(progress.total, 'page')} ready` : undefined,
      dot: pagesRendering > 0 ? 'pulse' : undefined,
      current: view === 'board' && !readerOpen,
      onSelect: () => setView('board')
    },
    {
      id: 'read',
      label: 'Read',
      icon: <BookOpen className="h-5 w-5" aria-hidden />,
      disabled: !canRead,
      disabledReason: readHint,
      current: readerOpen,
      onSelect: onRead
    }
  ];

  // The board is out of sight while pages draw: the activity line's status opens it (one status row;
  // it replaced the separate "N pages rendering · View" pill above the composer).
  const viewRenders =
    boardHiddenFromChat && pagesRendering > 0
      ? () => {
          setTab('pages');
          showBoard();
        }
      : undefined;

  // The Director in the thumb zone (dr-dock): on a phone, while the Board shows and the reader is closed.
  const dock =
    phone && view === 'board' && !readerOpen ? (
      <DirectorDock studio={studio} variant={ff.layout === 'single-rail' ? 'rail' : 'bar'} open={askOpen} onOpen={() => openAsk()} onDictate={() => openAsk(true)} />
    ) : null;

  const chat = (
    <ConversationPane studio={chatStudio} initialIdea={initialIdea} onInitialIdeaConsumed={onInitialIdeaConsumed} onViewActivity={viewRenders} insetBottom={!tabBar} composerApiRef={composerApi} revealApiRef={conversationApi} className="min-w-0 flex-1" />
  );

  const board = (
    <section
      aria-label="Board"
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[var(--ds-well)]"
      // Phones in landscape have no tab bar under the board: keep its bottom controls out of the
      // home-indicator inset (portrait: the tab bar pads itself; tablets: the timeline dock does).
      style={phone && !tabBar ? { paddingBottom: 'var(--sa-bottom-eff, 0px)' } : undefined}
    >
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <BoardPane
          studio={boardStudio}
          navigation="external"
          lead={phone ? stageStrip : undefined}
          gateElsewhere={gateInStrip || (!phone && chatShown)}
          toolsHost={!phone && !boardHiddenFromChat && ff.width >= STRIP_TOOLS_MIN ? stageTools : null}
        />
      </div>
    </section>
  );

  return (
    // The coach's page-editor tip reaches the editor (a full-screen dialog over this shell) through context: it shows in
    // the editor's own hint slot, at the editor's layer (guide/editorTip.ts).
    <EditorCoachTipContext.Provider value={coach.editorTip}>
    <div
      className={`gesture-root relative flex min-h-0 w-full min-w-0 flex-col overflow-hidden font-sans ${CANVAS_BG} text-[var(--ds-ink)]`}
      style={{ height: 'var(--app-h, 100%)', maxHeight: '100%', paddingLeft: 'var(--sa-left, 0px)', paddingRight: 'var(--sa-right, 0px)', ...phoneChromeVars(ff.layout) }}
      data-layout={ff.layout}
      // Comic Studio renders in the Atlas design language wherever it is mounted (the comics host
      // sets the same attribute on <html>; on the apex this root is the skin's boundary).
      data-ds-skin={COMIC_STUDIO_SKIN}
    >
      <KeyboardInsetMount />
      <button
        type="button"
        onClick={skipToComposer}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[90] focus:rounded-full focus:bg-[var(--ds-surface-strong)] focus:px-4 focus:py-2 focus:text-[13px] focus:font-medium focus:text-[var(--ds-ink)] focus:shadow-[0_4px_16px_rgba(0,0,0,0.16)]"
      >
        Skip to composer
      </button>
      <StudioHeader
        studio={studio}
        doc={doc}
        ff={ff}
        onBack={onBack}
        onRead={onRead}
        readHint={readHint}
        boardVisible={!boardHiddenFromChat}
        onOpenSettings={() => setSettingsOpen(true)}
        paneMode={paneMode}
        onPaneMode={setPaneMode}
        navigation={{ expanded: navigationOverlay ? navigationOpen : navigationExpanded, overlay: navigationOverlay, onToggle: toggleNavigation, buttonRef: navigationButton }}
        trail={trail}
        stage={atRest ? stageNow?.word : undefined}
        nextStep={nextStep}
      />
      <HeaderBanners studio={studio} compact={headerVariantFor(ff) !== 'regular'} />
      {!phone && stageStrip}
      <CoachLine
        step={coach.step}
        sentence={coach.sentence}
        tip={coach.rowTip}
        voice={coach.voice}
        phone={phone}
        short={ff.heightClass === 'compact'}
        reducedMotion={ff.reducedMotion}
        onSkip={coach.skip}
        onDismissTip={coach.dismissTip}
      />

      {/* focus:outline-none: the coach's Skip hands focus here for a moment (CoachLine handFocusToMain), never a ring. */}
      <main id="studio-main" className="flex min-h-0 min-w-0 flex-1 overflow-clip focus:outline-none">
        {railDocked && <aside aria-label="Comic workspace navigation" data-persistent-stage-navigation className={cx('min-h-0 shrink-0 border-r border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]', navigationExpanded ? 'w-56' : 'w-14')}>
          {/* Where the open panel is a sheet, the sheet's panel is the one the header's toggle opens (PANEL_ID). */}
          {sidePanel(!navigationExpanded, false, navigationOverlay ? `${PANEL_ID}-rail` : PANEL_ID)}
        </aside>}
        <div className="flex min-h-0 min-w-0 flex-1 overflow-clip">
          <StudioLayout ff={ff} chat={chat} board={board} view={view} paneMode={paneMode} navItems={navItems} onBack={onBack} dock={dock} />
        </div>
      </main>

      {navigationOverlay && <SideSheet open={navigationOpen} onClose={() => setNavigationOpen(false)} label={PANEL_LABEL} title="Comic Studio" side="left" width={288} modal anchorRef={navigationButton}>
        {sidePanel(false, true)}
      </SideSheet>}

      <AdaptiveSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        label="Comic settings"
        title="Comic settings"
        presentation="side"
        panel
        modal
        detents={['full']}
        sideWidth={420}
      >
        <div className="px-5 py-5">
          <SettingsPanel doc={doc} patch={studio.patch} caps={studio.caps} byok={studio.byok} studio={studio} accountId={user?.id} />
        </div>
      </AdaptiveSheet>

      <StudioGuideSheet
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        facts={facts}
        voice={coach.voice}
        onGo={goToStage}
        coach={coach.firstComic ? coach : null}
      />

      {phone && (
        <DirectorSheet
          studio={askStudio}
          open={askOpen}
          onClose={() => setAskOpen(false)}
          detent={askDetent}
          onDetent={setAskDetent}
          composerRef={askComposer}
        />
      )}

      {readerOpen && (
        <SlotBoundary id="reader" kind="reader" onError={readerFailed}>
          <Suspense
            fallback={
              <div role="status" aria-label="Opening the reader" className="fixed inset-0 z-[80] grid place-items-center bg-[var(--ds-reader-room,#0e0d0c)] text-[13px] text-white/70">
                Opening the reader…
              </div>
            }
          >
            <ImmersiveReader doc={doc} urlFor={studio.urlFor} intro onExit={() => setReaderOpen(false)} onImageError={onReaderImageError} />
          </Suspense>
        </SlotBoundary>
      )}
    </div>
    </EditorCoachTipContext.Provider>
  );
};

export const ComicStudio: React.FC<WorkspaceProps & LookRequest & { projectId: string }> = ({ projectId, onBack, panel, initialIdea, onInitialIdeaConsumed, initialLook, onInitialLookConsumed }) => {
  // The shell fills this with the per-message hint source; useStudio reads it when a message or an action starts.
  const hintSource = useRef<StudioHintSource | null>(null);
  const studio = useStudio(projectId, { hint: (input) => hintSource.current?.(input) });
  // The message box opens with a new comic's first idea (App's), else the notes the assistant saved for this comic's
  // Director (services/assistantStory.ts). Both only prefill; the notes are forgotten once a message from the box goes.
  const { user } = useAuth();
  const directorNotes = useDirectorSeed(user?.id, projectId);
  const consumeDirectorNotes = useConsumeDirectorSeed(user?.id, projectId);
  const seed = initialIdea ?? directorNotes;
  const seedConsumed = useCallback((id: string) => {
    onInitialIdeaConsumed?.(id);
    consumeDirectorNotes(id);
  }, [onInitialIdeaConsumed, consumeDirectorNotes]);
  // Held from the first render (App forgets its request once the adoption is asked for; the Undo toast stays).
  const [lookKey] = useState(initialLook);
  // A new project starts with a fresh shell (chat view, closed sheets). Its message boxes open on this comic's draft for
  // this account (services/composerDrafts.ts): empty for a new comic, the words left behind for one opened before.
  return (
    <DraftOwnerContext.Provider value={identityKey(user?.id)}>
      {/* The comic list App already holds, for "Use a look from…" (style/useAdopt.tsx): never fetched again. */}
      <SourceProjectsContext.Provider value={panel?.projects ?? null}>
        <ComicStudioShell key={projectId} studio={studio} onBack={onBack} panel={panel} initialIdea={seed} onInitialIdeaConsumed={seedConsumed} hintSource={hintSource} />
        {lookKey && <PendingLookAdopt studio={studio} lookKey={lookKey} onDone={onInitialLookConsumed} />}
      </SourceProjectsContext.Provider>
    </DraftOwnerContext.Provider>
  );
};

export default ComicStudio;
