import type { IconCategory, IconSet } from '../types';
import { DATA } from './data';
import { FILES } from './files';
import { FOOD } from './food';
import { HEALTH } from './health';
import { LEARNING } from './learning';
import { MEDIA } from './media';
import { MONEY } from './money';
import { NEWS } from './news';
import { PINS } from './pins';
import { SHOPPING } from './shopping';
import { SIGHTS } from './sights';
import { SPORT } from './sport';
import { STATUS } from './status';
import { STAYS } from './stays';
import { TOOLS } from './tools';
import { TRAVEL } from './travel';
import { WEATHER } from './weather';
import { WORK } from './work';

// The drawings as they are written, by category, in the order the browser and the docs show them. The app does not load
// these: tools/bake.mjs works them out once and writes drawings.ts, so no page spends time on arithmetic.

export const SOURCES: Record<IconCategory, IconSet> = {
  Travel: TRAVEL,
  Stays: STAYS,
  Food: FOOD,
  Sights: SIGHTS,
  Weather: WEATHER,
  Money: MONEY,
  Shopping: SHOPPING,
  'Books and films': MEDIA,
  Files: FILES,
  Health: HEALTH,
  Sport: SPORT,
  Work: WORK,
  Data: DATA,
  News: NEWS,
  Tools: TOOLS,
  Learning: LEARNING,
  Status: STATUS,
  'Map pins': PINS
};
