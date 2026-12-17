// Point and say: Draw it (VIS-3; docs/features/direct.md § Point and say). A sketch pad over the pin's area, where
// COMIC_DRAW_GUIDES is on (admins first). Lazy.
//
// The pad shows the pin's part of the page faintly (30%) so the doodle lands where it should. One finger, a pen or a
// mouse draws; once a pen has been seen, fingers stop drawing (palm rejection), and two fingers never draw (the second
// one cancels the stroke in progress). Undo takes back the last stroke; Clear starts again. On phones the pad is full
// screen.
//
// Done rasterizes the strokes on this device — black on white, 1024 px, a PNG, never the page under them — and uploads
// that one picture through the refs route for this pin (to=page:<id>&pin=<id>). The server's content screen applies;
// a refused doodle shows its words and nothing is kept. No stroke, vector or point ever leaves the device or enters
// the doc: only the picture does, as the pin's SKETCH GUIDE.

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Eraser, Undo2, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { Page, PagePin } from '../../../../shared/comic/doc';
import { pageArtAspect, pinBox, pinNumber } from '../../../../shared/comic/direct/pins';
import { POSE_REFUSALS } from '../../../../shared/comic/direct/pose/refusals';
import { hasDrawing, STROKE_LIMITS, strokeWidth, tidyStroke, type Stroke, type StrokePoint } from '../../../../shared/comic/direct/sketch/strokes';
import { DIALOG_TITLE, MUTED, OVERLAY, RADIUS_PANEL, SCRIM, Z } from '../../../chat/studioDesign';
import { ModalPortal } from '../../../modals/ModalPortal';
import { announce } from '../../../ds/announce';
import { GhostButton, PrimaryButton, useFocusTrap } from '../../board/ui';
import { BLOCKED_COPY, RefUploadError, scheduleRefresh, xhrTransport, type UploadResponse, type UploadTransport } from '../../refs/useRefUpload';
import type { StudioController } from '../../types';

/** The uploaded picture's size (a square, black strokes on white). */
export const SKETCH_PX = 1024;
/** The line width as a fraction of the pad's side. */
const LINE = 0.012;

export interface SketchPadProps {
  studio: StudioController;
  page: Page;
  /** VIS-3: the pin the doodle is for. */
  pin?: PagePin;
  /**
   * VIS-4: or a person's pose in one panel ("Sketch a pose"): the pad shows the figure's square of that panel (`box`,
   * page fractions) at 30% under the strokes, and the drawing is sent as their pose drawing (to=page&pose&cast).
   */
  pose?: { panelId: string; castId: string; name: string; box: { x: number; y: number; w: number; h: number } };
  /** The page's drawing, signed (shown faintly under the strokes). */
  imageUrl?: string;
  phone?: boolean;
  onClose(): void;
  /** Tests and the gallery replace the upload. */
  transport?: UploadTransport;
  /** Tests replace the rasterizer (a test DOM has no canvas). */
  rasterize?: (strokes: readonly Stroke[]) => Promise<Blob | null>;
}

/** Draw strokes on a 2D context sized `px` (unit-square points). */
export const paintStrokes = (ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], px: number): void => {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  for (const s of strokes) {
    const pts = s.points;
    if (!pts.length) continue;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * px, pts[0].y * px, (strokeWidth(LINE, pts[0].p) * px) / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i += 1) {
      ctx.beginPath();
      ctx.lineWidth = strokeWidth(LINE, pts[i].p) * px;
      ctx.moveTo(pts[i - 1].x * px, pts[i - 1].y * px);
      ctx.lineTo(pts[i].x * px, pts[i].y * px);
      ctx.stroke();
    }
  }
};

/** The doodle as the picture that is sent: SKETCH_PX square, white, the strokes in black (null when it can't be made). */
export const rasterizeSketch = (strokes: readonly Stroke[], doc: Document = document): Promise<Blob | null> =>
  new Promise((resolve) => {
    const canvas = doc.createElement('canvas');
    canvas.width = SKETCH_PX;
    canvas.height = SKETCH_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SKETCH_PX, SKETCH_PX);
    paintStrokes(ctx, strokes, SKETCH_PX);
    canvas.toBlob((b) => resolve(b), 'image/png');
  });

/** What a refused or failed doodle says (calm words by the route's answer; never raw error text). */
export const refusalWords = (err: unknown): string => {
  if (!(err instanceof RefUploadError)) return 'Couldn’t send the drawing. Check your connection and try again.';
  if (err.status === 422 || err.code === 'CONTENT_POLICY') return BLOCKED_COPY;
  if (err.status === 403) return 'Drawing on a pin isn’t on for your account yet. Say what to change instead; it goes with the pin.';
  if (err.status === 409 && err.code === 'LIMIT') return 'This panel already has two drawings for its pins: send or remove one of them first.';
  if (err.status === 409) return 'That pin is no longer on the page. Pin the spot again, then draw it.';
  if (err.status === 413 || err.status === 415 || err.status === 400) return 'That drawing couldn’t be read. Try drawing it again.';
  return 'Couldn’t send the drawing. Check your connection and try again.';
};

