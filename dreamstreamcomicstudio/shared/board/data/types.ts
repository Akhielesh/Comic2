// The person's own data on a board: spending, a trip, holdings, a kitchen, a study plan, habits, notes.
// Every row carries an id and updatedAt so two devices can merge row by row. Nothing here is ever sent to a
// model without the person pressing a button that says so.

export type DatasetKind = 'ledger' | 'trip' | 'holdings' | 'kitchen' | 'study' | 'habits' | 'pad';
export const DATASET_KINDS: readonly DatasetKind[] = ['ledger', 'trip', 'holdings', 'kitchen', 'study', 'habits', 'pad'];

export interface Dataset<K extends DatasetKind = DatasetKind, D = unknown> {
  id: string;
  kind: K;
  title: string;
  data: D;
  rev: number;
  updatedAt: string;
  createdAt?: string;
  ownerUserId?: string;
  source?: { type: 'typed' | 'paste' | 'file' | 'chat'; name?: string; at: string };
  /** Rows removed on this device, with when, so a merge does not bring them back. */
  removed?: Record<string, string>;
}

/** Every row of every dataset. updatedAt is stamped by the store when the row changes, never by a tile. */
export interface Row {
  id: string;
  updatedAt?: string;
}

/** Dates are local days (YYYY-MM-DD) and times are local clock times (HH:MM): the person's own, no time zone maths. */

// ---------------------------------------------------------------- money ------

export type AccountType = 'checking' | 'card' | 'cash' | 'savings';
export interface MoneyAccount extends Row { name: string; type: AccountType }
/** The id of an imported row is made from its date, amount and payee, so importing a file twice adds nothing. */
export interface MoneyTx extends Row {
  date: string;
  /** Negative = money out. */
  amount: number;
  payee: string;
  category: string;
  accountId?: string;
  note?: string;
}
/** A monthly limit. The id is the category; TOTAL_BUDGET is the limit for everything. */
export interface MoneyBudget extends Row { category: string; limit: number }
export const TOTAL_BUDGET = '*';
/** "Always for this payee": match is the payee key (money.ts payeeKey). */
export interface MoneyRule extends Row { match: string; category: string }
export type BillEvery = 'week' | 'month' | 'year';
/** A bill the person typed. Bills found in imported rows are computed, never stored. */
export interface MoneyBill extends Row { payee: string; amount: number; every: BillEvery; next: string }
export interface LedgerData {
  currency: string;
  accounts: MoneyAccount[];
  tx: MoneyTx[];
  budgets: MoneyBudget[];
  rules: MoneyRule[];
  bills: MoneyBill[];
  /** Payee keys the person said are not a bill. */
  notBills: (Row & { match: string })[];
}
export const MAX_LEDGER_ROWS = 3000;

// ----------------------------------------------------------------- trip ------

export type StopKind = 'flight' | 'train' | 'stay' | 'food' | 'see' | 'other';
export const STOP_KINDS: readonly StopKind[] = ['flight', 'train', 'stay', 'food', 'see', 'other'];
export interface TripStop extends Row {
  date: string;
  time?: string;
  /** Last night of a stay, or the arrival day when it is not the same day. */
  endDate?: string;
  endTime?: string;
  title: string;
  kind: StopKind;
  place?: string;
  outdoors?: boolean;
  /** Confirmation or booking code, seat, gate. */
  ref?: string;
  cost?: number;
  currency?: string;
  done?: boolean;
}
export interface PackItem extends Row { text: string; group: string; done: boolean }
export interface TripExpense extends Row { date: string; label: string; amount: number; kind: string }
export interface TripData {
  destination: string;
  country?: string;
  start: string;
  end: string;
  travellers?: number;
  homeCurrency: string;
  localCurrency?: string;
  stops: TripStop[];
  packing: PackItem[];
  budget?: number;
  expenses: TripExpense[];
}

// ------------------------------------------------------------- holdings ------

export interface HoldingLot extends Row { symbol: string; name?: string; shares: number; costPerShare?: number; date?: string; account?: string }
export interface HoldingsData {
  currency: string;
  lots: HoldingLot[];
  watch: (Row & { symbol: string })[];
}

// -------------------------------------------------------------- kitchen ------

export interface Ingredient { qty?: number; qtyMax?: number; unit?: string; item: string; note?: string; raw: string }
export interface Recipe extends Row {
  title: string;
  /** Absent when the source does not say: the scaler then works in multiples. */
  servings?: number;
  minutes?: number;
  ingredients: Ingredient[];
  steps: string[];
  sourceUrl?: string;
  tags: string[];
}
export type Meal = 'breakfast' | 'lunch' | 'dinner';
export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner'];
export interface PlannedMeal extends Row { date: string; meal: Meal; recipeId?: string; text?: string }
export interface ShoppingItem extends Row { item: string; qty?: string; aisle: string; done: boolean; fromRecipeId?: string }
export interface KitchenData { recipes: Recipe[]; plan: PlannedMeal[]; shopping: ShoppingItem[] }

// ---------------------------------------------------------------- study ------

export interface Course extends Row { name: string; exam?: string }
export interface Deadline extends Row { title: string; due: string; time?: string; courseId?: string; weight?: number; done: boolean }
export interface StudyCard extends Row { front: string; back: string; ease: number; intervalDays: number; due: string; reps: number; lapses?: number }
export interface Deck extends Row { title: string; courseId?: string; cards: StudyCard[] }
export interface StudySession extends Row { date: string; minutes: number; courseId?: string; label?: string }
export interface StudyData { courses: Course[]; deadlines: Deadline[]; decks: Deck[]; sessions: StudySession[]; weeklyGoalMinutes?: number }

// --------------------------------------------------------------- habits ------

export interface Habit extends Row { name: string; perWeek: number; archived?: boolean }
/** One tick: the id is `${habitId}@${date}`. */
export interface HabitTick extends Row { habitId: string; date: string }
export interface Measure extends Row { name: string; unit: string; goal?: number }
export interface MeasurePoint extends Row { measureId: string; date: string; value: number }
export interface HabitsData { habits: Habit[]; ticks: HabitTick[]; measures: Measure[]; points: MeasurePoint[] }

// ------------------------------------------------------------------ pad ------

export interface PadNote extends Row { text: string }
export interface CheckItem extends Row { text: string; done: boolean; due?: string }
export interface Countdown extends Row { title: string; date: string; time?: string }
export interface PadData { notes: PadNote[]; checklist: CheckItem[]; countdowns: Countdown[] }

export interface DatasetShapes {
  ledger: LedgerData;
  trip: TripData;
  holdings: HoldingsData;
  kitchen: KitchenData;
  study: StudyData;
  habits: HabitsData;
  pad: PadData;
}
export type DatasetOf<K extends DatasetKind> = Dataset<K, DatasetShapes[K]>;
