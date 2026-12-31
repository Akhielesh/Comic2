// The figures a trip board may not hold (shared/trip/lent.ts). A trip that was saved while this page is open still has
// them in memory. Otherwise each journey is asked for when somebody who opened the board has it on screen, and its answer
// stays in memory until the page is closed: nothing asks on a timer, for a board that is only a small tile, for a journey
// nobody has scrolled to, or in a tab nobody looks at.
//
// The way from an airport is asked for the hour they land (shared/trip/landing.ts), also on a board that has all its
// other figures: the research reads every timetable for the morning.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { lentLegs, MOST_LEGS, type LentAsk, type LentLeg } from '../../shared/trip/lent';
import { withLent } from '../../shared/trip/lentBack';
import { researchOf } from '../../shared/board/data/tripBoard';
import type { TripBoardSaved } from '../../shared/board/data/types';
import type { TripBoardData, TripWhen } from '../../shared/trip/types';
import { post } from '../apiClient';

/** `failed`: nobody answered. That is not the same as "there is nothing", so it is asked again when the board is next opened. */
type Asked = { state: 'asking' } | { state: 'done'; leg: LentLeg | null } | { state: 'failed'; opening: number };
/** By board, journey and hour of landing. */
const asked = new Map<string, Asked>();
/** What is known of a board, made new with every answer, so a card that draws it can compare. */
const known = new Map<string, { legs: LentLeg[]; asking: ReadonlySet<string> }>();
const whole = new Map<string, TripBoardData>();
/** The boards somebody has open now, and which opening it is. */
const open = new Map<string, { opening: number; cards: number }>();
/** Journeys that came on screen while a question for the same board was on its way: they go together in the next one. */
const waiting = new Map<string, Map<string, { board: TripBoardData; when: TripWhen; ask: LentAsk }>>();
const busy = new Set<string>();
const drawn = new WeakMap<TripBoardData, { by: unknown; board: TripBoardData }>();
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
let told = 0;
const tell = (): void => {
  told += 1;
  watchers.forEach((fn) => fn());
};
let openings = 0;
/** Goes up with every answer, for whoever sums up a trip outside of its page. */
export const lentFacts = { subscribe: watch, version: (): number => told };

/** The board as it arrived, for as long as this page is open. */
export const keepWhole = (board: TripBoardData): void => void whole.set(board.runId, board);

const idOf = (runId: string, ask: Pick<LentAsk, 'key' | 'at'>): string => `${runId}|${ask.key}|${ask.at ?? ''}`;
/** What came last for a journey, whatever hour it was asked for: its figures are the same service's. */
const note = (runId: string, ask: LentAsk, said: Asked): void => {
  asked.set(idOf(runId, ask), said);
  if (ask.figures === false) return;
  const was = known.get(runId) ?? { legs: [], asking: new Set<string>() };
  const asking = new Set(was.asking);
  if (said.state === 'asking') asking.add(ask.key);
  else asking.delete(ask.key);
  known.set(runId, { asking, legs: said.state === 'done' && said.leg ? [...was.legs.filter((l) => l.key !== ask.key), said.leg] : was.legs });
};

const send = async (runId: string): Promise<void> => {
  const list = waiting.get(runId);
  if (busy.has(runId) || !list?.size) return;
  const { board, when } = [...list.values()][0];
  // One question is about one choice of dates.
  const next = [...list.entries()].filter(([, w]) => w.when.start === when.start && w.when.nights === when.nights).slice(0, MOST_LEGS);
  next.forEach(([id]) => list.delete(id));
  const asks = next.map(([, w]) => w.ask);
  busy.add(runId);
  const { brief, tripId } = board;
  const trip = { tripId, when: { start: when.start, nights: when.nights }, brief: { ...brief, interests: [], mustDo: [], avoid: [], assumed: [] } };
  const legs = asks.map((a) => (a.at || a.figures === false ? a : a.key));
  const said = await post<{ trip: typeof trip; legs: typeof legs }, { legs?: LentLeg[] }>('/api/chat/trip-ways', { trip, legs }).then((r) => r.legs ?? [], () => null);
  for (const a of asks) note(runId, a, said ? { state: 'done', leg: said.find((l) => l.key === a.key) ?? null } : { state: 'failed', opening: open.get(runId)?.opening ?? 0 });
  busy.delete(runId);
  tell();
  void send(runId);
};

const askFor = (board: TripBoardData, when: TripWhen, asks: readonly LentAsk[]): void => {
  if (!asks.length) return;
  const { runId } = board;
  const list = waiting.get(runId) ?? new Map();
  waiting.set(runId, list);
  for (const ask of asks) {
    note(runId, ask, { state: 'asking' });
    list.set(idOf(runId, ask), { board, when, ask });
  }
  tell();
  void send(runId);
};

