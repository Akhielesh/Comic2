import type { DesignEnvironment } from '../spec.js';

// The air a design works in. Thin air lifts less, pushes less and cools less, so the flight, aerodynamics and heat
// engines all take it from here.

/** kg/m³: air at sea level and 15 °C. */
export const SEA_LEVEL_DENSITY = 1.225;

/** Air density at the design's height, by the standard atmosphere (good to about 11 km). */
export const airDensity = (env: DesignEnvironment): number => SEA_LEVEL_DENSITY * Math.max(0.05, 1 - 2.25577e-5 * Math.min(20_000, env.altitudeM ?? 0)) ** 4.2559;

/** How dense the air is against sea level, 0 to 1. */
export const airShare = (env: DesignEnvironment): number => airDensity(env) / SEA_LEVEL_DENSITY;
