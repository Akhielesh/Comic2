import { describe, expect, it } from 'vitest';
import type { ChatSession, ChatTurn } from '../../../services/chatStorage';
import { branchSession, createEmptySession } from '../../../services/chatStorage';
import { TRIP_FIRST, TRIP_SECOND } from '../../../shared/context/longChats';
import { MAX_COMPACT_CHARS, MAX_COMPACT_MESSAGES, MAX_RECENT_MESSAGES } from '../../../shared/context/limits';
import { printOf, type ChatContextRecord, type ContextSummary } from '../../../shared/context/record';
import { foldJob, messagesToSumUp, measureOf, readContext, requestHistory, roomOf, wantsSummary, withReceipt, type ModelRoom } from './contextPlan';

const turn = (id: string, role: ChatTurn['role'], content: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id, role, content, createdAt: 1, ...extra });
/** Questions and answers in turn, ending with a question. */
const talk = (n: number, chars = 60): ChatTurn[] => Array.from({ length: n }, (_, i) => turn(`t${i}`, i % 2 ? 'assistant' : 'user', `Line ${i}. ${'stone '.repeat(chars / 6)}`));
const summaryOf = (turns: ChatTurn[], n: number, extra: Partial<ContextSummary> = {}): ContextSummary =>
  ({ text: '- The wall is 3 m long.', through: turns[n - 1].id, print: printOf(turns.slice(0, n)), turns: n, madeBy: 'model', rounds: 1, at: 1, ...extra });
const small: ModelRoom = { size: 16_000, assumed: false };
const big: ModelRoom = { size: 1_000_000, assumed: false };
const contentOf = (messages: { content: unknown }[]) => messages.map((m) => String(m.content).split('.')[0]);

describe('the size a chat is measured against', () => {
  it('is the model picked; in Auto the last one that answered, and never more than a usual one', () => {
    expect(roomOf(200_000, undefined)).toEqual({ size: 200_000, assumed: false });
    expect(roomOf(undefined, undefined)).toEqual({ size: 128_000, assumed: true });
    expect(roomOf(0, { measured: { model: 'a', size: 32_000, instructions: 1, tools: 1, memory: 0 } })).toEqual({ size: 32_000, assumed: true });
    expect(roomOf(0, { measured: { model: 'a', size: 2_000_000, instructions: 1, tools: 1, memory: 0 } }).size).toBe(128_000);
  });

  it('the count the provider reported corrects the next estimate', () => {
    const turns = talk(9, 6_000);
    const before = readContext(turns, undefined, big).budget.used;
    const parts = { instructions: 4_000, tools: 6_000, memory: 0, summary: 0, messages: 10_000, files: 0 };
    const measured = measureOf({ model: 'a', size: 1_000_000, parts, answerTokens: 8_000, reportedTokens: 26_000 });
    expect(measured.correction).toBeCloseTo(1.3, 1);
    expect(readContext(turns, { measured }, big).budget.used).toBeGreaterThan(before);
    expect(measureOf({ model: 'a', parts, answerTokens: 8_000 })).not.toHaveProperty('correction');
  });

  it('an answer that says nothing about its size leaves the chat as it was', () => {
    const session = { id: 's', turns: [], context: { pinned: ['t1'] } } as unknown as ChatSession;
    expect(withReceipt(session, undefined)).toEqual({});
    expect(withReceipt(session, { model: 'a', parts: { instructions: 1, tools: 1, memory: 0, summary: 0, messages: 1, files: 0 }, answerTokens: 9 }).context).toMatchObject({ pinned: ['t1'], measured: { model: 'a' } });
  });
});

describe('what a question carries', () => {
  it('a short chat goes as it is', () => {
    const turns = talk(9);
    const { messages, contextSummary } = requestHistory(turns, undefined, big);
    expect(contextSummary).toBeUndefined();
    expect(messages).toHaveLength(9);
    expect(messages.some((m) => 'pinned' in m)).toBe(false);
  });

  it('a summary the small model needs stands for the turns it covers, and the kept ones go word for word', () => {
    const turns = talk(21, 3_000);
    const record: ChatContextRecord = { summary: summaryOf(turns, 14), pinned: ['t3', 't18'] };
    const { messages, contextSummary } = requestHistory(turns, record, small);
    expect(contextSummary).toEqual({ text: '- The wall is 3 m long.', turns: 14 });
    // t18 is recent and goes whole anyway: only t3 needs its mark.
    expect(contentOf(messages)).toEqual(['Line 3', ...turns.slice(14).map((_, i) => `Line ${14 + i}`)]);
    expect(messages[0]).toMatchObject({ pinned: true });
    expect(messages.slice(1).some((m) => 'pinned' in m)).toBe(false);
  });

  it('moving to a roomier model brings the full text back, unless the person asked for the summary', () => {
    const turns = talk(21, 3_000);
    expect(requestHistory(turns, { summary: summaryOf(turns, 14) }, big)).toMatchObject({ messages: { length: 21 } });
    expect(requestHistory(turns, { summary: summaryOf(turns, 14) }, big).contextSummary).toBeUndefined();
    expect(requestHistory(turns, { summary: summaryOf(turns, 14, { asked: true }) }, big).messages).toHaveLength(7);
  });

  it('a covered turn that changed makes its summary count for nothing, and an older one still true is used', () => {
    const turns = talk(45);
    const record: ChatContextRecord = { summary: summaryOf(turns, 38), earlier: [summaryOf(turns, 20)] };
    expect(requestHistory(turns, record, big).contextSummary?.turns).toBe(38);
    const edited = turns.map((t) => (t.id === 't25' ? { ...t, content: 'Another version of the answer.' } : t));
    expect(requestHistory(edited, record, big)).toMatchObject({ contextSummary: { turns: 20 }, messages: { length: 25 } });
    const cut = turns.filter((t) => t.id !== 't4');
    expect(requestHistory(cut, record, big)).toEqual({ messages: expect.objectContaining({ length: 44 }) });
  });

  it('with no summary yet everything goes, and the kept messages the server will fold carry their mark', () => {
    const turns = talk(51);
    const { messages } = requestHistory(turns, { pinned: ['t2', 't48'] }, big);
    expect(messages).toHaveLength(51);
    expect(messages.flatMap((m, i) => ('pinned' in m ? [i] : []))).toEqual([2]);
    // Too long for the model although few: only the newest stay whole there, so more of them need the mark.
    const long = talk(21, 4_000);
    expect(requestHistory(long, { pinned: ['t9'] }, small).messages[9]).toMatchObject({ pinned: true });
  });

  it('a summary with something from a connected account keeps its mark', () => {
    const turns = talk(45);
    expect(requestHistory(turns, { summary: summaryOf(turns, 30, { connectorData: true }) }, big).contextSummary).toMatchObject({ connectorData: true });
  });

  it('a branch takes the summary and the kept messages along, under its own ids', () => {
    const turns = talk(45);
    const session: ChatSession = { ...createEmptySession({ id: 's', title: 'Wall' }), turns, context: { summary: summaryOf(turns, 30), pinned: ['t2', 't44'], auto: false } };
    const branch = branchSession(session, 't42');
    expect(branch.turns[0].id).not.toBe('t0');
    expect(requestHistory(branch.turns, branch.context, big).contextSummary?.turns).toBe(30);
    expect(branch.context).toMatchObject({ auto: false, pinned: [branch.turns[2].id] });
    // From before the end of what is covered, the summary would say more than the branch does.
    expect(requestHistory(branchSession(session, 't10').turns, branchSession(session, 't10').context, big).contextSummary).toBeUndefined();
  });
});

