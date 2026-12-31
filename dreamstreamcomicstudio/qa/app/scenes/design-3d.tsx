// QA scene `design-3d`: the 3D design card (components/chat/artifacts/Design3DCard) on a design the way the chat
// model writes one, with nothing reaching the network and nothing spent.
//
//   ?surface=app&scene=design-3d
//
// The card in its full layout: the stage (the flat drawing until a browser with WebGL brings the live view in) with
// its heads-up layer and tool rail, the version line with what changed, the report tabs (one per engine the design
// has figures for), the filters and the part list. The layout smoke runs it at every app-scene size: the stage's
// controls, the report grids and the part rows must all fit a 320 px phone.
//
//   &bench=1   the live stage by itself, driven from the address, to look at one thing the engine draws:
//     look=hologram|solid|xray|blueprint   design=delta|drone|motorcycle|stress (200 parts, 797 copies)   view=iso|front|top|right|back|left|bottom
//     explode=0..1   section=<x|y|z>:<0..1>[:flip]   tool=measure   ghost=<id,id>   tints=<id:ok,id:warn,id:fail>
//     pick=<id>   hide=<id,id>   build=1 (play the assembly once)   still=1 (reduced motion)   q=0|1|2 (hold quality)
//     h=<px>   the stage's height
//   Under the stage: the assembly and measure buttons, and what the stage last reported (view, measure, assembly).

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { Button } from '../../../components/ds';
import { CANVAS_BG, CHART_PLOT_BG, INK, MUTED, RADIUS_CONTROL } from '../../../components/chat/studioDesign';
import { Design3DCard } from '../../../components/chat/artifacts/Design3DCard';
import { DELTA_WING_DEMO, DRONE_DESIGN_DEMO } from '../../../components/chat/artifacts/design3d/demoDesign';
import motorcycleDesign from '../../../components/chat/artifacts/design3d/demoMotorcycle.json';
import type { StageBuild, StageHandle, StageMeasure, StageView, Verdict } from '../../../components/chat/artifacts/design3d/Design3DStage';
import type { ViewMode, ViewPreset } from '../../../components/chat/artifacts/design3d/engine';
import { normalizeDesignData } from '../../../shared/design3d/normalize';
import type { Design3DData } from '../../../shared/design3d/spec';
import { sizeWords, solveDesign, tidyNumber } from '../../../shared/design3d/solve';
import type { QaAppScene } from '../index';

const Design3DStage = lazy(() => import('../../../components/chat/artifacts/design3d/Design3DStage'));

const LOOKS: readonly ViewMode[] = ['hologram', 'solid', 'xray', 'blueprint'];
const VIEWS: readonly ViewPreset[] = ['iso', 'front', 'top', 'right', 'back', 'left', 'bottom'];
const NONE: ReadonlySet<string> = new Set();

/** Made by the component library: the busiest card a person is likely to see. */
const MOTORCYCLE = motorcycleDesign as unknown as Design3DData;
/** The same after a change, so that the version line is there too. */
const CHANGED: Design3DData = { ...MOTORCYCLE, version: 2, changed: MOTORCYCLE.parts.filter((p) => p.of === 'front-wheel' || p.of === 'headlight').map((p) => p.id), removed: ['Old seat'] };

const list = (v: string | null): string[] => (v ? v.split(',').filter(Boolean) : []);

/** The largest design the language allows: 200 parts of every shape, most of them four times over. */
const stressDesign = (): Design3DData => {
  const kinds = ['box', 'cylinder', 'cone', 'sphere', 'capsule', 'torus', 'tube', 'lathe', 'loft', 'wing', 'pipe', 'extrude'] as const;
  const parts: Design3DData['parts'] = [{ id: 'base', name: 'Base', kind: 'cylinder', radius: 1200, height: 10, material: 'aluminum' }];
  for (let i = 1; i < 200; i += 1) {
    const kind = kinds[i % kinds.length];
    const ring = 150 + (i % 20) * 52;
    parts.push({
      id: `p${i}`,
      name: `Part ${i}`,
      kind,
      size: [30, 20, 24],
      radius: kind === 'pipe' ? 3 : 14,
      tubeRadius: 4,
      innerRadius: 10,
      height: 30,
      profile: kind === 'lathe' ? [[0, 0], [12, 0], [16, 14], [6, 30], [0, 30]] : [[-14, -10], [14, -10], [18, 10], [-10, 12]],
      sections: [{ z: 0, size: [0, 0] }, { z: 14, size: [26, 18] }, { z: 34, size: [14, 10] }],
      span: 46,
      rootChord: 26,
      tipChord: 8,
      sweep: 30,
      path: [[0, 0, 0], [0, 10, 14], [0, 16, 34]],
      parent: 'base',
      position: [ring, 0, 20 + (i % 7) * 34],
      rotation: [0, 0, i * 9],
      repeat: { type: 'radial', count: 4, start: i * 4.6 },
      material: i % 3 ? 'abs' : 'aluminum',
      ...(i % 9 === 0 ? { glow: 0.8, color: '#6fe4ff' } : {})
    });
  }
  return { title: 'Stress design', units: 'mm', version: 1, parts };
};

