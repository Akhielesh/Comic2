// The Director Dock's words and gestures (dr-dock): what it says in each state, never a price, and what a release does.
import { describe, expect, it } from 'vitest';
import type { Gate, Msg } from '../../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc } from '../../conversation/testing/fixtures';
import { activityLineLabel } from '../../conversation/ActivityLine';
import {
  DOCK_FAILED_LINE,
  DOCK_HELD_LINE,
  DOCK_PROMPT_LINE,
  DOCK_REPLIED_LINE,
  DOCK_SWIPE_PX,
  dockAnnouncement,
  dockRelease,
  dockViewOf,
  formatElapsed,
  lastDirectorSentence,
  plainReplyText
} from './dockModel';
import type { QueuedNote } from '../../messageQueue';

const openGate = (): Gate => ({
  id: 'gate_1',
  action: { type: 'render_pages', pageIds: ['pg_2'] },
  title: 'Draw 1 page?',
  summary: '1 page · ≈ $0.21.',
  estimateUsd: 0.21,
  imageCount: 1,
  model: 'Nano Banana 2.1',
  createdAt: 1,
  status: 'open',
  reason: 'first_render'
});
const reply = (id: string, text: string): Msg => ({ id, role: 'assistant', text, at: 1 });
const note = (id: string): QueuedNote => ({ id, text: `Note ${id}`, at: 1 }) as QueuedNote;
const MONEY = /[$€£]\s?\d|\d\s?%|\bcents?\b|\bApprove\b/i;

describe('dockViewOf', () => {
  it('held: an open gate reads "Waiting for your OK", with no price or Approve, ahead of any work running', () => {
    const doc = makeSampleDoc({ gate: openGate(), conversation: [reply('m1', 'Drawing page 2 costs about $0.21. Want me to go ahead?')] });
    const view = dockViewOf(makeFakeStudio({ doc, busy: true, activity: [{ id: 'a1', label: 'Drawing page 3', phase: 'start', at: 1 }] }));
    expect(view).toMatchObject({ kind: 'held', line: DOCK_HELD_LINE });
    expect(view.line).not.toMatch(MONEY);
  });

  it('held: a plan of work waiting for its one Approve is an approval too', () => {
    const doc = makeSampleDoc({ workPlan: { id: 'wp_1', kind: 'pages', status: 'proposed', steps: [] } as never });
    expect(dockViewOf(makeFakeStudio({ doc })).kind).toBe('held');
  });

  it('while the pages are being written nothing waits for an OK: the live line shows, unless a price is open', () => {
    const doc = makeSampleDoc({ workPlan: { id: 'wp_1', kind: 'book', status: 'proposed', steps: [] } as never });
    const writing = { busy: true, writingPages: true, activity: [{ id: 'a1', label: 'Writing page 3', phase: 'start' as const, at: 1 }] };
    expect(dockViewOf(makeFakeStudio({ doc, ...writing }))).toMatchObject({ kind: 'working', line: 'Writing page 3…' });
    expect(dockViewOf(makeFakeStudio({ doc: { ...doc, gate: openGate() }, ...writing })).kind).toBe('held');
  });

  it('working: the chat’s live line word for word, and a clock key that changes with the line', () => {
    const studio = makeFakeStudio({ busy: true, activity: [{ id: 'a1', label: 'Drawing page 3', phase: 'start', at: 1000 }] });
    const view = dockViewOf(studio);
    expect(view.kind).toBe('working');
    expect(view.line).toBe(activityLineLabel(studio)!.label);
    expect(view.line).toBe('Drawing page 3…');
    expect(view.since).toBe(1000);
    const next = dockViewOf(makeFakeStudio({ busy: true, activity: [{ id: 'a1', label: 'Drawing page 4', phase: 'start', at: 2000 }] }));
    expect(next.clockKey).not.toBe(view.clockKey);
    // A Director turn with no step yet: "Thinking…".
    expect(dockViewOf(makeFakeStudio({ messageBusy: true, busy: true })).line).toBe('Thinking…');
    // Renders landing with no stream of this tab's own.
    expect(dockViewOf(makeFakeStudio({ renderingTotal: 2 })).line).toBe('2 pictures still drawing…');
  });

  it('idle: the last sentence of the Director’s latest reply, else the prompt; a message that did not go says so', () => {
    expect(dockViewOf(makeFakeStudio()).line).toBe(DOCK_PROMPT_LINE);
    const doc = makeSampleDoc({ conversation: [reply('m1', 'Page 1 is drawn. **Want** me to draw page 2 next?')] });
    expect(dockViewOf(makeFakeStudio({ doc }))).toMatchObject({ kind: 'idle', line: 'Want me to draw page 2 next?' });
    const failed = makeFakeStudio({ doc, pendingMessage: { id: 'p', text: 'x', at: 1, status: 'failed', attachments: [] } as never });
    expect(dockViewOf(failed).line).toBe(DOCK_FAILED_LINE);
  });

  it('idle after Not now (or an expired or replaced gate): never asks to approve what is no longer open', () => {
    // A declined gate posts no new message: the gate's own line stays the latest reply.
    const gateLine = reply('m1', "Before the first drawing, here's exactly what I'll draw: 4 pages on Nano Banana 2.1, ≈2% of your usage. Approve to start, or change anything first.");
    const declined = makeSampleDoc({ gate: { ...openGate(), status: 'declined' }, conversation: [gateLine] });
    const view = dockViewOf(makeFakeStudio({ doc: declined }));
    expect(view.kind).toBe('idle');
    expect(view.line).not.toMatch(MONEY);
    expect(view.line).toBe(DOCK_REPLIED_LINE);
    // A reply with something else to say keeps that sentence.
    const estimate = makeSampleDoc({ conversation: [reply('m1', 'Your drawing estimate is ready. Approve it when you’re ready to use your allowance.')] });
    expect(dockViewOf(makeFakeStudio({ doc: estimate })).line).toBe('Your drawing estimate is ready.');
    // The young voice's words, and an earlier sentence that still stands.
    const young = makeSampleDoc({ conversation: [reply('m1', 'Here is my drawing list. Tap Approve to start.')] });
    expect(lastDirectorSentence(young)).toBe('Here is my drawing list.');
  });

  it('counts the notes waiting in Up next in every state', () => {
    const queue = [note('1'), note('2')];
    expect(dockViewOf(makeFakeStudio({ queue })).queued).toBe(2);
    expect(dockViewOf(makeFakeStudio({ queue, busy: true })).queued).toBe(2);
    expect(dockViewOf(makeFakeStudio({ queue, doc: makeSampleDoc({ gate: openGate() }) })).queued).toBe(2);
    expect(dockViewOf(makeFakeStudio()).queued).toBe(0);
  });

  it('announces state changes, never each step of a run', () => {
    expect(dockAnnouncement({ kind: 'held', line: DOCK_HELD_LINE })).toBe(DOCK_HELD_LINE);
    expect(dockAnnouncement({ kind: 'working', line: 'Drawing page 3…' })).toBe('The Director is working');
    expect(dockAnnouncement({ kind: 'idle', line: 'Want me to draw page 2?' })).toBe('Want me to draw page 2?');
  });
});