/** VIS-4: the square a pose sketch traces (page fractions): the panel's figure square (its shorter side, centred). */
export const poseTraceBox = (box: { x: number; y: number; w: number; h: number }, aspect: number): { x: number; y: number; w: number; h: number } => {
  const wPx = box.w * aspect;
  const side = Math.min(wPx, box.h);
  const w = side / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - side) / 2, w, h: side };
};

/** What a refused pose drawing says, by the route's answer (never raw error text). */
export const poseRefusalWords = (err: unknown): string => {
  if (err instanceof RefUploadError && err.status === 422 && err.code === 'PHOTO_OF_PERSON') return POSE_REFUSALS.person;
  if (err instanceof RefUploadError && err.status === 422 && err.code === 'BAD_REQUEST') return POSE_REFUSALS.photo;
  if (err instanceof RefUploadError && err.status === 503) return POSE_REFUSALS.unchecked;
  if (err instanceof RefUploadError && err.status === 403) return 'Pose drawings aren’t on for your account yet. Pose the figure instead; its words always go.';
  if (err instanceof RefUploadError && err.status === 409 && err.code === 'LIMIT') return 'This panel already holds two drawings: remove a pin’s drawing or another pose drawing first.';
  if (err instanceof RefUploadError && err.status === 409) return 'That person is no longer in this panel. Add them again, then show their pose.';
  return refusalWords(err);
};

