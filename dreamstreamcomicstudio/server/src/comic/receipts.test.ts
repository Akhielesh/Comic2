// @vitest-environment node
// Work receipts on the server (docs/features/work-receipts.md): the turn's own commits are recorded while its tools
// run, and the reply carries what changed, the drawings it started and its steps, each change with its own Undo.

import { describe, expect, it } from 'vitest';
import { normalizeDoc, type Msg } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { receiptHeadline, receiptItemState } from '../../../shared/comic/receipt.js';
import { runDirectorTurn } from './director.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { callTarget, turnReceipt, turnSteps, watchTurnCommits } from './receipts.js';

const lastReply = (doc: { conversation: Msg[] }): Msg => doc.conversation.filter((m) => m.role === 'assistant').at(-1)!;

describe('watchTurnCommits', () => {
  it('records only the Director’s commits made while a tool runs, each with the doc right before it', async () => {
    const session = newSession(plannedDoc('proj-r1'));
    const watch = watchTurnCommits(session);
    // Before any tool: not the turn's work.
    session.commit([{ op: 'brief', patch: { genre: 'mystery' } }], { origin: 'director' });
    const beforeTool = session.doc;
    await watch.during(async () => {
      session.commit([{ op: 'brief', patch: { title: 'Pepper Run' } }], { origin: 'director', label: 'Story details' });
      // The creator's own edit while the tool runs moves the tracked doc on but is not the Director's.
      session.commit([{ op: 'brief', patch: { tone: 'tense' } }], { origin: 'user' });
      session.commit([{ op: 'character', id: 'c_maya', patch: { role: 'courier' } }], { origin: 'director' });
    });
    watch.stop();
    session.commit([{ op: 'brief', patch: { title: 'Later' } }], { origin: 'director' });
    expect(watch.commits).toHaveLength(2);
    expect(watch.commits[0].before).toBe(beforeTool);
    expect(watch.commits[0].ops).toEqual([{ op: 'brief', patch: { title: 'Pepper Run' } }]);
    expect(watch.commits[0].exact).toBeUndefined();
    expect(watch.commits[1].before.brief.tone).toBe('tense');
    expect(watch.commits[1].before.brief.title).toBe('Pepper Run');
    // stop() is idempotent.
    expect(() => watch.stop()).not.toThrow();
  });

  it('records the drawings a tool queues once per target, with the picture a redrawn target had', async () => {
    const doc = plannedDoc('proj-r2');
    doc.pages[0].render = { ...doc.pages[0].render, status: 'ready', asset: { path: 'u/p/pg_1_v1.png', w: 800, h: 1200 } as never };
    const session = newSession(doc);
    const watch = watchTurnCommits(session);
    await watch.during(async () => {
      for (const id of ['pg_1', 'pg_2', 'pg_1']) session.commit([{ op: 'render', target: { kind: 'page', id }, patch: { status: 'queued' } } as DocOp], { origin: 'job' });
    });
    watch.stop();
    expect(watch.draws).toEqual([{ target: { kind: 'page', id: 'pg_1' }, prev: 'u/p/pg_1_v1.png' }, { target: { kind: 'page', id: 'pg_2' } }]);
    // Job commits are not Director changes.
    expect(watch.commits).toHaveLength(0);
  });

  it('marks a commit inexact when another listener commits inside its event (its item keeps words, no Undo)', async () => {
    const session = newSession(plannedDoc('proj-r3'));
    // Subscribed first, so its nested commit lands before the watcher hears the outer one.
    let nested = false;
    session.subscribe((e) => {
      if (e.type !== 'ops' || nested || e.origin !== 'director') return;
      nested = true;
      session.commit([{ op: 'brief', patch: { setting: 'a harbour' } }], { origin: 'director' });
    });
    const watch = watchTurnCommits(session);
    await watch.during(async () => {
      session.commit([{ op: 'brief', patch: { title: 'Harbour Run' } }], { origin: 'director' });
    });
    watch.stop();
    expect(watch.commits).toHaveLength(2);
    expect(watch.commits.every((c) => c.exact === false)).toBe(true);
    const receipt = turnReceipt(watch, { doc: session.doc, steps: [], voice: 'balanced' });
    // Both land on the story, so one item names both, with no Undo.
    expect(receipt?.items.map((i) => [i.label, i.undoable])).toEqual([['Updated the title and setting', false]]);
  });
});

