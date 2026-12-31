import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { tidyNumber, type SolvedDesign } from '../../../../shared/design3d/solve';
import { cn } from '../../../../lib/utils';
import { OVERLAY } from '../../studioDesign';
import { DesignEngine, type StageBuild, type StageMeasure, type StageSection, type StageTool, type StageView, type Verdict, type ViewMode, type ViewPreset } from './engine';
import type { Quality } from './fxPost';
import { readStageColors } from './stageColors';

// The live 3D stage: a canvas run by the engine, and a layer of labels that follow parts on screen. This file
// and the engine are the only ones that load three.js, and the card loads them lazily, so a chat that never
// opens a design in 3D never downloads it.

export interface StageHandle {
  frame: (ids?: string[]) => void;
  setView: (preset: ViewPreset) => void;
  exportStl: () => Promise<Blob>;
  exportGlb: () => Promise<Blob>;
  snapshot: () => string;
  /** Assemble the design part by part, in order, then hold the finished design. */
  playBuild: () => void;
  /** Stop and show everything. */
  stopBuild: () => void;
  clearMeasure: () => void;
}

export interface StageLabel {
  /** The part it follows. */
  part: string;
  text: string;
  picked?: boolean;
}

export interface StageSizes {
  width: string;
  depth: string;
  height: string;
}

export type { StageBuild, StageMeasure, StageSection, StageTool, StageView, Verdict };

interface StageProps {
  solved: SolvedDesign;
  /** Part ids changed in this version: they breathe for a moment when the design arrives. */
  changed: readonly string[];
  mode: ViewMode;
  explode: number;
  hidden: ReadonlySet<string>;
  selected: string | null;
  /** The pointer turns and zooms the view. Off until the person taps it, so a card never steals a scroll. */
  live: boolean;
  motion: boolean;
  autoRotate: boolean;
  labels: StageLabel[];
  /** The overall sizes, shown on the measure lines of the blueprint. */
  sizes?: StageSizes;
  label: string;
  /** Parts that are filtered out: drawn faint, not pickable. */
  ghost?: ReadonlySet<string>;
  /** Colour parts by a check's verdict; absent means their own colours. */
  tints?: ReadonlyMap<string, Verdict>;
  /**
   * A cut-away: everything on one side of a plane is hidden, and the cut faces are hatched. `at` is 0 to 1
   * across the design along the axis. The hidden side is the one towards the usual eye point (the right for x,
   * the front for y, the top for z); `flip` hides the other.
   */
  section?: StageSection | null;
  /** `measure`: two clicks on the model give a distance, drawn as a line with its length. */
  tool?: StageTool;
  /** A finished measurement in millimetres, in the design's axes; null when it is cleared or begun again. */
  onMeasure?: (m: StageMeasure | null) => void;
  /**
   * Where the eye is: `azimuth` in degrees around the design (0 from the front, 90 from the right, 180 from
   * behind), `elevation` in degrees above the ground, `scale` in millimetres per screen pixel at the centre of
   * view. Called at most about ten times a second and only when it changed.
   */
  onView?: (v: StageView) => void;
  /** Progress of the assembly animation, 0 to 1, with the id of the part being placed. */
  onBuild?: (b: StageBuild) => void;
  /** Hold the picture quality (2 full, 1 lighter, 0 plain) instead of following the device's speed. For test pages. */
  quality?: Quality | 'auto';
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onUse: () => void;
  /** The browser could not start a 3D view, or the view broke. */
  onFail: () => void;
}

const LABEL = cn('absolute left-0 top-0 max-w-[14rem] px-2 py-1 text-[11px] font-medium leading-4 [overflow-wrap:anywhere]', OVERLAY);
const DOT = 'absolute left-0 top-0 size-2 rounded-full border border-[var(--ds-raised)] bg-[var(--ds-ink)]';

