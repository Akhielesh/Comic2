// "For you" on the start screen: what this person was in the middle of, from what is already on the device. One pure
// function, so the rule "a card only ever stands for something real" is testable: every card names a chat, board or comic
// that was handed in, and says why it is there. Nothing here reads storage or the network.

import type { ItineraryArtifact, TripCountdownArtifact } from '../../apiTypes';
import type { ChatSession } from '../../services/chatStorage';
import type { CustomDashboard } from '../../services/customDashboards';
import { studioPageProgress } from '../../services/studioDeepLink';
import { NEEDS_WORDS, readComicStatus } from '../../shared/comic/chatLink';
import { stageView } from '../../shared/comic/stage';
import type { Project } from '../../types';

export type StartCardKind = 'answer' | 'chat' | 'trip' | 'board' | 'comic';

export interface StartCard {
  id: string;
  kind: StartCardKind;
  title: string;
  /** Why it is here, in the person's terms: "You left this yesterday". Never empty. */
  why: string;
  /** What a tap opens. */
  open: { to: 'chat' | 'board' | 'comic'; id: string };
  /** The comic's own cover. */
  cover?: string;
}

export interface StartInputs {
  now: number;
  sessions: readonly ChatSession[];
  /** Chats whose answer landed while the person was elsewhere. */
  unseenIds?: ReadonlySet<string>;
  /** Chats being answered right now. */
  generatingIds?: ReadonlySet<string>;
  /** Chats with words or files in their box that were never sent. */
  draftIds?: ReadonlySet<string>;
  boards?: readonly CustomDashboard[];
  /** The board that was open last. */
  lastBoardId?: string | null;
  comics?: readonly Project[];
}

export const MAX_START_CARDS = 4;
const DAY = 86_400_000;
/** An unfinished chat older than this is just an old chat. */
const UNFINISHED_DAYS = 14;
/** A trip plan with no dates is only news for this long. */
const UNDATED_TRIP_DAYS = 21;
/** Trips further off than this wait their turn behind the chat you were in. */
const TRIP_SOON_DAYS = 14;

// ── Words for time ───────────────────────────────────────────────────────────

const dayStart = (ts: number): number => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** Whole calendar days from `a` to `b` in local time (rounded, so a clock change never makes a day short). */
const daysBetween = (a: number, b: number): number => Math.round((dayStart(b) - dayStart(a)) / DAY);
const dateWords = (ts: number, now: number): string =>
  new Date(ts).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(new Date(ts).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' })
  });

