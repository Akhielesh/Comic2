// What every trip specialist gets and gives back. A specialist is a DATA job: it asks real services and pages,
// and uses a small model only to copy facts out of text it has fetched (env.pull, which checks every copy against
// the page). It never writes a price, a time or a name of its own.

import type { TripBoardData, TripBrief, TripGap, TripSectionKey, TripSectionState, TripWhen } from '../../../../shared/trip/types.js';
import type { SourceBook } from './book.js';
import type { AskModel, PullDoc, Pulled, PullSpec } from './pull.js';

export interface FoundPage {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchAnswer {
  results: FoundPage[];
  /** `error`: nobody could be asked, so an empty list says nothing about the world. */
  status: 'ok' | 'empty' | 'error';
}

/** Everything a specialist may use. Nothing here throws except `signal` stopping the run. */
export interface TripEnv {
  brief: TripBrief;
  /** The dates the board opens on. */
  when: TripWhen;
  /** Today, YYYY-MM-DD. */
  today: string;
  book: SourceBook;
  signal: AbortSignal;
  /** Search the web. Cached, and capped for the whole trip (search quotas are shared by everyone). */
  search(query: string, limit?: number): Promise<SearchAnswer>;
  /** The readable text of a page, or null. Each page is fetched once a run. */
  read(url: string, maxChars?: number): Promise<string | null>;
  /** Search, then read the best few pages. Pages that refuse to be read keep their search snippet as text. */
  research(query: string, opts?: { pages?: number; maxChars?: number; prefer?: RegExp; skip?: RegExp }): Promise<{ docs: PullDoc[]; status: SearchAnswer['status'] }>;
  /** Copy facts out of pages with a small model. Only items whose quote is on the page come back. */
  pull<T>(spec: PullSpec<T>, docs: PullDoc[]): Promise<Pulled<T>[]>;
  /** The small model itself, for wording that states no fact: the waiter card is translated with it, and checked. */
  ask?: AskModel;
}

/** What a specialist adds to the board: lists are appended, single values set. */
export type TripPatch = Partial<
  Pick<
    TripBoardData,
    'climate' | 'forecast' | 'legs' | 'monthPrices' | 'stays' | 'food' | 'sights' | 'events' | 'moods' | 'notes' | 'rates' | 'news' | 'photos' | 'phrase' | 'gaps'
  >
>;

export interface TripJobResult {
  patch: TripPatch;
  state: Extract<TripSectionState, 'ready' | 'partial' | 'none'>;
  /** What it did, in words a person reads on the board: "Read 6 pages, kept 4 fares". */
  note: string;
}

export interface TripJob {
  section: TripSectionKey;
  /** The name of its live step in the chat (`trip_flights`); its words are in components/chat/turnStage.ts. */
  step: string;
  /**
   * What its answer depends on, as text: places, months, people, diet, whatever it reads from the brief. Two briefs
   * with the same key share an answer for a while, so changing the diet does not search for flights again. Never
   * put anything in here that says who is asking.
   */
  key(brief: TripBrief, when: TripWhen): string;
  /** The longest it may take. The engine stops it there and keeps what other jobs found. */
  ms: number;
  run(env: TripEnv): Promise<TripJobResult>;
}

/** What a specialist says when somebody it asked did not answer. That is not "nothing there", and it is asked anew next time. */
export const NOT_ANSWERED = /\bjust now\b|\bin time\b|\btook too long\b|^No (?:fares?|rates?) could be\b|\bdid not answer\b/i;

export const nothing = (note: string, gaps: TripGap[] = []): TripJobResult => ({ patch: { gaps }, state: 'none', note });

/** What `plan_trip` runs. */
export interface TripRunDeps {
  ask: AskModel;
  signal?: AbortSignal;
  now?: () => Date;
  /** Where the person is, for the start of the journey when they did not say. */
  home?: { city?: string; region?: string; country?: string; lat?: number; lng?: number; timezone?: string };
  /** The trip being changed: what the arguments leave out is taken from here, and the trip keeps its id. */
  base?: { tripId: string; brief: TripBrief };
  /** A specialist started or finished: shown as a live step. */
  onStep?(e: { phase: 'start' | 'end'; step: string; ok?: boolean; summary?: string }): void;
  /** The board so far. Sent when a section lands, never more than twice a second. */
  onBoard?(board: TripBoardData): void;
  /** Which kind of model `ask` is: answers copied by one kind are used again only for the same kind. */
  tier?: string;
  /** The specialists to run. Tests pass their own. */
  jobs?: TripJob[];
}

export type TripRun =
  | { ok: true; board: TripBoardData; /** For the model: what was found, with source keys, at most 9,000 characters. */ digest: string; /** The part of it that may be saved with the chat (digest.ts keptDigestOf). */ kept?: string }
  /**
   * Nothing could be planned; `say` tells the model why and what to ask. `down` when a service did not answer: the same
   * request is worth another try, which one with a place nobody knows is not.
   */
  | { ok: false; say: string; down?: true };
