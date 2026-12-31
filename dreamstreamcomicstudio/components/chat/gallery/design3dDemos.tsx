import React from 'react';
import type { Design3DArtifact } from '../../../apiTypes';
import type { GalleryDemo } from '../ComponentGallery';
import { Design3DCard } from '../artifacts/Design3DCard';
import { DELTA_WING_DEMO, DRONE_DESIGN_DEMO } from '../artifacts/design3d/demoDesign';

/** The same drone with something for the checks to say: a part left hanging is named in plain words. */
const checksDemo: Design3DArtifact = { ...DRONE_DESIGN_DEMO, warnings: ['Landing pad does not touch any other part.'] };

export const DESIGN3D_DEMOS: GalleryDemo[] = [
  { title: '3D design · a delta-wing aircraft (lofted body · airfoil wings · openings cut out · parts that glow · hologram, solid, x-ray, blueprint)', type: 'design_3d', category: 'World & media', node: <Design3DCard data={DELTA_WING_DEMO} /> },
  { title: '3D design (turn · zoom · pull apart · pick a part and ask · changed by talking)', type: 'design_3d', category: 'World & media', node: <Design3DCard data={DRONE_DESIGN_DEMO} /> },
  { title: '3D design · the checks found something (the checks line names the part)', type: 'design_3d', category: 'World & media', state: true, node: <Design3DCard data={checksDemo} /> }
];
