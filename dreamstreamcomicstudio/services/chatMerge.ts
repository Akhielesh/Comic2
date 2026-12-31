// Two copies of one chat, made one. A chat is open on a phone and a laptop, or in two tabs: each writes the whole chat
// when it saves, so the copy that is saved last has to hold what the other one added. Nothing either side wrote is
// dropped, except what the person took out themselves (ChatSession.removedTurns). Pure; services/chatStorage.ts merges
// on this device and services/chatSync.ts with the account's copy.

import type { ChatArtifactState, ChatSession, ChatTurn, ChatTurnVariant, PendingAnswer } from './chatStorage';
import { joinRecords } from '../shared/context/copies';

/** The answer a turn shows, as a version of its own. How it ended stays with it. */
export const versionOf = (t: ChatTurn): ChatTurnVariant => ({
  content: t.content,
  ...(t.interrupted?.runId ? { runId: t.interrupted.runId } : {}),
  model: t.model,
  requestedModel: t.requestedModel,
  reasoningLevel: t.reasoningLevel,
  webSearch: t.webSearch,
  reasoning: t.reasoning,
  citations: t.citations,
  toolEvents: t.toolEvents,
  images: t.images,
  artifacts: t.artifacts,
  notices: t.notices,
  durationMs: t.durationMs,
  createdAt: t.createdAt,
  connectorData: t.connectorData,
  ...(t.followUps ? { followUps: t.followUps } : {}),
  ...(t.attempts ? { attempts: t.attempts } : {}),
  ...(t.finishReason ? { finishReason: t.finishReason } : {}),
  ...(t.partial ? { partial: true } : {}),
  ...(t.openTasks ? { openTasks: t.openTasks } : {}),
  ...(t.gathered ? { gathered: t.gathered } : {}),
  ...(t.stopped ? { stopped: true as const } : {}),
  ...(t.interrupted ? { interrupted: t.interrupted } : {}),
  ...(t.failure ? { failure: t.failure } : {})
});

/** An answer to read: words, cards or pictures that are not an error or a notice standing in for one. */
const isAnswer = (t: ChatTurn): boolean => !t.error && !t.notice && Boolean(t.content.trim() || t.artifacts?.length || t.images?.length);
const wasCut = (v: Pick<ChatTurnVariant, 'stopped' | 'interrupted' | 'failure'>): boolean => Boolean(v.stopped || v.interrupted || v.failure);

/** When the newest run a question knows of set out, whether it is over or not. */
const newestRun = (q: ChatTurn | undefined): number => Math.max(q?.pendingAnswer?.startedAt ?? 0, q?.lastRunAt ?? 0);

const sameVersion = (a: ChatTurnVariant, b: ChatTurnVariant): boolean =>
  a.runId && b.runId ? a.runId === b.runId : a.content === b.content && (a.createdAt === b.createdAt || a.model === b.model);

/** `kept`'s versions with those only `other` has after them, and where each of `other`'s ended up. */
const joinVersions = (kept: ChatTurnVariant[], other: ChatTurnVariant[]): { list: ChatTurnVariant[]; at: number[] } => {
  const list = [...kept];
  const at = other.map((v) => {
    const i = list.findIndex((have) => sameVersion(have, v));
    if (i < 0) return list.push(v) - 1;
    // One run, cut short here and finished there: the whole of it. The chips bought for it stay with it.
    if (wasCut(list[i]) && !wasCut(v)) list[i] = v;
    else if (!list[i].followUps && v.followUps) list[i] = { ...list[i], followUps: v.followUps };
    return i;
  });
  return { list, at };
};

const settled = (s: ChatArtifactState): number => (s.status === 'pending' ? 0 : 1);

