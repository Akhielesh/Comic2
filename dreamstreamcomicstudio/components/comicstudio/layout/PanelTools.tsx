// One panel of the page, by hand (docs/features/page-compositions.md § The Layout panel): its size, its camera, its place
// on the page and its shape. Everything here is an edit the Director can also make in chat, through the same planner
// (shared/comic/structure/edit.ts), so a tap and a sentence are the same change with the same Undo.
//
//   • A page not drawn yet changes on the tap, free, with Undo.
//   • A drawn page shows the page before and after first, and what drawing it again costs. Nothing changes until the
//     person presses that button; a refused drawing puts the page back (changeThenDraw).
//
// Ink only: a price can sit in this panel. No timers, no requests of its own.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, ChevronLeft, ChevronRight, Expand, Maximize2, Merge, Minimize2, SplitSquareHorizontal, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import type { Page, Panel } from '../../../shared/comic/doc';
import { layoutAudienceOf, youngLayoutsFor } from '../../../shared/comic/composition/audience';
import { cellsOn } from '../../../shared/comic/composition/cells';
import { aspectValue } from '../../../shared/comic/composition/family';
import { directEdit } from '../../../shared/comic/direct/ops';
import { shotStep } from '../../../shared/comic/direct/vocab';
import { applyOps } from '../../../shared/comic/ops';
import { planPlaced, type PlacedEdit } from '../../../shared/comic/structure/edit';
import { structureViews } from '../../../shared/comic/structure/views';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { SHOT_LABEL } from '../board/boardModel';
import { GhostButton } from '../board/ui';
import { changeThenDraw, drawAnswered, structureOptionsFor, useEdits } from '../conversation/cards/structure/edits';
import { PageStage, STAGE_ART_WIDTH } from '../conversation/cards/structure/PageStage';
import type { StudioController } from '../types';
import { resizeChoice } from './layoutModel';

export interface PanelToolsProps {
  studio: StudioController;
  page: Page;
  /** The panel being changed, by its id: its number is its place, and most tools here change that. */
  panelId?: string;
  onPanelId: (id: string | undefined) => void;
  /** The page is drawing: everything waits. */
  busy?: boolean;
  /** Open this panel's camera, light and people beside the button that asked. */
  onDirect?: (panelId: string, anchor: HTMLElement) => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div role="group" aria-label={label} className="grid min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-2">
    <span className={cn('pt-1.5 text-[12px] coarse:pt-3', MUTED)} aria-hidden>
      {label}
    </span>
    <div className="flex min-w-0 flex-wrap gap-1.5">{children}</div>
  </div>
);

const Tool: React.FC<React.ComponentProps<typeof GhostButton>> = ({ className, ...rest }) => <GhostButton size="xs" className={cn('coarse:min-h-11', className)} {...rest} />;

/** A question put away because the page changed under it. */
const PANELS_MOVED = 'The panels on this page changed, so nothing was drawn. Pick the change again if you still want it.';

interface ChangeAskProps {
  studio: StudioController;
  edits: readonly PlacedEdit[];
  /** The page's panels, in order, when it was asked for. */
  order: string;
  words: string;
  busy: boolean;
  onDone: (note: string) => void;
  onNote: (note: string) => void;
}

const orderOf = (page: Pick<Page, 'panels'>): string => page.panels.map((p) => p.id).join(' ');