const Design3DStage = forwardRef<StageHandle, StageProps>(function Design3DStage(props, ref) {
  const { solved, changed, mode, explode, hidden, selected, live, motion, autoRotate, labels, sizes, label, ghost, tints, section, tool, quality } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<DesignEngine | null>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const rule = useRef<SVGSVGElement>(null);
  const latest = useRef(props);
  latest.current = props;

  /** Move every label to where its part is on screen now. Runs after each drawn frame, outside React. */
  const place = () => {
    const e = engine.current;
    if (!e) return;
    type Box = { x0: number; x1: number; y0: number; y1: number };
    // Labels already placed this frame, as boxes: a later label steps up until it is clear of them.
    const taken: Box[] = [];
    // The readouts over the stage (Hud.tsx) are in a label's way as well: a label never sits under one. Measured
    // in the stage's own corner, each frame: they wrap and come and go with the width and the look.
    const stage = wrap.current?.getBoundingClientRect();
    const plates: Box[] = [];
    if (stage && wrap.current) {
      for (const p of Array.from(wrap.current.parentElement?.querySelectorAll('.d3-hud [data-hud]:not([data-hud="hover"])') ?? [])) {
        const r = p.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) plates.push({ x0: r.left - stage.left, x1: r.right - stage.left, y0: r.top - stage.top, y1: r.bottom - stage.top });
      }
    }
    const put = (el: HTMLElement | undefined, at: { x: number; y: number } | null, dot?: HTMLElement) => {
      if (dot) {
        dot.style.visibility = at ? 'visible' : 'hidden';
        if (at) dot.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -50%)`;
      }
      if (!el) return;
      el.style.visibility = at ? 'visible' : 'hidden';
      if (!at) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // Whole inside the stage sideways: its dot still marks the part.
      const x = stage ? Math.max(4, Math.min(Math.round(at.x - w / 2), Math.round(stage.width) - w - 4)) : Math.round(at.x - w / 2);
      let y = Math.round(at.y - h - 10);
      const over = (t: Box) => x < t.x1 && x + w > t.x0 && y < t.y1 && y + h > t.y0;
      // A label steps up past what is in its way; under a readout at the top of the stage it steps down instead,
      // and keeps going down past the labels below it.
      let down = false;
      for (let tries = 0; tries < 8; tries += 1) {
        const plate = plates.find(over);
        if (plate) {
          down = !!stage && (plate.y0 + plate.y1) / 2 < stage.height / 2;
          y = Math.round(down ? plate.y1 + 4 : plate.y0 - h - 4);
          continue;
        }
        const hit = taken.find(over);
        if (!hit) break;
        y = down ? hit.y1 + 4 : hit.y0 - h - 4;
      }
      taken.push({ x0: x, x1: x + w, y0: y, y1: y + h });
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    // The measurement first: its length keeps its place and the part labels step around it.
    const m = e.measureState();
    const from = m ? e.projectPoint(m.from) : null;
    const to = m?.to ? e.projectPoint(m.to) : null;
    const length = els.current.get('measure:length');
    if (length && m?.to) length.textContent = `${tidyNumber(m.distance)} mm`;
    // The measured line is drawn over the canvas as well as in it: a one-pixel line in the picture is easy to lose.
    if (rule.current) {
      rule.current.style.visibility = from && to ? 'visible' : 'hidden';
      if (from && to) {
        for (const line of Array.from(rule.current.querySelectorAll('line'))) {
          line.setAttribute('x1', String(from.x));
          line.setAttribute('y1', String(from.y));
          line.setAttribute('x2', String(to.x));
          line.setAttribute('y2', String(to.y));
        }
      }
    }
    put(undefined, from, els.current.get('measure:from'));
    put(undefined, to, els.current.get('measure:to'));
    put(length, from && to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : null);
    for (const l of latest.current.labels) put(els.current.get(`part:${l.part}`), e.projectPart(l.part), els.current.get(`dot:${l.part}`));
    const anchors = latest.current.mode === 'blueprint' && latest.current.sizes ? e.dimensionAnchors() : null;
    for (const key of ['width', 'depth', 'height'] as const) {
      const at = anchors?.[key];
      put(els.current.get(`size:${key}`), at ? e.projectPoint(at) : null);
    }
  };

  useEffect(() => {
    const box = wrap.current;
    const el = canvas.current;
    if (!box || !el) return;
    let e: DesignEngine;
    try {
      e = new DesignEngine(el, readStageColors(box), {
        onSelect: (id) => latest.current.onSelect(id),
        onHover: (id) => latest.current.onHover(id),
        onUse: () => latest.current.onUse(),
        onMeasure: (m) => latest.current.onMeasure?.(m),
        onView: (v) => latest.current.onView?.(v),
        onBuild: (b) => latest.current.onBuild?.(b),
        onError: () => latest.current.onFail(),
        onFrame: place
      });
    } catch {
      latest.current.onFail();
      return;
    }
    engine.current = e;
    const size = () => {
      const r = box.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) e.resize(r.width, r.height);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(box);
    let inView = true;
    const run = () => e.setRunning(inView && !document.hidden);
    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      run();
    });
    io.observe(box);
    document.addEventListener('visibilitychange', run);
    const theme = new MutationObserver(() => e.setColors(readStageColors(box)));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-ds-skin'] });
    run();
    return () => {
      ro.disconnect();
      io.disconnect();
      theme.disconnect();
      document.removeEventListener('visibilitychange', run);
      e.dispose();
      engine.current = null;
    };
    // The engine lives as long as the canvas; everything else reaches it through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A set, a map or a plane that says the same as last time is not sent to the engine again.
  const ghostKey = ghost ? [...ghost].sort().join('\n') : '';
  const tintKey = tints ? [...tints].map(([id, verdict]) => `${id}=${verdict}`).sort().join('\n') : '';
  const sectionKey = section ? `${section.axis}|${section.at}|${section.flip ? 1 : 0}` : '';

  useEffect(() => {
    if (quality !== undefined) engine.current?.setQuality(quality);
  }, [quality]);
  useEffect(() => {
    engine.current?.setMotion(motion);
  }, [motion]);
  useEffect(() => {
    engine.current?.setDesign(solved, changed);
    // `changed` belongs to the design it arrived with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solved]);
  useEffect(() => {
    engine.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    engine.current?.setExplode(explode);
  }, [explode]);
  useEffect(() => {
    engine.current?.setHidden(hidden);
  }, [hidden]);
  useEffect(() => {
    engine.current?.setGhost(ghost);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghostKey]);
  useEffect(() => {
    engine.current?.setTints(tints);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tintKey]);
  useEffect(() => {
    engine.current?.setSection(section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionKey]);
  useEffect(() => {
    engine.current?.setTool(tool);
  }, [tool]);
  useEffect(() => {
    engine.current?.setSelected(selected);
  }, [selected]);
  useEffect(() => {
    engine.current?.setInteractive(live);
  }, [live]);
  useEffect(() => {
    engine.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);
  useEffect(place);

  useImperativeHandle(
    ref,
    () => ({
      frame: (ids) => engine.current?.frame(ids),
      setView: (preset) => engine.current?.setView(preset),
      exportStl: () => (engine.current ? engine.current.exportStl() : Promise.reject(new Error('The 3D view is not open.'))),
      exportGlb: () => (engine.current ? engine.current.exportGlb() : Promise.reject(new Error('The 3D view is not open.'))),
      snapshot: () => engine.current?.snapshot() ?? '',
      playBuild: () => engine.current?.playBuild(),
      stopBuild: () => engine.current?.stopBuild(),
      clearMeasure: () => engine.current?.clearMeasure()
    }),
    []
  );

  const keep = (key: string) => (el: HTMLElement | null) => {
    if (el) els.current.set(key, el);
    else els.current.delete(key);
  };

  return (
    <div ref={wrap} className="absolute inset-0">
      <canvas ref={canvas} role="img" aria-label={label} className="block h-full w-full outline-none" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {labels.map((l) => (
          <React.Fragment key={l.part}>
            <span ref={keep(`dot:${l.part}`)} className={DOT} style={{ visibility: 'hidden' }} />
            <span ref={keep(`part:${l.part}`)} className={cn(LABEL, l.picked && 'font-semibold')} style={{ visibility: 'hidden' }}>
              {l.text}
            </span>
          </React.Fragment>
        ))}
        {mode === 'blueprint' &&
          sizes &&
          (['width', 'depth', 'height'] as const).map((key) => (
            <span key={key} ref={keep(`size:${key}`)} className={cn(LABEL, 'tabular-nums')} style={{ visibility: 'hidden' }}>
              {sizes[key]}
            </span>
          ))}
        <svg ref={rule} className="absolute inset-0 h-full w-full" style={{ visibility: 'hidden' }}>
          <line className="stroke-[var(--ds-raised)]" strokeWidth={3.5} strokeLinecap="round" />
          <line className="stroke-[var(--ds-ink)]" strokeWidth={1.25} strokeLinecap="round" />
        </svg>
        <span ref={keep('measure:from')} className={DOT} style={{ visibility: 'hidden' }} />
        <span ref={keep('measure:to')} className={DOT} style={{ visibility: 'hidden' }} />
        <span ref={keep('measure:length')} className={cn(LABEL, 'font-semibold tabular-nums')} style={{ visibility: 'hidden' }} />
      </div>
    </div>
  );
});

export default Design3DStage;