export const SketchPad: React.FC<SketchPadProps> = ({ studio, page, pin, pose, imageUrl, phone = false, onClose, transport = xhrTransport, rasterize = rasterizeSketch }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<{ id: number; stroke: Stroke } | null>(null);
  const penSeen = useRef(false);
  const touches = useRef(new Set<number>());
  const [side, setSide] = useState(320);
  const wrapRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const n = pin ? pinNumber(page, pin.id) || 1 : 1;
  const box = pose ? poseTraceBox(pose.box, pageArtAspect(page)) : pin ? pinBox(pin, pageArtAspect(page)) : { x: 0, y: 0, w: 1, h: 1 };
  const title = pose ? `Draw how ${pose.name} stands` : `Draw it · pin ${n}`;

  const cancel = useCallback(() => {
    abort.current?.abort();
    onClose();
  }, [onClose]);
  // Esc closes the pad only (taken at the window, before the editor's own Esc would close the editor), and focus goes
  // back to where it was.
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    const before = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancelRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      abort.current?.abort();
      try {
        before?.focus?.({ preventScroll: true });
      } catch {
        /* gone */
      }
    };
  }, []);

  // A modal pad: the focus moves into it and Tab stays inside it (it goes back to Draw it when the pad closes, above).
  // Declared after the effect that remembers where the focus was.
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);

  // The pad is square and as large as the room allows (full screen on phones).
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      setSide(Math.max(200, Math.floor(Math.min(r.width, r.height || r.width))));
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const redraw = useCallback(
    (extra?: Stroke) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const px = Math.round(side * dpr);
      if (canvas.width !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      ctx.clearRect(0, 0, px, px);
      paintStrokes(ctx, extra ? [...strokes, extra] : strokes, px);
    },
    [strokes, side]
  );
  useEffect(() => redraw(), [redraw]);

  const pointOf = (e: React.PointerEvent): StrokePoint => {
    const r = canvasRef.current!.getBoundingClientRect();
    const p: StrokePoint = { x: Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))), y: Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1))) };
    if (e.pointerType === 'pen' && e.pressure > 0) p.p = e.pressure;
    return p;
  };

  const onDown = (e: React.PointerEvent) => {
    if (busy) return;
    if (e.pointerType === 'pen') penSeen.current = true;
    if (e.pointerType === 'touch') {
      touches.current.add(e.pointerId);
      // Palm rejection: once a pen has drawn, fingers never do; two fingers never draw (the stroke in progress goes).
      if (penSeen.current) return;
      if (touches.current.size > 1) {
        live.current = null;
        redraw();
        return;
      }
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (strokes.length >= STROKE_LIMITS.strokes) return;
    e.preventDefault();
    canvasRef.current?.setPointerCapture?.(e.pointerId);
    live.current = { id: e.pointerId, stroke: { points: [pointOf(e)], ...(e.pointerType === 'pen' ? { pen: true } : {}) } };
    redraw(live.current.stroke);
  };
  const onMove = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    if (l.stroke.points.length < STROKE_LIMITS.points * 4) l.stroke.points.push(pointOf(e));
    redraw(l.stroke);
  };
  const onUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    live.current = null;
    if (e.type === 'pointercancel') {
      redraw();
      return;
    }
    const stroke = tidyStroke(l.stroke);
    if (stroke.points.length) setStrokes((s) => [...s, stroke]);
  };

  const undo = () => setStrokes((s) => s.slice(0, -1));
  const clear = () => setStrokes([]);
  const ready = hasDrawing(strokes);

  const done = async () => {
    if (!ready || busy || !studio.doc) return;
    setBusy(true);
    setError(null);
    const blob = await rasterize(strokes);
    if (!blob) {
      setBusy(false);
      setError('This browser couldn’t turn the drawing into a picture. Say it in words instead.');
      return;
    }
    const ac = new AbortController();
    abort.current = ac;
    let res: UploadResponse | null = null;
    try {
      const params = pose
        ? { to: { kind: 'page' as const, id: page.id }, pose: { panelId: pose.panelId, castId: pose.castId }, name: 'pose-drawing.png' }
        : { to: { kind: 'page' as const, id: page.id }, pin: pin?.id, name: `pin-${n}-drawing.png` };
      res = await transport({ projectId: studio.doc.id, blob, params, onProgress: () => undefined, signal: ac.signal });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setBusy(false);
      setError(pose ? poseRefusalWords(err) : refusalWords(err));
      return;
    }
    if (res?.ops?.length) scheduleRefresh(studio);
    announce(pose ? `${pose.name}’s pose drawing added. It replaces the figure.` : `Drawing added to pin ${n}.`);
    onClose();
  };

  // The pin's part of the page under the strokes (30%): the square around its circle.
  const bg: React.CSSProperties = imageUrl
    ? {
        backgroundImage: `url("${imageUrl.replace(/"/g, '%22')}")`,
        backgroundSize: `${100 / Math.max(0.01, box.w)}% ${100 / Math.max(0.01, box.h)}%`,
        backgroundPosition: `${box.w >= 1 ? 0 : (box.x / (1 - box.w)) * 100}% ${box.h >= 1 ? 0 : (box.y / (1 - box.h)) * 100}%`,
        opacity: 0.3
      }
    : {};

  return (
    <ModalPortal>
      <div className={cn('fixed inset-0', Z.dialog, phone ? '' : SCRIM, 'grid place-items-center')} data-testid="sketch-pad">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sketch-pad-title"
          tabIndex={-1}
          data-testid="sketch-dialog"
          className={cn('flex min-h-0 min-w-0 flex-col gap-2 p-3 focus:outline-none', OVERLAY, phone ? 'h-[100dvh] w-full pb-[calc(var(--sa-bottom-eff,0px)+12px)] pt-[calc(var(--sa-top-eff,0px)+12px)]' : cn('max-h-[90dvh] w-[min(32rem,calc(100vw-16px))] overflow-y-auto', RADIUS_PANEL))}
        >
          <div className="flex min-w-0 items-center gap-2">
            <h2 id="sketch-pad-title" className={cn('m-0 min-w-0 flex-1 truncate', DIALOG_TITLE)}>
              {title}
            </h2>
            <button type="button" aria-label="Close without sending" onClick={cancel} className="tap-target grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>
            {pose
              ? `Draw how ${pose.name} stands: a stick figure is enough. Only the pose is copied, never your lines. With a pen, fingers don’t draw.`
              : 'Draw roughly what goes here and its shape. It’s drawn properly in this page’s style; your lines are never copied. With a pen, fingers don’t draw.'}
          </p>
          <div ref={wrapRef} className={cn('relative min-h-0 w-full', phone ? 'flex-1' : 'aspect-square')}>
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-white" style={{ width: side, height: side }}>
              {imageUrl && <div aria-hidden className="pointer-events-none absolute inset-0 bg-no-repeat" style={bg} data-testid="sketch-under" />}
              <canvas
                ref={canvasRef}
                data-testid="sketch-canvas"
                role="img"
                aria-label={`${pose ? `Sketch pad for ${pose.name}’s pose` : `Sketch pad for pin ${n}`}: draw with a finger, a pen or the mouse. ${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'} so far.`}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                className="absolute inset-0 h-full w-full touch-none"
              />
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton size="sm" className="coarse:min-h-11" disabled={!strokes.length || busy} onClick={undo} data-testid="sketch-undo">
              <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" disabled={!strokes.length || busy} onClick={clear}>
              <Eraser className="h-3.5 w-3.5" aria-hidden /> Clear
            </GhostButton>
            <span className="flex-1" />
            <PrimaryButton className="coarse:min-h-11" disabled={!ready} busy={busy} onClick={() => void done()} data-testid="sketch-done">
              {pose ? 'Use this pose' : `Add to pin ${n}`}
            </PrimaryButton>
          </div>
          {error && (
            <p role="alert" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="sketch-error">
              {error}
            </p>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};

export default SketchPad;
