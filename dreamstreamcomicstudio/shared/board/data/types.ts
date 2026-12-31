// The person's own data on a board: spending, a trip, holdings, a kitchen, a study plan, habits, notes.
// Every row carries an id and updatedAt so two devices can merge row by row. Nothing here is ever sent to a
// model without the person pressing a button that says so.

import type { CarFuel, MedicineKind, RecallArea, RecallKind, RecallNotice, RecallSourceCheck, RecallStrength } from '../../../apiTypes.js';
import type { TripBasis, TripBoardData, TripWhen } from '../../trip/types.js';

export type DatasetKind = 'ledger' | 'trip' | 'holdings' | 'kitchen' | 'study' | 'habits' | 'pad' | 'tripboard' | 'reading' | 'belongings' | 'driving' | 'medicines' | 'games';
export const DATASET_KINDS: readonly DatasetKind[] = ['ledger', 'trip', 'holdings', 'kitchen', 'study', 'habits', 'pad', 'tripboard', 'reading', 'belongings', 'driving', 'medicines', 'games'];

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
  /** Chosen on a trip board and not booked yet; false once the person says it is. */
  toBook?: boolean;
}
export interface PackItem extends Row { text: string; group: string; done: boolean }
export interface TripExpense extends Row { date: string; label: string; amount: number; kind: string }
/** What something on the trip should cost, before it is booked. Never counted as spent. */
export interface TripPlanned extends Row { label: string; low: number; high: number; currency: string; basis: TripBasis; /** "2 people, round trip". */ how?: string }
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
  /** Brought over from a researched trip board, with the dates it had then. */
  planned?: TripPlanned[];
  fromBoard?: { tripId: string; start: string; end: string; /** The days written for each row, "2027-06-16" or "2027-06-16/2027-06-19": a row with other ones was moved by hand. */ dates?: Record<string, string> };
}

// --------------------------------------------------- a researched trip ------

/**
 * One research run. It is replaced whole: nothing inside `payload` has an `id`, so two runs are never blended row by row
 * (shared/trip/types.ts says so too).
 */
export interface TripResearch extends Row { asOf: string; payload: TripBoardData }
/** The dates on the slider, once the person has moved it. One row (TRIP_CHOICE), so it merges on its own time. */
export interface TripChoice extends Row, TripWhen {}
export const TRIP_CHOICE = 'when';
/**
 * The person's mark on one thing on the board. The row's id is made from what the thing is, not from its key: keys are
 * given out again when the trip is planned again (tripBoard.ts findMarks).
 */
export interface TripMark extends Row { key: string; what: string; title: string }
export interface TripMarkNote extends TripMark { text: string }
export interface TripBoardSaved {
  tripId: string;
  research: TripResearch[];
  choices: TripChoice[];
  picks: TripMark[];
  hidden: TripMark[];
  notes: TripMarkNote[];
}

// ------------------------------------------------------------- holdings ------

export interface HoldingLot extends Row { symbol: string; name?: string; shares: number; costPerShare?: number; date?: string; account?: string }
export interface HoldingsData {
  currency: string;
  lots: HoldingLot[];
  watch: (Row & { symbol: string })[];
}

// -------------------------------------------------------------- kitchen ------

/** `written` is the amount in the recipe's own words when it takes two units: "1 cup + 2 tbsp". */
export interface FoodAmount { qty: number; qtyMax?: number; unit?: string; written?: string }
/** `also` is the same amount said again in another unit: the "9 oz" of "250 g/9 oz". */
export interface Ingredient extends Partial<FoodAmount> { item: string; note?: string; also?: FoodAmount[]; raw: string }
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

// -------------------------------------------------------------- reading ------

