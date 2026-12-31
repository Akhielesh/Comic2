// What a screen reader hears while an answer is made: each stage once, and how it ended.
import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcedText, resetAnnouncer } from '../ds/announce';
import { TurnActivity } from './TurnActivity';

const turn = { id: 'a1', role: 'assistant' as const, startedAt: 1_000 };
const spoken = () => act(async () => { vi.advanceTimersByTime(80); });

afterEach(() => { vi.useRealTimers(); resetAnnouncer(); });

describe('how an answer ended is said aloud', () => {
  it.each([
    ['a stop, also when the turn hears of it a moment after the writing ended', { stopped: true as const }, 'You stopped this answer'],
    ['a whole answer', { durationMs: 900 }, 'Answer ready']
  ])('%s', async (_name, end, words) => {
    vi.useFakeTimers();
    const { rerender } = render(<TurnActivity turn={turn} generating />);
    await spoken();
    rerender(<TurnActivity turn={{ ...turn, reasoning: 'Let me see.' }} generating />);
    await spoken();
    expect(announcedText()).not.toBe('');
    rerender(<TurnActivity turn={turn} generating={false} />);
    await spoken();
    rerender(<TurnActivity turn={{ ...turn, ...end }} generating={false} />);
    await spoken();
    expect(announcedText()).toBe(words);
  });

  it('an answer that was there already says nothing', async () => {
    vi.useFakeTimers();
    render(<TurnActivity turn={{ ...turn, durationMs: 900 }} generating={false} />);
    await spoken();
    expect(announcedText()).toBe('');
  });
});