describe('when and what to sum up', () => {
  it('not before the next question would find the model nearly full, or the chat longer than one request carries', () => {
    expect(wantsSummary(readContext(talk(20), undefined, big))).toBe(false);
    expect(wantsSummary(readContext(talk(MAX_RECENT_MESSAGES), undefined, big))).toBe(true);
    expect(wantsSummary(readContext(talk(20, 3_000), undefined, big))).toBe(false);
    expect(wantsSummary(readContext(talk(20, 3_000), undefined, small))).toBe(true);
  });

  it('not again while the summary there is does its work', () => {
    const turns = talk(50);
    expect(wantsSummary(readContext(turns, { summary: summaryOf(turns, 36) }, big))).toBe(false);
  });

  it('folds the oldest turns, starts what stays with a question, and adds to the summary before it', () => {
    const turns = talk(60);
    const first = foldJob(readContext(turns, undefined, big), 'auto')!;
    expect(first.covers).toHaveLength(first.turns.length);
    expect(turns[first.covers.length].role).toBe('user');
    expect(first.previous).toBeUndefined();
    const summary = summaryOf(turns, 20);
    const next = foldJob(readContext(turns, { summary }, big), 'auto')!;
    expect(next.turns[0].id).toBe('t20');
    expect(next.covers[0].id).toBe('t0');
    expect(next.previous).toBe(summary);
  });

  it('asked for, all but the last two questions and their answers go; the same turns again when it is rewritten', () => {
    const turns = talk(12);
    expect(foldJob(readContext(turns, undefined, big), 'asked')!.covers.length).toBe(8);
    expect(foldJob(readContext(talk(3), undefined, big), 'asked')).toBeNull();
    expect(foldJob(readContext(turns, undefined, big), 'again')).toBeNull();
    const again = foldJob(readContext(turns, { summary: summaryOf(turns, 6) }, big), 'again')!;
    expect(again).toMatchObject({ covers: { length: 6 }, turns: { length: 6 } });
    expect(again.previous).toBeUndefined();
  });

  it('a very long chat is summed up in steps that one request carries', () => {
    const job = foldJob(readContext(talk(MAX_COMPACT_MESSAGES + 201), undefined, big), 'auto')!;
    expect(job.turns).toHaveLength(MAX_COMPACT_MESSAGES);
    expect(job.more).toBe(true);
    const text = messagesToSumUp(talk(MAX_COMPACT_MESSAGES, 6_000));
    expect(text.reduce((n, m) => n + String(m.content).length, 0)).toBeLessThanOrEqual(MAX_COMPACT_CHARS);
  });

  it('what is summed up names the files and the cards with their key data, and marks connected answers', () => {
    const [asked, answered] = messagesToSumUp([
      turn('a', 'user', 'See my plan.', { attachments: [{ id: 'f', name: 'harbour-plan.pdf', kind: 'document', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' }] as ChatTurn['attachments'] }),
      turn('b', 'assistant', 'Here is the price.', { artifacts: [{ type: 'stock_quote', data: { symbol: 'HRBR', price: 41.7 } }] as unknown as ChatTurn['artifacts'], connectorData: true } as Partial<ChatTurn>)
    ]);
    expect(asked.content).toContain('harbour-plan.pdf');
    expect(asked.content).not.toContain('base64');
    expect(answered.content).toMatch(/HRBR[\s\S]*41\.7|41\.7[\s\S]*HRBR/);
    expect(answered).toMatchObject({ connectorData: true });
    expect(asked).not.toHaveProperty('connectorData');
  });

  it('a whole trip chat gives every message to the summary', () => {
    const turns = [...TRIP_FIRST, ...TRIP_SECOND].map((t, i) => turn(`x${i}`, t.role, t.text));
    expect(messagesToSumUp(turns).map((m) => m.role)).toEqual(turns.map((t) => t.role));
  });
});
