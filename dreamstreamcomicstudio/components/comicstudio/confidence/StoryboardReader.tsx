// "Read the plan" (dr-storyboard): the owner reads the whole book in the real reader before it is drawn.
//
// The host of the reader's Storyboard mode, opened only from the owner's studio (the Read tab, on an `open_reader
// { storyboard: true }` request): ImmersiveReader with every page in page order, drawn pages as their art and planned
// pages as their plan (StoryboardPage), and three owner-only parts of its own:
//   - the panel sheet: a tapped panel caption shows that panel's beat and lines, and "Change this panel" puts
//     "Page 3, panel 2: " in the message box (composeInStudio, after any draft) and closes the reader so the box is in
//     view; changing the plan is free. "Direct this panel" (VIS-1, where the studio's controller is at hand) opens the
//     Panel sheet in the same place: camera, mood and people as pictures, every pick a free edit of the plan. Escape
//     closes the sheet first; focus goes back to the caption;
//   - the last page (StoryboardEnd): what drawing the rest costs, ONE estimate (PlanCard's estimatePlanRender: the
//     server gate's own quote for a Render all, at the person's PriceBook), and the normal Approve, ink on the paper with
//     no colour. Governed people see a share of their usage, never dollars (useCostFormat). Nothing is spent until that
//     tap, which binds its quote (quotedUsd);
//   - no download, no Table read, no cover intro: there is nothing finished to save or flag yet.
// Free: nothing here calls a model, and the reader asks the server for nothing a drawn page would not.

import React, { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, Clapperboard, PenLine, RotateCcw, X } from 'lucide-react';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import type { ComicDoc, Line } from '../../../shared/comic/doc';
import { youngPersonIn } from '../../../shared/comic/voiceDoc';
import { isPlanLive } from '../../../shared/comic/workPlan';
import { FONT_DISPLAY, RADIUS_PANEL, RADIUS_ROUND, Z } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { heldBackPages, isBusy, openPageRenderGate, plural } from '../board/boardModel';
import { useCostFormat } from '../conversation/cost';
import { composeInStudio } from '../conversation/composerBus';
import { estimatePlanRender } from '../conversation/cards/PlanCard';
import { useAction, useStudioSequenceGuard } from '../conversation/cards/useAction';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { END_CARD_RECIPES } from '../immersive/EndCard';
import { ImmersiveReader, type ImmersiveReaderProps, type StoryboardMode } from '../immersive/ImmersiveReader';
import { HudButton } from '../immersive/ReaderHud';
import { useFormFactor } from '../mobile/useFormFactor';
import { hasReadablePage } from '../reader/readerModel';
import type { StudioController } from '../types';
import { creditWords } from '../usage/CreditCard';
import { useStudioPrices } from '../usage/useStudioPrices';
import { StoryboardPage } from './StoryboardPage';
import { panelBeat, panelPrompt, panelRefOf, storyboardCounts, type StoryboardPanelRef } from './storyboardModel';

// VIS-1: the Panel sheet's body, loaded only when someone directs a panel from the storyboard.
const DirectPanel = React.lazy(() => import('../layout/direct/DirectPanel'));

/** Pages drawing now (queued or rendering). */
const busyPages = (doc: Pick<ComicDoc, 'pages'>): number => doc.pages.filter((p) => isBusy(p.render)).length;

/** The studio a storyboard needs: the doc and the actions (the live controller, or a gallery or QA fake). */
export type StoryboardStudio = Pick<StudioController, 'doc' | 'error' | 'act' | 'urlFor' | 'caps'> & { byok?: boolean };

// ── The last page: the estimate and the normal Approve ───────────────────────

