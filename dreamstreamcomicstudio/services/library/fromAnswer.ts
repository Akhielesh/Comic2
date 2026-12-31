// After an answer: save what the policy (autoSave.ts) says to, one file at a time, and remember what is still to ask
// about. Nothing here calls a model; saving a file costs the person nothing but room, and the note under the answer says
// what was saved.
import type { LibraryResource, NotKeptReason } from '../../shared/library/types';
import { autoSaveOn, countSaved, decideSave, savedToday, type SaveContext } from './autoSave';
import { findsOf, type AnswerFinds } from './candidates';
import { library, saidWhy } from './store';

export interface Found {
  resource: LibraryResource;
  /** saving | saved by itself or by hand | kept as a link | waiting for a yes | could not be saved. */
  status: 'saving' | 'saved' | 'linked' | 'ask' | 'failed';
  docId?: string;
  why?: NotKeptReason;
  /** Words for a failure. */
  message?: string;
}

const EMPTY: readonly Found[] = [];
const byTurn = new Map<string, readonly Found[]>();
const watchers = new Set<() => void>();
const MAX_TURNS = 200;

const set = (turnId: string, found: readonly Found[]): void => {
  byTurn.set(turnId, found);
  if (byTurn.size > MAX_TURNS) byTurn.delete(byTurn.keys().next().value as string);
  watchers.forEach((w) => w());
};
const mark = (turnId: string, resource: LibraryResource, patch: Partial<Found> & Pick<Found, 'status'>): void => {
  const found = byTurn.get(turnId) ?? [];
  const at = found.findIndex((f) => f.resource.url === resource.url);
  set(turnId, at < 0 ? [...found, { resource, ...patch }] : found.map((f, i) => (i === at ? { ...f, ...patch } : f)));
};

export const foundIn = (turnId: string): readonly Found[] => byTurn.get(turnId) ?? EMPTY;
export const watchFound = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export interface AnswerWhere {
  chatId: string;
  turnId: string;
  /** The answer drew on a connected account. */
  connected?: boolean;
}

const saveOne = async (resource: LibraryResource, where: AnswerWhere, addedBy: 'auto' | 'address'): Promise<void> => {
  mark(where.turnId, resource, { status: 'saving', message: undefined });
  try {
    const out = await library.save(resource, { addedBy, chatId: where.chatId, turnId: where.turnId, ...(where.connected ? { connected: true } : {}) });
    mark(where.turnId, resource, out.outcome === 'link' ? { status: 'linked', docId: out.doc.id, why: out.why } : { status: 'saved', docId: out.doc.id });
  } catch (err) {
    mark(where.turnId, resource, { status: 'failed', message: saidWhy(err, 'This could not be saved right now.') });
  }
};

/** Look at a finished answer (a second answer to the same question too). Quiet: a failure is a line under the answer at most. */
export const keepFromAnswer = async (answer: AnswerFinds, where: AnswerWhere): Promise<void> => {
  const finds = findsOf(answer);
  if (!finds.length) return;
  await library.ensure();
  const { owner } = library.state();
  let fromAnswer = 0;
  const jobs: (() => Promise<void>)[] = [];
  const shown: Found[] = [];
  for (const resource of finds) {
    const now = library.state();
    const ctx: SaveContext = {
      on: autoSaveOn(owner),
      docs: now.docs,
      usage: now.usage,
      account: now.where === 'account' && !now.behind,
      connected: where.connected === true,
      fromAnswer,
      today: savedToday(owner) + fromAnswer
    };
    const decision = decideSave(resource, ctx);
    if (decision.action === 'leave') continue;
    if (decision.action === 'have') shown.push({ resource, status: decision.doc.kept === 'link' ? 'linked' : 'saved', docId: decision.doc.id });
    else if (decision.action === 'ask') shown.push({ resource, status: 'ask' });
    else {
      if (decision.action === 'save') fromAnswer += 1;
      shown.push({ resource, status: 'saving' });
      jobs.push(async () => {
        await saveOne(resource, where, 'auto');
        if (decision.action === 'save') countSaved(owner);
      });
    }
  }
  if (!shown.length) return;
  set(where.turnId, shown);
  for (const job of jobs) {
    if (library.state().owner !== owner) return;
    await job();
  }
};

/** The person said yes to one, or tried a failed one again. */
export const saveFound = (resource: LibraryResource, where: AnswerWhere): Promise<void> => saveOne(resource, where, 'address');

export const __resetFoundForTests = (): void => byTurn.clear();