export type ShelfList = 'want' | 'reading' | 'finished';
export type Mood = 'light' | 'gripping' | 'warm' | 'weighty';
export interface ShelfBook extends Row {
  title: string;
  by?: string;
  list: ShelfList;
  /** Order in "want to read", lowest first. */
  place: number;
  added: string;
  started?: string;
  finished?: string;
  /** The days it was finished before, when it is read again. */
  before?: string[];
  pages?: number;
  year?: number;
  /** Open Library's numbers for the work and its cover. */
  work?: string;
  cover?: number;
  /** Its number at Project Gutenberg: a free text to open. */
  gutenberg?: number;
  standardEbooks?: string;
  /** The language of that text, when the catalogue says it. */
  textIn?: string;
  mood?: Mood;
  /** 1 to 5, the person's own. */
  stars?: number;
  /** One line of their own. */
  note?: string;
}
/** One sitting: the page it ended on, and how many pages that was. */
export interface ReadingLog extends Row {
  bookId: string;
  date: string;
  page: number;
  /** Read that day. The first page somebody gives is where they are, not what they read that day, so it counts none. */
  pages: number;
  /** On the first day of a reading: the page the counting started from. */
  from?: number;
  /** From an earlier reading of a book that is read again. */
  past?: true;
}
/** Books to finish in a year: the id is the year. */
export interface ReadingGoal extends Row { year: number; books: number }
export interface ReadingData { books: ShelfBook[]; logs: ReadingLog[]; goals: ReadingGoal[] }

// ----------------------------------------------------------- belongings ------

/** Something the person owns and wants checked for recalls (shared/recalls/things.ts). */
export interface OwnedThing extends Row { product: string; brand?: string; model?: string; lot?: string; year?: number; kind?: RecallKind; also?: RecallKind[]; added: string }
/** A notice as kept with a check. It has a `key` and no `id`, so two devices' checks are never blended line by line. */
export type KeptNotice = Omit<RecallNotice, 'id' | 'injuries' | 'units' | 'sold'> & { key: string };
/** The last check of one thing. The row's id is the thing's. */
export interface OwnedCheck extends Row { at: string; areas: RecallArea[]; found: Record<RecallStrength, number>; notices: KeptNotice[]; checks: RecallSourceCheck[] }
/** What the person did about one notice for one thing: read it, said it is not theirs, or dealt with it. */
export type NoticeMark = 'seen' | 'not_mine' | 'done';
export interface OwnedMark extends Row { thing: string; notice: string; as: NoticeMark; on: string }
export interface BelongingsData { things: OwnedThing[]; checks: OwnedCheck[]; marks: OwnedMark[] }

// -------------------------------------------------------------- driving ------

/** How the person drives, for the car chooser (shared/cars): one row, "me". It stays on the device and in their account. */
export interface OwnDriving extends Row {
  /** Miles a year. */
  miles?: number;
  /** Share of them in town, 0 to 1. */
  city?: number;
  /** What a gallon of `fuelKind` and a kWh cost them, in `money`, and the day they said so: an old price is not used. */
  fuel?: number;
  fuelKind?: CarFuel;
  power?: number;
  money?: string;
  pricesOn?: string;
  /** Share of electric miles in a plug-in hybrid. */
  plug?: number;
  /** Years they keep a car. */
  keep?: number;
  /** When they last moved any of it. */
  at: string;
}
/** What they typed about one car: a price they were asked, a year's insurance, tax and repairs, and its use when no agency lists it. */
export interface OwnCar extends Row { name: string; price?: number; yearly?: number; money?: string; mpg?: number; kwh?: number; pick?: boolean; on: string }
export interface DrivingData { me: OwnDriving[]; cars: OwnCar[] }

// ------------------------------------------------------------ medicines ------

/** A medicine the person keeps on their own list (shared/medicines/list.ts). It never leaves the device by itself. */
export interface OwnMedicine extends Row { name: string; ingredients?: string[]; kind?: MedicineKind; note?: string; added: string }
export interface MedicinesData { medicines: OwnMedicine[] }

// ---------------------------------------------------------------- games ------

/** A game to buy when the price is right (shared/games/wishes.ts). `game` is the price list's own number for it. */
export interface WishedGame extends Row {
  game: string;
  title: string;
  art?: string;
  /** US dollars. Never sent anywhere. */
  target?: number;
  added: string;
  /** What the last check found, with its day. */
  seen?: { price: number; on: string; store?: string; url?: string; lowest?: number };
  /** The day a check found it in no store. */
  gone?: string;
}
export interface GamesData { wishes: WishedGame[] }

export interface DatasetShapes {
  ledger: LedgerData;
  trip: TripData;
  holdings: HoldingsData;
  kitchen: KitchenData;
  study: StudyData;
  habits: HabitsData;
  pad: PadData;
  tripboard: TripBoardSaved;
  reading: ReadingData;
  belongings: BelongingsData;
  driving: DrivingData;
  medicines: MedicinesData;
  games: GamesData;
}
export type DatasetOf<K extends DatasetKind> = Dataset<K, DatasetShapes[K]>;