const Bench: React.FC<{ q: URLSearchParams }> = ({ q }) => {
  const stage = useRef<StageHandle>(null);
  const data = useMemo(() => normalizeDesignData(q.get('design') === 'drone' ? DRONE_DESIGN_DEMO : q.get('design') === 'motorcycle' ? MOTORCYCLE : q.get('design') === 'stress' ? stressDesign() : DELTA_WING_DEMO), [q]);
  const solved = useMemo(() => (data ? solveDesign(data) : null), [data]);
  const [view, setView] = useState<StageView | null>(null);
  const [measure, setMeasure] = useState<StageMeasure | null>(null);
  const [build, setBuild] = useState<StageBuild | null>(null);
  const [selected, setSelected] = useState<string | null>(q.get('pick'));
  const look = LOOKS.find((l) => l === q.get('look')) ?? 'hologram';
  const preset = VIEWS.find((v) => v === q.get('view'));
  const still = q.get('still') === '1';
  const quality = q.get('q');
  const hidden = useMemo(() => new Set(list(q.get('hide'))), [q]);
  const ghost = useMemo(() => new Set(list(q.get('ghost'))), [q]);
  const tints = useMemo(() => {
    const out = new Map<string, Verdict>();
    for (const pair of list(q.get('tints'))) {
      const [id, verdict] = pair.split(':');
      if (verdict === 'ok' || verdict === 'warn' || verdict === 'fail') out.set(id, verdict);
    }
    return out.size ? out : undefined;
  }, [q]);
  const section = useMemo(() => {
    const [axis, at, flip] = (q.get('section') ?? '').split(':');
    return axis === 'x' || axis === 'y' || axis === 'z' ? { axis: axis as 'x' | 'y' | 'z', at: Number(at) || 0, flip: flip === 'flip' } : null;
  }, [q]);
  const sizes = useMemo(() => (solved ? { width: `${tidyNumber(solved.size[0])} mm`, depth: `${tidyNumber(solved.size[1])} mm`, height: `${tidyNumber(solved.size[2])} mm` } : undefined), [solved]);

  // The stage is lazy: a view or an assembly asked for in the address waits until it is there.
  useEffect(() => {
    if (!preset && q.get('build') !== '1') return;
    const t = window.setTimeout(() => {
      if (preset) stage.current?.setView(preset);
      if (q.get('build') === '1') stage.current?.playBuild();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [preset, q]);

  if (!data || !solved) return null;
  return (
    <div className="space-y-3">
      <div className={cn('relative w-full overflow-hidden border border-[var(--ds-hairline)]', RADIUS_CONTROL, CHART_PLOT_BG)} style={{ height: `${Number(q.get('h')) || 416}px` }}>
        <Suspense fallback={null}>
          <Design3DStage
            ref={stage}
            solved={solved}
            changed={[]}
            mode={look}
            explode={Number(q.get('explode')) || 0}
            hidden={hidden.size ? hidden : NONE}
            selected={selected}
            live
            motion={!still}
            autoRotate={false}
            labels={selected ? [{ part: selected, text: data.parts.find((p) => p.id === selected)?.name ?? selected, picked: true }] : []}
            sizes={sizes}
            label={`3D model of ${data.title}: ${data.parts.length} parts, ${sizeWords(solved.size)}`}
            ghost={ghost.size ? ghost : undefined}
            tints={tints}
            section={section}
            tool={q.get('tool') === 'measure' ? 'measure' : 'pick'}
            quality={quality === '0' ? 0 : quality === '1' ? 1 : quality === '2' ? 2 : undefined}
            onMeasure={setMeasure}
            onView={setView}
            onBuild={setBuild}
            onSelect={setSelected}
            onHover={() => undefined}
            onUse={() => undefined}
            onFail={() => undefined}
          />
        </Suspense>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => stage.current?.playBuild()}>
          Play the assembly
        </Button>
        <Button size="sm" variant="secondary" onClick={() => stage.current?.stopBuild()}>
          Stop the assembly
        </Button>
        <Button size="sm" variant="secondary" onClick={() => stage.current?.clearMeasure()}>
          Clear the measure
        </Button>
      </div>
      <pre data-qa-readout className={cn('whitespace-pre-wrap text-[11px] leading-4 tabular-nums [overflow-wrap:anywhere]', MUTED)}>
        {JSON.stringify({ view, measure, build, selected })}
      </pre>
    </div>
  );
};

const Scene: React.FC = () => {
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  return (
    <main className={cn('min-h-[100dvh] px-3 py-4 sm:px-6', CANVAS_BG, INK)}>
      <div className="mx-auto w-full max-w-[720px]">{q.get('bench') === '1' ? <Bench q={q} /> : <Design3DCard data={CHANGED} />}</div>
    </main>
  );
};

const scene: QaAppScene = { id: 'design-3d', title: '3D design card: stage, what changed, engine reports and parts', Scene };

export default scene;