describe('turnSteps', () => {
  it('lists each named call in order, skips the question and unnamed tools, and counts a later success as finished', () => {
    const names: Record<string, string> = { update_brief: 'Updating the story', upsert_character: 'Updating the cast', render_pages: 'Drawing pages' };
    const steps = turnSteps(
      [
        { tool: 'upsert_character', ok: false },
        { tool: 'update_brief', ok: true },
        { tool: 'upsert_character', ok: true },
        { tool: 'secret_helper', ok: true },
        { tool: 'render_pages', ok: false },
        { tool: 'ask_user', ok: true }
      ],
      (tool) => names[tool]
    );
    expect(steps).toEqual([
      { label: 'Updating the cast', ok: true },
      { label: 'Updating the story', ok: true },
      { label: 'Updating the cast', ok: true },
      { label: 'Drawing pages', ok: false }
    ]);
  });

  it('a later success on another target is not a retry: page 2’s failed line stays “Couldn’t finish”', () => {
    const names: Record<string, string> = { set_line: 'Editing a line' };
    const p2 = callTarget({ page: 2, panel: 1, line: 1, text: 'Hello' });
    const p3 = callTarget({ page: 3, panel: 1, line: 1, text: 'Hello' });
    expect(p2).not.toBe(p3);
    // The same line with fixed words is the same target (a retry); the words are not part of it.
    expect(callTarget({ page: 2, panel: 1, line: 1, text: 'Hi' })).toBe(p2);
    expect(callTarget({ title: 'x' })).toBeUndefined();
    const steps = turnSteps(
      [
        { tool: 'set_line', ok: false, target: p2 },
        { tool: 'set_line', ok: true, target: p3 }
      ],
      (tool) => names[tool]
    );
    expect(steps).toEqual([
      { label: 'Editing a line', ok: false },
      { label: 'Editing a line', ok: true }
    ]);
    // The fixed retry on page 2 itself does count as finished.
    expect(
      turnSteps(
        [
          { tool: 'set_line', ok: false, target: p2 },
          { tool: 'set_line', ok: true, target: p3 },
          { tool: 'set_line', ok: true, target: p2 }
        ],
        (tool) => names[tool]
      ).map((s) => s.ok)
    ).toEqual([true, true, true]);
  });
});

describe('turnReceipt', () => {
  it('never throws: a receipt that cannot be built leaves the reply without one', () => {
    const broken = {
      get commits(): never {
        throw new Error('boom');
      },
      draws: []
    };
    expect(turnReceipt(broken, { doc: plannedDoc(), steps: [], voice: 'balanced' })).toBeUndefined();
  });

  it('passes every label through the reader’s words (a governed reader never sees an amount)', async () => {
    const doc = plannedDoc('proj-r4');
    const session = newSession(doc);
    const watch = watchTurnCommits(session);
    await watch.during(async () => {
      session.commit([{ op: 'brief', patch: { title: 'The $5 Heist' } }], { origin: 'director' });
    });
    watch.stop();
    const receipt = turnReceipt(watch, { doc: session.doc, steps: [], voice: 'balanced', words: (s) => s.replace(/\$\d+/g, 'some') });
    expect(receipt?.items[0].label).toBe('Title is now “The some Heist”');
  });
});

