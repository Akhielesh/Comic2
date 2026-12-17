// Gallery demo "Show it with a drawing" (VIS-4; docs/features/direct.md § Show it with a drawing, page-compositions.md
// § Draw it): the pose figure (drag a joint, the presets, Flip, Facing, Raise / Lower / Bend and the words it writes),
// its big-picture variant, the People tab's three pose ways with a saved figure, and Draw it in Layout mode on a
// synthetic page. Everything lands on a local copy of the comic: nothing is drawn, uploaded or charged here.

import React, { useMemo, useState } from 'react';
import { PenLine } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE } from '../../../chat/studioDesign';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { applyOps } from '../../../../shared/comic/ops';
import { faceFigure, moveJoint, packFigure, poseWords, presetFigure, J } from '../../../../shared/comic/direct/pose/skeleton';
import { controlsProfile } from '../../../../shared/comic/direct/profile';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import type { EditResult } from '../../../../shared/comic/editor/scene';
import { directDemoDoc, useDirectDemoStudio } from './DirectGallery';
import { demoTransport } from './PinGallery';
import { PoseFigure } from './PoseFigure';
import { PeopleTab } from './PeopleTab';
import { LayoutSketch } from './LayoutSketch';
import { Segmented } from '../../../ds/Segmented';
import { GhostButton } from '../../board/ui';

const Figure: React.FC<{ title: string; note: string; testId: string; children: React.ReactNode }> = ({ title, note, testId, children }) => (
  <figure className="m-0 flex min-w-0 flex-col gap-2" data-testid={testId}>
    <figcaption className="flex min-w-0 flex-col gap-0.5">
      <span className={OVERLINE}>{title}</span>
      <span className={cn('text-[12px] leading-snug', MUTED)}>{note}</span>
    </figcaption>
    {children}
  </figure>
);

/** The demo comic with Maya posed by the figure in panel 2 (the QA scene `pose` reads the same). */
export const poseDemoDoc = (opts: { kids?: boolean; posed?: boolean } = {}): ComicDoc => {
  const doc = directDemoDoc('planned', opts);
  if (opts.posed === false) return doc;
  const figure = faceFigure(moveJoint(presetFigure('stand'), J.lHand, { x: 0.66, y: 0.08 }), 'right');
  const r = directEdit(doc, { pageId: 'pg_direct_1', panelId: 'pn_direct_2' }, { kind: 'figure', castId: 'c_maya', guide: packFigure(figure) });
  return r.ok ? applyOps(doc, r.ops) : doc;
};

/** The figure on its own: drag a joint, or Tab to one and use the arrow keys; the words follow. */
const FigureDemo: React.FC<{ kids?: boolean }> = ({ kids = false }) => {
  const [figure, setFigure] = useState(() => presetFigure(kids ? 'wave' : 'stand'));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative w-full max-w-[16rem] overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]" style={{ aspectRatio: '1 / 1' }}>
        <PoseFigure figure={figure} onChange={setFigure} kids={kids} name={kids ? 'Leo' : 'Maya'} />
      </div>
      {!kids && (
        <Segmented
          label="Facing"
          size="sm"
          value={figure.facing}
          options={[
            { value: 'front', label: 'Front' },
            { value: 'left', label: 'Left' },
            { value: 'right', label: 'Right' },
            { value: 'back', label: 'Back' }
          ]}
          onChange={(f) => setFigure((was) => faceFigure(was, f))}
        />
      )}
      <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)]">Says: {poseWords(figure)}</p>
    </div>
  );
};

/** The People tab with Maya's saved figure, and (guides on) Sketch a pose and Pose from a picture. */
const PeopleDemo: React.FC<{ guides: boolean }> = ({ guides }) => {
  const initial = useMemo(() => poseDemoDoc(), []);
  const studio = useDirectDemoStudio(initial);
  const doc = studio.doc!;
  const page = doc.pages[0];
  const panel = page.panels[1];
  const profile = controlsProfile(studio.caps, doc, { widthClass: 'expanded', coarse: false });
  const apply = (change: DirectChange) => {
    const r = directEdit(doc, { pageId: page.id, panelId: panel.id }, change);
    if (r.ok) void studio.patch(r.ops, { undo: true, label: r.label });
  };
  const caps = { ...studio.caps, drawGuides: guides };
  return (
    <div className="max-w-[24rem]">
      <PeopleTab doc={doc} page={page} panel={panel} profile={profile} kid={false} readOnly={false} apply={apply} studio={{ ...studio, caps }} transport={demoTransport} />
    </div>
  );
};

/**
 * Draw it: a synthetic page in Layout mode's place, drawn over by hand. Behind "Try Draw it" (and gone again on Done or
 * Esc), as in Layout mode, so its Esc and Undo keys never reach the gallery's other demos.
 */
const SketchDemo: React.FC = () => {
  const initial = useMemo(() => directDemoDoc('planned'), []);
  const studio = useDirectDemoStudio(initial);
  const [on, setOn] = useState(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [said, setSaid] = useState('');
  const doc = studio.doc!;
  const page = doc.pages[0];
  const commit = (r: EditResult) => {
    if (r.ok === false) {
      setSaid(r.reason);
      return;
    }
    void studio.patch(r.ops, { undo: true, label: r.label });
    setSaid(`${r.label}. Undo puts it back.`);
  };
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-3">
      <div className="relative w-full max-w-[16rem] overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]" style={{ aspectRatio: '2 / 3' }}>
        {on ? (
          <LayoutSketch
            key={page.panels.length}
            doc={doc}
            page={page}
            compose
            presentation="dock"
            barHost={host}
            onCommit={commit}
            onDone={() => {
              setOn(false);
              setSaid((s) => s || 'Left the sketch.');
            }}
          />
        ) : (
          <div className="grid h-full place-items-center p-3">
            <GhostButton size="sm" className="coarse:min-h-11" onClick={() => {
              setSaid('');
              setOn(true);
            }} data-testid="pose-demo-sketch-start">
              <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden /> Try Draw it
            </GhostButton>
          </div>
        )}
      </div>
      <div className="flex min-w-0 max-w-[20rem] flex-1 flex-col gap-2">
        <div ref={setHost} className="relative min-w-0" />
        {said && <p className={cn('m-0 text-[12px] leading-snug', MUTED)} role="status">{said}</p>}
      </div>
    </div>
  );
};

export const PoseGallery: React.FC = () => (
  <div className="grid min-w-0 gap-6 md:grid-cols-2" data-testid="pose-gallery">
    <Figure title="Pose the figure" note="Drag a hand or a foot: the arm or leg keeps its length. Tab to a joint and use the arrow keys (Shift for bigger steps). The words go with the panel for free." testId="pose-demo-figure">
      <FigureDemo />
    </Figure>
    <Figure title="Big pictures" note="The big-picture variant: big handles, the six presets in the sheet, no twist." testId="pose-demo-kids">
      <FigureDemo kids />
    </Figure>
    <Figure title="Three ways to show a pose" note="The figure for everyone; Sketch a pose and Pose from a picture where guide pictures are on. A photo of a real person is refused." testId="pose-demo-people">
      <PeopleDemo guides />
    </Figure>
    <Figure title="Draw it (Layout mode)" note="Draw rough boxes for panels; a line across splits one, a scribble removes it. Use this layout puts the frames on the page as one Undo." testId="pose-demo-sketch">
      <SketchDemo />
    </Figure>
  </div>
);

export default PoseGallery;