/** What became of the cards on both sides. `at`: where the other side's answer versions stand now. */
const joinOutcomes = (kept: ChatTurn['artifactState'], other: ChatTurn['artifactState'], at: number[]): ChatTurn['artifactState'] => {
  if (!other) return kept;
  const out: Record<string, ChatArtifactState> = { ...kept };
  for (const [key, state] of Object.entries(other)) {
    const place = /^(\d+):(\d+)$/.exec(key);
    const version = place ? at[Number(place[1])] : undefined;
    const moved = place ? (version === undefined ? undefined : `${version}:${place[2]}`) : key;
    const same = state.of ? Object.keys(out).find((k) => out[k].of === state.of) : undefined;
    const to = same ?? (moved && (!out[moved] || !state.of) ? moved : state.of);
    if (!to) continue;
    const have = out[to];
    if (!have || settled(state) > settled(have) || (settled(state) === settled(have) && state.at > have.at)) out[to] = state;
  }
  return Object.keys(out).length ? out : undefined;
};

interface Side {
  turn: ChatTurn;
  /** The newest run its question knows of. */
  run: number;
  /** Its chat was saved last. */
  newer: boolean;
}

/** The side whose answer shows: one that is an answer, of the latest run, whole rather than cut, with the most versions. */
const shownSide = (a: Side, b: Side): [Side, Side] => {
  const score = ({ turn, run, newer }: Side) =>
    [isAnswer(turn) ? 1 : 0, run, typeof turn.durationMs === 'number' && !wasCut(turn) ? 1 : 0, turn.variants?.length ?? 0, newer ? 1 : 0];
  const x = score(a);
  const y = score(b);
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && y[at] > x[at] ? [b, a] : [a, b];
};

const joinAnswer = (kept: Side, other: Side): ChatTurn => {
  const t = kept.turn;
  const o = other.turn;
  const mine = t.variants ?? [];
  const theirs = o.variants ?? [];
  // Words of the other side that no version holds: an answer from before versions were kept, or one cut by itself.
  const loose = theirs.length === 0 && isAnswer(o) && other.run !== kept.run && !t.content.startsWith(o.content) ? [versionOf(o)] : theirs;
  let variants = t.variants;
  let at = loose.map((_, i) => i);
  if (loose.length) {
    const own = mine.length === 0 && isAnswer(t) && !loose.some((v) => v.content === t.content) ? [versionOf(t)] : mine;
    const joined = joinVersions(own, loose);
    ({ list: variants, at } = joined);
  }
  const shown = typeof t.activeVariant === 'number' ? t.activeVariant : Math.max(0, mine.length - 1);
  const activeVariant = !variants?.length ? t.activeVariant : mine.length ? shown : Math.max(0, variants.findIndex((v) => v.content === t.content));
  const artifactState = joinOutcomes(t.artifactState, o.artifactState, at);
  const followUps = t.followUps ?? (o.content === t.content ? o.followUps : undefined);
  return {
    ...t,
    ...(variants ? { variants, activeVariant } : {}),
    ...(artifactState ? { artifactState } : {}),
    ...(followUps ? { followUps } : {})
  };
};

const joinQuestion = (a: Side, b: Side, live: string | undefined): ChatTurn => {
  const edited = (a.turn.editedAt ?? 0) - (b.turn.editedAt ?? 0);
  const { pendingAnswer: _mark, ...words } = edited > 0 || (edited === 0 && a.newer) ? a.turn : b.turn;
  const over = Math.max(a.turn.lastRunAt ?? 0, b.turn.lastRunAt ?? 0);
  const since = Math.max(a.turn.editedAt ?? 0, b.turn.editedAt ?? 0);
  // The answer still on its way, on either side, unless the other side knows that run has ended.
  const waits = [a.turn.pendingAnswer, b.turn.pendingAnswer]
    .filter((p): p is PendingAnswer => Boolean(p) && (p!.turnId === live || (p!.startedAt > over && p!.startedAt >= since)))
    .sort((x, y) => y.startedAt - x.startedAt)[0];
  return { ...words, ...(over ? { lastRunAt: over } : {}), ...(waits ? { pendingAnswer: waits } : {}) };
};

/** A question and what answered it: the piece of a chat that stays together. */
interface Exchange {
  id: string;
  at: number;
  question?: ChatTurn;
  answers: ChatTurn[];
}