/** Never asked, or nobody answered the last time. In the same opening that is not repeated by itself: there is a press for that. */
const isOpen = (runId: string, ask: Pick<LentAsk, 'key' | 'at'>, opening?: number): boolean => {
  const was = asked.get(idOf(runId, ask));
  return !was || (was.state === 'failed' && was.opening !== opening);
};

type Known = TripBoardData | { legs: LentLeg[]; asking: ReadonlySet<string> };
const knownOf = (runId: string): Known | undefined => whole.get(runId) ?? known.get(runId);
const drawnWith = (board: TripBoardData, state: Known | undefined): TripBoardData => {
  if (!lentLegs(board).length) return board;
  const last = drawn.get(board);
  if (last && last.by === state) return last.board;
  const next = !state ? board : 'v' in state ? state : withLent(board, state.legs, state.asking);
  drawn.set(board, { by: state, board: next });
  return next;
};
/**
 * A saved trip with the figures its page has on screen now, for the words around that page: the headline, the brief and
 * the tile name the total the page names. Only for the screen: what is written down reads the saved rows themselves.
 */
export const asOnScreen = (saved: TripBoardSaved): TripBoardSaved => {
  const board = researchOf(saved);
  const now = board && drawnWith(board, knownOf(board.runId));
  return !board || now === board ? saved : { ...saved, research: [{ id: board.runId, asOf: board.asOf, payload: now! }] };
};

/** The board with those figures back on it. `opened`: a person is looking at the whole of it, so what comes on screen may be asked for. */
export const useLentFacts = <B extends TripBoardData | null>(board: B, when: TripWhen | null, opened: boolean): B => {
  const runId = board?.runId;
  const state = useSyncExternalStore(watch, () => (runId ? knownOf(runId) : undefined), () => undefined);
  const wants = opened && !!when && runId ? runId : null;
  useEffect(() => {
    if (!wants) return;
    const now = open.get(wants);
    open.set(wants, now ? { ...now, cards: now.cards + 1 } : { opening: (openings += 1), cards: 1 });
    tell();
    return () => {
      const at = open.get(wants);
      if (at && at.cards > 1) open.set(wants, { ...at, cards: at.cards - 1 });
      else open.delete(wants);
    };
  }, [wants]);
  return board && (drawnWith(board, state) as B);
};

/** Asks for the journeys somebody has on screen, once each, while they have the board open. In a hidden tab it waits. */
export const useLentOnScreen = (board: TripBoardData, when: TripWhen, asks: readonly LentAsk[]): void => {
  const { runId } = board;
  const opening = useSyncExternalStore(watch, () => open.get(runId)?.opening, () => undefined);
  const wanted = asks.map((a) => `${a.key}|${a.at ?? ''}|${a.figures ?? ''}`).join(' ');
  useEffect(() => {
    if (!opening || !asks.length) return;
    const now = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', now);
      askFor(board, when, asks.filter((a) => isOpen(runId, a, opening)));
    };
    document.addEventListener('visibilitychange', now);
    now();
    return () => document.removeEventListener('visibilitychange', now);
  }, [opening, runId, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
};

/** What was said about one journey at the hour they land. Undefined: nobody asked. `leg` null: nobody could look. */
export const useLentLanding = (board: TripBoardData, key: string, at: string | undefined): Asked | undefined =>
  useSyncExternalStore(watch, () => (at ? asked.get(idOf(board.runId, { key, at })) : undefined), () => undefined);

/** Asks for what the board may not hold, by a press. Null when it was asked, or is being asked. `failed`: the last time nobody answered. */
export const useLentAsk = (board: TripBoardData, when: TripWhen, only?: LentAsk): { failed: boolean; ask(): void } | null => {
  const state = useSyncExternalStore(watch, () => known.get(board.runId), () => undefined);
  return useMemo(() => {
    if (whole.has(board.runId)) return null;
    const asks = () => (only ? [only] : lentLegs(board).map((key): LentAsk => ({ key }))).filter((a) => isOpen(board.runId, a));
    const now = asks();
    return now.length ? { failed: now.some((a) => asked.has(idOf(board.runId, a))), ask: () => askFor(board, when, asks()) } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, board, when, only?.key, only?.at]);
};

/** Tests only. */
export const resetLentFactsForTests = (): void => {
  asked.clear();
  known.clear();
  whole.clear();
  open.clear();
  waiting.clear();
  busy.clear();
};
