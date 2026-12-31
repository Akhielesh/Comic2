// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { LiveBoardArtifact } from '../../../apiTypes';
import { partsOf } from './data/boardModel';
import { DensityProvider } from './kit';
import { LiveBoardCard } from './LiveBoardCard';

afterEach(cleanup);
const tile = (tool: string, label: string, seen?: LiveBoardArtifact['tiles'][number]['seen']) => ({ tool, args: {}, label, density: 'compact' as const, ...(seen ? { seen } : {}) });
const board: LiveBoardArtifact = {
  key: 'k',
  name: 'Morning',
  tiles: [tile('get_stock', 'Chips', { price: 142.1, currency: 'USD', changePct: 2.3 }), tile('get_weather', 'Lisbon', { tempC: 18, sky: 'Clear' }), tile('get_flight_status', 'Flight', { status: 'scheduled', delayMin: 25 }), tile('get_news', 'News', { story: 'A bridge opens' }), tile('calendar_agenda', 'Calendar')],
  dropped: ['Copper']
};

describe('what a live board shows in the chat', () => {
  it('says what each part read, in the units of the reader', () => {
    expect(partsOf(board.tiles, 'pt-PT').map((p) => p.value)).toEqual(['$142.10', '18°, clear', '25 min late', undefined, undefined]);
    expect(partsOf(board.tiles, 'en-US')[1].value).toBe('64°, clear');
  });

  it('shows the first parts in a glance, and all of them with what was left out in full', () => {
    const { unmount } = render(<DensityProvider value="compact"><LiveBoardCard data={board} preview /></DensityProvider>);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('1 more in the full view')).toBeTruthy();
    unmount();
    render(<LiveBoardCard data={board} preview />);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('Left out Copper: no live data right now.')).toBeTruthy();
    expect(screen.getByText('Yours, read only on the board')).toBeTruthy();
  });

  it('still draws a card saved before the readings were kept', () => {
    render(<LiveBoardCard data={{ ...board, dropped: undefined, tiles: [tile('get_stock', 'Chips')] }} preview />);
    expect(screen.getByText('Opens on the board')).toBeTruthy();
  });
});
