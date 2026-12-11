// RES-1, dr-resume item 1: a Director turn that stopped part-way continues on Try again (resumeTurn.ts).
// The golden here pins the contract end to end with the scripted model: the comic records the turn, a failure keeps what
// it did, the failed reply's Try again carries `resume`, and the next turn hears the RESUME lines in its DOC SUMMARY
// (outside the VOICE block) and finishes the rest, never quoting or drawing again what is there.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type LastTurn } from '../../../shared/comic/doc.js';
import { applyOps } from '../../../shared/comic/ops.js';
import { runDirectorTurn } from './director.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import {
  RESTARTED_TURN_TEXT,
  docBeforeTurn,
  doneLinesOf,
  failedTurn,
  interruptedTurnOps,
  resumableTurn,
  resumeLines,
  resumeStep
} from './resumeTurn.js';
import { recoveryOps } from './session.js';
import { StudioError } from './types.js';

const toolCall = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });
const failed = (over: Partial<LastTurn> = {}): LastTurn => ({ status: 'failed', text: 'Draw pages 2 and 3', msgId: 'm_u1', at: 1, ...over });

describe('resumeTurn helpers', () => {
  it('a failed turn is continued only by the same words (spacing and case aside)', () => {
    const doc = { ...createEmptyDoc('p1'), lastTurn: failed() };
    expect(resumableTurn(doc, '  draw PAGES 2   and 3 ')).toEqual(failed());
    expect(resumableTurn(doc, 'Draw page 4')).toBeUndefined();
    expect(resumableTurn({ ...doc, lastTurn: failed({ status: 'running' }) }, 'Draw pages 2 and 3')).toBeUndefined();
    expect(resumableTurn(createEmptyDoc('p1'), 'Draw pages 2 and 3')).toBeUndefined();
  });

  it('what a turn did: steps that went through, the drawings it queued in plain words, an approval it opened; capped', () => {
    const doc = plannedDoc();
    const [p1, p2] = doc.pages;
    p1.render = { ...emptyRender(), status: 'ready' };
    p2.render = { ...emptyRender(), status: 'rendering' };
    doc.gate = { id: 'g_new', status: 'open', title: 'Draw the cover', estimateUsd: 0.1, reason: 'policy', createdAt: 1, jobs: [] } as unknown as ComicDoc['gate'];
    const lines = doneLinesOf({
      steps: [{ label: 'Planned the pages', ok: true }, { label: 'Looking that up', ok: false }, { label: 'Planned the pages', ok: true }],
      runs: [{ kind: 'page', id: p1.id }, { kind: 'page', id: p2.id }, { kind: 'page', id: p1.id }],
      doc,
      gateBefore: 'g_old'
    });
    expect(lines).toEqual(['Planned the pages', `page ${p1.n} drawn`, `page ${p2.n} drawing`, 'an approval card is open (Draw the cover)']);
    // An approval that was open before the turn is not the turn's doing.
    expect(doneLinesOf({ steps: [], doc, gateBefore: 'g_new' })).toEqual([]);
    const many = doneLinesOf({ steps: Array.from({ length: 20 }, (_, i) => ({ label: `Step ${i}`, ok: true })), doc });
    expect(many).toHaveLength(8);
  });

  it('the RESUME lines: the rule first (never clipped by a long list), then what is done; Try again carries resume', () => {
    const [rule, done] = resumeLines(failed({ done: ['Planned the pages', 'page 2 drawn'] }));
    expect(rule.startsWith('RESUME: this message is Try again on your last turn')).toBe(true);
    expect(rule).toMatch(/Never queue, quote or redraw a page, sheet or cover that is drawn, drawing or queued/);
    // The summary clips each extra line at 400 characters: the rule always fits whole.
    expect(rule.length).toBeLessThan(400);
    expect(done).toBe('RESUME, already done and kept: Planned the pages; page 2 drawn.');
    expect(resumeLines(failed())[1]).toMatch(/nothing recorded/);
    expect(resumeStep('Draw pages 2 and 3')).toEqual({ label: 'Try again', say: 'Draw pages 2 and 3', resume: true });
  });

  it('the turn record: done lines kept, and "drew" once it queued anything', () => {
    expect(failedTurn({ text: 'x', msgId: 'm', at: 1 }, [], [])).toEqual({ status: 'failed', text: 'x', msgId: 'm', at: 1 });
    expect(failedTurn({ text: 'x', msgId: 'm', at: 1 }, ['a'], [{ kind: 'cover' }])).toEqual({ status: 'failed', text: 'x', msgId: 'm', at: 1, done: ['a'], drew: true });
  });

  it('the conversation as the failed turn found it (so "yes" answers the same offer again)', () => {
    const doc = createEmptyDoc('p1');
    doc.conversation = [
      { id: 'a0', role: 'assistant', text: 'Ready to draw?', at: 0 },
      { id: 'm_u1', role: 'user', text: 'yes', at: 1 },
      { id: 'a1', role: 'assistant', text: "Sorry — I couldn't finish that just now.", at: 2 }
    ];
    expect(docBeforeTurn(doc, failed({ msgId: 'm_u1' })).conversation.map((m) => m.id)).toEqual(['a0']);
    expect(docBeforeTurn(doc, failed({ msgId: 'gone' })).conversation).toHaveLength(3);
  });

  it('a restart mid-turn: the turn becomes failed with one line and a Try again that continues it; nothing else', () => {
    const doc = { ...createEmptyDoc('p1'), lastTurn: failed({ status: 'running' }) };
    const ops = interruptedTurnOps(doc, 50);
    expect(ops[0]).toEqual({ op: 'last_turn', turn: failed() });
    expect(ops[1]).toMatchObject({ op: 'message', msg: { role: 'assistant', text: RESTARTED_TURN_TEXT, at: 50, nextSteps: [resumeStep('Draw pages 2 and 3')] } });
    expect(interruptedTurnOps({ ...doc, lastTurn: failed() }, 50)).toEqual([]);
    expect(interruptedTurnOps(createEmptyDoc('p1'), 50)).toEqual([]);
    // Session recovery runs it on a fresh load only (nothing runs in this process yet).
    expect(recoveryOps(doc, { now: 50, allInFlight: true }).map((o) => o.op)).toEqual(expect.arrayContaining(['last_turn', 'message']));
    expect(recoveryOps(doc, { now: 50, allInFlight: false }).some((o) => o.op === 'last_turn')).toBe(false);
    const after = applyOps(doc, recoveryOps(doc, { now: 50, allInFlight: true }));
    expect(after.lastTurn).toEqual(failed());
    expect(after.conversation.at(-1)?.nextSteps).toEqual([resumeStep('Draw pages 2 and 3')]);
  });

  it('the record is private comic state: normalizeDoc keeps a well-formed one and drops a malformed one', () => {
    const base = createEmptyDoc('p1');
    expect(normalizeDoc({ ...base, lastTurn: failed({ done: ['a', ''], drew: true }) }).lastTurn).toEqual(failed({ done: ['a'], drew: true }));
    // A stored doc is untyped JSON: an unknown status is dropped, never guessed.
    expect(normalizeDoc({ ...base, lastTurn: { status: 'lost', text: 'x', msgId: 'm', at: 1 } as unknown as LastTurn }).lastTurn).toBeUndefined();
    expect(normalizeDoc({ ...base, lastTurn: { status: 'failed', text: '   ', msgId: 'm', at: 1 } }).lastTurn).toBeUndefined();
  });
});

