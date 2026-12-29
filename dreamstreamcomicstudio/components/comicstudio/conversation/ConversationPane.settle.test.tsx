// Q-SETTLE in the real pane: the agent's options are live only while they are the newest ask and nobody answered them.
// Driven by stored message sequences (and this tab's message on its way), so a reload shows the same.

import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Card, ComicDoc, Msg } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { PendingUserMessage } from '../studioReducer';
import type { QueuedNote } from '../messageQueue';
import { ConversationPane } from './ConversationPane';
import { __resetEntrances } from './MessageItem';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

beforeEach(() => {
  showDollarPrices();
  __resetEntrances();
});
afterEach(resetUsageStatus);

const CONTROLS = 'button:not([disabled]), input:not([disabled]), [role="radio"]';
const look: Card = {
  type: 'options',
  id: 'q_look',
  question: 'Which look for the heist?',
  allowCustom: true,
  choices: [
    { id: 'c1', label: 'Noir ink' },
    { id: 'c2', label: 'Crayon' }
  ]
};
const steps = [
  { label: 'Make it funnier', say: 'Make it funnier' },
  { label: 'Make the cover', action: { type: 'render_cover' as const, quotedUsd: 0.07 }, usd: 0.07 }
];
const asked: Msg[] = [
  { id: 'u0', role: 'user', text: 'A heist comic in Mumbai', at: 1 },
  { id: 'a1', role: 'assistant', text: 'Two looks came to mind.', at: 2, cards: [look], nextSteps: steps }
];
/** What the server posts after the creator taps "Make the cover": a progress message, no user message. */
const progress: Msg = {
  id: 'a2',
  role: 'assistant',
  text: 'Drawing the cover (≈$0.07).',
  at: 3,
  runAt: 3,
  cards: [{ type: 'renders', id: 'r_cover', targets: [{ kind: 'cover' }], label: 'Drawing the cover' }]
};
const reload = (doc: ComicDoc): ComicDoc => JSON.parse(JSON.stringify(doc)) as ComicDoc;
const slot = (container: HTMLElement, id: string) => container.querySelector(`[data-card-slot="${id}"]`) as HTMLElement | null;
const sending = (text: string, extra: Partial<PendingUserMessage> = {}): PendingUserMessage =>
  ({ id: 'pm1', text, attachments: [], status: 'sending', at: 4, ...extra }) as PendingUserMessage;

describe('the options go once the conversation has moved on, and one quiet line stays', () => {
  it('control: the newest ask shows its question, and its options are the next step (no chips under it)', () => {
    const { container } = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: asked }), caps: DEFAULT_CAPS })} />);
    expect(slot(container, 'q_look')!.querySelectorAll(CONTROLS).length).toBeGreaterThan(1);
    // simple-creation.md § Chips: chips never stack under an open question (shared/comic/chipPolicy.ts).
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('(c) a later assistant turn (the cover the creator asked for is drawing) takes the unanswered question’s choices away, after a reload too', () => {
    const doc = makeSampleDoc({ conversation: [...asked, progress] });
    for (const d of [doc, reload(doc)]) {
      const { container, unmount } = render(<ConversationPane studio={makeFakeStudio({ doc: d, caps: DEFAULT_CAPS })} />);
      expect(slot(container, 'q_look')!.textContent).toBe('You moved onWhich look for the heist?');
      expect(slot(container, 'q_look')!.querySelectorAll('[data-option-text], input')).toHaveLength(0);
      // The reply's words stay; only the options went.
      expect(screen.getByText('Two looks came to mind.')).toBeInTheDocument();
      unmount();
    }
  });

  it('(b) a typed reply takes the question and the chips away at once, and they stay gone once it is committed', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc({ conversation: asked }), caps: DEFAULT_CAPS, pendingMessage: sending('Actually, a western') });
    const { container, rerender } = render(<ConversationPane studio={studio} />);
    expect(slot(container, 'q_look')!.textContent).toBe('You moved onWhich look for the heist?');
    expect(slot(container, 'q_look')!.querySelectorAll(CONTROLS)).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
    const committed = makeSampleDoc({ conversation: [...asked, { id: 'u1', role: 'user', text: 'Actually, a western', at: 4 }] });
    rerender(<ConversationPane studio={{ ...studio, doc: reload(committed), pendingMessage: null, messageBusy: true }} />);
    expect(slot(container, 'q_look')!.querySelectorAll('[data-option-text], input')).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('(b) a reply with no open question shows its chips, and a typed reply takes them away at once', () => {
    const plain: Msg[] = [asked[0], { ...asked[1], cards: [] }];
    const a = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: plain }), caps: DEFAULT_CAPS })} />);
    expect(screen.getByRole('group', { name: 'Next steps' })).toBeInTheDocument();
    a.unmount();
    render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: plain }), caps: DEFAULT_CAPS, pendingMessage: sending('Actually, a western') })} />);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('(b) with the live queue on (admins), the newest reply’s chips go as soon as the creator sends, while the director works', () => {
    const queueStudio = { caps: { ...DEFAULT_CAPS, admin: true }, queue: [] as QueuedNote[], turnLocked: true, busy: true };
    const sendingNow = makeFakeStudio({ doc: makeSampleDoc({ conversation: asked }), ...queueStudio, pendingMessage: sending('Make it funnier') });
    const a = render(<ConversationPane studio={sendingNow} />);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
    a.unmount();
    const working = makeFakeStudio({
      doc: makeSampleDoc({ conversation: [...asked, { id: 'u1', role: 'user', text: 'Make it funnier', at: 4 }] }),
      ...queueStudio,
      messageBusy: true
    });
    render(<ConversationPane studio={working} />);
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('(a) a tapped choice reads one line of what was chosen, with nothing left to tap; after a reload too', () => {
    const answered = makeSampleDoc({
      conversation: [
        asked[0],
        { ...asked[1], cards: [{ ...look, answered: ['c1'] } as Card] },
        { id: 'u1', role: 'user', text: 'Noir ink', at: 4 }
      ]
    });
    for (const d of [answered, reload(answered)]) {
      const { container, unmount } = render(<ConversationPane studio={makeFakeStudio({ doc: d, caps: DEFAULT_CAPS })} />);
      const row = slot(container, 'q_look')!;
      expect(row.textContent).toBe('You chose Noir inkWhich look for the heist?');
      expect(row.querySelectorAll(CONTROLS)).toHaveLength(0);
      unmount();
    }
  });

  it('an info-only notice after the question (a history notice) leaves the question live', () => {
    const notice: Msg = { id: 'a_n', role: 'assistant', text: 'Saved a version.', at: 3, cards: [{ type: 'notice', id: 'n_info', tone: 'info', text: 'Saved a version.' }] };
    const { container } = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: [...asked, notice] }), caps: DEFAULT_CAPS })} />);
    expect(within(slot(container, 'q_look')!).getByRole('button', { name: /Noir ink/ })).toBeEnabled();
  });

  it('a reply that only asked, with no words of its own, leaves its one quiet line once the chat moved on (never "Done — the board shows the latest")', () => {
    const wordless: Msg[] = [
      { id: 'u0', role: 'user', text: 'Start', at: 1 },
      { id: 'a1', role: 'assistant', text: '', at: 2, cards: [look] },
      { id: 'u1', role: 'user', text: 'make it rain', at: 3 }
    ];
    const { container } = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: wordless }), caps: DEFAULT_CAPS })} />);
    const rows = container.querySelectorAll('[data-role="assistant"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('[data-settled]')!.textContent).toBe('You moved onWhich look for the heist?');
    expect(screen.queryByText(/the board shows the latest/)).toBeNull();
  });

  it('a wordless question that changed the comic first keeps its row for the work receipt once the chat moved on', () => {
    // The Director set the format, then asked; the creator wrote something else. The question settles away, but what
    // the turn changed (and its Undo) must not vanish with it (work-receipts.md).
    const changed: Msg[] = [
      { id: 'u0', role: 'user', text: 'Start', at: 1 },
      {
        id: 'a1',
        role: 'assistant',
        text: '',
        at: 2,
        cards: [look],
        receipt: { items: [{ id: 'format', kind: 'format', target: 'Format', label: 'Now 6 pages', undoable: false }] }
      },
      { id: 'u1', role: 'user', text: 'make it rain', at: 3 }
    ];
    const { container } = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: changed }), caps: DEFAULT_CAPS })} />);
    expect(slot(container, 'q_look')!.querySelectorAll('[data-option-text], input')).toHaveLength(0);
    const rows = container.querySelectorAll('[data-role="assistant"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toMatch(/Changed 1 thing/);
  });
});