const exchangesOf = (turns: readonly ChatTurn[], removed: ReadonlySet<string>): Exchange[] => {
  const out: Exchange[] = [];
  for (const t of turns) {
    if (t.role === 'user' || !out.length) out.push({ id: t.id, at: t.createdAt, ...(t.role === 'user' ? { question: t } : {}), answers: t.role === 'user' ? [] : [t] });
    else out[out.length - 1].answers.push(t);
  }
  return out
    .filter((e) => !e.question || !removed.has(e.id))
    .map((e) => (e.answers.some((t) => removed.has(t.id)) ? { ...e, answers: e.answers.filter((t) => !removed.has(t.id)) } : e))
    .filter((e) => e.question || e.answers.length);
};

const byTime = <T,>(a: T[], b: T[], at: (v: T) => number): T[] => {
  const out: T[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) out.push(at(b[j]) <= at(a[i]) ? b[j++] : a[i++]);
  return [...out, ...a.slice(i), ...b.slice(j)];
};

/** How many of the turns an edit took out are remembered: far more than two devices can be apart. */
const REMOVED_KEPT = 200;

/**
 * `mine` and `theirs`, two copies of one chat, as one. A turn either side has is there, in the order it was asked; one
 * both have keeps every answer version, and shows the later one. `live` is the answer this page is writing right now:
 * its turn stays as it is here. The title, model and settings are those of the copy saved last.
 */
export const mergeChats = (mine: ChatSession, theirs: ChatSession, live?: string): ChatSession => {
  const mineNewer = (mine.updatedAt || 0) > (theirs.updatedAt || 0);
  const [newer, older] = mineNewer ? [mine, theirs] : [theirs, mine];
  const removed = Array.from(new Set([...(older.removedTurns ?? []), ...(newer.removedTurns ?? [])])).slice(-REMOVED_KEPT);
  const gone = new Set(removed);
  const a = exchangesOf(mine.turns, gone);
  const b = exchangesOf(theirs.turns, gone);
  const inB = new Map(b.map((e, i) => [e.id, i] as const));
  const inA = new Set(a.map((e) => e.id));

  const joinExchange = (x: Exchange, y: Exchange): Exchange => {
    const side = (e: Exchange, turn: ChatTurn, isMine: boolean): Side => ({ turn, run: newestRun(e.question), newer: isMine === mineNewer });
    const theirsById = new Map(y.answers.map((t) => [t.id, t] as const));
    const both = x.answers.map((t) => {
      const other = theirsById.get(t.id);
      if (!other) return t;
      theirsById.delete(t.id);
      const here = side(x, t, true);
      const there = side(y, other, false);
      const [kept, rest] = t.id === live ? [here, there] : shownSide(here, there);
      return joinAnswer(kept, rest);
    });
    return {
      ...x,
      ...(x.question && y.question ? { question: joinQuestion(side(x, x.question, true), side(y, y.question, false), live) } : {}),
      answers: byTime(both, Array.from(theirsById.values()), (t) => t.createdAt)
    };
  };

  // Both sides keep their own order; between two exchanges they share, what only one of them has goes by its time.
  const out: Exchange[] = [];
  let waiting: Exchange[] = [];
  let next = 0;
  const upTo = (end: number) => {
    out.push(...byTime(waiting, b.slice(next, end).filter((e) => !inA.has(e.id)), (e) => e.at));
    waiting = [];
    next = Math.max(next, end);
  };
  for (const e of a) {
    const at = inB.get(e.id);
    if (at === undefined) {
      waiting.push(e);
      continue;
    }
    upTo(Math.max(at, next));
    next = Math.max(next, at + 1);
    out.push(joinExchange(e, b[at]));
  }
  upTo(b.length);

  // A title the person wrote is not lost to one the app made.
  const titled = newer.titleAuto !== false && older.titleAuto === false ? older : newer;
  const context = joinRecords(newer.context, older.context);
  const ownerUserId = mine.ownerUserId ?? theirs.ownerUserId;
  return {
    ...newer,
    title: titled.title,
    titleAuto: titled.titleAuto,
    turns: out.flatMap((e) => (e.question ? [e.question, ...e.answers] : e.answers)),
    ...(context ? { context } : {}),
    ...(removed.length ? { removedTurns: removed } : {}),
    ...(ownerUserId ? { ownerUserId } : {})
  };
};
