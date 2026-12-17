// The book on the reading-room desk (reader.md §3.4, §4, §5): single pages, spreads and strips, the
// pointer / wheel / pinch pipeline, the Leaf turn engine, and manual zoom.
//
// Every page in the mount window (views current ±1, plus a running turn's target) is one persistent
// element at its slot. A turn only changes roles (static / under / front / back) and lets the engine
// write transforms and clip-paths per frame — nothing remounts, so the lettering never re-measures
// mid-flip and no image ever flashes white.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { isWithheld, swipeDelta, type ReaderItem } from '../reader/readerModel';
import { FLIP_DECODE_MS, FLIP_SWIPE_PX } from '../reader/pageFlip';
import { cubicBezier, decideRelease } from './flipPhysics';
import { bookToLeaf, leafFrame, type Vec } from './flipGeometry';
import { cameraDuration, cameraFor, IDENTITY_CAMERA, spotlightRect, type Camera } from './guidedModel';
import { FOLLOW_MAX_ZOOM } from '../../../shared/comic/guidedCamera';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { itemPlate } from '../board/PagePlate';
import { plateFocusBox } from '../../../shared/comic/composition/plate';
import { durationFor, recordBlankTurn, recordTurnPerf, TurnEngine, type EngineEls, type LeafPart } from './leafEngine';
import { emptyLeafRefs, PageLeaf, type LeafExtraRefs } from './PageLeaf';
import { playPageTurn } from './paperSound';
import { bookGeometry, letterbox, type BookGeometry, type BookView, type LayoutDecision } from './readerLayout';
import { isDoubleTap, scrollsInside, tapCommand, WheelAccumulator, type ReaderCommand } from './readerInput';
import type { ReaderEvent, ReaderState } from './readerMachine';
import { gutterFor, ReaderSlot, slotImageSource, slotStandIn, type SlotImage, type SlotRefs } from './ReaderSlot';
import { contentKey, LAYER_Z, mountWindow, planTurn, roleOf, type TurnPlan, type TurnStyle } from './turnPlan';
import { Spotlight, useCameraAnimator } from './GuidedCamera';
import { availableCachedPath, holdUntilDecoded, pageImageCache, useCachedImage, pickVariant } from './pageImageCache';
import { READER_TOKEN_DEFAULTS, readReaderTokens, type ReaderMotionTokens } from './readerTokens';
import type { WidthClass } from '../mobile/formFactor';

export interface BookStageProps {
  doc: ComicDoc;
  items: ReaderItem[];
  views: BookView[];
  state: ReaderState;
  dispatch(e: ReaderEvent): void;
  /** Room size inside the safe areas. */
  size: { w: number; h: number };
  decision: LayoutDecision;
  widthClass: WidthClass;
  /** The book's trim (page box aspect, w/h). */
  trim: number;
  aspectOf(itemIndex: number): number;
  rtl: boolean;
  turnStyle: TurnStyle;
  lowPower: boolean;
  paper: boolean;
  img: Omit<SlotImage, 'original'>;
  dedication?: string;
  /** The language the dedication is written in (the comic's own words, never translated: its source language). */
  dedicationLang?: string;
  endCard: React.ReactNode;
  hinge?: { start: number; end: number };
  sound: boolean;
  /** Mouse peel teaser on page corners (fine pointers, motion allowed). */
  peel: boolean;
  onCommand(cmd: ReaderCommand): void;
  onFrames(deltas: number[], kind: string): void;
  onImageError?(): void;
  onExpired?(): void;
  /** Extra mount (views to keep warm), e.g. the resume target. */
  warmViews?: number[];
  /** A riffle/goto target palette etc. — the stage reports which items are on screen. */
  onVisibleItems?(items: number[]): void;
  /** The paper a page with no picture yet shows (ReaderSlot `paperTone`; reader.md §8.1). */
  paperTone?: string;
  /**
   * A page's name for screen readers in the reading language ("Page 11 of 12", "Cover"): the host builds it from the
   * book's page count, so the stage never counts (or words) anything itself.
   */
  itemLabel(itemIndex: number): string;
  /** The cover's alt text and its loading name, in the reading language. */
  coverAlt?: string;
  loadingCoverLabel?: string;
  /**
   * Read to me (fn-readaloud): the panel being read. Guided View follows it: with the page laid out whole (fit contain),
   * no zoom of the person's own and no turn under way, the camera eases to the panel and the spotlight dims around it.
   * Reduced motion: the camera stays home and only the spotlight marks the panel. A turn eases the camera home first.
   * Null: the whole page again.
   */
  focus?: { itemIndex: number; panelIndex: number } | null;
}

/** How close Guided View comes to a spoken panel (shared/comic/guidedCamera.ts: the phone proof reads the same cap). */
export { FOLLOW_MAX_ZOOM };

const INTERACTIVE = 'button, a, input, select, textarea, label, [role="button"], [data-no-turn]';
const DRAG_SLOP = 6;
/**
 * Never blank (reader.md §8.2): after the turn gate (≤ turnGate for the pages themselves), a tapped turn keeps waiting,
 * this long in all at most (the inline flip's own decode wait), until each page has at least its stand-in decoded, so it
 * never lands on bare paper on a slow phone. A failed load never holds it.
 */
export const NEVER_BLANK_MS = FLIP_DECODE_MS;
/** The page-block edge: its thickest (px at layout scale 1) and how much each view adds. */
export const EDGE_MAX = 6;
export const edgeThickness = (views: number): number => Math.min(EDGE_MAX, 0.6 * Math.max(0, views));

/** One Ctrl/⌘ + wheel notch zooms by this much (the inline reader's step: TouchCanvas, exp(100 / 300) ≈ 1.4). */
export const WHEEL_NOTCH_ZOOM = 1.4;
/**
 * Ctrl/⌘ + wheel → the zoom factor of one wheel event. A trackpad pinch arrives as a stream of small
 * Ctrl+wheel deltas (Chromium builds them so that exp(-deltaY / 100) is the scale the fingers asked for):
 * those pass through unchanged, so the page keeps following the pinch. A mouse wheel notch is one big delta
 * (100 or 120 px, or 3 lines): it is held to WHEEL_NOTCH_ZOOM, a gentle step. Unheld it was ×2.7 a notch, and
 * two notches hit the 4× cap.
 */