describe('background work and the newest ask (Q-SETTLE)', () => {
  it('a question asked while pages draw stays live while they draw, and is over once they are drawn', () => {
    // A run the creator started (1); they wrote (2); the director asked (3); the run's outcome lands (4), from a run
    // that started at 1 (Msg.runAt).
    const conv: Msg[] = [
      { ...progress, id: 'a0', at: 1, runAt: 1 },
      { id: 'u1', role: 'user', text: 'make the hero taller', at: 2 },
      { id: 'a1', role: 'assistant', text: 'Sure. One question first:', at: 3, cards: [look] },
      { id: 'a2', role: 'assistant', text: '8 pages drawn.', at: 4, runAt: 1, nextSteps: [{ label: 'Read it', client: { type: 'open_reader' }, usd: 0 }] }
    ];
    const drawing = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: conv.slice(0, 3) }), caps: DEFAULT_CAPS })} />);
    expect(within(slot(drawing.container, 'q_look')!).getByRole('button', { name: /Noir ink/ })).toBeEnabled();
    drawing.unmount();
    for (const d of [makeSampleDoc({ conversation: conv }), reload(makeSampleDoc({ conversation: conv }))]) {
      const { container, unmount } = render(<ConversationPane studio={makeFakeStudio({ doc: d, caps: DEFAULT_CAPS })} />);
      expect(slot(container, 'q_look')!.textContent).toBe('The comic moved onWhich look for the heist?');
      expect(slot(container, 'q_look')!.querySelectorAll('[data-option-text], input')).toHaveLength(0);
      unmount();
    }
  });

  it('a reply that renders nothing takes no slot in the log, offscreen wrapper included', () => {
    // Twelve older exchanges, then a wordless reply whose only card shows nothing now (looks nobody picked), then six
    // more messages: that reply is old enough to sit in a content-visibility wrapper, which must not be there at all.
    const filler: Msg[] = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, role: i % 2 ? 'assistant' : 'user', text: `m${i}`, at: 10 + i }) as Msg);
    const wordless: Msg = { id: 'a_q', role: 'assistant', text: '', at: 30, cards: [{ type: 'style_presets', id: 'q_look', presetIds: ['noir-ink', 'watercolor'] } as Card] };
    const tail: Msg[] = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' : 'user', text: `n${i}`, at: 40 + i }) as Msg);
    const { container } = render(<ConversationPane studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: [...filler, wordless, ...tail] }), caps: DEFAULT_CAPS })} />);
    const log = screen.getByRole('log');
    const wrappers = [...log.querySelectorAll(':scope > .cv-auto')];
    expect(wrappers.length).toBeGreaterThan(0);
    expect(wrappers.filter((w) => !w.firstElementChild)).toHaveLength(0);
    expect(slot(container, 'q_look')).toBeNull();
  });
});
