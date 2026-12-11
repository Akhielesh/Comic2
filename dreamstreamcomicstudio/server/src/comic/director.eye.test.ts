// @vitest-environment node
// The Director's eye in a real turn (dr-eye): the pictures join the next call right after the tool results, the reply
// states what the look cost, and the NOTICED line sits at the summary's tail with its two free chips under a reply that
// brought it up (never while an Approve is open). Synthetic comics only; nothing is drawn.
import { describe, expect, it } from 'vitest';
import type { ComicDoc, Page } from '../../../shared/comic/doc.js';
import { runDirectorTurn, summarizeDocForDirector } from './director.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { startAction } from './jobs.js';
import { NOTICED_MARK } from '../../../shared/comic/noticed.js';

const PNG = 'data:image/png;base64,UEFHRQ==';
const toolCall = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });

const drawnDoc = (qc = false): ComicDoc => {
  const doc = plannedDoc();
  return {
    ...doc,
    pages: doc.pages.map((p, i) =>
      i < 2
        ? ({
            ...p,
            render: {
              ...p.render,
              status: 'ready',
              asset: { path: `u/owner/proj-1/page-${p.n}.webp`, w: 832, h: 1248 },
              ...(qc && i === 1 ? { qc: { score: 0.6, issues: [], checkedAt: 1_700_000_000_000, findings: [{ id: 'f1', kind: 'identity', panel: 2, severity: 'major', note: "Maya's coat doesn't match her sheet" }] } } : {})
            }
          } as Page)
        : p
    )
  };
};

const seed = (ctx: ReturnType<typeof testContext>, doc: ComicDoc) => {
  for (const p of doc.pages) if (p.render.asset?.path) ctx.assetsFake.files.set(p.render.asset.path, PNG);
};

describe('look_at_pages in a turn', () => {
  it('sends the page after the tool results and ends the reply with its cost', async () => {
    const doc = drawnDoc();
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ toolCalls: [toolCall('l1', 'look_at_pages', { pages: [2] })] }, { text: 'Page 2 reads well; the sky is a touch dark.' }] });
    const ctx = testContext(session, { llm });
    seed(ctx, doc);
    await runDirectorTurn(ctx, { text: 'how does page 2 look?', attachments: [] });
    const second = llm.calls[1].messages;
    const toolAt = second.findIndex((m) => m.role === 'tool');
    expect(toolAt).toBeGreaterThan(0);
    const pictures = second[toolAt + 1];
    expect(pictures.role).toBe('user');
    expect(JSON.stringify(pictures.content)).toContain(PNG);
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect(reply.text).toMatch(/Looking at page 2 cost <1¢\.$/);
  });

  it('says nothing about a cost when the turn ends on a question before any call carried the picture', async () => {
    const doc = drawnDoc();
    const session = newSession(doc);
    const llm = scriptedLlm({
      director: [
        {
          toolCalls: [toolCall('l1', 'look_at_pages', { pages: [2] }), toolCall('q1', 'ask_user', { question: 'Which panel bothers you?', options: [{ label: 'Panel 1' }, { label: 'Panel 2' }] })]
        }
      ]
    });
    const ctx = testContext(session, { llm });
    seed(ctx, doc);
    await runDirectorTurn(ctx, { text: 'how does page 2 look?', attachments: [] });
    expect(llm.calls).toHaveLength(1);
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect(reply.text).not.toMatch(/Looking at|cost|¢/);
  });

  it('a look whose picture rides several calls says what all of them cost', async () => {
    // Every call after the look carries its picture again, and each one is counted (look.test pins the sum).
    const doc = drawnDoc();
    const session = newSession(doc);
    const llm = scriptedLlm({
      director: [
        { toolCalls: [toolCall('l1', 'look_at_pages', { pages: [2] })] },
        { toolCalls: [toolCall('r1', 'read_pages', { pages: [2] })] },
        { toolCalls: [toolCall('r2', 'read_pages', { pages: [1] })] },
        { text: 'Page 2 reads well.' }
      ]
    });
    const ctx = testContext(session, { llm });
    seed(ctx, doc);
    await runDirectorTurn(ctx, { text: 'how does page 2 look?', attachments: [] });
    // Three calls after the look carried its picture.
    const carrying = llm.calls.filter((c) => JSON.stringify(c.messages).includes(PNG));
    expect(carrying).toHaveLength(3);
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect(reply.text).toMatch(/Looking at page 2 cost <1¢\.$/);
  });

  it('is never offered on a turn that does not ask how it looks', async () => {
    const doc = drawnDoc();
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'Done.' }] });
    const ctx = testContext(session, { llm });
    await runDirectorTurn(ctx, { text: 'add a dragon on page 2', attachments: [] });
    expect(llm.calls[0].tools?.some((t) => t.function.name === 'look_at_pages')).toBe(false);
  });
});

