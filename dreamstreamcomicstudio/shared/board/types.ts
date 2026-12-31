// The board model, shared by the app and the server.
//
// A board is a space with a purpose: tiles that are each one refreshable call, one of the person's own
// datasets, or a self-rendering tile. Every change to a board, whoever makes it (the person, the AI, a
// suggestion), is a list of BoardOps applied by shared/board/ops.ts, so every change has a receipt and an Undo.

export type TileSize = 's' | 'm' | 'l' | 'xl';
export const TILE_SIZES: readonly TileSize[] = ['s', 'm', 'l', 'xl'];
export const isTileSize = (v: unknown): v is TileSize => v === 's' || v === 'm' || v === 'l' || v === 'xl';

export type TileDensity = 'compact' | 'detailed';

/** Who made a change. An AI re-pin of a board only ever takes away tiles marked 'ai'. */
export type By = 'you' | 'ai' | 'suggestion';
export const isBy = (v: unknown): v is By => v === 'you' || v === 'ai' || v === 'suggestion';

export interface NewTile {
  /** The live tool ('get_stock'), a personal tile ('my_money') or a self-rendering tile ('pinned_artifact'). */
  tool: string;
  args: Record<string, unknown>;
  label?: string;
  density: TileDensity;
  size?: TileSize;
  /** The person's dataset this tile shows, and which view of it. */
  datasetId?: string;
  view?: string;
  /** One line on why the AI or a suggestion put it here. */
  why?: string;
  /** Frozen artifact for a card pinned from chat (tool = 'pinned_artifact'). */
  snapshot?: { type: string; data: unknown };
}

export interface BoardTile extends NewTile {
  id: string;
  sectionId?: string;
  by?: By;
  addedAt?: string;
  /** One of the person's devices has rows for this tile. Money and holdings stay there, so the others say so. */
  hasRows?: true;
  /** Older sizing, kept so saved boards still open; `size` wins when present. */
  colSpan?: 1 | 2 | 3;
  heightPx?: number;
}

export interface BoardSection {
  id: string;
  title: string;
  collapsed?: boolean;
}

export type PurposeKind = 'trip' | 'markets' | 'money' | 'kitchen' | 'study' | 'inbox' | 'health' | 'day' | 'general';
export const PURPOSE_KINDS: readonly PurposeKind[] = ['trip', 'markets', 'money', 'kitchen', 'study', 'inbox', 'health', 'day', 'general'];

export interface BoardPurpose {
  kind: PurposeKind;
  /** The city, the company, the course: what the board is about. */
  subject?: string;
  /** ISO dates (YYYY-MM-DD). */
  start?: string;
  end?: string;
  source: By | 'inferred';
}

/** Off: no suggestions. Suggest (default): offers, never acts. Auto: may move, size, group and refresh; never add or remove. */
export type TidyMode = 'off' | 'suggest' | 'auto';

export interface Board {
  id: string;
  name: string;
  icon?: string;
  key?: string;
  reason?: string;
  purpose?: BoardPurpose;
  sections?: BoardSection[];
  tiles: BoardTile[];
  locked?: boolean;
  tidy?: TidyMode;
  /** Counts saved changes; sync compares it. Absent on boards saved before revisions. */
  rev?: number;
  createdAt: string;
  /** When an AI made this board (live boards). Later changes, the AI's too, count in editedAt. */
  updatedAt?: string;
  /** When anyone last changed it. */
  editedAt?: string;
  ownerUserId?: string;
}