/** What the last page offers (pure, so a test can read every case). */
export type StoryboardEndState =
  /**
   * An approval to draw pages is already open in the studio, or a plan of work is offered or paused (the Book card's
   * Make it!, the plan card's Approve or Resume): that is the one Approve, so no second price here.
   */
  | { kind: 'waiting' }
  /** Pages to draw: the one estimate and the Approve (a draft plan) or the Draw (an approved one). */
  | { kind: 'draw'; draft: boolean; usd: number; pages: number; sheets: number; drawing: number; held: string }
  /** Nothing to start: pages are drawing now, or a running plan of work draws them next (`drawing` may be 0 then). */
  | { kind: 'drawing'; drawing: number }
  /** Only pages the plan check holds back are left (too many words for their panels): fixed in the studio, free. */
  | { kind: 'held'; held: string }
  /** Every planned page is drawn. */
  | { kind: 'done' };

export const storyboardEndState = (doc: ComicDoc, byok: boolean, prices?: Parameters<typeof estimatePlanRender>[2]): StoryboardEndState => {
  // An approval that draws pages holds this Approve back (the Pages tab's rule): one for a translation, a cover or an
  // edit draws none of these pages, and the server starts this draw beside it. So does a plan of work that is the
  // comic's open business (shared/comic/workPlan.ts isPlanLive): offered or paused, its card's Approve (the Book card's
  // Make it!) or Resume is the one spend, priced once; running, it draws these pages itself. A plan step never opens a
  // gate, so the gate alone would miss it.
  const plan = doc.workPlan;
  if (openPageRenderGate(doc) || (isPlanLive(plan) && plan?.status !== 'running')) return { kind: 'waiting' };
  const running = isPlanLive(plan);
  const { pages, sheets, heldBack, estimate } = estimatePlanRender(doc, byok, prices);
  const held = heldBackPages(doc, heldBack.map((p) => p.id)).sentence;
  const drawing = busyPages(doc);
  if (pages.length && running) return { kind: 'drawing', drawing };
  if (pages.length) return { kind: 'draw', draft: doc.planStatus !== 'approved', usd: estimate.usd, pages: pages.length, sheets: sheets.length, drawing, held };
  if (drawing) return { kind: 'drawing', drawing };
  if (held) return { kind: 'held', held };
  return { kind: 'done' };
};

/** The Approve's words: the ones the plan card and the Pages tab use for the same spend. */
export const storyboardApproveLabel = (s: Extract<StoryboardEndState, { kind: 'draw' }>): string => {
  const what = `${plural(s.pages, 'page')}${s.sheets ? ` + ${plural(s.sheets, 'sheet')}` : ''}`;
  if (!s.draft) return `Draw ${what}`;
  return s.held ? `Approve & render ${what}` : 'Approve & render all';
};

/** What the studio held when the Approve was tapped, and whether the tap's sequence ran to its end. */
export interface StoryboardTap {
  /** doc.conversation.length at the tap: what the tap posted comes after it. */
  from: number;
  /** studio.error at the tap. */
  error: string | null;
  /** Pages drawing at the tap. */
  drawing: number;
  /** The sequence ran to its last step (useAction's `run`); false: it stopped or threw. */
  ok: boolean;
}

/** When the tap started nothing and nothing else says why. */
export const STORYBOARD_NOT_STARTED = 'Not started: nothing was drawn and nothing was spent. Try again in a moment.';

/**
 * Why an Approve on the storyboard's last page started nothing, in the words the studio shows behind the reader: the
 * credit card's own words (the person's terms: a share of the usage for governed people, "Ask a grown-up for more" for
 * a young creator), a refusal notice, or the studio's error. Null when the tap started drawing or opened an approval
 * (the page then waits on it), or when nothing came back yet. Pure.
 */
export const storyboardRefusal = (
  doc: Pick<ComicDoc, 'conversation' | 'pages'>,
  tap: StoryboardTap,
  now: { error: string | null; young: boolean; at?: number }
): string | null => {
  if (busyPages(doc) > tap.drawing) return null;
  const since = doc.conversation.slice(tap.from);
  if (since.some((m) => m.cards?.some((c) => c.type === 'gate'))) return null;
  for (const m of [...since].reverse()) {
    if (m.role !== 'assistant') continue;
    for (const card of m.cards ?? []) {
      if (card.type === 'credit') {
        const w = creditWords(card, now.at ?? Date.now(), { young: now.young });
        return `${w.title}. ${w.body}`;
      }
      if (card.type === 'notice' && (card.tone === 'error' || card.tone === 'warn') && card.text.trim()) return card.text.trim();
    }
  }
  if (now.error && now.error !== tap.error) return `Not started. ${now.error.trim()}`;
  return tap.ok ? null : STORYBOARD_NOT_STARTED;
};

