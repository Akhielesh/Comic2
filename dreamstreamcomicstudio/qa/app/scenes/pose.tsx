// QA scene `pose` (VIS-4; the scene contract is in qa/app/index.tsx): Show it with a drawing on the synthetic comic of
// the `direct` scene — the Panel sheet's People tab with Maya posed by the figure, the pose sheet open on her figure,
// and Draw it in Layout mode's place:
//
//   ?surface=app&scene=pose                  the People tab and the pose sheet (the figure, presets, Flip, Facing, limbs)
//                          &state=tab        the People tab only (the saved figure, Change the figure, Clear the pose)
//                          &state=sketch     Draw it: the layout sketch over a page with its bar
//                          &who=kids         a picture book: the big-picture figure (six presets, big handles)
//                          &guides=on        COMIC_DRAW_GUIDES on (Sketch a pose, Pose from a picture)
//
// Over the browser-safe QA controller: an edit is recorded in window.__qaOps; nothing is drawn, uploaded or spent.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { PeopleTab } from '../../../components/comicstudio/layout/direct/PeopleTab';
import { PoseSheet } from '../../../components/comicstudio/layout/direct/PoseSheet';
import { LayoutSketch } from '../../../components/comicstudio/layout/direct/LayoutSketch';
import { poseDemoDoc } from '../../../components/comicstudio/layout/direct/PoseGallery';
import { demoTransport } from '../../../components/comicstudio/layout/direct/PinGallery';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { useFormFactor } from '../../../components/comicstudio/mobile/useFormFactor';
import { controlsProfile } from '../../../shared/comic/direct/profile';
import { directEdit, type DirectChange } from '../../../shared/comic/direct/ops';
import { packFigure, startFigure } from '../../../shared/comic/direct/pose/skeleton';
import type { EditResult } from '../../../shared/comic/editor/scene';
import type { QaAppScene } from '../index';

type State = 'sheet' | 'tab' | 'sketch';
type Who = 'adult' | 'kids';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function PoseScene() {
  const state = useMemo(() => param<State>('state', ['sheet', 'tab', 'sketch'], 'sheet'), []);
  const who = useMemo(() => param<Who>('who', ['adult', 'kids'], 'adult'), []);
  const guides = useMemo(() => param<'on' | 'off'>('guides', ['on', 'off'], 'off') === 'on', []);
  const [init] = useState<QaSceneInit>(() => ({ doc: poseDemoDoc({ kids: who === 'kids' }), tab: 'pages', caps: guides ? { drawGuides: true } : {} }));
  const studio = useQaController(init);
  const ff = useFormFactor();
  const [sheet, setSheet] = useState(state === 'sheet');
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [said, setSaid] = useState('');
  const doc = studio.doc;
  const page = doc?.pages[0];
  const panel = page?.panels[1];
  if (!doc || !page || !panel) return null;
  const kid = who === 'kids';
  const profile = controlsProfile(studio.caps, doc, { widthClass: ff.widthClass, coarse: ff.coarse });
  const apply = (change: DirectChange) => {
    const r = directEdit(doc, { pageId: page.id, panelId: panel.id }, change);
    if (r.ok) void studio.patch(r.ops, { undo: true, label: r.label });
  };
  const commit = (r: EditResult) => {
    if (r.ok === false) return setSaid(r.reason);
    void studio.patch(r.ops, { undo: true, label: r.label });
    setSaid(r.label);
  };
  const maya = doc.cast.find((c) => c.id === 'c_maya')!;
  return (
    <main aria-labelledby="pose-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Panel sheet</p>
        <h1 id="pose-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          {state === 'sketch' ? 'Draw your own layout' : 'Show it with a drawing'}
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {state === 'sketch' ? 'Draw rough boxes for panels; a line across splits one, a scribble removes it.' : 'Pose the figure for anyone in a panel. Its words always go with the panel, for free.'}
        </p>
        {state === 'sketch' ? (
          <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
            <div className="relative w-full max-w-[18rem] overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]" style={{ aspectRatio: '2 / 3' }}>
              <LayoutSketch doc={doc} page={page} compose presentation="dock" barHost={host} onCommit={commit} onDone={() => setSaid('Left the sketch.')} />
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <div ref={setHost} className="relative min-w-0" />
              {said && <p role="status" className={cn('m-0 text-[12px]', MUTED)}>{said}</p>}
            </div>
          </div>
        ) : (
          <div className="max-w-[26rem] rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3">
            <PeopleTab doc={doc} page={page} panel={panel} profile={profile} kid={kid} readOnly={false} apply={apply} studio={studio} transport={demoTransport} />
          </div>
        )}
      </div>
      {sheet && (
        <PoseSheet
          name={maya.name}
          panelN={panel.n}
          start={startFigure(panel.direction?.cast?.c_maya?.poseGuide)}
          kids={kid}
          coarse={ff.coarse}
          phone={ff.widthClass === 'compact' || ff.heightClass === 'compact'}
          onUse={(figure, words) => {
            apply({ kind: 'figure', castId: 'c_maya', guide: packFigure(figure), words });
            setSheet(false);
          }}
          onClose={() => setSheet(false)}
        />
      )}
    </main>
  );
}

const scene: QaAppScene = { id: 'pose', title: 'Panel sheet: Show it with a drawing (the pose figure, pose drawings, Draw it)', Scene: PoseScene };
export default scene;
