// QA scene `design-3d`: the 3D design card (components/chat/artifacts/Design3DCard) on a design the way the chat
// model writes one, with nothing reaching the network and nothing spent.
//
//   ?surface=app&scene=design-3d
//
// The card in its full layout: the stage (the flat drawing until a browser with WebGL brings the live view in), the
// version line with what changed, the engines' reports (mechanics, electricity, flight, heat) and the part list.
// The layout smoke runs it at every app-scene size: the stage's controls, the report grids and the part rows must
// all fit a 320 px phone.

import React from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { Design3DCard } from '../../../components/chat/artifacts/Design3DCard';
import { DRONE_DESIGN_DEMO } from '../../../components/chat/artifacts/design3d/demoDesign';
import type { QaAppScene } from '../index';

const Scene: React.FC = () => (
  <main className={cn('min-h-[100dvh] px-3 py-4 sm:px-6', CANVAS_BG, INK)}>
    <div className="mx-auto w-full max-w-[720px]">
      <Design3DCard data={DRONE_DESIGN_DEMO} />
    </div>
  </main>
);

const scene: QaAppScene = { id: 'design-3d', title: '3D design card: stage, what changed, engine reports and parts', Scene };

export default scene;
