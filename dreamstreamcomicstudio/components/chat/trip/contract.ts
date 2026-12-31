// What the parts of the Trip Board share. The board (what was researched) never changes under the person's hands;
// `view` is the board seen from the dates on the slider; `edits` are the person's own marks on it.
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import type { TripView } from '../../../shared/trip/when';

export interface TripEdits {
  /** Items the person picked for their trip (stay, food, sight, option keys). */
  picked: ReadonlySet<string>;
  /** Items they put away. */
  hidden: ReadonlySet<string>;
  /** Their own words on an item or a day. */
  notes: Readonly<Record<string, string>>;
  /** Absent while the board cannot be changed (a board that is still being made, a locked board). */
  pick?(key: string): void;
  hide?(key: string): void;
  note?(key: string, text: string): void;
}

export const NO_EDITS: TripEdits = { picked: new Set(), hidden: new Set(), notes: {} };

/** Every section of the board takes these. */
export interface TripSectionProps {
  board: TripBoardData;
  view: TripView;
  edits: TripEdits;
  /** `card` in a chat answer, `page` on its own board. */
  mode: 'card' | 'page';
  /** Move the dates, for a press that answers a problem with them. Absent where nobody may. */
  onWhen?(when: TripWhen): void;
  /** The item the pointer or the keyboard is on, shared by the lists and the map. */
  focused?: string | null;
  onFocusItem?(key: string | null): void;
  /** Where the reader is in the day plan while it scrolls by, for the map that stands beside it. */
  reading?: Reading | null;
  onRead?(at: Reading | null): void;
}

/** The day being read, and the stop of it that has just passed the reader's eye. */
export interface Reading { day: number; key: string | null }
