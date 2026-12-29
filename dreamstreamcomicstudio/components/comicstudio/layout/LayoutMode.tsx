// Layout mode (LAY-3; docs/features/pro-edit.md § Layout mode, page-compositions.md § Shape it by hand): shape a
// page's panels by hand in the page editor, beside Lettering and Mark up. A lazy chunk, mounted inside the page view
// (page-percent coordinates) only while the mode is on:
//
//   • FrameHandles — the lines between pictures (grab pills that snap at ⅓ · ½ · ⅔ with a hairline tick; a round tilt
//     handle makes a slant), the chosen panel's corners, drawing a new panel on empty paper (snapped);
//   • FrameBar — Bigger · Split · Join · Edge · More (Shadow, Breathing room, Mirror), presented as the device asks (a
//     dock or a right rail on phones; on tablets and desktops a popover beside the panel, else above or below it, never
//     over it, docked at the stage's foot with the page re-fitted above it when no side has room), portalled into the
//     stage;
//   • ReachOutline + FitWord — on a drawn page the frames re-crop the drawing for free; the dotted outline shows how far
//     a frame can grow (from the side that moves) before "Beyond this needs a redraw", the same cropReach the fit word
//     reads, and the redraws are direct asks with their price;
//   • the reading-order note ("Readers may read panel 3 before panel 2") with its free Renumber.
//
// Every gesture previews live (the page re-crops under the finger: onPreviewDoc) and lands as ONE edit: one patch, one
// "… · Undo" toast (timeline/UndoToast, the studio's one undo stack), refusals said in words. The studio's patch queue
// holds edits made offline and sends them when the connection is back. No timers, no requests of its own.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PenLine } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { applyOps } from '../../../shared/comic/ops';
import { handGuttersOf, readingOrderNote, straightFramesOf, type LayoutModeView } from '../../../shared/comic/editor/handLayout';
import { NOTHING_TO_CHANGE, type EditOk, type EditResult } from '../../../shared/comic/editor/scene';
import { cropReach, reachHoldOf } from '../../../shared/comic/panelize/reach';
import type { Handle } from '../../../shared/comic/editor/transform';
import { useZoom } from '../mobile/touch/TouchCanvas';
import { MUTED } from '../../chat/studioDesign';
import { isBusy } from '../board/boardModel';
import { GhostButton } from '../board/ui';
import { UndoToast, useTimelineEdit } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { FitWord } from './FitWord';
import { FrameBar } from './FrameBar';
import { FrameHandles } from './FrameHandles';
import { ReachOutline } from './ReachOutline';
import { handlePx, layoutWords, popoverSpot, sameSpot, type LayoutPresentation, type PopoverSpot } from './layoutModeModel';

export interface LayoutModeProps {
  studio: StudioController;
  /** The page as stored (the editor's source page). */
  page: Page;
  view: Extract<LayoutModeView, { on: true }>;
  rtl: boolean;
  /** Pro: the chosen panel's numbers in the bar. */
  pro?: boolean;
  presentation: LayoutPresentation;
  /** Where the bar goes (a node in the stage, outside the zoomed page); null: under the page's layer. */
  barHost: HTMLElement | null;
  byok: boolean;
  prices?: PriceBook;
  /** The doc as a gesture leaves it (the page view re-crops live); null when the gesture ends. */
  onPreviewDoc?(doc: ComicDoc | null): void;
  onLeave(): void;
  /** The panel chosen as the mode opens (the gallery and the QA scene open on one); none by default. */
  initialPanelId?: string | null;
  /** The editor's own picked panel (its number), so the page and the panel beside it always speak of the same one. */
  panelN?: number;
  onPanelN?(n: number | undefined): void;
  /**
   * The popover docked at the stage's foot (no room beside, above or below the chosen panel): its height in px, so the
   * page re-fits above it and the bar never covers the panel or its handles; 0 when it is not docked.
   */
  onDockHeight?(px: number): void;
  /** VIS-4: the big-picture variant's "Pick a look" (the Layout sheet's three big cards) instead of drawing. */
  onOpenLayouts?(): void;
}

// VIS-4 (docs/features/page-compositions.md § Draw it): Draw my own layout, a lazy chunk opened from the bar.
const LayoutSketchLazy = React.lazy(() => import('./direct/LayoutSketch'));

type Preview = { r: EditOk; panelId?: string };

const GAP = 8;

