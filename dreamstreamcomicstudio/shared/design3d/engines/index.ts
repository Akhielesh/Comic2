import { registerDesignEngine } from '../engines.js';
import { mechanicsEngine } from './mechanics.js';
import { buoyancyEngine } from './buoyancy.js';
import { powerEngine } from './power.js';
import { flightEngine } from './flight.js';
import { heatEngine } from './heat.js';

// The engines the 3D design language ships with, in the order their reports are shown. A new topic is one module
// with the DesignEngineModule shape and one line here.
for (const engine of [mechanicsEngine, powerEngine, flightEngine, buoyancyEngine, heatEngine]) registerDesignEngine(engine);

export { mechanicsEngine, buoyancyEngine, powerEngine, flightEngine, heatEngine };
export { convexHull, insideMargin } from './mechanics.js';
export { powerPicture, timeWords, USABLE_ENERGY } from './power.js';