describe('NOTICED', () => {
  it('is the last line of the summary tail', () => {
    const s = summarizeDocForDirector(plannedDoc(), false, ['Feature line'], { userText: 'hi', noticed: 'NOTICED (free): Page 2: something.' });
    expect(s.trim().split('\n').pop()).toBe('NOTICED (free): Page 2: something.');
  });

  it('a reply that brings it up (its mark) carries Not now and Don\'t mention again; the mark never shows', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const deltas: string[] = [];
    session.subscribe((e) => {
      if (e.type === 'delta') deltas.push(e.text);
    });
    const llm = scriptedLlm({ director: [{ text: `Title updated. One thing I noticed: on page 2 Maya’s coat drifts from her sheet. ${NOTICED_MARK}` }] });
    const ctx = testContext(session, { llm });
    await runDirectorTurn(ctx, { text: 'call it The Lantern', attachments: [] });
    expect(String(llm.calls[0].messages[0].content).trim().split('\n').some((l) => l.startsWith('NOTICED') && l.includes(NOTICED_MARK))).toBe(true);
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    const labels = (reply.nextSteps || []).map((s) => s.label);
    expect(labels).toEqual(expect.arrayContaining(['Not now', "Don't mention again"]));
    expect(reply.text).toMatch(/drifts from her sheet\.$/);
    expect(reply.text).not.toContain('noticed]');
    expect(deltas.join('')).not.toContain('[[');
    expect(reply.noticed).toBe('qc:' + doc.pages[1].id + ':f1');
  });

  it('words that name the page without the mark are not a mention: no chips', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'Page 2 is now at night.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'make page 2 night', attachments: [] });
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect((reply.nextSteps || []).some((s) => s.label === 'Not now')).toBe(false);
    expect(reply.noticed).toBeUndefined();
  });

  it('a reply that leaves it out carries no chips for it', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'Title updated.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'call it The Lantern', attachments: [] });
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect((reply.nextSteps || []).some((s) => s.label === 'Not now')).toBe(false);
  });

  it('a mention under an open question carries no chips but still keeps the note quiet next turn', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const llm = scriptedLlm({
      director: [
        {
          text: `Which title do you like? One more thing: Maya’s coat drifts on page 2. ${NOTICED_MARK}`,
          toolCalls: [toolCall('q1', 'ask_user', { question: 'Which title?', options: [{ label: 'The Lantern' }, { label: 'Night Market' }] })]
        }
      ]
    });
    await runDirectorTurn(testContext(session, { llm }), { text: 'give me title ideas', attachments: [] });
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect((reply.nextSteps || []).some((s) => s.label === 'Not now')).toBe(false);
    expect(reply.noticed).toBe('qc:' + doc.pages[1].id + ':f1');
    expect(reply.text).not.toContain('noticed]');
  });

  it('the studio\'s own look line naming the page is not a mention', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ toolCalls: [toolCall('l1', 'look_at_pages', { pages: [2] })] }, { text: 'It reads well.' }] });
    const ctx = testContext(session, { llm });
    seed(ctx, doc);
    await runDirectorTurn(ctx, { text: 'how does page 2 look?', attachments: [] });
    const reply = session.doc.conversation[session.doc.conversation.length - 1];
    expect(reply.text).toMatch(/Looking at page 2 cost/);
    expect((reply.nextSteps || []).some((s) => s.label === 'Not now')).toBe(false);
  });

  it('never while an Approve is open', async () => {
    const doc = { ...drawnDoc(true), gate: { id: 'g1', status: 'open', title: 'Draw 2 pages', estimateUsd: 0.2, reason: 'confirm' } } as unknown as ComicDoc;
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'Waiting on your Approve.' }] });
    await runDirectorTurn(testContext(session, { llm }), { text: 'hello', attachments: [] });
    expect(String(llm.calls[0].messages[0].content)).not.toContain('NOTICED');
  });

  it('Not now and Don\'t mention again merge into the comic, free, and quiet the line', async () => {
    const doc = drawnDoc(true);
    const session = newSession(doc);
    const ctx = testContext(session, { llm: scriptedLlm({ director: [] }) });
    const key = 'qc:' + doc.pages[1].id + ':f1';
    const snoozed = await startAction(ctx, { type: 'note_quiet', key, hash: 'abc123', how: 'snooze' }, { confirmed: true });
    expect(snoozed.outcome.status).toBe('done');
    const muted = await startAction(ctx, { type: 'note_quiet', key, how: 'mute' }, { confirmed: true });
    expect(muted.outcome.status).toBe('done');
    expect(session.doc.settings.notes).toEqual({ snoozed: { [key]: 'abc123' }, muted: [key] });
    expect(session.doc.spend.totalUsd).toBe(0);
    await expect(startAction(ctx, { type: 'note_quiet', key: 'bad key', how: 'mute' }, { confirmed: true })).rejects.toThrow(/could not be read/);
  });
});
