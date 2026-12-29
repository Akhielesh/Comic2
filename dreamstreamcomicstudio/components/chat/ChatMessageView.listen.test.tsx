// @vitest-environment jsdom
// The reply's action row (fx-chatmodels): Listen shows only once the answer is finished (a streaming answer used to
// offer it, then cut its own reading off at the next word; only the answer being written hides it), a re-render while
// reading never stops it, and Retry, Copy, Listen and More are real 24 px targets with a mouse and 44 x 44 on
// touch (no ::after spill onto the ratings under the row). Synthetic turns.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChatMessageView } from './ChatMessageView';
import type { ChatTurn } from '../../services/chatStorage';

vi.mock('../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));

const synth = { getVoices: vi.fn(() => [{ name: 'Local', localService: true, lang: 'en-US' }]), speak: vi.fn(), cancel: vi.fn() };
beforeEach(() => {
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answer = (over: Partial<ChatTurn> = {}): ChatTurn => ({
  id: 'a1',
  role: 'assistant',
  content: 'Here is the plan for the harbour pages.',
  createdAt: 1,
  ...over
});

describe('ChatMessageView: Listen', () => {
  it('is not offered while the answer streams, and appears once it is done', () => {
    const view = render(<ChatMessageView turn={answer({ startedAt: 1 })} busy isLast generating onRegenerate={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    view.rerender(<ChatMessageView turn={answer({ durationMs: 900 })} busy={false} isLast onRegenerate={() => {}} />);
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
  });

  it('every answer but the one being written keeps Listen while the chat streams, with or without a response time', () => {
    // A finished earlier answer, the last answer while an earlier one is retried, and a stopped answer (no time).
    for (const [turn, isLast] of [[answer({ durationMs: 900 }), false], [answer({ durationMs: 900 }), true], [answer({ startedAt: 5 }), false]] as const) {
      render(<ChatMessageView turn={turn} busy isLast={isLast} />);
      expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
      cleanup();
    }
    // The one being regenerated, wherever it sits, waits.
    render(<ChatMessageView turn={answer({ startedAt: 5 })} busy isLast={false} generating />);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
  });

  it('a reading of a stopped answer (no response time) goes on when a follow-up starts streaming', () => {
    const stopped = answer({ startedAt: 5 });
    const view = render(<ChatMessageView turn={stopped} isLast />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(synth.speak).toHaveBeenCalledOnce();
    view.rerender(<ChatMessageView turn={stopped} busy isLast={false} />);
    expect(synth.cancel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('keeps reading when the next message starts generating, and stops on another version', () => {
    const turn = answer({ durationMs: 900, variants: [{ content: 'One.', createdAt: 1 }, { content: 'Two.', createdAt: 2 }], activeVariant: 1 });
    const view = render(<ChatMessageView turn={turn} isLast />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(synth.speak).toHaveBeenCalledOnce();
    view.rerender(<ChatMessageView turn={turn} busy isLast={false} />);
    expect(synth.cancel).not.toHaveBeenCalled();
    view.rerender(<ChatMessageView turn={{ ...turn, content: 'One.', activeVariant: 0 }} busy={false} isLast={false} />);
    expect(synth.cancel).toHaveBeenCalledOnce();
  });

  it('reads a spoken-replies answer by itself once', () => {
    render(<ChatMessageView turn={answer({ durationMs: 900 })} isLast autoSpeak />);
    expect(synth.speak).toHaveBeenCalledOnce();
  });

  it('every action is a 24 px target with a mouse and 44 x 44 on touch, and none spills a hit area', () => {
    const turn = answer({ durationMs: 900, variants: [{ content: 'One.', createdAt: 1 }, { content: 'Two.', createdAt: 2 }], activeVariant: 1 });
    render(<ChatMessageView turn={turn} isLast onRegenerate={() => {}} onBranch={() => {}} />);
    const names = ['Previous version', 'Next version', 'Retry answer', 'Copy answer', 'Listen', 'More actions'];
    for (const name of names) {
      const el = screen.getAllByRole('button').find((b) => b.getAttribute('title') === name || b.textContent?.trim() === name);
      expect(el, name).toBeTruthy();
      expect(el!.className, name).toContain('min-h-6');
      expect(el!.className, name).toContain('coarse:min-h-[var(--ds-density-touch)]');
      expect(el!.className, name).toContain('coarse:min-w-[var(--ds-density-touch)]');
      expect(el!.className, name).not.toContain('tap-target');
    }
    // Listen is named by its visible word (WCAG 2.5.3), not a different aria-label.
    expect(screen.getByRole('button', { name: 'Listen' })).not.toHaveAttribute('aria-label');
    // The rest (download, branch…) sits under More, each a 44 px row on touch.
    fireEvent.keyDown(screen.getByRole('button', { name: /More/ }), { key: 'Enter' });
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Download as Markdown', 'Branch from here', 'Branch with another model…']);
    for (const item of items) expect(item.className).toContain('coarse:min-h-[var(--ds-density-touch)]');
  });
});
