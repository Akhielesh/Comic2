import { describe, expect, it } from 'vitest';
import { mergeChats, versionOf } from './chatMerge';
import type { ChatSession, ChatTurn } from './chatStorage';
import { printOf, validSummary, type ContextMeasure, type ContextSummary } from '../shared/context/record';

const T = 1;
const question = (id: string, at: number, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id, role: 'user', content: `ask ${id}`, createdAt: at, lastRunAt: at, ...extra });
const answer = (id: string, at: number, words = `answer ${id}`, extra: Partial<ChatTurn> = {}): ChatTurn => {
  const t: ChatTurn = { id, role: 'assistant', content: words, createdAt: at, durationMs: 5, ...extra };
  return { ...t, variants: [{ ...versionOf(t), runId: `run-${id}` }], activeVariant: 0 };
};
const chat = (updatedAt: number, turns: ChatTurn[], extra: Partial<ChatSession> = {}): ChatSession => ({
  id: 'c', title: 'Tides', titleAuto: true, modelId: null, source: null, reasoningLevel: 'none', webSearch: false, dreamstreamAccess: false, tools: [],
  turns, createdAt: 0, updatedAt, ...extra
});
const ids = (s: ChatSession): string[] => s.turns.map((t) => t.id);
const first = [question('q1', T), answer('a1', T + 1)];