/** "just now", "20 minutes ago", "3 hours ago", "yesterday", "on Tuesday", "on 3 Dec". */
export const sinceWords = (ts: number, now: number): string => {
  const mins = Math.floor((now - ts) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const days = daysBetween(ts, now);
  if (days <= 0) {
    const hours = Math.floor(mins / 60);
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  if (days === 1) return 'yesterday';
  if (days < 7) return `on ${new Date(ts).toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `on ${dateWords(ts, now)}`;
};

/** A stored ISO date as local midnight ("2027-01-04" is that day here, not UTC's), or null. */
const localDate = (iso: unknown): number | null => {
  if (typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
};

// ── Sources ──────────────────────────────────────────────────────────────────

/** A card and how much it matters now (lower first). */
interface Ranked extends StartCard {
  rank: number;
}

const titleOf = (s: ChatSession): string => s.title.trim() || 'Untitled chat';

/** What a chat is waiting on, when it was left in the middle of something; null for a finished exchange. */
const unfinishedWhy = (s: ChatSession, input: StartInputs): string | null => {
  if (input.draftIds?.has(s.id)) return 'You wrote a message here and did not send it';
  const last = s.turns[s.turns.length - 1];
  if (!last) return null;
  if (last.role === 'user') return 'Your last message has no answer yet';
  if (last.interrupted || (last.error && !last.notice)) return 'The last answer did not finish';
  const asked = last.artifacts?.some((a) => a.type === 'clarify');
  const answered = Object.values(last.artifactState ?? {}).some((st) => st.status === 'sent');
  return asked && !answered ? 'It asked you a question' : null;
};

interface Trip {
  name: string;
  destination: string;
  start: number | null;
  end: number | null;
  at: number;
  open: StartCard['open'];
}

// A chat's turns are only read again when the chat itself changes: a new object per change, so the object is the key.
const tripsBySession = new WeakMap<ChatSession, Trip[]>();
const tripsIn = (s: ChatSession): Trip[] => {
  const known = tripsBySession.get(s);
  if (known) return known;
  const out: Trip[] = [];
  for (const turn of s.turns) {
    if (turn.role !== 'assistant') continue;
    for (const a of turn.artifacts ?? []) {
      if (a.type !== 'itinerary' && a.type !== 'trip_countdown') continue;
      const d = a.data as Partial<ItineraryArtifact & TripCountdownArtifact> | undefined;
      const destination = typeof d?.destination === 'string' ? d.destination.trim() : '';
      const name = (typeof d?.title === 'string' && d.title.trim()) || (destination ? `Trip to ${destination}` : '');
      if (!name) continue;
      const start = localDate(d?.startDate);
      const planned = Array.isArray(d?.days) ? d.days.length : 0;
      const end = localDate(d?.endDate) ?? (start !== null && planned > 1 ? start + (planned - 1) * DAY : start);
      out.push({ name, destination, start, end, at: turn.createdAt || s.updatedAt, open: { to: 'chat', id: s.id } });
    }
  }
  tripsBySession.set(s, out);
  return out;
};

const boardTime = (b: CustomDashboard): number => {
  const ts = Date.parse(b.editedAt || b.updatedAt || b.createdAt);
  return Number.isFinite(ts) ? ts : 0;
};

const tripCard = (input: StartInputs): { card: Ranked; trip: Trip } | null => {
  const { now } = input;
  const today = dayStart(now);
  const boards: Trip[] = (input.boards ?? [])
    .filter((b) => b.purpose?.kind === 'trip' && b.tiles.length > 0)
    .map((b) => {
      const start = localDate(b.purpose?.start);
      return { name: b.name, destination: b.purpose?.subject ?? '', start, end: localDate(b.purpose?.end) ?? start, at: boardTime(b), open: { to: 'board', id: b.id } };
    });
  // A trip's own board is where its live tiles are, so with dates it wins over the chat that planned the same trip.
  const dated = [...boards, ...input.sessions.flatMap(tripsIn)]
    .filter((t) => t.start !== null && (t.end ?? t.start) >= today)
    .sort((a, b) => a.start! - b.start!);
  const trip = dated[0];
  if (trip) {
    const days = daysBetween(now, trip.start!);
    const why =
      days < 0 ? 'You are on this trip now' : days === 0 ? 'Starts today' : days === 1 ? 'Starts tomorrow' : days <= 60 ? `Starts in ${days} days` : `Starts on ${dateWords(trip.start!, now)}`;
    return { trip, card: { id: `trip:${trip.open.id}`, kind: 'trip', title: trip.name, why, open: trip.open, rank: days <= TRIP_SOON_DAYS ? 1 : 4 } };
  }
  const undated = input.sessions
    .flatMap(tripsIn)
    .filter((t) => t.start === null && now - t.at < UNDATED_TRIP_DAYS * DAY)
    .sort((a, b) => b.at - a.at)[0];
  if (!undated) return null;
  return { trip: undated, card: { id: `trip:${undated.open.id}`, kind: 'trip', title: undated.name, why: `You planned this ${sinceWords(undated.at, now)}`, open: undated.open, rank: 7 } };
};

const boardCard = (input: StartInputs, skipId: string | null): Ranked | null => {
  const boards = (input.boards ?? []).filter((b) => b.tiles.length > 0 && b.id !== skipId);
  if (!boards.length) return null;
  const last = boards.find((b) => b.id === input.lastBoardId);
  if (last) return { id: `board:${last.id}`, kind: 'board', title: last.name, why: 'The board you had open last', open: { to: 'board', id: last.id }, rank: 5 };
  const newest = boards.reduce((a, b) => (boardTime(b) > boardTime(a) ? b : a));
  const at = boardTime(newest);
  if (!at) return null;
  const word = newest.editedAt || newest.updatedAt ? 'Changed' : 'Made';
  return { id: `board:${newest.id}`, kind: 'board', title: newest.name, why: `${word} ${sinceWords(at, input.now)}`, open: { to: 'board', id: newest.id }, rank: 5 };
};

/** Where a comic is, in words, and whether that is waiting on the person, still being made, or done; null with nothing in it. */
export const comicProgress = (p: Project): { words: string; state: 'waiting' | 'open' | 'done' } | null => {
  const state = p.state as (Project['state'] & { studioStatus?: unknown }) | undefined;
  const status = readComicStatus(state?.studioStatus);
  if (status) {
    if (status.needs) return { words: NEEDS_WORDS[status.needs], state: 'waiting' };
    const view = stageView(status.stage);
    return { words: view.progress, state: view.complete ? 'done' : 'open' };
  }
  // An older row with page counts only, or a classic comic with some panels drawn.
  const pages = studioPageProgress(p);
  const panels = state?.panels ?? [];
  const [done, total, unit] = pages ? [pages.rendered, pages.pages, 'page'] : [panels.filter((x) => x.imageId || x.imageUrl).length, panels.length, 'panel'];
  if (total <= 0) return null;
  const units = total === 1 ? unit : `${unit}s`;
  return done < total ? { words: `${done} of ${total} ${units} drawn`, state: 'open' } : { words: `${total} ${units}`, state: 'done' };
};

/** The newest comic waiting on the person, else the newest one still being made. */
const comicCard = (input: StartInputs): Ranked | null => {
  const newest = (a: { p: Project }, b: { p: Project }) => b.p.updatedAt - a.p.updatedAt;
  const open = (input.comics ?? [])
    .filter((p) => !p.isPublic)
    .map((p) => ({ p, at: comicProgress(p) }))
    .filter((x) => x.at && x.at.state !== 'done')
    .sort(newest);
  const pick = open.find((x) => x.at!.state === 'waiting') ?? open[0];
  if (!pick) return null;
  const { p, at } = pick;
  return {
    id: `comic:${p.id}`,
    kind: 'comic',
    title: p.name?.trim() || 'Untitled comic',
    why: at!.words,
    open: { to: 'comic', id: p.id },
    ...(p.state?.coverImageUrl ? { cover: p.state.coverImageUrl } : {}),
    rank: at!.state === 'waiting' ? 3 : 6
  };
};

/**
 * Up to four cards, most pressing first: an answer that arrived, a trip that is close, a chat left in the middle, a comic
 * waiting on you, then the last chat, board and comic. One card per kind (two for answers), one per chat or board.
 */
export const buildStartCards = (input: StartInputs): StartCard[] => {
  const { now } = input;
  const chats = input.sessions.filter((s) => s.turns.length > 0).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const cards: Ranked[] = [];

  for (const s of chats) {
    if (cards.length >= 2) break;
    if (input.generatingIds?.has(s.id)) cards.push({ id: `answer:${s.id}`, kind: 'answer', title: titleOf(s), why: 'An answer is being written', open: { to: 'chat', id: s.id }, rank: 0 });
    else if (input.unseenIds?.has(s.id)) cards.push({ id: `answer:${s.id}`, kind: 'answer', title: titleOf(s), why: `A new answer came in ${sinceWords(s.updatedAt, now)}`, open: { to: 'chat', id: s.id }, rank: 0 });
  }

  const taken = new Set(cards.map((c) => c.open.id));
  const trip = tripCard(input);
  if (trip && !taken.has(trip.card.open.id)) {
    cards.push(trip.card);
    taken.add(trip.card.open.id);
  }

  // A chat being answered is a card above or nothing here: "has no answer yet" would be untrue of it.
  const free = chats.filter((s) => !taken.has(s.id) && !input.generatingIds?.has(s.id));
  const unfinished = free
    .filter((s) => now - s.updatedAt < UNFINISHED_DAYS * DAY)
    .map((s) => ({ s, why: unfinishedWhy(s, input) }))
    .find((x) => x.why);
  const lastChat = unfinished ? { s: unfinished.s, why: unfinished.why!, rank: 2 } : free[0] ? { s: free[0], why: `You left this ${sinceWords(free[0].updatedAt, now)}`, rank: 4 } : null;
  if (lastChat) cards.push({ id: `chat:${lastChat.s.id}`, kind: 'chat', title: titleOf(lastChat.s), why: lastChat.why, open: { to: 'chat', id: lastChat.s.id }, rank: lastChat.rank });

  const board = boardCard(input, trip?.card.open.to === 'board' ? trip.card.open.id : null);
  if (board) cards.push(board);
  const comic = comicCard(input);
  if (comic) cards.push(comic);

  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c.rank - b.c.rank || a.i - b.i)
    .slice(0, MAX_START_CARDS)
    .map(({ c: { rank: _rank, ...card } }) => card);
};
