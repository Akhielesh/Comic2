// What happens to a summary when the chat around it changes. Each case here is one line of the table in
// docs/features/chat-context.md.
import { describe, expect, it } from 'vitest';
import { MAX_PINNED, MAX_RECENT_MESSAGES } from './limits';
import { planHistory, pinnedAmong, printOf, turnsToFold, validSummary, withAuto, withEditedSummary, withPin, withSummary, type ChatContextRecord, type ContextSummary, type ContextTurn } from './record';
import { recordForCopy } from './copies';

const chat = (n: number): ContextTurn[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' : 'user', content: `Message ${i}` }));
const summaryOf = (turns: readonly ContextTurn[], covered: number, over: Partial<ContextSummary> = {}): ContextSummary => ({
  text: `Summary of ${covered}`,
  through: turns[covered - 1].id,
  print: printOf(turns.slice(0, covered)),
  turns: covered,
  madeBy: 'model',
  rounds: 1,
  at: 1,
  ...over
});
const never = () => false;
const always = () => true;

describe('a summary counts only while the turns it covers are as they were', () => {
  const turns = chat(12);
  const record: ChatContextRecord = { summary: summaryOf(turns, 8), earlier: [summaryOf(turns, 4)] };

  it('is used, with the turns after it, when the chat does not fit', () => {
    const plan = planHistory(turns, record, never);
    expect(plan.summary?.turns).toBe(8);
    expect(plan.recent.map((t) => t.id)).toEqual(['t8', 't9', 't10', 't11']);
    expect(plan.whole).toBe(false);
  });

  it('new turns after it change nothing', () => {
    expect(validSummary(record, [...turns, { id: 'new', role: 'user', content: 'More' }])?.covered).toBe(8);
  });

  it('editing a covered message: the chat now ends there, and the summary before that edit counts again', () => {
    // An edit cuts the chat after the edited message, as the app does.
    const edited = [...turns.slice(0, 6), { ...turns[6], content: 'Changed' }];
    expect(validSummary(record, edited)?.covered).toBe(4);
    const early = [...turns.slice(0, 2), { ...turns[2], content: 'Changed' }];
    expect(validSummary(record, early)).toBeNull();
    expect(planHistory(early, record, never)).toEqual({ pinned: [], recent: early, whole: false });
  });

  it('another version of a covered answer, or a deleted covered message, makes it count no more', () => {
    const variant = turns.map((t) => (t.id === 't5' ? { ...t, content: 'Another version' } : t));
    expect(validSummary(record, variant)?.covered).toBe(4);
    expect(validSummary(record, turns.filter((t) => t.id !== 't3'))).toBeNull();
    expect(validSummary(record, turns.filter((t) => t.id !== 't7'))?.covered).toBe(4);
  });

  it('answering an uncovered question again, or another version of an uncovered answer, leaves it alone', () => {
    expect(validSummary(record, turns.slice(0, 11))?.covered).toBe(8);
    expect(validSummary(record, turns.map((t) => (t.id === 't9' ? { ...t, content: 'Another version' } : t)))?.covered).toBe(8);
  });

  it('never covers the newest message, so a question is always sent whole', () => {
    expect(validSummary(record, turns.slice(0, 8))?.covered).toBe(4);
  });

  it('a file or a card that changed counts as a change', () => {
    const withFile = turns.map((t) => (t.id === 't0' ? { ...t, attachments: [{ name: 'brief.pdf' }] } : t));
    expect(validSummary(record, withFile)).toBeNull();
    const withCard = turns.map((t) => (t.id === 't1' ? { ...t, artifacts: [{ type: 'weather' }] } : t));
    expect(validSummary(record, withCard)).toBeNull();
  });
});

describe('switching models', () => {
  const turns = chat(12);
  it('a roomier model reads the whole chat again, unless the person asked for the summary', () => {
    expect(planHistory(turns, { summary: summaryOf(turns, 8) }, always)).toMatchObject({ whole: true, recent: turns });
    expect(planHistory(turns, { summary: summaryOf(turns, 8, { asked: true }) }, always).summary?.turns).toBe(8);
  });
  it('but never more messages than a request may hold', () => {
    const long = chat(MAX_RECENT_MESSAGES + 5);
    expect(planHistory(long, { summary: summaryOf(long, 20) }, always).summary?.turns).toBe(20);
  });
});

describe('a branch', () => {
  const turns = chat(12);
  const record: ChatContextRecord = { auto: false, pinned: ['t1', 't9'], summary: summaryOf(turns, 8), earlier: [summaryOf(turns, 4)] };
  const copy = (n: number) => {
    const ids = new Map(turns.slice(0, n).map((t) => [t.id, `b-${t.id}`]));
    return { turns: turns.slice(0, n).map((t) => ({ ...t, id: ids.get(t.id)! })), record: recordForCopy(record, ids) };
  };
  it('after the covered part takes the summary along under the new ids', () => {
    const branch = copy(11);
    expect(validSummary(branch.record, branch.turns)?.covered).toBe(8);
    expect(branch.record?.pinned).toEqual(['b-t1', 'b-t9']);
    expect(branch.record?.auto).toBe(false);
  });
  it('inside the covered part keeps only the summary that ends before it', () => {
    const branch = copy(6);
    expect(branch.record?.summary?.turns).toBe(4);
    expect(branch.record?.earlier).toBeUndefined();
    expect(branch.record?.pinned).toEqual(['b-t1']);
    expect(validSummary(branch.record, branch.turns)?.covered).toBe(4);
  });
  it('of a chat without a record has none', () => {
    expect(recordForCopy(undefined, new Map())).toBeUndefined();
    expect(recordForCopy({ pinned: ['t1'] }, new Map())).toBeUndefined();
  });
});

describe('putting a new summary on the record', () => {
  const turns = chat(20);
  it('keeps the shorter ones for later, newest first, three at most', () => {
    let record: ChatContextRecord | null = null;
    for (const covered of [2, 4, 6, 8, 10]) record = withSummary(record ?? undefined, turns, summaryOf(turns, covered));
    expect(record?.summary?.turns).toBe(10);
    expect(record?.earlier?.map((s) => s.turns)).toEqual([8, 6, 4]);
  });
  it('is refused when the turns changed while it was being written', () => {
    const summary = summaryOf(turns, 8);
    expect(withSummary({}, turns.map((t) => (t.id === 't2' ? { ...t, content: 'Changed' } : t)), summary)).toBeNull();
    expect(withSummary({}, turns.slice(0, 5), summary)).toBeNull();
  });
  it('a rebuild over the same turns replaces the one before', () => {
    const record = withSummary({ summary: summaryOf(turns, 8) }, turns, summaryOf(turns, 8, { text: 'Again' }));
    expect(record?.summary?.text).toBe('Again');
    expect(record?.earlier).toBeUndefined();
  });
});

describe('the person’s own words', () => {
  const turns = chat(12);
  it('replace the summary, are always used, and keep the mark of connected accounts', () => {
    const summary = summaryOf(turns, 8, { connectorData: true, model: 'maker/model' });
    const record = withEditedSummary({ summary }, summary, '  My words ', 5);
    expect(record.summary).toMatchObject({ text: 'My words', madeBy: 'person', asked: true, connectorData: true, at: 5 });
    expect(record.summary?.model).toBeUndefined();
    expect(planHistory(turns, record, always).summary?.text).toBe('My words');
  });
  it('an empty text takes the summary away and nothing else', () => {
    const summary = summaryOf(turns, 8);
    expect(withEditedSummary({ summary, earlier: [summaryOf(turns, 4)], pinned: ['t1'], auto: false }, summary, ' ', 5)).toEqual({ pinned: ['t1'], auto: false });
  });
});

describe('messages kept word for word', () => {
  const turns = chat(12);
  it('go along when they are covered, in the order they were said', () => {
    const plan = planHistory(turns, { summary: summaryOf(turns, 8), pinned: ['t5', 't0', 't10'] }, never);
    expect(plan.pinned.map((t) => t.id)).toEqual(['t0', 't5']);
  });
  it('fit one request: the newest win', () => {
    const big = turns.map((t) => ({ ...t, content: 'x'.repeat(10_000) }));
    expect(pinnedAmong(big, ['t0', 't1', 't2']).map((t) => t.id)).toEqual(['t1', 't2']);
  });
  it('can be put on and taken off, a dozen at most', () => {
    let record: ChatContextRecord = {};
    for (let i = 0; i < MAX_PINNED + 3; i += 1) record = withPin(record, `p${i}`, true);
    expect(record.pinned).toHaveLength(MAX_PINNED);
    expect(withPin(withPin({}, 'a', true), 'a', false)).toEqual({});
  });
});

describe('how much stays whole', () => {
  const size = () => 100;
  it('keeps the newest up to a share of the room, and starts with the person’s words', () => {
    const turns = chat(41);
    const fold = turnsToFold(turns, 100_000, size);
    expect(turns.length - fold).toBeGreaterThanOrEqual(20);
    expect(turns[fold].role).toBe('user');
  });
  it('keeps at least six when they are long, and folds nothing when there is nothing older', () => {
    const turns = chat(12);
    expect(turns.length - turnsToFold(turns, 1_000, size)).toBe(6);
    expect(turnsToFold(chat(5), 1_000, size)).toBe(0);
  });
});

it('automatic is on unless it was turned off', () => {
  expect(withAuto({}, false)).toEqual({ auto: false });
  expect(withAuto({ auto: false, pinned: ['a'] }, true)).toEqual({ pinned: ['a'] });
});