/** A change that needs a drawing, before it is made: the pages before and after, what it costs, and the one way to say yes. */
const ChangeAsk: React.FC<ChangeAskProps & { page: Page }> = ({ studio, page, edits, order, words, busy, onDone, onNote }) => {
  const doc = studio.doc!;
  const [working, setWorking] = useState(false);
  // It was asked about the panels as they were: the Director, or another tab, may move them before it is answered. (Its
  // own change moves them too, while it is working.)
  const moved = !working && orderOf(page) !== order;
  // How the last yes ended. A change that stayed though its drawing didn't start is what moved them, and it says so itself.
  const ended = useRef('');
  useEffect(() => {
    if (working) return;
    if (moved) onDone(ended.current || PANELS_MOVED);
    ended.current = '';
  }, [moved, working]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useEdits(studio, doc, edits);
  const plan = now.plan && now.plan.ok !== false ? now.plan : null;
  const views = useMemo(() => (plan ? structureViews(doc, applyOps(doc, plan.ops), plan) : null), [doc, plan]);
  if (!plan || !views) return <p className={cn('m-0 text-[12px]', MUTED)}>{now.plan?.ok === false ? now.plan.reason : ''}</p>;

  const artOf = (pageId: string) => {
    const asset = doc.pages.find((p) => p.id === pageId)?.render.asset;
    return asset?.path ? studio.urlFor(asset, { width: STAGE_ART_WIDTH }) : undefined;
  };
  const approve = async () => {
    if (working) return;
    setWorking(true);
    try {
      const out = await changeThenDraw(studio, doc, plan.ops, plan.draw, now.usd, words, now.latest);
      const said = out.words || 'Drawing the page again.';
      // With no answer the drawing may be running: the question closes, so nobody pays for it twice.
      if (drawAnswered(out.end)) onDone(said);
      else onNote((ended.current = said));
    } catch {
      onNote('That didn’t go through. Try again in a moment.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-3', RADIUS_CONTROL)} data-testid="panel-change-ask">
      <p className={cn('m-0 text-[13px] font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{words}?</p>
      <PageStage before={views.before} after={views.after} aspect={aspectValue(doc.format.pageAspect)} artOf={artOf} />
      <p className={cn('m-0 text-[12px] leading-snug', MUTED, WRAP_TEXT)}>
        {[...plan.notes, `${plan.draw.length === 1 ? 'The page is' : `${plan.draw.length} pages are`} drawn again. The drawing you have stays in Versions.`].join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton size="sm" busy={working} disabled={busy || working || studio.busy} onClick={() => void approve()} data-testid="panel-change-redraw" {...(now.spoken ? { 'aria-label': `Change it and redraw, ${now.spoken}` } : {})}>
          Change it and redraw{now.price ? ` · ${now.price}` : ''}
        </GhostButton>
        <GhostButton size="sm" disabled={working} onClick={() => onDone('')}>
          Keep it as it is
        </GhostButton>
      </div>
    </div>
  );
};

export const PanelTools: React.FC<PanelToolsProps> = ({ studio, page, panelId, onPanelId, busy = false, onDirect }) => {
  const doc = studio.doc!;
  const [swapping, setSwapping] = useState(false);
  const [splitting, setSplitting] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ edits: PlacedEdit[]; words: string; order: string } | null>(null);
  const [note, setNote] = useState('');
  const splitId = useId();
  const panel = page.panels.find((p) => p.id === panelId);
  const last = page.panels.length;

  // Another panel, or another page: what was half asked for belongs to the one before.
  const at = `${page.id}:${panel?.id ?? ''}`;
  useEffect(() => {
    setSwapping(false);
    setSplitting(null);
    setAsked(null);
  }, [at]);

  const kids = youngLayoutsFor(doc, studio.caps);
  const calm = layoutAudienceOf(doc, studio.caps);
  const cells = cellsOn(doc, studio.caps);
  const sizes = useMemo(() => {
    if (!panel) return { bigger: null, smaller: null };
    const i = page.panels.indexOf(panel);
    return { bigger: resizeChoice(doc, page, i, 'bigger', { kids, calm, cells }), smaller: resizeChoice(doc, page, i, 'smaller', { kids, calm, cells }) };
  }, [doc, page, panel, kids, calm, cells]);

  if (!last) return null;

  /** Free edits happen now; one that needs a drawing is shown first, with its price. */
  const propose = (edits: PlacedEdit[], own?: { ask: string; done: string }) => {
    setNote('');
    setSwapping(false);
    setSplitting(null);
    const plan = planPlaced(doc, edits, structureOptionsFor(doc, studio.caps));
    if (plan.ok === false) {
      setAsked(null);
      setNote(plan.reason);
      return;
    }
    if (plan.draw.length) {
      setAsked({ edits, words: own?.ask ?? plan.ask, order: orderOf(page) });
      return;
    }
    setAsked(null);
    setNote([own?.done ?? plan.note, ...plan.notes].join(' '));
    void studio.patch(plan.ops, { label: own?.ask ?? plan.ask, onFailed: () => setNote('That didn’t save. Try again.') });
  };

  /** Size is a layout underneath; what was asked for, and what is said back, is the panel. */
  const resize = (dir: 'bigger' | 'smaller') => {
    const to = sizes[dir];
    if (!to || !panel) return;
    propose([{ do: 'set_layout', pageId: page.id, layout: to.entry.id, ...(to.params ? { params: to.params } : {}), by: 'person' }], {
      ask: `Make panel ${panel.n} ${dir}`,
      done: `Panel ${panel.n} is ${dir}.`
    });
  };

  const shoot = (p: Panel, step: 1 | -1) => {
    const shot = shotStep(p.shot, step);
    if (!shot) return;
    const edit = directEdit(doc, { pageId: page.id, panelId: p.id }, { kind: 'shot', shot });
    if (edit.ok === false) return setNote(edit.reason);
    setNote(edit.cost === 'redraw' ? `${edit.label}. Redraw the page to see it.` : `${edit.label}.`);
    void studio.patch(edit.ops, { undo: true, label: edit.label, onFailed: () => setNote('That didn’t save. Try again.') });
  };

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="panel-tools">
      <div role="radiogroup" aria-label="Panel to change" className="flex min-w-0 flex-wrap gap-1.5">
        {page.panels.map((p) => {
          const on = p.id === panel?.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`Panel ${p.n}`}
              onClick={() => onPanelId(on ? undefined : p.id)}
              className={cn(
                'grid h-8 min-w-8 place-items-center border px-2 text-[12.5px] font-semibold tabular-nums text-[var(--ds-ink)] coarse:h-11 coarse:min-w-11',
                RADIUS_CONTROL,
                TRANSITION,
                FOCUS_RING,
                on ? 'border-[var(--ds-ink)] bg-[var(--ds-surface-strong)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)]'
              )}
            >
              {p.n}
            </button>
          );
        })}
      </div>
      {!panel && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>Pick a panel here or on the page to change its size, camera or place.</p>}
      {panel && (
        <>
          <p className={cn('m-0 line-clamp-2 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{panel.action || `Panel ${panel.n}`}</p>
          <Row label="Size">
            <Tool disabled={busy || !sizes.smaller} onClick={() => resize('smaller')}>
              <Minimize2 className="h-3 w-3" aria-hidden /> Smaller
            </Tool>
            <Tool disabled={busy || !sizes.bigger} onClick={() => resize('bigger')}>
              <Maximize2 className="h-3 w-3" aria-hidden /> Bigger
            </Tool>
            {last > 1 && (
              <Tool disabled={busy} onClick={() => propose([{ do: 'make_splash', pageId: page.id, panelId: panel.id, rest: 'new_page' }])}>
                <Expand className="h-3 w-3" aria-hidden /> A page of its own
              </Tool>
            )}
          </Row>
          <Row label="Camera">
            <Tool disabled={busy || !shotStep(panel.shot, -1)} onClick={() => shoot(panel, -1)}>
              <ZoomOut className="h-3 w-3" aria-hidden /> Farther
            </Tool>
            <Tool disabled={busy || !shotStep(panel.shot, 1)} onClick={() => shoot(panel, 1)}>
              <ZoomIn className="h-3 w-3" aria-hidden /> Closer
            </Tool>
            {onDirect && (
              <Tool aria-haspopup="dialog" aria-label={`Camera, mood and people in panel ${panel.n}`} onClick={(e) => onDirect(panel.id, e.currentTarget)}>
                <Camera className="h-3 w-3" aria-hidden /> {SHOT_LABEL[panel.shot] ?? 'Camera'}
              </Tool>
            )}
          </Row>
          {last > 1 && (
            <Row label="Place">
              <Tool disabled={busy || panel.n === 1} onClick={() => propose([{ do: 'move_panel', pageId: page.id, panelId: panel.id, toPageId: page.id, to: panel.n - 1 }])}>
                <ChevronLeft className="h-3 w-3" aria-hidden /> Earlier
              </Tool>
              <Tool disabled={busy || panel.n === last} onClick={() => propose([{ do: 'move_panel', pageId: page.id, panelId: panel.id, toPageId: page.id, to: panel.n + 1 }])}>
                Later <ChevronRight className="h-3 w-3" aria-hidden />
              </Tool>
              <Tool disabled={busy} aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
                <ArrowLeftRight className="h-3 w-3" aria-hidden /> Swap with
              </Tool>
              {swapping && (
                <div role="group" aria-label={`Swap panel ${panel.n} with`} className="flex basis-full flex-wrap gap-1.5">
                  {page.panels.filter((p) => p.id !== panel.id).map((p) => (
                    <Tool key={p.id} onClick={() => propose([{ do: 'swap_panels', pageId: page.id, a: panel.id, b: p.id }])}>
                      Panel {p.n}
                    </Tool>
                  ))}
                </div>
              )}
            </Row>
          )}
          <Row label="Shape">
            {panel.n < last && (
              <Tool disabled={busy} onClick={() => propose([{ do: 'merge_panels', pageId: page.id, panelIds: [panel.id, page.panels.find((p) => p.n === panel.n + 1)!.id] }])}>
                <Merge className="h-3 w-3" aria-hidden /> Join with panel {panel.n + 1}
              </Tool>
            )}
            <Tool disabled={busy} aria-expanded={splitting !== null} onClick={() => setSplitting((v) => (v === null ? '' : null))}>
              <SplitSquareHorizontal className="h-3 w-3" aria-hidden /> Split in two
            </Tool>
            {last > 1 && (
              <Tool disabled={busy} onClick={() => propose([{ do: 'remove_panel', pageId: page.id, panelId: panel.id, lines: 'move' }])}>
                <Trash2 className="h-3 w-3" aria-hidden /> Remove
              </Tool>
            )}
            {splitting !== null && (
              <form
                className="flex basis-full flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (splitting.trim()) propose([{ do: 'split_panel', pageId: page.id, panelId: panel.id, second: splitting.trim() }]);
                }}
              >
                <label htmlFor={splitId} className={cn('text-[12px]', MUTED)}>
                  What happens in the second one?
                </label>
                <div className="flex min-w-0 gap-1.5">
                  <input id={splitId} value={splitting} maxLength={400} autoFocus onChange={(e) => setSplitting(e.target.value)} className={cn(FIELD, 'h-8 min-w-0 flex-1 px-2.5 text-[13px] coarse:h-11')} />
                  <Tool type="submit" disabled={busy || !splitting.trim()}>
                    Split
                  </Tool>
                </div>
              </form>
            )}
          </Row>
        </>
      )}

      {asked && (
        <ChangeAsk
          studio={studio}
          page={page}
          edits={asked.edits}
          order={asked.order}
          words={asked.words}
          busy={busy}
          onNote={setNote}
          onDone={(said) => {
            setAsked(null);
            setNote(said);
          }}
        />
      )}
      <p role="status" aria-live="polite" className={cn('m-0 text-[12px] leading-snug empty:sr-only', MUTED, WRAP_TEXT)}>
        {note}
      </p>
    </div>
  );
};

export default PanelTools;
