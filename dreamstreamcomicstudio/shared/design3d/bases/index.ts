// The engineered starting points, by name.

import { aircraft } from './aircraft.js';
import type { BaseModule } from './kit.js';
import { motorcycle } from './motorcycle.js';
import { multicopter } from './multicopter.js';
import { robotArm, rover } from './robots.js';

const BASES: readonly BaseModule[] = [motorcycle, aircraft, multicopter, robotArm, rover];
const NAMES = new Map(BASES.flatMap((b) => [b.use, ...(b.also ?? [])].map((name) => [name, b] as const)));

export const designBases = (): readonly BaseModule[] => BASES;
export const findBase = (use: unknown): BaseModule | undefined => (typeof use === 'string' ? NAMES.get(use.trim().toLowerCase().replace(/[\s-]+/g, '_')) : undefined);

export * from './kit.js';