export type BoardOp =
  | { op: 'add'; tile: NewTile & { id?: string; by?: By; addedAt?: string; colSpan?: 1 | 2 | 3; heightPx?: number }; index?: number; sectionId?: string; allowDuplicate?: boolean }
  | { op: 'remove'; tileId: string }
  /** `args` replaces the whole argument object. `label: null` clears it. `by` says whose tile it is from now on. */
  | { op: 'update'; tileId: string; args?: Record<string, unknown>; label?: string | null; datasetId?: string; view?: string; by?: By | null }
  | { op: 'size'; tileId: string; size?: TileSize | null; density?: TileDensity; colSpan?: 1 | 2 | 3 | null; heightPx?: number | null }
  | { op: 'move'; tileId: string; toIndex: number; sectionId?: string | null }
  | { op: 'board'; name?: string; icon?: string | null; reason?: string | null; purpose?: BoardPurpose | null; tidy?: TidyMode }
  | { op: 'section_add'; id: string; title: string; tileIds?: string[]; index?: number; collapsed?: boolean }
  | { op: 'section_update'; id: string; title?: string; collapsed?: boolean }
  /** Its tiles stay on the board, outside any section. */
  | { op: 'section_remove'; id: string }
  /** Reads again; changes nothing on the board, so it is not undoable. */
  | { op: 'refresh'; tileIds: string[] };

export type RejectReason = 'locked' | 'no_such_tile' | 'no_such_section' | 'duplicate' | 'limit' | 'no_change';

export const BOARD_LIMITS = { tiles: 40, sections: 12, name: 60, reason: 200, label: 60 } as const;

// ---------------------------------------------------------------- what a tile says, in one line ------

/** What a dated thing on a tile is, so tiles can be read together ("rain on a day with two outdoor stops"). */
export type TileDateKind = 'start' | 'end' | 'stop' | 'departure' | 'arrival' | 'meeting' | 'bill' | 'exam' | 'deadline' | 'meal' | 'earnings' | 'release';

export interface TileDate {
  /** ISO day or time. A plain day (YYYY-MM-DD) is that calendar day wherever the person is. */
  at: string;
  label: string;
  kind?: TileDateKind;
  /** What it is about when that is not the tile's own subject: the symbol that reports, the city of a stop. */
  subject?: string;
  /** A stop that happens in the open air, so rain matters. */
  outdoors?: boolean;
}

/** One day of a forecast, for reading a weather tile against dates on other tiles. */
export interface TileForecastDay {
  day: string;
  /** "Rain likely", "Clear". */
  label: string;
  highC?: number;
  lowC?: number;
  /** Chance of rain in percent. Absent when the forecast did not say. */
  rain?: number;
}

/** A tile reduced to what the brief, the suggestions and the planner need. Built by shared/board/summarize.ts. */
export interface TileSummary {
  /** "$204.20, up 1.4%". Never a value the data did not carry. */
  headline: string;
  value?: number;
  unit?: string;
  changePct?: number;
  dates?: TileDate[];
  state: 'ok' | 'empty' | 'error' | 'stale';
  /** 0 = background, 3 = the person should see this first. */
  urgency: 0 | 1 | 2 | 3;
  /** Mail, calendar and the person's own data: never sent to a model or the planner. */
  private?: boolean;
  /** What the tile is about: a city, a company, a currency pair. */
  subject?: string;
  /** One more fact beside the headline, as its own sentence: what a researched trip costs, how much is picked. */
  also?: string;
  /** What `value` is measured against: the month's budget for a spending tile. */
  limit?: number;
  forecast?: TileForecastDay[];
  /** Everything on the tile with a day's move, biggest first. */
  movers?: { name: string; symbol?: string; changePct: number; crypto?: boolean }[];
  /** When the listed stories came out (ISO), so the brief can count what is new since the last visit. */
  published?: string[];
}

export type TileSummaries = Record<string, TileSummary>;

/** A proposed change, built on the device by services/board/suggest.ts (or, on request only, by the planner). */
export interface BoardSuggestion {
  id: string;
  rule: string;
  subject: string;
  title: string;
  reason: string;
  ops: BoardOp[];
  score: number;
  when: 'now' | 'soon' | 'tidy';
  /** Applying opens the import sheet for this kind of data instead of (or after) the ops. */
  needsImport?: string;
}
