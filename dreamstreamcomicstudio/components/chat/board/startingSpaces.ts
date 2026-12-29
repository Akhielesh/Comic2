// Spaces a person can start from, so a new board is never an empty page. The market and day boards come from the
// shared templates; spaces built on the person's own data are in personalSpaces.ts.
import type { BoardPurpose, BoardSection, NewTile } from '../../../shared/board/types';
import type { DatasetKind } from '../../../shared/board/data/types';
import { DASHBOARD_TEMPLATES } from '../../../services/customDashboards';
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

const LIVE_SPACES: StartingSpace[] = DASHBOARD_TEMPLATES.map((t) => ({
  id: t.id,
  name: t.name,
  icon: t.icon,
  description: t.description,
  group: 'live',
  tiles: t.tiles,
  purpose: { kind: t.id === 'my-day' ? 'day' : 'markets', source: 'inferred' }
}));

export const STARTING_SPACES: readonly StartingSpace[] = [...PERSONAL_SPACES, ...LIVE_SPACES];
