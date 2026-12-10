// Layout mode (LAY-3; docs/features/pro-edit.md § Layout mode, page-compositions.md § Shape it by hand): shape a
// page's panels by hand in the page editor, beside Lettering and Mark up. A lazy chunk, mounted inside the page view
// (page-percent coordinates) only while the mode is on:
//
//   • FrameHandles — the lines between pictures (grab pills that snap at ⅓ · ½ · ⅔ with a hairline tick; a round tilt
//     handle makes a slant), the chosen panel's corners, drawing a new panel on empty paper (snapped);
//   • FrameBar — Bigger · Split · Join · Edge · More (Shadow, Breathing room, Mirror), presented as the device asks (a
//     dock or a right rail on phones, a popover beside the panel on tablets and desktops), portalled into the stage;
//   • ReachOutline + FitWord — on a drawn page the frames re-crop the drawing for free; the dotted outline shows how far
//     a frame can grow before "Beyond this needs a redraw", and the redraws are direct asks with their price;
//   • the reading-order note ("Readers may read panel 3 before panel 2") with its free Renumber.
//
// Every gesture previews live (the page re-crops under the finger: onPreviewDoc) and lands as ONE edit: one patch, one
// "… · Undo" toast (timeline/UndoToast, the studio's one undo stack), refusals said in words. The studio's patch queue
// holds edits made offline and sends them when the connection is back. No timers, no requests of its own.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/utils';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { applyOps } from '../../../shared/comic/ops';
import { handGuttersOf, readingOrderNote, straightFramesOf, type LayoutModeView } from '../../../shared/comic/editor/handLayout';
import { NOTHING_TO_CHANGE, type EditOk, type EditResult } from '../../../shared/comic/editor/scene';
import { cropReach } from '../../../shared/comic/panelize/reach';
import type { Handle } from '../../../shared/comic/editor/transform';
import { MUTED } from '../../chat/studioDesign';
import { isBusy } from '../board/boardModel';
import { GhostButton } from '../board/ui';
import { UndoToast, useTimelineEdit } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { FitWord } from './FitWord';
import { FrameBar } from './FrameBar';
import { FrameHandles } from './FrameHandles';
import { ReachOutline } from './ReachOutline';
import { layoutWords, pastReach, type LayoutPresentation } from './layoutModeModel';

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
}

type Preview = { r: EditOk; panelId?: string };

const POPOVER_W = 288;
const GAP = 8;

export const LayoutMode: React.FC<LayoutModeProps> = ({ studio, page, view, rtl, pro, presentation, barHost, byok, prices, onPreviewDoc, onLeave, initialPanelId }) => {
  const doc = studio.doc;
  const { kids, drawn, compose } = view;
  const words = layoutWords(kids);
  const edit = useTimelineEdit(studio);
  const [selectedId, setSelectedId] = useState<string | null>(() => (initialPanelId && page.panels.some((p) => p.id === initialPanelId) ? initialPanelId : null));
  const [handle, setHandle] = useState<Handle | undefined>(undefined);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState<string>('');
  const layerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement | null>(null);
  const [popAt, setPopAt] = useState<{ left: number; top: number } | null>(null);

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
  const storedReach = useMemo(() => (doc && drawn && selIndex >= 0 && selectedId ? cropReach(doc, page, selectedId) : null), [doc, drawn, page, selIndex, selectedId]);
  const reachShown = !!storedReach && !!selectedBox && (!!preview || !!handle);
  const past = reachShown && storedReach && selectedBox ? pastReach(selectedBox, storedReach.reach) : false;

  const note = useMemo(() => (doc ? readingOrderNote(doc, page) : undefined), [doc, page]);

  // The popover sits beside the chosen panel (tablets and desktops), clear of it, inside the stage.
  useLayoutEffect(() => {
    if (presentation !== 'popover' || !barHost) {
      setPopAt(null);
      return;
    }
    const place = () => {
      const host = barHost.getBoundingClientRect();
      const barH = barRef.current?.offsetHeight ?? 0;
      const frame = selectedId ? layerRef.current?.querySelector<HTMLElement>(`[data-testid="layout-frame"][data-panel="${selectedId}"]`) : null;
      if (!frame || host.width <= 0) {
        setPopAt({ left: Math.max(GAP, host.width - POPOVER_W - GAP), top: GAP });
        return;
      }
      const f = frame.getBoundingClientRect();
      const roomRight = host.right - f.right;
      const roomLeft = f.left - host.left;
      const left =
        roomRight >= POPOVER_W + 2 * GAP ? f.right - host.left + GAP : roomLeft >= POPOVER_W + 2 * GAP ? f.left - host.left - POPOVER_W - GAP : Math.max(GAP, host.width - POPOVER_W - GAP);
      const top = Math.min(Math.max(GAP, f.top - host.top), Math.max(GAP, host.height - barH - GAP));
      setPopAt({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [presentation, barHost, selectedId, boxes, notice, note]);

  if (!doc) return null;

  const bar = (
    <FrameBar
      doc={doc}
      page={page}
      selectedId={selectedId}
      selectedBox={selectedBox}
      kids={kids}
      compose={compose}
      pro={pro}
      presentation={presentation}
      onCommit={commit}
      onPreview={onPreview}
      onDone={onLeave}
      waiting={waiting}
      className={presentation === 'popover' ? 'absolute' : undefined}
      style={presentation === 'popover' && popAt ? { left: popAt.left, top: popAt.top } : presentation === 'popover' ? { right: GAP, top: GAP } : undefined}
    >
      <div className="flex min-w-0 flex-col gap-2">
        {drawn && (
          <FitWord studio={studio} page={page} panelId={selectedId} previewBox={previewBox} kids={kids} compose={compose} byok={byok} prices={prices} />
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
        }}
        handle={handle}
        onHandle={setHandle}
        onCommit={commit}
        onPreview={onPreview}
        onLeave={onLeave}
        waiting={waiting}
      />
      {reachShown && storedReach && selectedBox && <ReachOutline reach={storedReach.reach} box={selectedBox} kids={kids} />}
      {barHost ? (
        createPortal(
          <div
            ref={(el) => {
              barRef.current = el?.firstElementChild as HTMLElement | null;
            }}
            data-layout-mode=""
            className={cn(presentation === 'popover' ? 'pointer-events-none absolute inset-0' : 'h-full min-w-0')}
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
