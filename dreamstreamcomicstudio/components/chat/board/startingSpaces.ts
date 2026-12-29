// Spaces a person can start from, so a new board is never an empty page. The market and day boards come from the
// shared templates; spaces built on the person's own data are in personalSpaces.ts.
import type { BoardPurpose, BoardSection, NewTile } from '../../../shared/board/types';
import type { DatasetKind } from '../../../shared/board/data/types';
import { DASHBOARD_TEMPLATES, createDashboard, getDashboard } from '../../../services/customDashboards';
import { PERSONAL_SPACES } from './personalSpaces';

export interface StartingSpace {
  id: string;
  name: string;
  icon: string;
  /** One sentence on what it is for. */
  description: string;
  group: 'personal' | 'live';
  tiles: (NewTile & { sectionId?: string })[];
  sections?: BoardSection[];
  purpose?: BoardPurpose;
  /** Opens the import sheet for this kind of data once the space is made. */
  startWith?: DatasetKind;
}

export { PERSONAL_SPACES };

/** Shorter words than the template's own, where they help someone choose. */
const WHAT_FOR: Record<string, string> = {
  markets: 'Apple, the S&P 500 and the business headlines.',
  'my-day': 'The weather where you are and today’s top stories.',
  'trader-desk': 'The live tape, market mood, the yield curve and who is positioned where.',
  'macro-watch': 'The yield curve, the national debt, market mood and economy news.',
  'metals-energy': 'Gold, silver, copper and crude oil, with the news that moves them.',
  'crypto-pulse': 'Bitcoin, funding rates, stablecoins and crypto mood.'
};

/** "My day" is the person's own day; this one is the weather and the news. */
const NAMED: Record<string, string> = { 'my-day': 'Weather and headlines' };

const LIVE_SPACES: StartingSpace[] = DASHBOARD_TEMPLATES.map((t) => ({
  id: t.id,
  name: NAMED[t.id] ?? t.name,
  icon: t.icon,
  description: WHAT_FOR[t.id] ?? t.description,
  group: 'live',
  tiles: t.tiles,
  purpose: { kind: t.id === 'my-day' ? 'day' : 'markets', source: 'inferred' }
}));

export const STARTING_SPACES: readonly StartingSpace[] = [...PERSONAL_SPACES, ...LIVE_SPACES];

/** Make the space. Null when the browser refused to save it. */
export const startSpace = (space: StartingSpace): string | null => {
  const board = createDashboard(space.name, space.icon, space.tiles, { purpose: space.purpose, sections: space.sections });
  return getDashboard(board.id) ? board.id : null;
};
