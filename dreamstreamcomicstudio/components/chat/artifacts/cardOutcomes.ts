// What became of a card that acts for the person (a calendar write, the clarifying questions, a board change), found by
// what the card would DO and never by where it stands. A card moves: other cards land above it while an answer is still
// arriving, Retry puts it on another answer, and a list repeats an event another card already added. The outcome is kept
// on the turn (ChatTurn.artifactState) and follows the event wherever it is proposed again on that turn.
//
// Outcomes saved before this was so carry no identity; their key is their place (`version:index`), so they are read
// through the card that stands there.

import type { CalendarEventDraftArtifact, ChatArtifact, ClarifyArtifact, GithubActionArtifact, LiveBoardArtifact } from '../../../apiTypes';
import { artifactStateKey, type ChatArtifactState } from '../../../services/chatStorage';
import { hashString, stableStringify } from '../../../shared/comic/hash';
import { zonedToUtc } from '../../../shared/freeTime';
import { newRepoName } from '../../../shared/github';

type DraftEvent = CalendarEventDraftArtifact['event'];

export const isBatch = (data: CalendarEventDraftArtifact): boolean =>
  data.action === 'create' && Array.isArray(data.events) && data.events.length > 1;

export const batchEvents = (data: CalendarEventDraftArtifact): DraftEvent[] => (data.events || []).filter((e) => e && e.title);

// A card's data comes from a model: a field that is not what its type says must not take the answer down.
const words = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const hashed = (kind: string, value: unknown): string => `${kind}:${hashString(stableStringify(value))}`;

const WALL_TIME = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?$/;

/** One moment however it was written: with an offset, or as a wall time in the event's zone. */
const startOf = (e: DraftEvent): string => {
  const raw = words(e.start);
  if (!raw || e.allDay) return raw.slice(0, 10);
  const wall = WALL_TIME.exec(raw);
  if (wall) {
    const [y, m, d, hh, mm] = wall.slice(1).map(Number);
    return e.timeZone ? new Date(zonedToUtc(y, m, d, hh, mm, e.timeZone)).toISOString() : raw.slice(0, 16).replace(' ', 'T');
  }
  const at = /T\d/.test(raw) ? Date.parse(raw) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : raw;
};

/**
 * One event to add: whose calendar, its name and when it starts. The rest (notes, place, end) is left out on purpose: the
 * same request asked again words those differently, and it is still the same event.
 */
const eventIdentity = (data: CalendarEventDraftArtifact, e: DraftEvent): string =>
  hashed('add', [data.account || data.connectionId || '', words(e.title).replace(/\s+/g, ' ').toLowerCase(), startOf(e)]);

const readEvents = (artifact: ChatArtifact): string[] | undefined => {
  if (artifact.type !== 'calendar_event_draft') return undefined;
  const data = artifact.data as CalendarEventDraftArtifact;
  return isBatch(data) ? batchEvents(data).map((e) => eventIdentity(data, e)) : undefined;
};

/** Words as a person reads them: spacing and capitals do not make another request. */
const plain = (v: unknown): string => words(v).replace(/\s+/g, ' ').toLowerCase();

/**
 * What a GitHub card would do, by what it changes there and never by how it is worded: the same request asked again
 * words a description, an issue's body or a commit message differently. The account is left out too, since a card made
 * before GitHub was linked has none.
 */
const githubIdentity = ({ request, account }: GithubActionArtifact): string | undefined => {
  switch (request?.kind) {
    case 'connect':
      return 'github:connect';
    case 'create_repo': {
      const owner = plain(request.owner);
      return hashed('github-create', [owner === plain(account) ? '' : owner, plain(newRepoName(request.name))]);
    }
    case 'allow_repo':
      return hashed('github-allow', plain(request.repo));
    case 'merge_pull':
      return hashed('github-merge', [plain(request.repo), request.number, words(request.headSha), words(request.baseBranch)]);
    case 'create_issue':
      return hashed('github-issue', [plain(request.repo), plain(request.title)]);
    case 'commit_automation':
      return hashed('github-automation', [plain(request.repo), words(request.branch), words(request.baseBranch), request.files]);
    default:
      return undefined;
  }
};

const readIdentity = (artifact: ChatArtifact, list: string[] | undefined): string | undefined => {
  if (artifact.type === 'calendar_event_draft') {
    const data = artifact.data as CalendarEventDraftArtifact;
    if (list) return hashed('list', list);
    const e = data.event || {};
    if (data.action === 'create') return eventIdentity(data, e);
    const which = [data.account || data.connectionId || '', e.eventId || e.title || ''];
    if (data.action === 'rsvp') return hashed('rsvp', [...which, data.response || 'accepted']);
    return data.action === 'delete' ? hashed('delete', which) : hashed('update', [...which, e]);
  }
  if (artifact.type === 'clarify') {
    const { questions } = artifact.data as ClarifyArtifact;
    return hashed('clarify', Array.isArray(questions) ? questions.map((q) => words(q?.prompt)) : []);
  }
  if (artifact.type === 'github_action') return githubIdentity(artifact.data as GithubActionArtifact);
  const update = artifact.type === 'live_board' ? (artifact.data as LiveBoardArtifact).update : undefined;
  return update?.id ? `board:${update.id}` : undefined;
};

