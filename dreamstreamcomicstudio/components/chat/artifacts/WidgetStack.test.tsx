// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, WidgetStackArtifact } from '../../../apiTypes';
import { lineOf } from './data/stackModel';
import { DensityProvider } from './kit';
import { WidgetStack } from './WidgetStack';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn() }));
vi.mock('../../../services/chatApi', () => api);
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const quote = (price: number): ChatArtifact => ({ type: 'stock_quote', data: { symbol: 'CHIP', name: 'Chips Inc', price, currency: 'USD', changePercent: 2.3 }, origin: { tool: 'get_stock', args: { symbol: 'CHIP' } } }) as ChatArtifact;
const stack: WidgetStackArtifact = { label: 'Morning', items: [quote(142.1), { type: 'metric_board', data: { title: 'Sleep', tiles: [] } } as ChatArtifact] };
const draw = (a: ChatArtifact) => <p>{`card of ${a.type} ${(a.data as { price?: number }).price ?? ''}`.trim()}</p>;

describe('WidgetStack', () => {
  it('says what each card says, and names it from its label or from the card', () => {
    const now = new Date();
    expect(lineOf(stack.items[0], undefined, now)).toMatchObject({ name: 'Chips', says: '$142.10, up 2.3%' });
    expect(lineOf(stack.items[0], 'My chips', now).name).toBe('My chips');
    expect(lineOf(stack.items[1], '', now).name).toBe('Sleep');
  });

  it('shows every line at once in a glance, and no card cut in half', async () => {
    render(<DensityProvider value="compact"><WidgetStack data={stack} renderEmbedded={draw} /></DensityProvider>);
    expect(await screen.findByText('$142.10, up 2.3%')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText(/card of/)).toBeNull();
  });

  it('gives a chart its first sentence', () => {
    const chart = { type: 'chart', data: { variant: 'bar', title: 'Steps', series: [{ points: [{ x: 'Mon', y: 6200 }, { x: 'Tue', y: 8100 }, { x: 'Wed', y: 4300 }] }] } } as ChatArtifact;
    expect(lineOf(chart, undefined, new Date())).toEqual({ name: 'Steps', icon: 'chart-bar', says: 'Highest: Tue, 8,100' });
  });

  it('keeps the lines together and shows one card under them', async () => {
    render(<WidgetStack data={stack} renderEmbedded={draw} />);
    const sleep = await screen.findByRole('button', { name: 'Sleep' });
    expect(screen.getByText('card of stock_quote 142.1')).toBeTruthy();
    fireEvent.click(sleep);
    expect(sleep.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('card of metric_board')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Chips/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('reads every source again, and keeps the old card when that fails', async () => {
    api.refreshArtifact.mockResolvedValueOnce({ artifacts: [quote(150)], asOf: new Date().toISOString() }).mockRejectedValueOnce(new Error('down'));
    render(<WidgetStack data={stack} renderEmbedded={draw} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    await waitFor(() => expect(screen.getByText('card of stock_quote 150')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(await screen.findByText('Chips could not be read again, so this is what was there before.')).toBeTruthy();
    expect(screen.getByText('card of stock_quote 150')).toBeTruthy();
    expect(api.refreshArtifact).toHaveBeenCalledTimes(2);
  });
});