interface StoryboardEndProps {
  studio: StoryboardStudio;
  doc: ComicDoc;
  active: boolean;
  dense: boolean;
  onReadAgain(): void;
  onExit(): void;
  /** Every planned page is drawn: leave the storyboard for the normal reader. */
  onReadDrawn(): void;
  /** The Gallery and QA: quote at the built-in prices and read no price sheet from the server. */
  fixedPrices?: boolean;
}

export const StoryboardEnd: React.FC<StoryboardEndProps> = ({ studio, doc, active, dense, onReadAgain, onExit, onReadDrawn, fixedPrices }) => {
  const byok = !!(studio.byok ?? studio.caps?.byok);
  const cost = useCostFormat({ byok, caps: studio.caps });
  const prices = useStudioPrices(fixedPrices ? null : studio);
  // "Approve & render all" stops after the approval if it did not go through, or if it opened an approval.
  const guard = useStudioSequenceGuard(studio);
  const { run, isPending } = useAction(studio.act, { guard });
  const state = storyboardEndState(doc, byok, prices);
  const counts = storyboardCounts(doc);
  const heading = useRef<HTMLHeadingElement>(null);
  const priceId = useId();
  useEffect(() => {
    if (active) heading.current?.focus({ preventScroll: true });
  }, [active]);
  const starting = isPending('approve') || isPending('render');
  const { filled: FILLED, ghost: GHOST } = END_CARD_RECIPES;

  // A tap that starts nothing (not enough usage left, a refusal, an error) says why HERE: the studio's card and error
  // banner sit behind the full-screen reader. Read once the tap's sequence has finished and its messages are in.
  const [tap, setTap] = useState<StoryboardTap | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalRef = useRef<HTMLParagraphElement>(null);
  // A young creator reads the credit card's "Ask a grown-up for more" (the card's own rule, CreditCardView).
  const youngCreator = youngCreatorOf(studio.caps);
  const young = useMemo(() => youngPersonIn(youngCreator, doc), [youngCreator, doc]);
  const studioError = studio.error ?? null;
  useEffect(() => {
    if (!tap) return;
    setTap(null);
    setRefusal(storyboardRefusal(doc, tap, { error: studioError, young }));
  }, [tap, doc, studioError, young]);
  useEffect(() => {
    if (refusal) refusalRef.current?.focus({ preventScroll: true });
  }, [refusal]);
  // Words for the last tap only while there is still something to approve here.
  const shownRefusal = state.kind === 'draw' ? refusal : null;

  let body: React.ReactNode;
  if (state.kind === 'waiting') {
    body = <p className="max-w-[26rem] text-[14px]">Waiting for your OK in the studio. Its Approve shows what drawing costs.</p>;
  } else if (state.kind === 'draw') {
    // The normal Approve: the plan's approval, then the draw at the price shown (the plan card's own sequence).
    const approve = async (usd: number) => {
      const at = { from: doc.conversation.length, error: studioError, drawing: busyPages(doc) };
      setRefusal(null);
      const ok = await (state.draft
        ? run('approve', { type: 'approve_plan' }, { type: 'render_pages', quotedUsd: usd })
        : run('render', { type: 'render_pages', quotedUsd: usd }));
      setTap({ ...at, ok });
    };
    body = (
      <>
        <p id={priceId} className="max-w-[26rem] text-[14px] tabular-nums [overflow-wrap:anywhere]" data-testid="storyboard-estimate">
          Drawing {state.pages === counts.undrawn && !state.sheets ? 'the rest' : `${plural(state.pages, 'page')}${state.sheets ? ` + ${plural(state.sheets, 'character sheet')}` : ''}`}:{' '}
          <span className="font-semibold">{cost.approx(state.usd)}</span>
        </p>
        <button
          type="button"
          className={cn(FILLED, 'disabled:opacity-50')}
          aria-describedby={priceId}
          disabled={starting}
          aria-busy={starting || undefined}
          data-primary=""
          onClick={() => void approve(state.usd)}
        >
          {storyboardApproveLabel(state)}
        </button>
        {shownRefusal ? (
          // Ink, never a colour: what stopped it, in the studio card's own words, and the way back to that card.
          <p
            ref={refusalRef}
            tabIndex={-1}
            className="max-w-[26rem] text-[13px] font-medium leading-snug outline-none [overflow-wrap:anywhere]"
            data-testid="storyboard-refusal"
          >
            {shownRefusal}
          </p>
        ) : (
          <p className="max-w-[26rem] text-[12px] text-[var(--ds-reader-ink-soft)] [overflow-wrap:anywhere]">
            {[state.draft ? 'Nothing is drawn until you approve.' : '', state.drawing ? `${plural(state.drawing, 'page')} drawing now.` : '', state.held ? `${state.held}.` : '']
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
      </>
    );
  } else if (state.kind === 'drawing') {
    body = (
      <p className="max-w-[26rem] text-[14px]">
        {state.drawing ? `Drawing ${plural(state.drawing, 'page')}.` : 'Your plan is under way in the studio.'} Each page appears in this book as it finishes.
      </p>
    );
  } else if (state.kind === 'held') {
    body = <p className="max-w-[26rem] text-[14px] [overflow-wrap:anywhere]">{state.held}. Fit the words in the studio, free, then draw {state.held.includes(' are ') ? 'them' : 'it'}.</p>;
  } else {
    body = (
      <>
        <p className="max-w-[26rem] text-[14px]">Every planned page is drawn.</p>
        <button type="button" className={FILLED} data-primary="" onClick={onReadDrawn}>
          <BookOpen className="h-4 w-4" aria-hidden /> Read it
        </button>
      </>
    );
  }

  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain text-[var(--ds-reader-ink)]" style={{ containerType: 'inline-size' }} data-testid="storyboard-end" lang="en" dir="ltr">
      <div className={cn('flex min-h-full flex-col items-center justify-center px-[8%] py-[8%] text-center', dense ? 'gap-2' : 'gap-3')}>
        <p className="text-[13px] font-medium text-[var(--ds-reader-ink-soft)]">Storyboard</p>
        <h2 ref={heading} tabIndex={-1} className={cn(FONT_DISPLAY, 'font-semibold tracking-[-0.02em] outline-none')} style={{ fontSize: dense ? 'clamp(24px, 8cqw, 36px)' : 'clamp(30px, 8cqw, 48px)', lineHeight: 1.05 }}>
          That’s the plan
        </h2>
        <p className="text-[13px] tabular-nums text-[var(--ds-reader-ink-soft)]">
          {counts.drawn} of {plural(counts.pages, 'page')} drawn{counts.undrawn ? ` · ${counts.undrawn} not drawn yet` : ''}
        </p>
        {body}
        <div className="mt-1 flex max-w-full flex-wrap justify-center gap-1">
          <button type="button" className={GHOST} onClick={onReadAgain}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Read from the start
          </button>
          <button type="button" className={GHOST} onClick={onExit}>
            Back to the studio
          </button>
        </div>
      </div>
    </div>
  );
};

// ── The panel sheet ──────────────────────────────────────────────────────────

const lineLabel = (doc: ComicDoc, line: Line): string => {
  if (line.kind === 'caption') return 'Caption';
  if (line.kind === 'sfx') return 'Sound';
  const name = (line.speakerId && doc.cast.find((c) => c.id === line.speakerId)?.name) || 'Someone';
  if (line.kind === 'thought') return `${name} (thinking)`;
  if (line.kind === 'whisper') return `${name} (whispering)`;
  if (line.kind === 'shout') return `${name} (shouting)`;
  return name;
};

interface PanelSheetProps {
  doc: ComicDoc;
  panelRef: StoryboardPanelRef;
  compact: boolean;
  onClose(): void;
  onChange(ref: StoryboardPanelRef): void;
  /** "Direct this panel" (VIS-1): open the Panel sheet here. Absent where no studio controller is at hand. */
  onDirect?: (ref: StoryboardPanelRef) => void;
  /**
   * Take the focus when it opens (default): a tapped caption opened it. The Gallery shows one open without a tap, so it
   * passes false and the focus stays where the person is.
   */
  focusOnOpen?: boolean;
}

export const StoryboardPanelSheet: React.FC<PanelSheetProps> = ({ doc, panelRef, compact, onClose, onChange, onDirect, focusOnOpen = true }) => {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const page = doc.pages.find((p) => p.id === panelRef.pageId);
  const panel = page?.panels[panelRef.panelIndex];
  useEffect(() => {
    if (focusOnOpen) box.current?.focus({ preventScroll: true });
  }, [panelRef, focusOnOpen]);
  const title = `Page ${panelRef.pageN}, panel ${panelRef.panelN}`;
  const lines = (panel?.lines ?? []).filter((l) => l.text.trim());
  // The sheet's own words are English; the story's words (the beat, the lines) are the comic's, and say so, so a
  // screen reader reads them in the comic's voice. Their direction follows their own script (dir="auto"): a
  // right-to-left comic's words lay out right to left, and a beat written in English beside them stays left to right.
  const storyLang = doc.format.language || 'en';
  const hasBeat = !!panel?.action?.trim();
  return (
    <>
      {/* A tap outside closes the sheet (and never turns the page). */}
      <div aria-hidden className={cn('absolute inset-0', Z.scrim)} data-no-turn onClick={onClose} />
      <div
        ref={box}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        tabIndex={-1}
        lang="en"
        dir="ltr"
        data-no-turn
        data-testid="storyboard-panel-sheet"
        // Escape closes the sheet first (not the reader); arrows stay with the sheet, so the page under it never turns.
        onKeyDown={(e) => {
          if (e.key === 'Tab') return;
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        className={cn(
          'pointer-events-auto absolute overflow-y-auto overscroll-contain bg-[var(--ds-reader-panel)] p-4 text-[var(--ds-reader-hud-ink)] shadow-lg outline-none backdrop-blur-xl',
          RADIUS_PANEL,
          Z.sheet,
          compact
            ? 'inset-x-[max(8px,var(--sa-left))] bottom-[max(8px,var(--sa-bottom))] max-h-[min(70vh,calc(100%-24px))]'
            : 'bottom-[calc(max(12px,var(--sa-bottom))+72px)] left-1/2 max-h-[calc(100%-120px)] w-[min(400px,calc(100%-24px))] -translate-x-1/2'
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-[15px] font-semibold">
            {title}
          </h2>
          <HudButton label="Close" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden />
          </HudButton>
        </div>
        <p className="text-[14px] italic leading-snug [overflow-wrap:anywhere]" {...(hasBeat ? { lang: storyLang, dir: 'auto' } : {})}>
          {panelBeat(panel)}
        </p>
        {lines.length > 0 ? (
          <ul className="mt-2 space-y-1 text-[13px] leading-snug">
            {lines.map((l) => (
              <li key={l.id} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{lineLabel(doc, l)}:</span>{' '}
                <span lang={storyLang} dir="auto">
                  {l.text}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[13px] text-[var(--ds-reader-hud-muted)]">No lines in this panel.</p>
        )}
        <button
          type="button"
          onClick={() => onChange(panelRef)}
          data-testid="storyboard-change-panel"
          className={cn(
            'press mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 text-[14px] font-medium outline-none transition-opacity hover:opacity-90',
            'bg-[var(--ds-reader-hud-ink)] text-[var(--ds-reader-hud-inverse)] focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-reader-panel)]',
            RADIUS_ROUND
          )}
        >
          <PenLine className="h-4 w-4" aria-hidden /> Change this panel
        </button>
        {onDirect && (
          <button
            type="button"
            onClick={() => onDirect(panelRef)}
            data-testid="storyboard-direct-panel"
            className={cn(
              'press mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 border border-[var(--ds-reader-hud-ink)] bg-transparent px-4 text-[14px] font-medium text-[var(--ds-reader-hud-ink)] outline-none transition-opacity hover:opacity-90',
              'focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-reader-panel)]',
              RADIUS_ROUND
            )}
          >
            <Clapperboard className="h-4 w-4" aria-hidden /> Direct this panel
          </button>
        )}
        <p className="mt-2 text-[12px] leading-snug text-[var(--ds-reader-hud-muted)]">
          Write the change after “{panelPrompt(panelRef).trim()}” in your message{onDirect ? ', or direct it with pictures' : ''}. Changing the plan is free.
        </p>
      </div>
    </>
  );
};

/**
 * The Panel sheet over the storyboard (VIS-1): drawn inside the reader like the panel sheet, so its keys never turn the
 * page and Tab stays in the reader. Every pick on a planned panel is a free edit of the plan.
 */
const StoryboardDirectSheet: React.FC<{
  studio: StudioController;
  pageId: string;
  panelId: string;
  compact: boolean;
  onPanel(panelId: string): void;
  onClose(): void;
}> = ({ studio, pageId, panelId, compact, onPanel, onClose }) => {
  const n = studio.doc?.pages.find((p) => p.id === pageId)?.panels.find((p) => p.id === panelId)?.n;
  return (
    <>
      <div aria-hidden className={cn('absolute inset-0', Z.scrim)} data-no-turn onClick={onClose} />
      <div
        role="dialog"
        aria-modal="false"
        aria-label={n ? `Panel ${n}` : 'A panel'}
        lang="en"
        dir="ltr"
        data-no-turn
        data-testid="storyboard-direct-sheet"
        onKeyDown={(e) => {
          if (e.key === 'Tab') return;
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        className={cn(
          'pointer-events-auto absolute overflow-y-auto overscroll-contain bg-[var(--ds-surface-strong)] text-[var(--ds-ink)] shadow-lg outline-none',
          RADIUS_PANEL,
          Z.sheet,
          compact
            ? 'inset-x-[max(8px,var(--sa-left))] bottom-[max(8px,var(--sa-bottom))] max-h-[min(80vh,calc(100%-24px))]'
            : 'bottom-[calc(max(12px,var(--sa-bottom))+72px)] left-1/2 max-h-[calc(100%-120px)] w-[min(420px,calc(100%-24px))] -translate-x-1/2'
        )}
      >
        <Suspense fallback={<p className="m-0 p-4 text-[13px]">Opening the panel…</p>}>
          <DirectPanel studio={studio} pageId={pageId} panelId={panelId} onPanel={onPanel} onClose={onClose} autoFocus />
        </Suspense>
      </div>
    </>
  );
};

// ── The host ─────────────────────────────────────────────────────────────────

export interface StoryboardReaderProps {
  studio: StoryboardStudio;
  doc: ComicDoc;
  /** The Read tab's language switch (the studio preview's editions). */
  language?: ReaderLanguageSlot;
  onExit(): void;
  /** Every planned page is drawn: leave the storyboard for the normal reader. */
  onReadDrawn(): void;
  /** The studio's own controller (VIS-1): the panel sheet offers "Direct this panel" with it. */
  directStudio?: StudioController;
  /** The owner's Table read (TR-1): flags, and the cast's recording when there is one (the reader plays it). */
  tableRead?: ImmersiveReaderProps['tableRead'];
  /** Open reading aloud (Listen on the Table read sheet while only the plan exists). */
  readAloudOnOpen?: boolean;
}

export const StoryboardReader: React.FC<StoryboardReaderProps> = ({ studio, doc, language, onExit, onReadDrawn, directStudio, tableRead, readAloudOnOpen }) => {
  const compact = useFormFactor().widthClass === 'compact';
  // `root`: the reader (it takes focus), for when the caption that opened the sheet is gone.
  const [sheet, setSheet] = useState<{ ref: StoryboardPanelRef; opener: HTMLElement; root: HTMLElement | null } | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  // "Direct this panel": the same place shows the Panel sheet instead of the beat and lines.
  const [directing, setDirecting] = useState(false);
  const closeSheet = useCallback(() => {
    const open = sheetRef.current;
    setSheet(null);
    setDirecting(false);
    // Focus goes back to the caption that opened the sheet; when that caption is gone (its page was drawn or removed
    // meanwhile), to the reader, so it never drops out of the reader to the page behind it.
    if (open?.opener.isConnected) open.opener.focus({ preventScroll: true });
    else if (open?.root?.isConnected) open.root.focus({ preventScroll: true });
  }, []);
  // "Change this panel": the reader closes first (it gives focus back to what opened it), then the words go to the
  // message box, which takes the focus and shows itself.
  const changePanel = useCallback(
    (ref: StoryboardPanelRef) => {
      setSheet(null);
      setDirecting(false);
      onExit();
      window.setTimeout(() => composeInStudio({ text: panelPrompt(ref), focus: true }), 0);
    },
    [onExit]
  );
  // A page drawn or removed meanwhile closes its sheet: the panel it named is no longer a plan, and changing it would no
  // longer be free (a drawn page changes by a paid redraw). The sheet is already off screen in this render; if the focus
  // was in it, it lands on the reader.
  const sheetPage = sheet ? doc.pages.find((p) => p.id === sheet.ref.pageId) : undefined;
  const sheetGone = !!sheet && (!sheetPage || !sheetPage.panels[sheet.ref.panelIndex] || hasReadablePage(sheetPage));
  useEffect(() => {
    if (!sheetGone) return;
    const open = sheetRef.current;
    setSheet(null);
    setDirecting(false);
    const active = typeof document === 'undefined' ? null : document.activeElement;
    if ((!active || active === document.body) && open?.root?.isConnected) open.root.focus({ preventScroll: true });
  }, [sheetGone]);

  const mode = useMemo<StoryboardMode>(
    () => ({
      Page: StoryboardPage,
      onPanel: (ref, opener) => {
        setDirecting(false);
        setSheet({ ref, opener, root: opener.closest<HTMLElement>('[data-reader-root]') });
      },
      end: ({ active, dense, readAgain }) => (
        <StoryboardEnd studio={studio} doc={doc} active={active} dense={dense} onReadAgain={readAgain} onExit={onExit} onReadDrawn={onReadDrawn} />
      ),
      overlay:
        sheet && !sheetGone && sheetPage ? (
          directing && directStudio ? (
            <StoryboardDirectSheet
              studio={directStudio}
              pageId={sheetPage.id}
              panelId={sheetPage.panels[sheet.ref.panelIndex].id}
              compact={compact}
              // Previous/next keep the sheet open on the same page's other panel (its caption is the one focus goes back to).
              onPanel={(id) => {
                const index = sheetPage.panels.findIndex((p) => p.id === id);
                if (index >= 0) setSheet((open) => (open ? { ...open, ref: panelRefOf(sheetPage, index) } : open));
              }}
              onClose={closeSheet}
            />
          ) : (
            <StoryboardPanelSheet
              doc={doc}
              panelRef={sheet.ref}
              compact={compact}
              onClose={closeSheet}
              onChange={changePanel}
              {...(directStudio ? { onDirect: () => setDirecting(true) } : {})}
            />
          )
        ) : undefined
    }),
    [studio, doc, onExit, onReadDrawn, sheet, sheetGone, sheetPage, compact, closeSheet, changePanel, directing, directStudio]
  );

  return (
    <ImmersiveReader
      doc={doc}
      urlFor={studio.urlFor}
      intro={false}
      allowDownload={false}
      {...(language ? { language } : {})}
      storyboard={mode}
      onExit={onExit}
      {...(tableRead ? { tableRead } : {})}
      {...(readAloudOnOpen ? { readAloudOnOpen: true } : {})}
    />
  );
};

export default StoryboardReader;