/** The popover's place as style (null: the stage's top right until it is measured). */
const spotStyle = (spot: PopoverSpot | null): React.CSSProperties => {
  if (!spot || spot.at === 'dock') return { right: GAP, top: GAP };
  if (spot.at === 'above') return { left: spot.left, bottom: spot.bottom, maxHeight: spot.maxHeight };
  return { left: spot.left, top: spot.top, maxHeight: spot.maxHeight };
};

export const LayoutMode: React.FC<LayoutModeProps> = ({ studio, page, view, rtl, pro, presentation, barHost, byok, prices, onPreviewDoc, onLeave, initialPanelId, panelN, onPanelN, onDockHeight, onOpenLayouts }) => {
  const doc = studio.doc;
  const { kids, drawn, compose, cellsPage } = view;
  const words = layoutWords(kids);
  const edit = useTimelineEdit(studio);
  const [selectedId, setSelectedId] = useState<string | null>(() => (initialPanelId && page.panels.some((p) => p.id === initialPanelId) ? initialPanelId : null));
  const [handle, setHandle] = useState<Handle | undefined>(undefined);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState<string>('');
  /** VIS-4: drawing the page's layout by hand (Draw it). */
  const [sketching, setSketching] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement | null>(null);
  const [popAt, setPopAt] = useState<PopoverSpot | null>(null);
  /** The bar's size as a popover (a docked bar is full width, so its own size is no test of where a popover fits). */
  const popSize = useRef<{ width: number; height: number } | null>(null);
  /** The pick (and zoom) the bar docked for: it stays docked until they change or the window resizes. */
  const dockedFor = useRef<string | null>(null);
  const zoom = useZoom().scale;

  // A gesture's page, live; the stored page otherwise.
  const shownDoc = useMemo(() => {
    if (!doc || !preview) return doc;
    try {
      return applyOps(doc, preview.r.ops);
    } catch {
      return doc;
    }
  }, [doc, preview]);
  const shownPage = shownDoc?.pages.find((p) => p.id === page.id) ?? page;
  useEffect(() => {
    onPreviewDoc?.(preview && shownDoc !== doc ? shownDoc : null);
  }, [preview, shownDoc, doc, onPreviewDoc]);
  useEffect(() => () => onPreviewDoc?.(null), [onPreviewDoc]);

  const boxes = useMemo(() => (shownDoc ? straightFramesOf(shownDoc, shownPage) : []), [shownDoc, shownPage]);
  const gutters = useMemo(() => (shownDoc ? handGuttersOf(shownDoc, shownPage) : []), [shownDoc, shownPage]);

  // A pick that left the page (joined away, deleted elsewhere) is dropped.
  useEffect(() => {
    if (selectedId && !page.panels.some((p) => p.id === selectedId)) {
      setSelectedId(null);
      setHandle(undefined);
    }
  }, [page.panels, selectedId]);

  // The panel picked beside the page is the one picked on it.
  const shared = !!onPanelN;
  useEffect(() => {
    if (!shared) return;
    const id = page.panels.find((p) => p.n === panelN)?.id ?? null;
    setSelectedId((was) => {
      if (was !== id) setHandle(undefined);
      return id;
    });
  }, [shared, panelN, page.panels]);

  const waiting = isBusy(page.render) ? `Page ${page.n} is being drawn. Change its layout when it's done.` : undefined;

  const commit = useCallback(
    (r: EditResult) => {
      setPreview(null);
      if (r.ok === false) {
        if (r.reason !== NOTHING_TO_CHANGE) setNotice(r.reason);
        return;
      }
      edit.commit(r.ops, r.label, { label: r.label });
      setNotice(r.notes?.length ? r.notes.join(' ') : '');
    },
    [edit]
  );
  const onPreview = useCallback((r: EditResult | null, panelId?: string) => setPreview(r && r.ok ? { r, ...(panelId ? { panelId } : {}) } : null), []);

  // The chosen panel, as stored and as the gesture leaves it.
  const selIndex = selectedId ? page.panels.findIndex((p) => p.id === selectedId) : -1;
  const shownIndex = selectedId ? shownPage.panels.findIndex((p) => p.id === selectedId) : -1;
  const selectedBox = shownIndex >= 0 ? boxes[shownIndex] : undefined;
  const previewBox = preview && selectedId && selectedBox ? selectedBox : undefined;
  // The drawing's reach for the frame as the gesture leaves it, grown from the side that moves (the sides the gesture
  // holds stay put): the same cropReach the fit word reads, so "Beyond this needs a redraw" shows exactly when the word
  // says "Needs a redraw to fit".
  const storedBoxes = useMemo(() => (doc ? straightFramesOf(doc, page) : []), [doc, page]);
  const liveReach = useMemo(() => {
    if (!doc || !drawn || selIndex < 0 || !selectedId || !selectedBox) return null;
    const stored = storedBoxes[selIndex];
    return cropReach(doc, page, selectedId, selectedBox, stored ? reachHoldOf(stored, selectedBox) : {});
  }, [doc, drawn, page, selIndex, selectedId, selectedBox, storedBoxes]);
  const reachShown = !!liveReach && (!!preview || !!handle);
  const past = reachShown && liveReach?.fits === false;

  const note = useMemo(() => (doc ? readingOrderNote(doc, page) : undefined), [doc, page]);

  // The popover sits beside the chosen panel (tablets and desktops), else above or below it, never over the panel or its
  // handles; with no room anywhere it docks at the stage's foot and the page re-fits above it (onDockHeight). Placed
  // again when the bar or the page changes size (More opens, a note appears, the page re-fits), the frames move, the page
  // zooms or the window resizes. A docked bar stays docked for its pick: the page re-fitted above it, so the panel's new
  // place is no test (no bounce between the two).
  useLayoutEffect(() => {
    if (presentation !== 'popover' || !barHost) {
      dockedFor.current = null;
      setPopAt(null);
      return;
    }
    const key = `${selectedId ?? ''}|${zoom}`;
    const place = (fresh = false) => {
      if (fresh) dockedFor.current = null;
      if (dockedFor.current === key) return;
      dockedFor.current = null;
      const host = barHost.getBoundingClientRect();
      const bar = barRef.current;
      if (bar && bar.getAttribute('data-presentation') === 'popover') popSize.current = { width: bar.offsetWidth, height: Math.max(bar.offsetHeight, bar.scrollHeight) };
      const frame = selectedId ? layerRef.current?.querySelector<HTMLElement>(`[data-testid="layout-frame"][data-panel="${selectedId}"]`) : null;
      const f = frame?.getBoundingClientRect();
      const rect = f && host.width > 0 ? { left: f.left - host.left, top: f.top - host.top, right: f.right - host.left, bottom: f.bottom - host.top } : null;
      const next = popoverSpot({ width: host.width, height: host.height }, rect, popSize.current ?? { width: 0, height: 0 }, handlePx(kids) / 2 + GAP, GAP);
      if (next.at === 'dock') dockedFor.current = key;
      setPopAt((was) => (was && sameSpot(was, next) ? was : next));
    };
    place();
    const onResize = () => place(true);
    window.addEventListener('resize', onResize);
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place()) : null;
    if (watch && barRef.current) watch.observe(barRef.current);
    if (watch && layerRef.current) watch.observe(layerRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      watch?.disconnect();
    };
  }, [presentation, barHost, selectedId, boxes, notice, note, kids, zoom]);

  // No room beside, above or below the chosen panel: the bar docks at the stage's foot (a dock's own look and cap), and
  // the editor re-fits the page above it.
  const docked = presentation === 'popover' && popAt?.at === 'dock';
  useLayoutEffect(() => {
    if (!onDockHeight) return;
    const bar = barRef.current;
    if (!docked || !bar) {
      onDockHeight(0);
      return;
    }
    const report = () => onDockHeight(Math.round(bar.offsetHeight));
    report();
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(report) : null;
    watch?.observe(bar);
    return () => watch?.disconnect();
  }, [docked, onDockHeight]);
  useEffect(() => () => onDockHeight?.(0), [onDockHeight]);

  if (!doc) return null;

  // Beside the editor's own Layout panel, a floating card that only says "Tap a picture first" is in the way.
  const idle = shared && kids && presentation === 'popover' && !selectedId && !note && !notice && !waiting;

  const bar = (
    <FrameBar
      doc={doc}
      page={page}
      selectedId={selectedId}
      selectedBox={selectedBox}
      kids={kids}
      compose={compose}
      pro={pro}
      presentation={docked ? 'dock' : presentation}
      onCommit={commit}
      onPreview={onPreview}
      onDone={onLeave}
      waiting={waiting}
      className={docked ? 'pointer-events-auto absolute inset-x-0 bottom-0 max-h-[40%] overflow-y-auto' : presentation === 'popover' ? 'absolute' : undefined}
      style={presentation === 'popover' && !docked ? spotStyle(popAt) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-2">
        {/* VIS-4: draw the page's panels by hand (the big-picture variant picks one of the Layout sheet's big cards). */}
        {kids ? (
          onOpenLayouts && (
            <GhostButton size="sm" className="self-start coarse:min-h-11" disabled={!!waiting} onClick={onOpenLayouts} data-testid="layout-pick-look">
              Pick a look
            </GhostButton>
          )
        ) : (
          <GhostButton size="sm" className="self-start coarse:min-h-11" disabled={!!waiting} onClick={() => setSketching(true)} data-testid="layout-draw-it">
            <PenLine className="h-3.5 w-3.5" aria-hidden /> Draw it
          </GhostButton>
        )}
        {drawn && (
          <FitWord studio={studio} page={page} panelId={selectedId} previewBox={previewBox} kids={kids} cellsPage={cellsPage} byok={byok} prices={prices} />
        )}
        {note && (
          <div className="min-w-0" data-testid="layout-order-note">
            <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{note.text}</p>
            <GhostButton size="sm" className="mt-1 coarse:min-h-11" disabled={!!waiting} onClick={() => commit({ ok: true, ops: note.fix.ops, label: note.fix.label, undo: [] })}>
              {words.renumber}
            </GhostButton>
          </div>
        )}
        <p role="status" aria-live="polite" className={cn('m-0 text-[12px] leading-snug empty:hidden', MUTED)} data-testid="layout-notice">
          {notice || (past ? words.reach : '')}
        </p>
      </div>
    </FrameBar>
  );

  if (sketching) {
    return (
      <div ref={layerRef} className="absolute inset-0" data-layout-mode="" data-testid="layout-mode">
        <React.Suspense fallback={null}>
          <LayoutSketchLazy
            doc={doc}
            page={page}
            compose={compose}
            presentation={docked ? 'dock' : presentation}
            barHost={barHost}
            onCommit={commit}
            onDone={() => setSketching(false)}
            {...(waiting ? { waiting } : {})}
          />
        </React.Suspense>
        {typeof document !== 'undefined' && createPortal(<UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />, document.body)}
      </div>
    );
  }

  return (
    <div ref={layerRef} className="absolute inset-0" data-layout-mode="" data-testid="layout-mode">
      <FrameHandles
        doc={doc}
        page={page}
        boxes={boxes}
        gutters={gutters}
        kids={kids}
        rtl={rtl}
        compose={compose}
        selectedId={selectedId}
        onSelect={(id) => {
          setSelectedId(id);
          setNotice('');
          onPanelN?.(page.panels.find((p) => p.id === id)?.n);
        }}
        handle={handle}
        onHandle={setHandle}
        onCommit={commit}
        onPreview={onPreview}
        onLeave={onLeave}
        waiting={waiting}
        numbered={!drawn}
      />
      {reachShown && liveReach && <ReachOutline reach={liveReach.reach} past={past} kids={kids} />}
      {idle ? null : barHost ? (
        createPortal(
          <div
            ref={(el) => {
              barRef.current = el?.firstElementChild as HTMLElement | null;
            }}
            data-layout-mode=""
            // A dock keeps its height within the host's cap (the bar scrolls inside it); a rail fills its column.
            className={cn(presentation === 'popover' ? 'pointer-events-none absolute inset-0' : presentation === 'dock' ? 'flex max-h-full min-h-0 min-w-0 flex-col overflow-hidden' : 'h-full min-w-0')}
            onKeyDown={(e) => {
              // Esc in the bar leaves Layout mode (an open Edge or More closes first: FrameBar's own Esc).
              if (e.key === 'Escape' && !e.defaultPrevented) {
                e.preventDefault();
                e.stopPropagation();
                onLeave();
              }
            }}
          >
            {bar}
          </div>,
          barHost
        )
      ) : (
        <div className="pointer-events-none absolute inset-x-0 top-full mt-2 flex justify-center">
          <div className="pointer-events-auto">{bar}</div>
        </div>
      )}
      {typeof document !== 'undefined' && createPortal(<UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />, document.body)}
    </div>
  );
};

export default LayoutMode;
