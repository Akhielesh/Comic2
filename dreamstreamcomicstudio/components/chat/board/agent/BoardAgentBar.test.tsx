// @vitest-environment jsdom
// The board bar as a person uses it: type, see what happened, undo, answer a question, cancel, keep the words.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const planDashboard = vi.fn();
vi.mock('../../../../services/chatApi', () => ({ planDashboard: (...a: unknown[]) => planDashboard(...a) }));
vi.mock('../../DictationButton', () => ({ DictationButton: () => null }));

import { ApiError } from '../../../../services/apiClient';
import { createDashboard, getDashboard, listDashboards } from '../../../../services/customDashboards';
import { BoardAgentBar } from './BoardAgentBar';

const onResult = vi.fn();
const onAsk = vi.fn();
const setup = () => {
  const b = createDashboard('Desk', '⚡', [
    { id: 'aapl', tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' },
    { id: 'gold', tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' }
  ]);
  const Host = () => {
    const [, draw] = React.useState(0);
    return <BoardAgentBar board={getDashboard(b.id) ?? null} summaries={{}} onAsk={onAsk} onResult={(r) => { onResult(r); draw((n) => n + 1); }} />;
  };
  render(<Host />);
  return b;
};
const box = () => screen.getByRole('textbox') as HTMLInputElement;
const say = async (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => {
    fireEvent.submit(box().form!);
  });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  onResult.mockReset();
  onAsk.mockReset();
  planDashboard.mockReset().mockRejectedValue(new ApiError('No model is set up.', 503));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('BoardAgentBar', () => {
  it('applies a change, clears the box, says what changed, and Undo puts it back', async () => {
    const b = setup();
    await say('remove gold');
    expect((await screen.findByRole('status')).textContent).toContain('Removed Gold.');
    expect(box().value).toBe('');
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ kind: 'applied' }));
    expect(getDashboard(b.id)!.tiles).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('status').textContent).toContain('Undid: Removed Gold.');
    expect(getDashboard(b.id)!.tiles.map((t) => t.id)).toEqual(['aapl', 'gold']);
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'applied', receipt: 'Undid: Removed Gold' }));
  });

  it('asks which one, and the answer is one press', async () => {
    const b = setup();
    await say('change stock to NVDA');
    expect((await screen.findByRole('status')).textContent).toBe('Which one should become NVIDIA?');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apple' }));
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Swapped Apple for NVIDIA.'));
    expect(getDashboard(b.id)!.tiles[0].args).toEqual({ symbol: 'NVDA' });
  });

  it('keeps the words when nothing could act on them, and offers the chat', async () => {
    const b = setup();
    await say('make it pop');
    expect((await screen.findByRole('status')).textContent).toContain('These still work: remove, move, resize, swap, rename and undo.');
    expect(box().value).toBe('make it pop');
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(listDashboards()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ask in chat' }));
    expect(onAsk).toHaveBeenCalledWith('make it pop');
  });

  it('asks before the person’s own numbers go to the AI, and can keep them as a note', async () => {
    const b = setup();
    await say('my rent is 1450 now so make room for that');
    expect((await screen.findByRole('status')).textContent).toBe('That has your own details in it, so it was not sent to the AI.');
    expect(planDashboard).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep it as a note' }));
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Added “my rent is 1450 now so make room for that” to Note'));
    expect(getDashboard(b.id)!.tiles.map((t) => t.tool)).toContain('my_pad');
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('does not offer the chat for them when the AI could not be reached', async () => {
    setup();
    await say('my rent is 1450 now so make room for that');
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Send it to the AI' }));
    });
    await waitFor(() => expect(planDashboard).toHaveBeenCalledTimes(1));
    expect((await screen.findByRole('status')).textContent).toContain('These still work');
    expect(box().value).toBe('my rent is 1450 now so make room for that');
    expect(screen.queryByRole('button', { name: 'Ask in chat' })).toBeNull();
  });

  it('shows that it is thinking only when it takes a moment, and Cancel stops it', async () => {
    const b = setup();
    let signal: AbortSignal | undefined;
    planDashboard.mockImplementationOnce((_c: string, _b: unknown, o: { signal: AbortSignal }) => {
      signal = o.signal;
      return new Promise((_ok, no) => o.signal.addEventListener('abort', () => no(new DOMException('stop', 'AbortError'))));
    });
    await say('freshen this up a little');
    expect(screen.queryByText('Planning your change')).toBeNull();
    await screen.findByText('Planning your change');
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    });
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
    expect(box().value).toBe('freshen this up a little');
    expect(box().readOnly).toBe(false);
    expect(getDashboard(b.id)!.tiles).toHaveLength(2);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('hands a question or a link to the chat, but a video link becomes a tile', async () => {
    const b = setup();
    await say('ask what a bond is');
    expect(onAsk).toHaveBeenLastCalledWith('what a bond is');
    await say('https://example.com/article');
    expect(onAsk).toHaveBeenLastCalledWith('https://example.com/article');
    await say('https://youtu.be/dQw4w9WgXcQ');
    expect(onAsk).toHaveBeenCalledTimes(2);
    expect(getDashboard(b.id)!.tiles.map((t) => t.tool)).toContain('embed');
  });

  it('stays in reach while the board moves, but not on a phone held sideways, where it would take a third of the screen', () => {
    setup();
    const bar = box().closest('[data-board-bar]')!.className.split(' ');
    expect(bar).toEqual(expect.arrayContaining(['fixed', 'sm:sticky', 'sm:compact-h:relative']));
  });

  it('"/" goes to the box, but not from another field', () => {
    setup();
    const bar = box();
    const other = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(other, { key: '/' });
    other.remove();
    expect(document.activeElement).not.toBe(bar);
    // Behind an open dialog the page, bar included, is hidden.
    document.body.firstElementChild!.setAttribute('aria-hidden', 'true');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).not.toBe(bar);
    document.body.firstElementChild!.removeAttribute('aria-hidden');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(bar);
  });

  it('the up arrow brings back what was typed', async () => {
    setup();
    await say('remove gold');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().value).toBe('remove gold');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box().value).toBe('');
  });

  it('the receipt leaves by itself, but not while it is being pointed at', async () => {
    setup();
    vi.useFakeTimers();
    await say('remove gold');
    const receipt = screen.getByRole('status');
    fireEvent.pointerEnter(receipt.parentElement!);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.queryByRole('status')).not.toBeNull();
    fireEvent.pointerLeave(receipt.parentElement!);
    act(() => void vi.advanceTimersByTime(9_000));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