describe('Try again continues the turn (director golden, RES-1)', () => {
  const systemOf = (llm: ReturnType<typeof scriptedLlm>, call = 0) => String(llm.calls[call].messages[0].content);

  it('running while it works, cleared when the reply lands', async () => {
    const session = newSession(plannedDoc());
    let during: LastTurn | undefined;
    const llm = scriptedLlm({
      director: [
        () => {
          during = session.doc.lastTurn;
          return { text: 'Done.' };
        }
      ]
    });
    await runDirectorTurn(testContext(session, { llm }), { text: 'make Maya taller', attachments: [] });
    expect(during).toMatchObject({ status: 'running', text: 'make Maya taller', msgId: session.doc.conversation[0].id });
    expect(session.doc.lastTurn).toBeUndefined();
  });

  it('a failure part-way keeps what it did; Try again hears it in RESUME (outside VOICE) and finishes only the rest', async () => {
    const session = newSession(plannedDoc());
    const first = scriptedLlm({
      director: [{ text: 'Noting that.', toolCalls: [toolCall('n', 'add_notes', { notes: ['the ducks are yellow'] })] }, new StudioError('TIMEOUT', 'The director took too long to answer.')]
    });
    await runDirectorTurn(testContext(session, { llm: first }), { text: 'add a note and plan it', attachments: [] });
    const reply = session.doc.conversation.at(-1)!;
    expect(reply.nextSteps).toContainEqual({ label: 'Try again', say: 'add a note and plan it', resume: true });
    expect(session.doc.lastTurn).toMatchObject({ status: 'failed', text: 'add a note and plan it', done: ['Taking notes'] });
    expect(session.doc.lastTurn?.drew).toBeUndefined();

    // The chip: the same words, resume: true.
    const second = scriptedLlm({ director: [{ text: 'The note is in; here is the rest.' }] });
    await runDirectorTurn(testContext(session, { llm: second }), { text: 'add a note and plan it', attachments: [], resume: true });
    const system = systemOf(second);
    const summaryAt = system.indexOf('DOC SUMMARY');
    const ruleAt = system.indexOf('RESUME: this message is Try again');
    expect(summaryAt).toBeGreaterThan(-1);
    expect(ruleAt).toBeGreaterThan(summaryAt);
    expect(system).toContain('RESUME, already done and kept: Taking notes.');
    // Never inside the VOICE block (KID-1's voice rules stay the person's; RESUME is comic state).
    const voiceAt = system.indexOf('VOICE (');
    if (voiceAt > -1) {
      const voiceBlock = system.slice(voiceAt, system.indexOf('\n\n', voiceAt) > -1 ? system.indexOf('\n\n', voiceAt) : undefined);
      expect(voiceBlock).not.toContain('RESUME');
    }
    // The note was not added twice, and the turn is over.
    expect(session.doc.brief.notes.filter((n) => n === 'the ducks are yellow')).toHaveLength(1);
    expect(session.doc.lastTurn).toBeUndefined();
    expect(session.doc.conversation.at(-1)!.text).toBe('The note is in; here is the rest.');
  });

  it('resume on other words, or with no failed turn, is an ordinary turn (no RESUME line)', async () => {
    const session = newSession({ ...plannedDoc(), lastTurn: failed() });
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }, { text: 'Sure.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'make it rain', attachments: [], resume: true });
    expect(systemOf(llm)).not.toContain('RESUME');
    await runDirectorTurn(testContext(session, { llm }), { text: 'make it rain', attachments: [], resume: true });
    expect(systemOf(llm, 1)).not.toContain('RESUME');
  });

  it('a Stop ends the turn: nothing is left to continue', async () => {
    const session = newSession(plannedDoc());
    const controller = new AbortController();
    const llm = scriptedLlm({
      director: [
        () => {
          controller.abort();
          return new StudioError('CANCELLED', 'Cancelled.');
        }
      ]
    });
    await runDirectorTurn(testContext(session, { llm, signal: controller.signal }), { text: 'draw everything', attachments: [] });
    expect(session.doc.lastTurn).toBeUndefined();
  });

  it('a crash outside the model loop is recorded as failed, with Try again that continues it', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { llm: scriptedLlm({ director: [{ text: 'never reached' }] }) });
    Object.defineProperty(ctx, 'rating', { get: () => { throw new Error('boom'); } });
    await runDirectorTurn(ctx, { text: 'hello there', attachments: [] });
    expect(session.doc.lastTurn).toMatchObject({ status: 'failed', text: 'hello there' });
    expect(session.doc.conversation.at(-1)!.nextSteps).toEqual([resumeStep('hello there')]);
  });
});
