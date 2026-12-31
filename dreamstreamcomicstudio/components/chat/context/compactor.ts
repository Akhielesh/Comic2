// Sums up the older turns of a chat in the background. It runs after an answer, when the next question would find the
// model nearly full, so nobody waits for it; or when the person asks. One at a time for each chat, never on a clock.
// The turns are only read: what comes back is an extra record on the chat (shared/context/record.ts), and it is thrown
// away when the turns it was made from changed meanwhile.

import type { ChatCompactRequest, ChatCompactResponse } from '../../../apiTypes';
import type { ChatSession } from '../../../services/chatStorage';
import { printOf, withAuto, withEditedSummary, withPin, withSummary, type ChatContextRecord, type ContextSummary } from '../../../shared/context/record';
import { anyConnected, foldJob, messagesToSumUp, readContext, wantsSummary, type FoldJob, type ModelRoom } from './contextPlan';
import { isHistoryTurn } from './requestMessages';

/** 'busy' while a summary is being written, 'failed' when one the person asked for did not come. */
export type CompactState = 'idle' | 'busy' | 'failed';

export interface CompactorHost {
  /** The newest copy of a chat. */
  session: (id: string) => ChatSession | undefined;
  /** Change one chat and save it. */
  change: (id: string, updater: (s: ChatSession) => ChatSession) => void;
  /** The room of the model this chat is answered by. */
  room: (session: ChatSession) => ModelRoom;
  /** The source that model is asked on. */
  source: (session: ChatSession) => string | undefined;
}

/** What the context view and the thread may do with a chat's context. The same object for the life of the chat view. */
export interface ChatContextControls {
  state: (id: string) => CompactState;
  subscribe: (listener: () => void) => () => void;
  /** After an answer: sum up if the next question needs the room and the person left it on. */
  afterAnswer: (id: string) => Promise<void>;
  compact: (id: string) => Promise<void>;
  /** The same summary once more, from the messages. Replaces words the person changed. */
  again: (id: string) => Promise<void>;
  setAuto: (id: string, on: boolean) => void;
  /** The person's own words in place of the summary; an empty text takes it away. */
  edit: (id: string, text: string) => void;
  pin: (id: string, turnId: string, on: boolean) => void;
}

/** Longer chats are summed up in steps of a thousand messages. */
const MAX_STEPS = 20;

export const createCompactor = (host: CompactorHost, call: (request: ChatCompactRequest) => Promise<ChatCompactResponse>): ChatContextControls => {
  const states = new Map<string, CompactState>();
  const listeners = new Set<() => void>();
  const set = (id: string, state: CompactState) => {
    if ((states.get(id) ?? 'idle') === state) return;
    if (state === 'idle') states.delete(id);
    else states.set(id, state);
    listeners.forEach((l) => l());
  };
  const change = (id: string, updater: (record: ChatContextRecord | undefined, session: ChatSession) => ChatContextRecord | null | undefined) =>
    host.change(id, (s) => {
      const context = updater(s.context, s);
      return context ? { ...s, context, updatedAt: Date.now() } : s;
    });

  /** One summary written and kept. False when it was not kept. */
  const step = async (id: string, session: ChatSession, job: FoldJob, asked: boolean): Promise<boolean> => {
    const { previous } = job;
    const print = printOf(job.covers);
    const source = host.source(session);
    const got = await call({
      messages: messagesToSumUp(job.turns),
      ...(previous ? { previous: { text: previous.text, turns: previous.turns, ...(previous.connectorData ? { connectorData: true } : {}) } } : {}),
      ...(source ? { source } : {})
    });
    if (!got?.text?.trim()) return false;
    const summary: ContextSummary = {
      text: got.text.trim(),
      through: job.covers[job.covers.length - 1].id,
      print,
      turns: job.covers.length,
      madeBy: got.madeBy,
      // One the person asked for, or wrote in, stays in use when it grows.
      ...(asked || previous?.asked ? { asked: true as const } : {}),
      ...(got.connectorData || previous?.connectorData || anyConnected(job.covers) ? { connectorData: true as const } : {}),
      ...(got.model ? { model: got.model } : {}),
      rounds: (previous?.rounds ?? 0) + 1,
      at: Date.now()
    };
    let kept = false;
    change(id, (record, s) => {
      const next = withSummary(record, s.turns.filter(isHistoryTurn), summary);
      kept = Boolean(next);
      return next;
    });
    return kept;
  };

  const run = async (id: string, how: 'auto' | 'asked' | 'again'): Promise<void> => {
    if (states.get(id) === 'busy') return;
    set(id, 'busy');
    let failed = false;
    try {
      let mode = how;
      for (let i = 0; i < MAX_STEPS; i += 1) {
        const session = host.session(id);
        if (!session) break;
        const reading = readContext(session.turns, session.context, host.room(session));
        if (mode === 'auto' && i === 0 && (session.context?.auto === false || !wantsSummary(reading))) break;
        const job = foldJob(reading, mode);
        if (!job) break;
        if (!(await step(id, session, job, how !== 'auto'))) {
          failed = how !== 'auto';
          break;
        }
        if (!job.more) break;
        // The rest of a very long chat is added to what was just written.
        if (mode === 'again') mode = 'asked';
      }
    } catch {
      failed = how !== 'auto';
    }
    set(id, failed ? 'failed' : 'idle');
  };

  return {
    state: (id) => states.get(id) ?? 'idle',
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    afterAnswer: (id) => run(id, 'auto'),
    compact: (id) => run(id, 'asked'),
    again: (id) => run(id, 'again'),
    setAuto: (id, on) => change(id, (record) => withAuto(record, on)),
    edit: (id, text) => change(id, (record, s) => {
      const valid = readContext(s.turns, record, host.room(s)).valid;
      return record && valid ? withEditedSummary(record, valid.summary, text, Date.now()) : null;
    }),
    pin: (id, turnId, on) => change(id, (record) => withPin(record, turnId, on))
  };
};