// Read once for each card: its data never changes in place, a long list's start times take a while to read, and an
// answer that is still being written draws its cards again with every word.
const readCards = new WeakMap<ChatArtifact, { of?: string; events?: string[] }>();
const readCard = (artifact: ChatArtifact): { of?: string; events?: string[] } => {
  if (!artifact?.data) return {};
  let card = readCards.get(artifact);
  if (!card) {
    const events = readEvents(artifact);
    card = { of: readIdentity(artifact, events), events };
    readCards.set(artifact, card);
  }
  return card;
};

/** What this card would do, the same wherever it stands. Undefined for a card that keeps no outcome. */
export const cardIdentity = (artifact: ChatArtifact): string | undefined => readCard(artifact).of;

/** The events a list card adds, in its own order. */
const listIdentities = (artifact: ChatArtifact): string[] | undefined => readCard(artifact).events;

/** The turn's recorded outcomes, and what is needed to read those that only name a place. */
export interface OutcomeSource {
  /** The answer version shown. */
  variant: number;
  /** Every saved answer version's cards. Absent while there is only the one on screen. */
  versions?: readonly (ChatArtifact[] | undefined)[];
  artifactState?: Record<string, ChatArtifactState>;
}

interface Outcome {
  key: string;
  state: ChatArtifactState;
  of?: string;
  events?: string[];
}

const outcomesOf = (source: OutcomeSource, shown: readonly ChatArtifact[]): Outcome[] =>
  Object.entries(source.artifactState ?? {}).map(([key, state]) => {
    if (state.of) return { key, state, of: state.of, events: state.result?.events };
    const [v, i] = key.split(':').map(Number);
    const card = source.versions?.length ? source.versions[v]?.[i] : v === source.variant ? shown[i] : undefined;
    return card ? { key, state, of: cardIdentity(card), events: listIdentities(card) } : { key, state };
  });

const settledRank = (o: Outcome): number => (o.state.status === 'pending' ? 0 : 1);

/** What other cards of the turn did with each event: added, or sent and perhaps added. */
const addedElsewhere = (outcomes: Outcome[]): Map<string, 'done' | 'pending'> => {
  const known = new Map<string, 'done' | 'pending'>();
  const note = (event: string | undefined, status?: string) => {
    if (event && (status === 'done' || (status === 'pending' && !known.has(event)))) known.set(event, status);
  };
  for (const { state, of, events } of outcomes) {
    if (state.result?.rows) state.result.rows.forEach((row, i) => note(events?.[i], row));
    else note(of, state.status);
  }
  return known;
};

export interface CardOutcome {
  /** Where this card's outcome is kept (and so where the next one goes). */
  key: string;
  state?: ChatArtifactState;
  /** What identifies the card in its record, to be saved with every outcome. */
  of?: string;
  events?: string[];
}

/** The outcome of card `index` of the cards on screen. `running`: its answer is still arriving, so its place may change. */
export const outcomeOfCard = (source: OutcomeSource, shown: readonly ChatArtifact[], index: number, running: boolean): CardOutcome => {
  const place = artifactStateKey(source.variant, index);
  const of = cardIdentity(shown[index]);
  if (!of) return { key: place, state: source.artifactState?.[place] };
  const outcomes = outcomesOf(source, shown);
  const events = listIdentities(shown[index]);
  const mine = outcomes
    .filter((o) => o.of === of)
    .sort((a, b) => (events ? 0 : settledRank(b) - settledRank(a)) || b.state.at - a.state.at)[0];
  // Its own record wherever that is; else its place, which older versions of the app read too; else its identity.
  const key = mine?.key ?? (!running && !source.artifactState?.[place] ? place : of);
  const known = addedElsewhere(outcomes.filter((o) => o !== mine));
  if (!events) {
    const elsewhere = known.get(of);
    const state = elsewhere && (!mine || (elsewhere === 'done' && mine.state.status === 'pending')) ? { status: elsewhere, at: mine?.state.at ?? 0 } : mine?.state;
    return { key, state, of };
  }
  const own = mine?.state.result?.rows ?? [];
  const rows = events.map((event, i) => {
    const row = own[i] ?? 'idle';
    return row === 'done' ? row : known.get(event) ?? row;
  });
  if (rows.every((row, i) => row === (own[i] ?? 'idle'))) return { key, state: mine?.state, of, events };
  const removed = new Set(mine?.state.result?.removed);
  const left = rows.filter((_, i) => !removed.has(i));
  return {
    key,
    state: { status: left.length > 0 && left.every((r) => r === 'done') ? 'done' : 'pending', at: mine?.state.at ?? 0, result: { ...mine?.state.result, rows } },
    of,
    events
  };
};

/**
 * The turn's outcomes with every record naming its card, for when the cards they stand on are about to go (a new run
 * clears the turn): a record that only names a place would otherwise be read as the next card's.
 */
export const namedOutcomes = (source: OutcomeSource, shown: readonly ChatArtifact[] = []): Record<string, ChatArtifactState> | undefined => {
  if (!source.artifactState) return undefined;
  return Object.fromEntries(
    outcomesOf(source, shown).map(({ key, state, of, events }) => [
      key,
      state.of || !of ? state : { ...state, of, ...(events ? { result: { ...state.result, events } } : {}) }
    ])
  );
};
