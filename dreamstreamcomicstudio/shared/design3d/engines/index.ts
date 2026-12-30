import { registerDesignEngine } from '../engines.js';
import { mechanicsEngine } from './mechanics.js';
import { buoyancyEngine } from './buoyancy.js';
import { powerEngine } from './power.js';
import { flightEngine } from './flight.js';
import { aeroEngine } from './aero.js';
import { structureEngine } from './structure.js';
import { heatEngine } from './heat.js';

// The engines the 3D design language ships with, in the order their reports are shown. A new topic is one module
// with the DesignEngineModule shape and one line here.
for (const engine of [mechanicsEngine, powerEngine, flightEngine, aeroEngine, structureEngine, buoyancyEngine, heatEngine]) registerDesignEngine(engine);

export { mechanicsEngine, buoyancyEngine, powerEngine, flightEngine, aeroEngine, structureEngine, heatEngine };
export { liftingSurfaces, wingOf, MAX_LIFT, OSWALD, TAIL_IN_DOWNWASH, ZERO_LIFT_DRAG, type LiftingSurface, type Wing } from './aero.js';
export { wingRootModulus, LOAD_FACTOR, MATERIAL_STRENGTH, SAFETY_FACTOR } from './structure.js';
export { lifters, thrustLine, type Lifter } from './thrust.js';
export { convexHull, insideMargin } from './mechanics.js';
export { powerPicture, timeWords, USABLE_ENERGY } from './power.js';
