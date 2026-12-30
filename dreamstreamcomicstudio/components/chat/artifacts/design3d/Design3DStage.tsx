import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { SolvedDesign } from '../../../../shared/design3d/solve';
import { cn } from '../../../../lib/utils';
import { OVERLAY } from '../../studioDesign';
import { DesignEngine, type ViewMode, type ViewPreset } from './engine';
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
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onUse: () => void;
  /** The browser could not start a 3D view. */
  onFail: () => void;
}

const LABEL = cn('absolute left-0 top-0 max-w-[14rem] px-2 py-1 text-[11px] font-medium leading-4 [overflow-wrap:anywhere]', OVERLAY);

const Design3DStage = forwardRef<StageHandle, StageProps>(function Design3DStage(props, ref) {
  const { solved, changed, mode, explode, hidden, selected, live, motion, autoRotate, labels, sizes, label } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<DesignEngine | null>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const latest = useRef(props);
  latest.current = props;

  /** Move every label to where its part is on screen now. Runs after each drawn frame, outside React. */
  const place = () => {
    const e = engine.current;
    if (!e) return;
    // Labels already placed this frame, as boxes: a later label steps up until it is clear of them.
    const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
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
      const x = Math.round(at.x - w / 2);
      let y = Math.round(at.y - h - 10);
      for (let tries = 0; tries < 6; tries += 1) {
        const hit = taken.find((t) => x < t.x1 && x + w > t.x0 && y < t.y1 && y + h > t.y0);
        if (!hit) break;
        y = hit.y0 - h - 4;
      }
      taken.push({ x0: x, x1: x + w, y0: y, y1: y + h });
      el.style.transform = `translate(${x}px, ${y}px)`;
    };
    for (const l of latest.current.labels) put(els.current.get(`part:${l.part}`), e.projectPart(l.part), els.current.get(`dot:${l.part}`));
    const anchors = latest.current.mode === 'blueprint' && latest.current.sizes ? e.dimensionAnchors() : null;
    for (const key of ['width', 'depth', 'height'] as const) put(els.current.get(`size:${key}`), anchors ? e.projectPoint(anchors[key]) : null);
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
      snapshot: () => engine.current?.snapshot() ?? ''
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
            <span ref={keep(`dot:${l.part}`)} className="absolute left-0 top-0 size-2 rounded-full border border-[var(--ds-raised)] bg-[var(--ds-ink)]" style={{ visibility: 'hidden' }} />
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
      </div>
    </div>
  );
});

export default Design3DStage;