export const wheelZoomFactor = (deltaY: number, deltaMode = 0): number => {
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  const notch = Math.log(WHEEL_NOTCH_ZOOM);
  return Math.exp(Math.min(notch, Math.max(-notch, -px / 100)));
};

/** What a view needs decoded before it can show art: per item, its alternatives (source, original). */
type ViewNeeds = { item: number; alts: string[]; standIn?: string; source?: { path: string; url?: string } }[];

interface DragInfo {
  pointerId: number;
  dir: 1 | -1;
  startClient: Vec;
  latestClient: Vec;
  grabY: number;
  frameMirrored: boolean;
  peek?: boolean;
}

export const BookStage: React.FC<BookStageProps> = (props) => {
  const { doc, items, views, state, dispatch, size, decision, widthClass, trim, aspectOf, rtl, turnStyle, lowPower, paper, img, dedication, dedicationLang, endCard, hinge, sound } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef(new Map<string, SlotRefs>());
  const leafRefs = useRef<LeafExtraRefs>(emptyLeafRefs());
  const engine = useRef<TurnEngine | null>(null);
  const engineMotion = useRef<unknown>(null);
  const drag = useRef<DragInfo | null>(null);
  const down = useRef<{ id: number; x: number; y: number; t: number; type: string; lx: number; ly: number; swipe?: boolean } | null>(null);
  const pointers = useRef(new Map<number, Vec>());
  const pinch = useRef<{ d0: number; s0: number; mid: Vec; cam0: Camera } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheel = useRef(new WheelAccumulator());
  const camera = useCameraAnimator(wrapperRef, spotRef, size);
  // Reader motion tokens (readerDesigns.css), read once per mount from the computed style; TS defaults until then.
  const tokens = useRef<ReaderMotionTokens>(READER_TOKEN_DEFAULTS);
  useLayoutEffect(() => {
    const t = readReaderTokens(stageRef.current);
    tokens.current = t;
  }, []);
  /** A tapped turn waiting (≤ 300 ms) for its pages to decode: which corner shows the progress arc. */
  const [gate, setGate] = useState<{ dir: 1 | -1 } | null>(null);
  const gateCancel = useRef<(() => void) | null>(null);
  /**
   * The flip whose swing has begun (its motion). Until then (the turn gate, the camera easing back from a zoom) its pages
   * keep their idle roles: the page you are on stays, and the new one waits hidden while it decodes. It shows in the
   * same commit that its swing class goes on (the layout effect below), so it never sits flat first.
   */
  const [swinging, setSwinging] = useState<unknown>(null);
  const flipToStart = useRef<TurnEngine | null>(null);
  const cancelGate = () => {
    gateCancel.current?.();
    gateCancel.current = null;
  };
  const [layoutScale, setLayoutScale] = useState(1);
  const [cameraIdle, setCameraIdle] = useState(true);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const layout = state.layout;
  const motion = state.motion;
  const reduced = state.reduced;
  const fit = decision.fit;

  // ── Geometry ──────────────────────────────────────────────────────────────
  const geomAt = useCallback(
    (v: number, scale = 1): BookGeometry =>
      bookGeometry({
        view: views[v] ?? views[0] ?? { slots: [{ kind: 'blank' }], items: [], key: 'blank' },
        stage: size,
        layout: layout === 'spread' ? 'spread' : 'single',
        rtl,
        aspectOf,
        pageAspect: trim,
        fit,
        widthClass,
        hinge: decision.perSegment ? hinge : undefined,
        scale
      }),
    [views, size, layout, rtl, aspectOf, trim, fit, widthClass, decision.perSegment, hinge]
  );
  const geom1 = useMemo(() => geomAt(state.view, 1), [geomAt, state.view]);
  const geomL = useMemo(() => geomAt(state.view, layoutScale), [geomAt, state.view, layoutScale]);

  // ── Never blank (reader.md §8): what a view still needs decoded ──────────
  /** The view's pages that have nothing sharp decoded yet (their source, the original), with their stand-ins. */
  const viewNeeds = (v: number): ViewNeeds => {
    const out: ViewNeeds = [];
    for (const s of geomAt(v).slots) {
      if (s.content.kind !== 'item') continue;
      const it = items[s.content.index];
      // Withheld pages have no source (slotImageSource): never fetched, nothing to wait for.
      const source = it ? slotImageSource(it, letterbox(s.w, s.h, s.contentAspect).w, { ...img, original: false }) : undefined;
      if (!it?.asset || !source) continue;
      const alts = (source.path === it.asset.path ? [source.path] : [source.path, it.asset.path])
        .map((path) => availableCachedPath(path, img.urlFor)).filter((path): path is string => !!path);
      if (alts.some((p) => pageImageCache.isDecoded(p))) continue;
      out.push({ item: s.content.index, alts, source, standIn: availableCachedPath(slotStandIn(it, img, source.path)?.path, img.urlFor) });
    }
    return out;
  };
  /** Every page of the view shows art: its page, or at least its stand-in. */
  const viewHasArt = (v: number): boolean => viewNeeds(v).every((n) => !!n.standIn && pageImageCache.isDecoded(n.standIn));

  // ── Turn plan ─────────────────────────────────────────────────────────────
  const plan: TurnPlan | null = useMemo(() => {
    if (motion.kind === 'idle') return null;
    const from = state.view;
    const to = motion.to;
    if (to === from || !views[to]) return null;
    return planTurn({
      layout: layout === 'spread' ? 'spread' : layout === 'strip' ? 'strip' : 'single',
      rtl,
      // Reduced motion: a drag (the only turn that still animates; taps and keys land at once) is a
      // crossfade whose opacity follows the finger — never a fold or a slide.
      style: reduced ? 'fade' : turnStyle,
      lowPower: reduced ? false : lowPower,
      items,
      from,
      to,
      geomFrom: geomAt(from),
      geomTo: geomAt(to),
      riffle: motion.kind === 'turn' ? motion.riffle : undefined
    });
  }, [motion, state.view, views, layout, rtl, turnStyle, lowPower, reduced, items, geomAt]);

  // ── Layers (mount window) ─────────────────────────────────────────────────
  const mounted = useMemo(() => {
    const extra = plan ? [plan.to] : [];
    const vs = mountWindow(views, state.view, [...extra, ...(props.warmViews || [])]);
    const out = new Map<string, { view: number; slotIdx: number }>();
    for (const v of vs) {
      geomAt(v).slots.forEach((s, i) => {
        if (s.content.kind === 'blank') return;
        const key = contentKey(s.content);
        // The current view's placement wins; a target's otherwise.
        if (!out.has(key) || v === state.view || (plan && v === plan.to && out.get(key)!.view !== state.view)) out.set(key, { view: v, slotIdx: i });
      });
    }
    return out;
  }, [views, state.view, plan, props.warmViews, geomAt]);

  const currentKeys = useMemo(() => geom1.slots.filter((s) => s.content.kind !== 'blank').map((s) => contentKey(s.content)), [geom1]);
  /** The plan the layers follow: a flip that has not begun to swing (or was called back) leaves them as they were. */
  const rolePlan = plan && plan.kind === 'flip' && swinging !== motion ? null : plan;

  useEffect(() => {
    props.onVisibleItems?.(views[state.view]?.items ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.view, views]);

  const settleCrisp = useCallback(
    (cam: Camera) => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => {
        const L = cam.s > 1.05 ? Math.round(cam.s * 1000) / 1000 : 1;
        setLayoutScale(L);
        setCameraIdle(true);
      }, 120);
    },
    []
  );

  // Keep the wrapper transform right after a re-layout at a new scale.
  useLayoutEffect(() => {
    camera.setLayoutScale(layoutScale);
  }, [layoutScale, camera]);

  // Read to me: where the spoken panel sits at the fit layout (its box in page fractions, the page's drawn rect in stage
  // px). Only a whole page (fit contain) is followed; a page laid out to the width scrolls instead.
  const focus = props.focus ?? null;
  const focusKey = focus ? `${focus.itemIndex}:${focus.panelIndex}` : '';
  const focusFrame = useMemo(() => {
    if (!focus || fit !== 'contain') return null;
    const item = items[focus.itemIndex];
    const slot = geom1.slots.find((sl) => sl.content.kind === 'item' && sl.content.index === focus.itemIndex);
    if (!item?.page || !slot || isWithheld(item)) return null;
    const box = panelBoxesFor(doc, item.page)[focus.panelIndex];
    if (!box) return null;
    const lb = letterbox(slot.w, slot.h, slot.contentAspect);
    const page = { x: geom1.book.x + slot.x + lb.x, y: geom1.book.y + slot.y + lb.y, w: lb.w, h: lb.h };
    // On a page design's plate (LAY-4) the slot holds the whole plate: the panel is framed in its live rect, together
    // with the band rows that set its words (the line being read is on screen and out of the spotlight's shade).
    const a = item.asset;
    const plate = itemPlate(doc, item, a?.w && a?.h ? a.w / a.h : trim);
    if (!plate) return { box, page };
    const routed = new Set(plate.routed);
    const bandIds = (item.page.panels[focus.panelIndex]?.lines ?? []).map((l) => l.id).filter((id) => routed.has(id));
    return { box: plateFocusBox(plate, box, bandIds), page };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, fit, items, geom1, doc, trim]);

  // An explicit turn or Escape clears manual zoom. Settle back at fit before moving the leaf. While Read to me speaks,
  // the camera rests on the spoken panel instead (and goes home for a turn: the motion is no longer idle).
  useEffect(() => {
    if (state.zoom || pinch.current) return;
    down.current = null;
    const fitCamera = IDENTITY_CAMERA(size.w, size.h);
    const frame = motion.kind === 'idle' ? focusFrame : null;
    const target = frame && !reduced ? cameraFor({ box: frame.box }, frame.page, size.w, size.h, { maxZoom: FOLLOW_MAX_ZOOM }) : fitCamera;
    const spotFor = (cam: Camera) => (frame ? spotlightRect(frame.box, frame.page, cam) : null);
    const from = camera.current.current;
    const settledScale = target.s > 1.05 ? Math.round(target.s * 1000) / 1000 : 1;
    if (Math.abs(from.s - target.s) < 1e-3 && Math.abs(from.tx - target.tx) < 0.5 && Math.abs(from.ty - target.ty) < 0.5) {
      camera.set(target, spotFor(target));
      if (layoutScale !== settledScale || !cameraIdle) settleCrisp(target);
      return;
    }
    if (settleTimer.current) clearTimeout(settleTimer.current);
    setCameraIdle(false);
    camera.move({
      to: target,
      durationMs: reduced ? 0 : cameraDuration(from, target, size.w, size.h),
      easing: cubicBezier(...tokens.current.easeCamera),
      spotFor,
      onDone: () => settleCrisp(target)
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.zoom, motion.kind, size.w, size.h, reduced, focusFrame]);

  // ── Engine lifecycle ──────────────────────────────────────────────────────
  const ready = layoutScale === 1 && cameraIdle;
  useLayoutEffect(() => {
    if (!plan || motion.kind === 'idle') {
      cancelGate();
      setGate(null);
      if (engine.current) {
        engine.current.destroy();
        engine.current = null;
      }
      engineMotion.current = null;
      return;
    }
    // A cancel of a running auto turn, or a drag release: steer the existing engine.
    if (engine.current && engineMotion.current && motion.kind === 'settle') {
      // A turn still waiting at the gate never starts: it springs back from where it is (flat).
      if (gateCancel.current) {
        cancelGate();
        setGate(null);
      }
      const prev = engineMotion.current as ReaderState['motion'];
      if (prev.kind === 'turn' && motion.outcome === 'cancel') engine.current.springBack();
      engineMotion.current = motion;
      return;
    }
    if (engine.current && engineMotion.current === motion) return;
    if (!ready) return; // Wait until manual zoom returns to the fit layout.
    // A key pressed right after a zoom notch: the camera starts easing back to the whole page in this same commit
    // (cameraIdle has not caught up yet). The page turns once it is there, never under a zoomed camera.
    const cam = camera.current.current;
    if (!state.zoom && !pinch.current && (Math.abs(cam.s - 1) > 1e-3 || Math.abs(cam.tx) > 0.5 || Math.abs(cam.ty) > 0.5)) return;
    cancelGate();
    if (engine.current) {
      engine.current.destroy();
      engine.current = null;
    }
    const W = geom1.page.w;
    const H = geom1.page.h;
    const part = (key?: string): LeafPart | undefined => {
      if (!key) return undefined;
      const r = slotRefs.current.get(key);
      return r ? { root: r.root, curl: r.curl, shade: r.shade } : undefined;
    };
    const fromG = geomAt(plan.from);
    const leafRect = plan.leafSide === 'center' ? fromG.slots[0] : fromG.slots.find((s) => s.side === plan.leafSide);
    const spineX = plan.leafSide === 'center' ? (rtl ? (leafRect?.x ?? 0) + W : leafRect?.x ?? 0) : geom1.spineX;
    const els: EngineEls = {
      front: part(plan.frontKey),
      back: plan.backKey ? part(plan.backKey) : leafRefs.current.back,
      castBox: leafRefs.current.castBox,
      cast: leafRefs.current.cast,
      shadow: leafRefs.current.shadow,
      book: bookRef.current,
      incoming: plan.incomingKeys.map((k) => part(k)).filter((p): p is LeafPart => !!p),
      outgoing: plan.outgoingKeys.map((k) => part(k)).filter((p): p is LeafPart => !!p)
    };
    if (plan.kind === 'riffle' && plan.riffle) {
      const n = plan.riffle;
      els.leaves = Array.from({ length: n }, (_, i) => {
        const realFront = plan.mode === 'forward' ? i === 0 : i === n - 1;
        return {
          front: realFront ? els.front ?? { root: null } : leafRefs.current.riffleFronts[i] ?? { root: null },
          back: i === n - 1 ? els.back ?? { root: null } : leafRefs.current.riffleBacks[i] ?? { root: null }
        };
      });
    }
    const slotX = new Map<HTMLElement, number>();
    for (const k of [...plan.incomingKeys, ...plan.outgoingKeys]) {
      const r = slotRefs.current.get(k)?.root;
      const m = mounted.get(k);
      if (r && m) slotX.set(r, geomAt(m.view).slots[m.slotIdx]?.x ?? 0);
    }
    const chained = motion.kind === 'turn' && !!motion.chained;
    const eng = new TurnEngine(
      {
        plan,
        W,
        H,
        spineX,
        bookW: geom1.book.w,
        slotX,
        // A spread flips as a pair around the target view's spine; a single page swings from its own spine edge.
        flipSpineX: plan.kind === 'flip' && layout === 'spread' ? geomAt(plan.to).spineX : undefined,
        durationMs: durationFor(plan.kind, layout === 'spread', chained, tokens.current),
        grabY: motion.kind === 'drag' ? motion.grab.y : undefined,
        tokens: tokens.current
      },
      els,
      {
        onDone: (outcome) => {
          // QA: a turn that lands on a page with nothing decoded (no page, no stand-in) is a blank turn.
          if (outcome === 'commit' && !viewHasArt(plan.to)) recordBlankTurn();
          dispatch({ type: 'TURN_DONE' });
        },
        onFrames: (deltas, kind) => {
          recordTurnPerf(kind, deltas);
          props.onFrames(deltas, kind);
        }
      }
    );
    engine.current = eng;
    engineMotion.current = motion;
    if (motion.kind === 'turn') {
      const start = () => {
        if (engine.current !== eng) return;
        setGate(null);
        if (plan.kind === 'flip') {
          flipToStart.current = eng;
          setSwinging(motion);
          return;
        }
        eng.startAuto();
        // The swish plays as the paper lifts (not when it lands).
        if (sound && !reduced) playPageTurn(plan.kind === 'board' ? 'heavy' : 'turn');
      };
      // Never blank (reader.md §8.2): a tapped turn whose pages are not decoded yet waits up to 300 ms for
      // them (asked for at once, at top priority), then turns anyway onto the stand-in or the paper. A
      // chained turn (flipping fast) and a drag never wait.
      // Past the gate it holds on (≤ NEVER_BLANK_MS in all) until each page has at least its stand-in (or, with none,
      // the page): the turn — a flip above all, whose new page swings in — never lands on bare paper.
      const needs = chained ? [] : viewNeeds(plan.to);
      if (!needs.length) start();
      else {
        for (const n of needs) if (n.source?.url) void pageImageCache.ensure(n.source.path, n.source.url, 'now');
        let went = false;
        let cancelArt: (() => void) | null = null;
        const go = () => {
          if (went) return;
          went = true;
          gateCancel.current = null;
          start();
        };
        const art = needs.map((n) => (n.standIn ? [...n.alts, n.standIn] : n.alts));
        const cancelSharp = holdUntilDecoded(pageImageCache, needs.map((n) => n.alts), tokens.current.turnGate, () => {
          if (!went) cancelArt = holdUntilDecoded(pageImageCache, art, Math.max(0, NEVER_BLANK_MS - tokens.current.turnGate), go);
        });
        if (!went) {
          gateCancel.current = () => {
            cancelSharp();
            cancelArt?.();
          };
          setGate({ dir: plan.dir });
        }
      }
    } else if (motion.kind === 'drag') {
      const d = drag.current;
      const frame = leafFrame(spineX, 0, W, H, plan.mirrored);
      const toLeaf = (c: Vec) => bookToLeaf(frame, clientToBook(c));
      if (d?.peek) eng.peekAt(peekPoint(W, H, d.grabY));
      else if (d) {
        eng.startDrag(toLeaf(d.startClient), d.grabY);
        eng.dragTo(toLeaf(d.latestClient));
      } else eng.startDrag({ x: W, y: motion.grab.y }, motion.grab.y);
    } else if (motion.kind === 'settle') {
      // Settle without a running engine (e.g. a remount): finish immediately.
      dispatch({ type: 'TURN_DONE' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, motion, ready]);

  // The flip's swing starts once its pages have their turn roles on screen (before the browser paints that commit).
  useLayoutEffect(() => {
    const eng = flipToStart.current;
    if (!eng || swinging !== engineMotion.current) return;
    flipToStart.current = null;
    if (engine.current !== eng) return;
    eng.startAuto();
    if (sound && !reduced) playPageTurn('turn');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swinging]);

  useEffect(
    () => () => {
      gateCancel.current?.();
      engine.current?.destroy();
      if (tapTimer.current) clearTimeout(tapTimer.current);
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    []
  );

  // ── Bump and reduced-motion crossfade ─────────────────────────────────────
  useEffect(() => {
    const el = bookRef.current;
    if (!state.bump || !el || reduced || typeof el.animate !== 'function') return;
    const forwardSign = rtl ? 1 : -1;
    const dx = 6 * forwardSign * state.bump.dir;
    el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], { duration: 280, easing: 'cubic-bezier(0.2,0.7,0.2,1)' });
  }, [state.bump, reduced, rtl]);

  useEffect(() => {
    const el = bookRef.current;
    if (!state.fade || !el || typeof el.animate !== 'function') return;
    el.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }, [state.fade]);

  // ── Pointer pipeline ──────────────────────────────────────────────────────
  const clientToBook = (c: Vec): Vec => {
    const stage = stageRef.current;
    const rect = stage?.getBoundingClientRect();
    const cam = camera.current.current;
    // fit: 'width' (phone landscape) scrolls the stage vertically.
    const sx = (c.x - (rect?.left ?? 0) + (stage?.scrollLeft ?? 0) - cam.tx) / cam.s;
    const sy = (c.y - (rect?.top ?? 0) + (stage?.scrollTop ?? 0) - cam.ty) / cam.s;
    return { x: sx - geom1.book.x, y: sy - geom1.book.y };
  };

  const peekPoint = (W: number, H: number, grabY: number): Vec => ({ x: W - 40, y: grabY + (grabY > H / 2 ? -30 : 30) });

  const grabYFor = (bookPt: Vec): number => {
    const H = geom1.page.h;
    const y = Math.min(0.96 * H, Math.max(0.04 * H, bookPt.y));
    if (y < 0.18 * H) return 0.04 * H;
    if (y > 0.82 * H) return 0.96 * H;
    return y;
  };

  const canTurn = () => state.phase !== 'intro' && motion.kind === 'idle' && !(state.zoom && state.zoom.s > 1.05) && layout !== 'scroll';

  const startDrag = (pointerId: number, dir: 1 | -1, start: Vec, latest: Vec, peek = false) => {
    const bookPt = clientToBook(start);
    const grabY = peek ? (bookPt.y > geom1.page.h / 2 ? 0.96 * geom1.page.h : 0.04 * geom1.page.h) : grabYFor(bookPt);
    drag.current = { pointerId, dir, startClient: start, latestClient: latest, grabY, frameMirrored: false, peek };
    dispatch({ type: 'DRAG_START', dir, grab: { x: geom1.page.w, y: grabY } });
  };

  const endDrag = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const eng = engine.current;
    if (!eng || motion.kind !== 'drag') {
      dispatch({ type: 'DRAG_END', outcome: 'cancel' });
      return;
    }
    const outcome = cancelled ? 'cancel' : decideRelease(eng.turnProgress(), eng.releaseVelocity());
    dispatch({ type: 'DRAG_END', outcome });
    eng.release(outcome);
    swish(outcome);
  };

  /** Page-turn sound on release: the paper finishes (or falls back) from here. */
  const swish = (outcome: 'commit' | 'cancel') => {
    if (sound && !reduced) playPageTurn(outcome === 'cancel' ? 'soft' : plan?.kind === 'board' ? 'heavy' : 'turn');
  };

  const stageFraction = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    return rect && rect.width ? (clientX - rect.left) / rect.width : 0.5;
  };

  /** Which corner zone (if any) the mouse is over: the forward page's outer corners (and the backward page's in spreads). */
  const peelZone = (c: Vec): 1 | -1 | 0 => {
    const p = clientToBook(c);
    const W = geom1.page.w;
    const H = geom1.page.h;
    const nearY = p.y < 56 || p.y > H - 56;
    if (!nearY || p.y < 0 || p.y > H) return 0;
    const bookW = geom1.book.w;
    const forwardEdgeRight = !rtl;
    const nearRight = p.x > bookW - 56 && p.x <= bookW;
    const nearLeft = p.x < 56 && p.x >= 0;
    if (forwardEdgeRight ? nearRight : nearLeft) return 1;
    if (layout === 'spread' && (forwardEdgeRight ? nearLeft : nearRight)) return -1;
    void W;
    return 0;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest?.(INTERACTIVE)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && layout !== 'scroll') {
      // Two fingers: any leaf springs back, pinch zoom takes over (and Read to me's spotlight steps aside).
      if (drag.current) endDrag(true);
      camera.set(camera.current.current, null);
      const [a, b] = [...pointers.current.values()];
      const rect = stageRef.current?.getBoundingClientRect();
      pinch.current = {
        d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        s0: camera.current.current.s,
        mid: { x: (a.x + b.x) / 2 - (rect?.left ?? 0), y: (a.y + b.y) / 2 - (rect?.top ?? 0) },
        cam0: camera.current.current
      };
      down.current = null;
      return;
    }
    if (drag.current?.peek) {
      // The peeled corner becomes a real drag.
      drag.current = { ...drag.current, peek: false, pointerId: e.pointerId, startClient: { x: e.clientX, y: e.clientY }, latestClient: { x: e.clientX, y: e.clientY } };
      engine.current?.continueDrag(bookToLeafFor(drag.current.dir, { x: e.clientX, y: e.clientY }));
      try {
        stageRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        /* capture unsupported */
      }
      down.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), type: e.pointerType, lx: e.clientX, ly: e.clientY };
      return;
    }
    down.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), type: e.pointerType, lx: e.clientX, ly: e.clientY };
  };

  const bookToLeafFor = (dir: 1 | -1, c: Vec): Vec => {
    const p = plan ?? null;
    const W = geom1.page.w;
    const H = geom1.page.h;
    const mirrored = p ? p.mirrored : layout === 'spread' ? (dir > 0 ? rtl : !rtl) : rtl;
    const slot = layout === 'spread' ? geom1.slots.find((s) => s.side === (mirrored ? 'left' : 'right')) : geom1.slots[0];
    const spineX = layout === 'spread' ? geom1.spineX : rtl ? (slot?.x ?? 0) + W : slot?.x ?? 0;
    return bookToLeaf(leafFrame(spineX, 0, W, H, mirrored), clientToBook(c));
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Pinch zoom.
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const s = Math.min(4, Math.max(1, (pinch.current.s0 * d) / pinch.current.d0));
      const { mid, cam0 } = pinch.current;
      // Keep the pinch midpoint under the fingers.
      const wx = (mid.x - cam0.tx) / cam0.s;
      const wy = (mid.y - cam0.ty) / cam0.s;
      const cam = { s, tx: mid.x - wx * s, ty: mid.y - wy * s, rect: { x: 0, y: 0, w: size.w / s, h: size.h / s } };
      camera.set(clampCamera(cam));
      return;
    }
    const d = drag.current;
    if (d && !d.peek && e.pointerId === d.pointerId) {
      d.latestClient = { x: e.clientX, y: e.clientY };
      if (engine.current && motion.kind === 'drag') engine.current.dragTo(bookToLeafFor(d.dir, d.latestClient));
      return;
    }
    // Mouse hover: peel teaser on the outer corners.
    if (e.pointerType === 'mouse' && !e.buttons && props.peel && !reduced) {
      const zone = canTurn() || drag.current?.peek ? peelZone({ x: e.clientX, y: e.clientY }) : 0;
      if (zone && !drag.current && canTurn()) {
        const to = state.view + zone;
        if (to >= 0 && to < views.length) startDrag(e.pointerId, zone as 1 | -1, { x: e.clientX, y: e.clientY }, { x: e.clientX, y: e.clientY }, true);
      } else if (!zone && drag.current?.peek) {
        drag.current = null;
        dispatch({ type: 'DRAG_END', outcome: 'cancel' });
        engine.current?.release('cancel');
      }
      return;
    }
    const dn = down.current;
    if (!dn || dn.id !== e.pointerId || dn.swipe) return;
    const dx = e.clientX - dn.x;
    const dy = e.clientY - dn.y;
    // Zoomed: one finger pans.
    if (state.zoom && state.zoom.s > 1.05) {
      const cam = camera.current.current;
      const next = clampCamera({ ...cam, tx: cam.tx + (e.clientX - dn.lx), ty: cam.ty + (e.clientY - dn.ly) });
      dn.lx = e.clientX;
      dn.ly = e.clientY;
      camera.set(next);
      return;
    }
    if (Math.hypot(dx, dy) < DRAG_SLOP) return;
    if (Math.abs(dy) > 1.4 * Math.abs(dx) || !canTurn()) {
      // Vertical intent (or not turnable): not a tap any more, not a turn.
      if (Math.abs(dy) > 1.4 * Math.abs(dx)) down.current = null;
      return;
    }
    // The flip never follows a finger: the swipe turns the page when it is released (onPointerUp).
    if (turnStyle === 'flip') {
      dn.swipe = true;
      try {
        stageRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        /* capture unsupported */
      }
      return;
    }
    // Horizontal: lift the leaf. Moving toward the backward edge turns forward.
    const dir: 1 | -1 = (rtl ? dx > 0 : dx < 0) ? 1 : -1;
    const to = state.view + dir;
    down.current = null;
    if (to < 0 || to >= views.length) {
      dispatch({ type: 'DRAG_START', dir, grab: { x: 0, y: 0 } }); // bumps
      return;
    }
    try {
      stageRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      /* capture unsupported */
    }
    startDrag(e.pointerId, dir, { x: dn.x, y: dn.y }, { x: e.clientX, y: e.clientY });
  };

  const clampCamera = (cam: Camera): Camera => {
    const s = cam.s;
    // Keep some of the book on screen.
    const minTx = size.w - (geom1.book.x + geom1.book.w) * s - size.w * 0.25;
    const maxTx = -geom1.book.x * s + size.w * 0.25;
    const minTy = size.h - (geom1.book.y + geom1.book.h) * s - size.h * 0.25;
    const maxTy = -geom1.book.y * s + size.h * 0.25;
    return { ...cam, tx: Math.min(maxTx, Math.max(minTx, cam.tx)), ty: Math.min(maxTy, Math.max(minTy, cam.ty)) };
  };

  const finishPinch = () => {
    const cam = camera.current.current;
    pinch.current = null;
    if (cam.s <= 1.05) {
      dispatch({ type: 'ZOOM', zoom: null });
      camera.move({ to: IDENTITY_CAMERA(size.w, size.h), durationMs: reduced ? 0 : 220, onDone: () => settleCrisp(IDENTITY_CAMERA(size.w, size.h)) });
    } else {
      dispatch({ type: 'ZOOM', zoom: { s: cam.s, x: cam.tx, y: cam.ty } });
      settleCrisp(cam);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) finishPinch();
      return;
    }
    const d = drag.current;
    if (d && !d.peek && e.pointerId === d.pointerId) {
      // A drag that barely moved from a peel is a click on the corner: complete the turn.
      const moved = Math.hypot(e.clientX - d.startClient.x, e.clientY - d.startClient.y);
      if (moved < DRAG_SLOP && engine.current && motion.kind === 'drag') {
        drag.current = null;
        dispatch({ type: 'DRAG_END', outcome: 'commit' });
        engine.current.release('commit');
        swish('commit');
        down.current = null;
        return;
      }
      endDrag(false);
      down.current = null;
      return;
    }
    const dn = down.current;
    down.current = null;
    if (!dn || dn.id !== e.pointerId) return;
    if (dn.swipe) {
      // A flip swipe: one step that way (the reader's machine bumps at either end, and lands at once under reduced motion).
      const delta = swipeDelta(e.clientX - dn.x, e.clientY - dn.y, rtl, FLIP_SWIPE_PX);
      if (delta && !(state.zoom && state.zoom.s > 1.05)) props.onCommand({ type: 'step', delta });
      return;
    }
    if (Math.hypot(e.clientX - dn.x, e.clientY - dn.y) >= DRAG_SLOP || performance.now() - dn.t > 600) return;
    // Double-tap resets a zoomed page. Otherwise the outer zones turn and the middle toggles the HUD.
    const tap = { t: performance.now(), x: e.clientX, y: e.clientY };
    const cmd = tapCommand(stageFraction(e.clientX), rtl);
    const doubleOk = !!state.zoom;
    if (doubleOk && isDoubleTap(lastTap.current, tap)) {
      lastTap.current = null;
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      dispatch({ type: 'ZOOM', zoom: null });
      return;
    }
    lastTap.current = doubleOk ? tap : null;
    if (cmd.type === 'hud') {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = setTimeout(() => {
        tapTimer.current = null;
        props.onCommand(cmd);
      }, 250);
      return;
    }
    if (state.zoom && state.zoom.s > 1.05) return;
    props.onCommand(cmd);
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current && pointers.current.size < 2) finishPinch();
    if (drag.current && drag.current.pointerId === e.pointerId) endDrag(true);
    down.current = null;
  };

  const onPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && drag.current?.peek) {
      drag.current = null;
      dispatch({ type: 'DRAG_END', outcome: 'cancel' });
      engine.current?.release('cancel');
    }
  };

  // Wheel: steps; Ctrl/⌘ + wheel zooms at the cursor, a gentle step per notch
  // (wheelZoomFactor). A wheel over content that can still scroll that way (the End card when it overflows)
  // scrolls it instead of turning the page.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (layout === 'scroll') return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const cam = camera.current.current;
        const s = Math.min(4, Math.max(1, cam.s * wheelZoomFactor(e.deltaY, e.deltaMode)));
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const wx = (mx - cam.tx) / cam.s;
        const wy = (my - cam.ty) / cam.s;
        const next = clampCamera({ s, tx: mx - wx * s, ty: my - wy * s, rect: { x: 0, y: 0, w: size.w / s, h: size.h / s } });
        camera.set(next, null);
        if (s <= 1.02) {
          dispatch({ type: 'ZOOM', zoom: null });
          settleCrisp(IDENTITY_CAMERA(size.w, size.h));
        } else {
          dispatch({ type: 'ZOOM', zoom: { s, x: next.tx, y: next.ty } });
          settleCrisp(next);
        }
        return;
      }
      if (layout === 'scroll') return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollsInside(e.target, el, e.deltaY)) return;
      // Page wider than tall on screen (fit: width): vertical wheel scrolls the page natively.
      if (fit === 'width' && Math.abs(e.deltaY) > Math.abs(e.deltaX)) return;
      e.preventDefault();
      if (state.zoom && state.zoom.s > 1.05) return;
      const cmd = wheel.current.push(e.deltaX, e.deltaY, performance.now(), rtl);
      if (cmd) props.onCommand(cmd);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, rtl, state.zoom, size.w, size.h, geom1, fit]);

  // fit: 'width' — a new page starts at its top.
  useEffect(() => {
    if (fit === 'width' && stageRef.current) stageRef.current.scrollTop = 0;
  }, [state.view, fit]);

  // ── Render ────────────────────────────────────────────────────────────────
  const imgFull: SlotImage = useMemo(() => ({ ...img, original: layoutScale > 1.6 }), [img, layoutScale]);

  const W = geomL.page.w;
  const H = geomL.page.h;
  const L = layoutScale;
  const bookX = geom1.book.x * L;
  const bookY = geom1.book.y * L;
  const viewsBefore = state.view;
  const viewsAfter = Math.max(0, views.length - 1 - state.view);
  const leftCount = rtl ? viewsAfter : viewsBefore;
  const rightCount = rtl ? viewsBefore : viewsAfter;
  // Page-block edges (reader.md §5.3, V2 N5): a fixed 6 px clipping box at each book edge; the striped
  // stack inside it slides (translateX, compositor-only) so `thickness` px of it shows. Whole pixels keep the
  // 1 px stripes crisp. Nothing about the box itself changes as you read.
  const edgeBox = EDGE_MAX * L;
  const edgeShift = (n: number) => Math.round(edgeBox - edgeThickness(n) * L);
  const edgeMotion = reduced ? undefined : 'transform var(--ds-reader-edge-motion, 200ms) var(--ds-ease, ease)';
  const front = plan?.frontKey ? mounted.get(plan.frontKey) : undefined;
  const frontSlot = front ? geomAt(front.view, L).slots[front.slotIdx] : undefined;
  const backSlotX = (() => {
    if (!plan) return 0;
    if (plan.backKey) {
      const m = mounted.get(plan.backKey);
      return m ? geomAt(m.view, L).slots[m.slotIdx]?.x ?? 0 : 0;
    }
    // Single page: the back lands beside the page, across its spine.
    const fx = frontSlot?.x ?? geomL.slots[0]?.x ?? 0;
    return plan.mirrored ? fx + W : fx - W;
  })();
  const frontX = frontSlot?.x ?? (plan?.leafSide === 'left' ? 0 : W + geomL.gap);
  const showThrough = useSlotShowThrough(plan, items, img, W);

  return (
    <div
      ref={stageRef}
      data-testid="book-stage"
      // When the page scrolls (fit: width), the scroller is keyboard-reachable (axe scrollable-region-focusable).
      tabIndex={fit === 'width' ? 0 : undefined}
      aria-label={fit === 'width' ? 'Page — scroll to read' : undefined}
      role={fit === 'width' ? 'region' : undefined}
      // fit:width lays the page edge to edge, so its inset ring sits on the page itself: two-tone (a room-dark
      // band at the edge, the light ring inside it) reads on white paper and on the room alike.
      className={
        fit === 'width'
          ? 'absolute inset-0 select-none overflow-y-auto overflow-x-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ds-reader-stage-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-reader-stage-focus-band)]'
          : 'absolute inset-0 select-none overflow-hidden'
      }
      style={{ touchAction: fit === 'width' ? 'pan-y' : 'none', overscrollBehavior: 'contain', cursor: drag.current && !drag.current.peek ? 'grabbing' : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
    >
      <div ref={wrapperRef} className="absolute left-0 top-0" style={{ transformOrigin: '0 0', width: size.w, height: size.h }}>
        {/* Page-block edges: the stack thickness follows reading progress. */}
        {layout !== 'strip' && (
          <>
            <div
              aria-hidden
              data-testid="page-edge-left"
              className="pointer-events-none absolute overflow-hidden"
              style={{
                left: bookX - edgeBox,
                top: bookY + 2 * L,
                width: edgeBox,
                height: H - 4 * L,
                borderRadius: '2px 0 0 2px',
                opacity: layout === 'spread' && geom1.slots[0]?.content.kind === 'blank' ? 0 : 1
              }}
            >
              <div
                data-edge-stack
                className="absolute inset-0"
                style={{
                  background: 'repeating-linear-gradient(to right, var(--ds-reader-edge) 0, var(--ds-reader-edge) 1px, var(--ds-reader-edge-line) 1px, var(--ds-reader-edge-line) 2px)',
                  transform: `translateX(${edgeShift(leftCount)}px)`,
                  transition: edgeMotion
                }}
              />
            </div>
            <div
              aria-hidden
              data-testid="page-edge-right"
              className="pointer-events-none absolute overflow-hidden"
              style={{
                left: bookX + geomL.book.w,
                top: bookY + 2 * L,
                width: edgeBox,
                height: H - 4 * L,
                borderRadius: '0 2px 2px 0',
                opacity: layout === 'spread' && geom1.slots[1]?.content.kind === 'blank' ? 0 : 1
              }}
            >
              <div
                data-edge-stack
                className="absolute inset-0"
                style={{
                  background: 'repeating-linear-gradient(to right, var(--ds-reader-edge-line) 0, var(--ds-reader-edge-line) 1px, var(--ds-reader-edge) 1px, var(--ds-reader-edge) 2px)',
                  transform: `translateX(${-edgeShift(rightCount)}px)`,
                  transition: edgeMotion
                }}
              />
            </div>
          </>
        )}
        {/* Soft bed shadows under each side that has a page. */}
        {geomL.slots.map((s) =>
          s.content.kind === 'blank' ? null : (
            <div
              key={`bed-${s.side}`}
              aria-hidden
              className="pointer-events-none absolute"
              style={{ left: bookX + s.x, top: bookY + s.y, width: s.w, height: s.h, boxShadow: '0 28px 60px -18px rgba(0,0,0,0.65), 0 10px 24px -10px rgba(0,0,0,0.5)', transition: reduced ? undefined : 'opacity 300ms ease' }}
            />
          )
        )}
        <div
          ref={bookRef}
          role="region"
          aria-roledescription="book"
          aria-label={doc.brief.title || 'Comic'}
          data-testid="reader-book"
          data-layout={layout}
          className="absolute"
          style={{ left: bookX, top: bookY, width: geomL.book.w, height: H }}
        >
          {[...mounted.entries()].map(([key, m]) => {
            const g = geomAt(m.view, L);
            const s = g.slots[m.slotIdx];
            if (!s) return null;
            const role = roleOf(key, currentKeys, rolePlan);
            const visible = role !== 'hidden';
            const isCurrent = currentKeys.includes(key);
            const itemIndex = s.content.kind === 'item' ? s.content.index : -1;
            return (
              <ReaderSlot
                key={key}
                ref={(r) => {
                  if (r) slotRefs.current.set(key, r);
                  else slotRefs.current.delete(key);
                }}
                slotKey={key}
                doc={doc}
                content={s.content}
                items={items}
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.h}
                side={s.side}
                contentAspect={s.contentAspect}
                z={LAYER_Z[role]}
                visible={visible}
                gutter={layout === 'strip' ? undefined : gutterFor(s.side, layout === 'spread', rtl)}
                interactive={s.content.kind === 'end' && role === 'static' && !plan}
                // Only a page (or the cover) is named: the inside cover and the End card are not page groups.
                ariaLabel={itemIndex >= 0 ? props.itemLabel(itemIndex) : ''}
                img={imgFull}
                prio={isCurrent ? 'now' : 'next'}
                reduced={reduced}
                swapMs={tokens.current.standInSwap}
                tone={props.paperTone}
                paper={paper}
                letteringAriaHidden
                onImageError={props.onImageError}
                onExpired={props.onExpired}
                dedication={dedication}
                dedicationLang={dedicationLang}
                endCard={s.content.kind === 'end' ? endCard : undefined}
                coverAlt={props.coverAlt}
                loadingCoverLabel={props.loadingCoverLabel}
              />
            );
          })}
          {plan && plan.kind !== 'slide' && plan.kind !== 'fade' && plan.kind !== 'flip' && (
            <PageLeaf
              key={`${plan.from}-${plan.to}-${plan.kind}`}
              refs={leafRefs}
              W={W}
              H={H}
              frontX={frontX}
              backX={backSlotX}
              backExtra={plan.backKey ? undefined : plan.backExtra}
              showThroughSrc={showThrough.src}
              showThroughBox={showThrough.box}
              paperTexture={paper}
              dedication={dedication}
              dedicationLang={dedicationLang}
              riffle={plan.kind === 'riffle' ? plan.riffle : undefined}
              mode={plan.mode}
              board={plan.kind === 'board'}
            />
          )}
        </div>
        {gate && <TurnGateArc dir={gate.dir} rtl={rtl} x={bookX} y={bookY} w={geomL.book.w} h={H} />}
      </div>
      {/* Guided View's spotlight (Read to me): dims around the spoken panel, placed by the camera. Hidden otherwise. */}
      {fit === 'contain' && <Spotlight ref={spotRef} reduced={reduced} />}
    </div>
  );
};