describe('two copies of one chat, made one', () => {
  it('keeps what each side added, in the order it was asked, whichever was saved last', () => {
    const phone = chat(50, [...first, question('q2', 20), answer('a2', 21)]);
    const laptop = chat(60, [...first, question('q3', 30), answer('a3', 31)]);
    expect(ids(mergeChats(phone, laptop))).toEqual(['q1', 'a1', 'q2', 'a2', 'q3', 'a3']);
    expect(ids(mergeChats(laptop, phone))).toEqual(['q1', 'a1', 'q2', 'a2', 'q3', 'a3']);
  });

  it('joining twice changes nothing more', () => {
    const phone = chat(50, [...first, question('q2', 20), answer('a2', 21)]);
    const laptop = chat(60, [...first, question('q3', 30), answer('a3', 31)]);
    const once = mergeChats(phone, laptop);
    expect(mergeChats(once, laptop).turns).toEqual(once.turns);
    expect(mergeChats(phone, once).turns).toEqual(once.turns);
  });

  it('an answer one side has whole takes the place of the same one cut short on the other', () => {
    const run = { turnId: 'a2', runId: 'run-a2', startedAt: 20 };
    const cut: ChatTurn = { id: 'a2', role: 'assistant', content: 'High ti', createdAt: 21, interrupted: { kind: 'connection-lost', partial: true, runId: 'run-a2' } };
    const phone = chat(50, [...first, question('q2', 20, { lastRunAt: 20 }), answer('a2', 21, 'High tide is at 4.')]);
    // The laptop slept in the middle of it, and says so last.
    const slept = chat(90, [...first, question('q2', 20, { lastRunAt: 20 }), cut]);
    const waiting = chat(90, [...first, question('q2', 20, { lastRunAt: undefined, pendingAnswer: run }), { ...cut, interrupted: undefined }]);
    for (const laptop of [slept, waiting]) {
      for (const merged of [mergeChats(laptop, phone), mergeChats(phone, laptop)]) {
        expect(merged.turns[3].content).toBe('High tide is at 4.');
        expect(merged.turns[3].interrupted).toBeUndefined();
        expect(merged.turns[3].variants).toHaveLength(1);
        expect(merged.turns[2].pendingAnswer).toBeUndefined();
      }
    }
  });

  it('keeps waiting for an answer the other side has not heard of', () => {
    const run = { turnId: 'a1', runId: 'run-again', startedAt: 40 };
    const asking = chat(45, [question('q1', T, { pendingAnswer: run }), first[1]]);
    expect(mergeChats(chat(50, first), asking).turns[0].pendingAnswer).toEqual(run);
  });

  it('every version of an answer regenerated on both sides stays, and the later one shows', () => {
    const again = (at: number, run: string, words: string): ChatTurn[] => {
      const base = first[1];
      const next = { ...base, content: words };
      return [question('q1', T, { lastRunAt: at }), { ...next, variants: [...base.variants!, { ...versionOf(next), createdAt: at, runId: run }], activeVariant: 1 }];
    };
    const merged = mergeChats(chat(50, again(40, 'r-phone', 'from the phone')), chat(60, again(55, 'r-laptop', 'from the laptop')));
    expect(merged.turns[1].variants?.map((v) => v.content)).toEqual(['answer a1', 'from the laptop', 'from the phone']);
    expect(merged.turns[1].activeVariant).toBe(1);
    expect(merged.turns[1].content).toBe('from the laptop');
  });

  it('what was done with a card on either side is remembered, at the place its version has now', () => {
    const done = (at: number, of: string) => ({ status: 'done' as const, at, of });
    const phone = chat(50, [first[0], { ...first[1], artifactState: { '0:0': done(5, 'add:lunch') } }]);
    const laptop = chat(60, [first[0], { ...first[1], artifactState: { '0:1': done(6, 'add:dinner'), '0:0': { status: 'pending', at: 9, of: 'add:lunch' } } }]);
    expect(mergeChats(phone, laptop).turns[1].artifactState).toEqual({ '0:0': done(5, 'add:lunch'), '0:1': done(6, 'add:dinner') });
  });

  it('turns an edit took out do not come back, nor does what answered them', () => {
    const before = chat(50, [...first, question('q2', 20), answer('a2', 21), question('q3', 22), answer('a3-late', 23)]);
    const edited = chat(40, [question('q1', T, { content: 'ask again', editedAt: 40, lastRunAt: 40 }), answer('a1b', 41)], { removedTurns: ['a1', 'q2', 'a2', 'q3'] });
    const merged = mergeChats(before, edited);
    expect(ids(merged)).toEqual(['q1', 'a1b']);
    expect(merged.turns[0].content).toBe('ask again');
    expect(merged.removedTurns).toEqual(['a1', 'q2', 'a2', 'q3']);
  });

  it('the answer this page is writing stays as it is here, with the other side’s versions beside it', () => {
    const run = { turnId: 'a1', runId: 'run-now', startedAt: 70 };
    const mine = chat(60, [question('q1', T, { pendingAnswer: run }), { ...first[1], content: 'half of', durationMs: undefined }]);
    const theirs = chat(80, [question('q1', T, { lastRunAt: 75 }), first[1], question('q2', 76), answer('a2', 77)]);
    const merged = mergeChats(mine, theirs, 'a1');
    expect(merged.turns[1].content).toBe('half of');
    expect(merged.turns[0].pendingAnswer).toEqual(run);
    expect(ids(merged)).toEqual(['q1', 'a1', 'q2', 'a2']);
  });

  it('a title the person wrote is not lost to one the app made; other settings follow the later save', () => {
    const named = chat(50, first, { title: 'My tides', titleAuto: false, webSearch: false });
    const later = chat(60, first, { title: 'Tide times', webSearch: true });
    expect(mergeChats(named, later)).toMatchObject({ title: 'My tides', titleAuto: false, webSearch: true, updatedAt: 60 });
  });

  describe('what the chat remembers about its context', () => {
    const measured: ContextMeasure = { model: 'fixture/large', instructions: 1, tools: 2, memory: 0 };
    const older = [...first, question('q2', 20), answer('a2', 21), question('q3', 22), answer('a3', 23)];
    const summary = (covered: number, over: Partial<ContextSummary> = {}): ContextSummary => ({
      text: `Summary of ${covered}`, through: older[covered - 1].id, print: printOf(older.slice(0, covered)), turns: covered, madeBy: 'model', rounds: 1, at: 30, ...over
    });

    it('a summary, a kept message and a switch turned off on one side are not lost to a later save on the other', () => {
      const laptop = chat(60, older, { context: { auto: false, pinned: ['q1'], summary: summary(4), measured: { ...measured, model: 'fixture/small' } } });
      const phone = chat(70, [...older, question('q4', 65), answer('a4', 66)], { context: { pinned: ['q2'], measured } });
      for (const merged of [mergeChats(laptop, phone), mergeChats(phone, laptop)]) {
        expect(merged.context).toMatchObject({ auto: false, measured });
        expect([...merged.context!.pinned!].sort()).toEqual(['q1', 'q2']);
        expect(validSummary(merged.context, merged.turns)?.covered).toBe(4);
      }
    });

    it('of two summaries the longer one counts, and the shorter when a message the longer one covers changed', () => {
      const laptop = chat(60, older, { context: { summary: summary(4) } });
      const phone = chat(70, older, { context: { summary: summary(2, { at: 50 }) } });
      const merged = mergeChats(laptop, phone);
      expect(validSummary(merged.context, merged.turns)?.covered).toBe(4);
      const changed = merged.turns.map((t) => (t.id === 'a2' ? { ...t, content: 'another answer' } : t));
      expect(validSummary(merged.context, changed)?.covered).toBe(2);
    });

    it('the person’s own words are kept over the same summary as it was before', () => {
      const own = summary(4, { text: 'My words', madeBy: 'person', asked: true, at: 40 });
      const laptop = chat(60, older, { context: { summary: own } });
      const phone = chat(70, older, { context: { summary: summary(4) } });
      const merged = mergeChats(phone, laptop);
      expect(merged.context!.summary).toEqual(own);
      expect(merged.context!.earlier).toBeUndefined();
      expect(mergeChats(merged, phone).context).toEqual(merged.context);
    });
  });
});
