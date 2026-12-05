// "Read the plan" (dr-storyboard): the owner reads the whole book in the real reader before it is drawn.
//
// The host of the reader's Storyboard mode, opened only from the owner's studio (the Read tab, on an `open_reader
// { storyboard: true }` request): ImmersiveReader with every page in page order, drawn pages as their art and planned
// pages as their plan (StoryboardPage), and three owner-only parts of its own:
//   - the panel sheet: a tapped panel caption shows that panel's beat and lines, and "Change this panel" puts
//     "Page 3, panel 2: " in the message box (composeInStudio, after any draft) and closes the reader so the box is in
//     view; changing the plan is free. Escape closes the sheet first; focus goes back to the caption;
//   - the last page (StoryboardEnd): what drawing the rest costs, ONE estimate (PlanCard's estimatePlanRender: the
//     server gate's own quote for a Render all, at the person's PriceBook), and the normal Approve, ink on the paper with
//     no colour. Governed people see a share of their usage, never dollars (useCostFormat). Nothing is spent until that
//     tap, which binds its quote (quotedUsd);
//   - no download, no Table read, no cover intro: there is nothing finished to save or flag yet.
// Free: nothing here calls a model, and the reader asks the server for nothing a drawn page would not.

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, PenLine, RotateCcw, X } from 'lucide-react';
import type { ComicDoc, Line, Page } from '../../../shared/comic/doc';
import { FONT_DISPLAY, RADIUS_PANEL, RADIUS_ROUND, Z } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { heldBackPages } from '../board/boardModel';
import { useCostFormat } from '../conversation/cost';
import { composeInStudio } from '../conversation/composerBus';
import { estimatePlanRender } from '../conversation/cards/PlanCard';
import { useAction, useStudioSequenceGuard } from '../conversation/cards/useAction';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { END_CARD_RECIPES } from '../immersive/EndCard';
import { ImmersiveReader, type StoryboardMode } from '../immersive/ImmersiveReader';
import { HudButton } from '../immersive/ReaderHud';
import { useFormFactor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { useStudioPrices } from '../usage/useStudioPrices';
import { StoryboardPage } from './StoryboardPage';
import { panelBeat, panelPrompt, storyboardCounts, type StoryboardPanelRef } from './storyboardModel';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isBusy = (p: Page) => p.render.status === 'queued' || p.render.status === 'rendering';

/** The studio a storyboard needs: the doc and the actions (the live controller, or a gallery or QA fake). */
export type StoryboardStudio = Pick<StudioController, 'doc' | 'error' | 'act' | 'urlFor' | 'caps'> & { byok?: boolean };

// ── The last page: the estimate and the normal Approve ───────────────────────

/** What the last page offers (pure, so a test can read every case). */
export type StoryboardEndState =
  /** An approval is already open in the studio: its Approve is the one, so no second price here. */
  | { kind: 'waiting' }
  /** Pages to draw: the one estimate and the Approve (a draft plan) or the Draw (an approved one). */
  | { kind: 'draw'; draft: boolean; usd: number; pages: number; sheets: number; drawing: number; held: string }
  /** Nothing to start: pages are drawing now. */
  | { kind: 'drawing'; drawing: number }
  /** Only pages the plan check holds back are left (too many words for their panels): fixed in the studio, free. */
  | { kind: 'held'; held: string }
  /** Every planned page is drawn. */
  | { kind: 'done' };

export const storyboardEndState = (doc: ComicDoc, byok: boolean, prices?: Parameters<typeof estimatePlanRender>[2]): StoryboardEndState => {
  if (doc.gate?.status === 'open') return { kind: 'waiting' };
  const { pages, sheets, heldBack, estimate } = estimatePlanRender(doc, byok, prices);
  const held = heldBackPages(doc, heldBack.map((p) => p.id)).sentence;
  const drawing = doc.pages.filter(isBusy).length;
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

  let body: React.ReactNode;
  if (state.kind === 'waiting') {
    body = <p className="max-w-[26rem] text-[14px]">Waiting for your OK in the studio. Its Approve shows what drawing costs.</p>;
  } else if (state.kind === 'draw') {
    // The normal Approve: the plan's approval, then the draw at the price shown (the plan card's own sequence).
    const approve = (usd: number) =>
      state.draft ? run('approve', { type: 'approve_plan' }, { type: 'render_pages', quotedUsd: usd }) : run('render', { type: 'render_pages', quotedUsd: usd });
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
        <p className="max-w-[26rem] text-[12px] text-[var(--ds-reader-ink-soft)] [overflow-wrap:anywhere]">
          {[state.draft ? 'Nothing is drawn until you approve.' : '', state.drawing ? `${plural(state.drawing, 'page')} drawing now.` : '', state.held ? `${state.held}.` : '']
            .filter(Boolean)
            .join(' ')}
        </p>
      </>
    );
  } else if (state.kind === 'drawing') {
    body = <p className="max-w-[26rem] text-[14px]">Drawing {plural(state.drawing, 'page')}. Each one appears in this book as it finishes.</p>;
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
}

export const StoryboardPanelSheet: React.FC<PanelSheetProps> = ({ doc, panelRef, compact, onClose, onChange }) => {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const page = doc.pages.find((p) => p.id === panelRef.pageId);
  const panel = page?.panels[panelRef.panelIndex];
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, [panelRef]);
  const title = `Page ${panelRef.pageN}, panel ${panelRef.panelN}`;
  const lines = (panel?.lines ?? []).filter((l) => l.text.trim());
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
        <p className="text-[14px] italic leading-snug [overflow-wrap:anywhere]">{panelBeat(panel)}</p>
        {lines.length > 0 ? (
          <ul className="mt-2 space-y-1 text-[13px] leading-snug">
            {lines.map((l) => (
              <li key={l.id} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{lineLabel(doc, l)}:</span> <span dir="auto">{l.text}</span>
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
        <p className="mt-2 text-[12px] leading-snug text-[var(--ds-reader-hud-muted)]">Write the change after “{panelPrompt(panelRef).trim()}” in your message. Changing the plan is free.</p>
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
}

export const StoryboardReader: React.FC<StoryboardReaderProps> = ({ studio, doc, language, onExit, onReadDrawn }) => {
  const compact = useFormFactor().widthClass === 'compact';
  const [sheet, setSheet] = useState<{ ref: StoryboardPanelRef; opener: HTMLElement } | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const closeSheet = useCallback(() => {
    const opener = sheetRef.current?.opener;
    setSheet(null);
    // Focus goes back to the caption that opened the sheet (still on the page unless the page was drawn meanwhile).
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, []);
  // "Change this panel": the reader closes first (it gives focus back to what opened it), then the words go to the
  // message box, which takes the focus and shows itself.
  const changePanel = useCallback(
    (ref: StoryboardPanelRef) => {
      setSheet(null);
      onExit();
      window.setTimeout(() => composeInStudio({ text: panelPrompt(ref), focus: true }), 0);
    },
    [onExit]
  );
  // A page drawn or removed meanwhile closes its sheet (the panel it named is no longer a plan).
  const sheetPage = sheet ? doc.pages.find((p) => p.id === sheet.ref.pageId) : undefined;
  const sheetGone = !!sheet && (!sheetPage || !sheetPage.panels[sheet.ref.panelIndex]);
  useEffect(() => {
    if (sheetGone) setSheet(null);
  }, [sheetGone]);

  const mode = useMemo<StoryboardMode>(
    () => ({
      Page: StoryboardPage,
      onPanel: (ref, opener) => setSheet({ ref, opener }),
      end: ({ active, dense, readAgain }) => (
        <StoryboardEnd studio={studio} doc={doc} active={active} dense={dense} onReadAgain={readAgain} onExit={onExit} onReadDrawn={onReadDrawn} />
      ),
      overlay: sheet && !sheetGone ? <StoryboardPanelSheet doc={doc} panelRef={sheet.ref} compact={compact} onClose={closeSheet} onChange={changePanel} /> : undefined
    }),
    [studio, doc, onExit, onReadDrawn, sheet, sheetGone, compact, closeSheet, changePanel]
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
    />
  );
};

export default StoryboardReader;
