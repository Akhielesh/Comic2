// A card used to copy its data once and never look again: an answer that swapped "Working" for an itinerary kept
// showing "Working", and a refresh that failed said nothing. These are the ways a card meets new data.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ChatArtifact, StockQuoteArtifact } from '../../../apiTypes';
import { ChatArtifacts } from './ChatArtifacts';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', async (original) => ({ ...(await original<object>()), refreshArtifact }));
// The 3D card's own drawing is not what is tested here: which design of an answer is on screen is.
vi.mock('./Design3DCard', () => ({ Design3DCard: ({ data }: { data: { title: string } }) => <div data-testid="design-card">{data.title}</div> }));

const progress = (done: number): ChatArtifact => ({
  type: 'agent_activity',
  data: {
    steps: [
      { id: 'a', tool: 'web_search', status: done > 0 ? 'done' : 'running' },
      { id: 'b', tool: 'find_places', status: done > 1 ? 'done' : 'running' }
    ]
  }
} as unknown as ChatArtifact);

const itinerary = {
  type: 'itinerary',
  data: { title: 'Two days in Lisbon', destination: 'Lisbon', days: [{ label: 'Day 1', stops: [{ name: 'Alfama' }] }] }
} as unknown as ChatArtifact;

const quote = (symbol: string, name: string, price: number, extra: Partial<StockQuoteArtifact> = {}): ChatArtifact => ({
  type: 'stock_quote',
  data: { symbol, name, price, change: 1, changePercent: 1, ...extra },
  origin: { tool: 'get_stock', args: { symbol } }
} as ChatArtifact);

const design = (title: string): ChatArtifact => ({
  type: 'design_3d',
  data: { title, units: 'mm', version: 1, parts: [{ id: 'body', name: 'Body', kind: 'box', size: [40, 20, 10] }] }
});
const designsShown = () => screen.queryAllByTestId('design-card').map((n) => n.textContent);

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const flush = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});
const show = (artifacts: ChatArtifact[]) => <ChatArtifacts artifacts={artifacts} />;

beforeEach(() => {
  refreshArtifact.mockReset();
  window.localStorage.clear();
});
afterEach(() => cleanup());

describe('a card follows the answer it belongs to', () => {
  it('counts 0/2, 1/2, 2/2, then becomes the itinerary with no "Working" left behind', () => {
    const view = render(show([progress(0)]));
    expect(view.container.textContent).toContain('0/2');
    view.rerender(show([progress(1)]));
    expect(view.container.textContent).toContain('1/2');
    view.rerender(show([progress(2)]));
    expect(view.container.textContent).toContain('2 tools run');
    view.rerender(show([itinerary]));
    expect(view.container.textContent).toContain('Two days in Lisbon');
    expect(view.container.textContent).not.toMatch(/working|tools run/i);
  });

  it('does the same inside a carousel of several cards', () => {
    const view = render(show([progress(0), quote('AAPL', 'Apple', 200)]));
    expect(view.container.textContent).toContain('0/2');
    view.rerender(show([itinerary, quote('AAPL', 'Apple', 200)]));
    expect(view.container.textContent).toContain('Two days in Lisbon');
    expect(view.container.textContent).not.toMatch(/0\/2/);
  });

  it('shows NVIDIA when the answer changes from Apple to NVIDIA', () => {
    const view = render(show([quote('AAPL', 'Apple', 200)]));
    view.rerender(show([quote('NVDA', 'NVIDIA', 130)]));
    expect(screen.getByRole('heading', { name: 'NVIDIA' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Apple' })).toBeNull();
  });

  it('shows one 3D design per answer: the one the model fixed takes the place of the one it built first', () => {
    const view = render(show([design('First build')]));
    expect(designsShown()).toEqual(['First build']);
    // The second call of the same answer arrives while it is still being written.
    view.rerender(show([design('First build'), design('Checked and fixed')]));
    expect(designsShown()).toEqual(['Checked and fixed']);
    view.rerender(show([design('First build'), quote('AAPL', 'Apple', 200), design('Checked and fixed')]));
    expect(designsShown()).toEqual(['Checked and fixed']);
    expect(screen.getByRole('heading', { name: 'Apple' })).toBeTruthy();
  });
});

describe('refreshing a card', () => {
  it('ignores a refresh that comes back after the card was replaced', async () => {
    const late = deferred<{ artifacts: ChatArtifact[]; asOf: string }>();
    refreshArtifact.mockReturnValue(late.promise);
    const view = render(show([quote('AAPL', 'Apple', 200)]));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await flush();
    view.rerender(show([quote('NVDA', 'NVIDIA', 130)]));
    late.resolve({ artifacts: [quote('AAPL', 'Apple', 999)], asOf: '2026-12-28T14:30:00Z' });
    await flush();
    expect(screen.getByRole('heading', { name: 'NVIDIA' })).toBeTruthy();
    expect(view.container.textContent).not.toContain('999');
  });

  it('keeps refreshed numbers when the page hands the card an equal copy of its old data', async () => {
    refreshArtifact.mockResolvedValue({ artifacts: [quote('AAPL', 'Apple', 222)], asOf: '2026-12-28T14:30:00Z' });
    const view = render(show([quote('AAPL', 'Apple', 200)]));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await flush();
    view.rerender(show([quote('AAPL', 'Apple', 200)]));
    expect(view.container.textContent).toContain('Updated');
    // The price rolls to its new value rather than jumping.
    const card = () => view.container.querySelector('[data-widget-content]')?.textContent;
    await waitFor(() => expect(card()).toContain('222.00'));
    expect(card()).not.toContain('200.00');
  });

  it('says so when a refresh fails, keeps the old numbers, and tries again on request', async () => {
    refreshArtifact.mockRejectedValueOnce(new Error('offline'));
    const view = render(show([quote('AAPL', 'Apple', 200)]));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await flush();
    expect(view.container.textContent).toContain("Couldn't refresh");
    expect(view.container.textContent).toContain('200.00');
    refreshArtifact.mockResolvedValueOnce({ artifacts: [quote('AAPL', 'Apple', 200)], asOf: '2026-12-28T14:30:00Z' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await flush();
    expect(refreshArtifact).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).not.toContain("Couldn't refresh");
  });
});