/**
 * The turn gate's progress arc (reader.md §8.2): a 1 px arc on a small glass disc at the corner the page
 * will lift from, spinning by transform only, shown while a tapped turn waits (≤ 300 ms) for its pages. It
 * fades in after 80 ms, so a page that is ready a moment later never flashes it.
 */
const TurnGateArc: React.FC<{ dir: 1 | -1; rtl: boolean; x: number; y: number; w: number; h: number }> = ({ dir, rtl, x, y, w, h }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    const spin = el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 900, iterations: Infinity, easing: 'linear' });
    const show = el.parentElement?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 80, fill: 'backwards', easing: 'linear' });
    return () => {
      spin.cancel();
      show?.cancel();
    };
  }, []);
  // Forward lifts the outer edge in reading order (right in LTR, left in RTL); backward the other one.
  const right = (dir > 0) !== rtl;
  const size = 22;
  return (
    <div
      aria-hidden
      data-testid="turn-gate"
      className="pointer-events-none absolute grid place-items-center rounded-full bg-[var(--ds-reader-glass)]"
      style={{ left: right ? x + w - size - 10 : x + 10, top: y + h - size - 10, width: size, height: size }}
    >
      <div ref={ref} className="h-3.5 w-3.5 rounded-full border border-[var(--ds-reader-hud-focus)] border-t-transparent" />
    </div>
  );
};

/** The front page's decoded image for the paper back's show-through (single-page turns). */
function useSlotShowThrough(plan: TurnPlan | null, items: ReaderItem[], img: Omit<SlotImage, 'original'>, W: number) {
  const c = plan?.backExtra === 'paper' ? plan.frontContent : undefined;
  const item = c && c.kind === 'item' ? items[c.index] : undefined;
  const pick = item?.asset ? pickVariant(item.asset, W, { dpr: img.dpr, saveData: img.saveData }) : undefined;
  const cached = useCachedImage(item && !isWithheld(item) ? availableCachedPath(pick?.path, img.urlFor) : undefined, undefined, 'next');
  const orig = useCachedImage(item && !isWithheld(item) ? availableCachedPath(item.asset?.path, img.urlFor) : undefined, undefined, 'next');
  const src = cached.src || orig.src;
  return { src, box: undefined as { x: number; y: number; w: number; h: number } | undefined };
}

export default BookStage;