describe('lastDirectorSentence', () => {
  it('skips a sentence with a price or a share of usage, and falls back to the replied line', () => {
    const doc = (text: string) => makeSampleDoc({ conversation: [reply('m1', text)] });
    expect(lastDirectorSentence(doc('The cast is ready. Drawing 6 pages costs $0.42.'))).toBe('The cast is ready.');
    expect(lastDirectorSentence(doc('That is about ≈4% of your usage.'))).toBe(DOCK_REPLIED_LINE);
    expect(lastDirectorSentence(doc('It takes 30 cents.'))).toBe(DOCK_REPLIED_LINE);
    // A reply with no words (cards only) still says the Director replied.
    expect(lastDirectorSentence(doc(''))).toBe(DOCK_REPLIED_LINE);
    expect(lastDirectorSentence(makeSampleDoc())).toBeNull();
  });

  it('reads the latest reply only, as plain words, without a side answer’s Source tail', () => {
    const doc = makeSampleDoc({
      conversation: [reply('m1', 'Old news.'), { id: 'u1', role: 'user', text: 'What is a splash page?', at: 2 }, reply('m2', 'A **splash** is one big [panel](https://x.test).\n\nSource: https://example.test/splash')]
    });
    expect(lastDirectorSentence(doc)).toBe('A splash is one big panel.');
    expect(plainReplyText('- one\n- `two`\n# Three')).toBe('one two Three');
  });

  it('clips a very long sentence', () => {
    const long = `${'word '.repeat(80).trim()}.`;
    const line = lastDirectorSentence(makeSampleDoc({ conversation: [reply('m1', long)] }))!;
    expect(line.length).toBeLessThanOrEqual(200);
    expect(line.endsWith('…')).toBe(true);
  });
});

describe('dockRelease and formatElapsed', () => {
  it('a held press dictates; a swipe up opens; anything else that moved does nothing', () => {
    expect(dockRelease({ dx: 0, dy: 0, armed: true })).toBe('dictate');
    expect(dockRelease({ dx: 4, dy: -DOCK_SWIPE_PX, armed: false })).toBe('open');
    expect(dockRelease({ dx: 60, dy: -40, armed: false })).toBe('none'); // more across than up
    expect(dockRelease({ dx: 0, dy: 40, armed: false })).toBe('none'); // down
    expect(dockRelease({ dx: 0, dy: -10, armed: false })).toBe('none'); // too short
  });

  it('formats minutes and seconds, never negative', () => {
    expect(formatElapsed(7_000)).toBe('0:07');
    expect(formatElapsed(272_000)).toBe('4:32');
    expect(formatElapsed(72 * 60_000 + 5_000)).toBe('72:05');
    expect(formatElapsed(-5)).toBe('0:00');
  });
});
