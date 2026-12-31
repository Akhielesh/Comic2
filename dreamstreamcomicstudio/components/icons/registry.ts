import { DRAWINGS } from './drawings';
import type { IconDrawing } from './types';

// Every icon in the app, by name. No React here, so scripts can read it too.

/** The icons by category, in the order the browser and the docs show them. */
export const ICON_SETS = DRAWINGS;

const ALL = {
  ...DRAWINGS.Travel,
  ...DRAWINGS.Stays,
  ...DRAWINGS.Food,
  ...DRAWINGS.Sights,
  ...DRAWINGS.Weather,
  ...DRAWINGS.Money,
  ...DRAWINGS.Shopping,
  ...DRAWINGS['Books and films'],
  ...DRAWINGS.Files,
  ...DRAWINGS.Health,
  ...DRAWINGS.Sport,
  ...DRAWINGS.Work,
  ...DRAWINGS.Data,
  ...DRAWINGS.News,
  ...DRAWINGS.Tools,
  ...DRAWINGS.Learning,
  ...DRAWINGS.Status,
  ...DRAWINGS['Map pins']
};

/** The name of an icon: `train`, `gluten-free`, `chart-line`. A wrong one is a type error. */
export type IconName = keyof typeof ALL;

/** Every drawing, by name. */
export const ICONS: Readonly<Record<IconName, IconDrawing>> = ALL;

export const ICON_NAMES = /* @__PURE__ */ Object.keys(ALL) as IconName[];

/** Whether a string from outside (a tool, a saved record) is the name of an icon. */
export const isIconName = (value: unknown): value is IconName => typeof value === 'string' && Object.prototype.hasOwnProperty.call(ALL, value);