describe('a Director turn', () => {
  it('posts its reply with a receipt: what changed, each with its own Undo, and the steps it took', async () => {
    const session = newSession(plannedDoc('proj-r5'));
    const llm = scriptedLlm({
      director: [
        {
          text: '',
          toolCalls: [
            { id: 'c1', name: 'update_brief', arguments: JSON.stringify({ title: 'Pepper Run' }) },
            { id: 'c2', name: 'upsert_character', arguments: JSON.stringify({ name: 'Maya', look: { outfit: 'red jacket' } }) }
          ]
        },
        { text: 'Renamed it and gave Maya a red jacket, so she stands out in the crowd.' }
      ]
    });
    const lines: { label: string; source?: string }[] = [];
    const off = session.subscribe((e) => {
      if (e.type === 'activity') lines.push({ label: e.label, source: e.source });
    });
    await runDirectorTurn(testContext(session, { llm }), { text: 'Call it Pepper Run and give Maya a red jacket', attachments: [] });
    off();
    // The turn's own steps are marked as the Director's (the reply's live line shows only those).
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.source === 'director')).toBe(true);
    const reply = lastReply(session.doc);
    expect(reply.text).toContain('red jacket');
    const receipt = reply.receipt!;
    expect(receipt).toBeTruthy();
    expect(receiptHeadline(receipt).changed).toBe('Changed 2 things');
    expect(receipt.items.map((i) => [i.target, i.label, i.undoable])).toEqual([
      ['Story', 'Title is now “Pepper Run”', true],
      ['Cast', 'Maya’s outfit is now “red jacket”', true]
    ]);
    expect(receipt.steps).toEqual([
      { label: 'Updating the story', ok: true },
      { label: 'Updating the cast', ok: true }
    ]);
    // No amounts anywhere in it.
    expect(JSON.stringify(receipt)).not.toMatch(/\$|cents?\b|usd/i);

    // Undo the cast item alone: the title stays, the jacket goes; the item reads undone, the story item stays live.
    const [story, cast] = receipt.items;
    expect(receiptItemState(session.doc, cast)).toBe('live');
    session.commit(cast.undo!, { origin: 'user', label: 'take back cast' });
    expect(session.doc.brief.title).toBe('Pepper Run');
    expect(session.doc.cast.find((c) => c.id === 'c_maya')?.look.outfit).toBeUndefined();
    expect(receiptItemState(session.doc, cast)).toBe('undone');
    expect(receiptItemState(session.doc, story)).toBe('live');
    // Redo brings it back exactly.
    session.commit(cast.check!, { origin: 'user' });
    expect(session.doc.cast.find((c) => c.id === 'c_maya')?.look.outfit).toBe('red jacket');
    // A later change to the same title makes the story item "changed since", never partly undone.
    session.commit([{ op: 'brief', patch: { title: 'Salt Run' } }], { origin: 'user' });
    expect(receiptItemState(session.doc, story)).toBe('changed');
    // The receipt survives the stored doc's normalize (what a reload reads).
    const reloaded = normalizeDoc(JSON.parse(JSON.stringify(session.doc)));
    expect(lastReply(reloaded).receipt?.items).toHaveLength(2);
  });

  it('a Stop after a change posts "Stopped." with what changed before it; a Stop that changed nothing stays silent', async () => {
    const session = newSession(plannedDoc('proj-r8'));
    const controller = new AbortController();
    const llm = scriptedLlm({
      director: [
        {
          text: '',
          toolCalls: [
            { id: 'c1', name: 'update_brief', arguments: JSON.stringify({ title: 'Pepper Run' }) },
            { id: 'c2', name: 'add_notes', arguments: JSON.stringify({ notes: ['never lands'] }) }
          ]
        }
      ]
    });
    // The creator taps Stop right after the first tool finishes.
    const off = session.subscribe((e) => {
      if (e.type === 'activity' && e.phase === 'end') controller.abort();
    });
    await runDirectorTurn(testContext(session, { llm, signal: controller.signal }), { text: 'Rename it', attachments: [] });
    off();
    const reply = lastReply(session.doc);
    expect(reply.text).toBe('Stopped.');
    expect(reply.receipt?.items.map((i) => i.label)).toEqual(['Title is now “Pepper Run”']);

    const quiet = newSession(plannedDoc('proj-r9'));
    const stop = new AbortController();
    const idle = scriptedLlm({
      director: [
        () => {
          stop.abort();
          return { toolCalls: [{ id: 'n1', name: 'add_notes', arguments: JSON.stringify({ notes: ['first'] }) }] };
        }
      ]
    });
    await runDirectorTurn(testContext(quiet, { llm: idle, signal: stop.signal }), { text: 'note it', attachments: [] });
    expect(quiet.doc.conversation.map((m) => m.role)).toEqual(['user']);
  });

  it('a reply that changed nothing carries no receipt', async () => {
    const session = newSession(plannedDoc('proj-r6'));
    const llm = scriptedLlm({ director: [{ text: 'Maya is the lead; Arjun sells spices.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'Who is in it?', attachments: [] });
    expect(lastReply(session.doc).receipt).toBeUndefined();
  });

  it('a step that never finished shows on its own, with nothing changed', async () => {
    const session = newSession(plannedDoc('proj-r7'));
    const llm = scriptedLlm({
      director: [
        { text: '', toolCalls: [{ id: 'c1', name: 'update_brief', arguments: JSON.stringify({}) }] },
        { text: 'I could not save that just now.' }
      ]
    });
    await runDirectorTurn(testContext(session, { llm }), { text: 'Save the story', attachments: [] });
    const receipt = lastReply(session.doc).receipt!;
    expect(receipt.items).toEqual([]);
    expect(receipt.steps).toEqual([{ label: 'Updating the story', ok: false }]);
    expect(receiptHeadline(receipt)).toEqual({ changed: '', failed: 'One step couldn’t finish' });
  });
});
