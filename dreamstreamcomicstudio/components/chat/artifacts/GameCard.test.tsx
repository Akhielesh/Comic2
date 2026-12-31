import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '../../ds/Dialog';
import { GameCard } from './GameCard';
import { DensityProvider } from './kit';
import { addTile, gridOf, move, slideTiles, type Tile } from './games/logic';
import { beats, keepTry, readTries, withTry } from './games/scores';

const show = (game: 'snake' | 'breakout' | '2048' | 'memory', mode: 'compact' | 'detailed' = 'detailed', difficulty?: 'easy') =>
  render(<DensityProvider value={mode}><GameCard data={{ game, ...(difficulty ? { difficulty } : {}) }} /></DensityProvider>);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('ds.game.muted.v1', '1');
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
});
afterEach(() => vi.useRealTimers());

describe('tiles that slide', () => {
  it('end where the plain rules put them, whatever is on the board', () => {
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let tiles: Tile[] = addTile(addTile([], rng), rng);
    for (let i = 0; i < 200; i++) {
      const dir = (['left', 'up', 'right', 'down'] as const)[Math.floor(rng() * 4)];
      const plain = move(gridOf(tiles), dir);
      const slid = slideTiles(tiles, dir);
      expect([gridOf(slid.tiles), slid.gained, slid.moved]).toEqual([plain.grid, plain.gained, plain.moved]);
      tiles = slid.moved ? addTile(slid.tiles.filter((t) => !t.gone), rng) : slid.tiles.filter((t) => !t.gone);
      expect(new Set(tiles.map((t) => t.id)).size).toBe(tiles.length);
    }
  });
});

describe('what was reached', () => {
  it('counts more as better, and fewer turns as better in the pairs game', () => {
    expect(beats('snake', 5, 4)).toBe(true);
    expect(beats('memory', 12, 10)).toBe(false);
    expect(withTry('memory', { last: [14], best: 14 }, 11)).toEqual({ last: [14, 11], best: 11 });
    expect(keepTry('snake', 'hard', 0)).toEqual({ last: [], best: null });
    keepTry('snake', 'hard', 9);
    expect(readTries('snake', 'hard')).toEqual({ last: [9], best: 9 });
    expect(readTries('snake', 'easy').best).toBeNull();
  });
  it('keeps a best score from before the tries were kept', () => {
    localStorage.setItem('ds.game.snake.best', '21');
    expect(readTries('snake', 'normal')).toEqual({ last: [], best: 21 });
  });
});

describe('GameCard', () => {
  it('says how a game is played before it starts, and claims no score', () => {
    show('snake', 'compact');
    expect(screen.getByRole('heading', { name: 'Snake' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.queryByText('Score')).toBeNull();
  });

  it('goes to another game and another level', () => {
    show('snake');
    fireEvent.click(screen.getByRole('radio', { name: 'Hard' }));
    expect(screen.getByRole('radio', { name: 'Hard' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Find the pairs' }));
    // The level goes along: the hard table has 24 cards.
    expect(document.querySelectorAll('[data-card]')).toHaveLength(24);
  });

  it('waits when somebody lets go, and goes on from there', () => {
    show('snake');
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.keyDown(screen.getByRole('group', { name: 'Snake, the board' }), { key: 'Escape' });
    expect(screen.getByText('Waiting for you')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
    expect(screen.queryByText('Waiting for you')).toBeNull();
  });

  it('can be played and left on the whole screen where the card itself stands in a dialog', () => {
    // No whole screen for a part of a page here, as in some phone browsers: the board lies over the page.
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}><DialogTitle>A sample</DialogTitle><DensityProvider value="detailed"><GameCard data={{ game: 'memory' }} /></DensityProvider></DialogContent>
      </Dialog>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play on the whole screen' }));
    const leave = screen.getByRole('button', { name: 'Leave the whole screen' });
    // An open dialog takes every press from the page; what lies over it must take them back.
    expect(document.body.style.pointerEvents).toBe('none');
    expect(leave.closest<HTMLElement>('[style*="pointer-events"]')?.style.pointerEvents).toBe('auto');
    expect(leave.closest('[role="dialog"]')).toHaveAccessibleName('Find the pairs');
    fireEvent.click(leave);
    expect(screen.getByRole('dialog', { name: 'A sample' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play on the whole screen' })).toBeInTheDocument();
  });

  it('slides the tiles, takes a move back and keeps the game for the next visit', () => {
    localStorage.setItem('ds.game.2048.run.v1', JSON.stringify({ tiles: [{ id: 1, v: 2, r: 0, c: 0 }, { id: 2, v: 2, r: 0, c: 3 }], score: 40, on: false }));
    const { unmount } = show('2048');
    expect(screen.getByText('You were at 40')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
    fireEvent.keyDown(screen.getByRole('group', { name: '2048, the board' }), { key: 'ArrowLeft' });
    expect(document.querySelector('[data-tile="4"]')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('ds.game.2048.run.v1')!).score).toBe(44);
    fireEvent.click(screen.getByRole('button', { name: 'Take the move back' }));
    expect(screen.getByRole('img', { name: /2, empty, empty, 2;/ })).toBeTruthy();
    unmount();
    show('2048', 'compact');
    expect(screen.getByText('You were at 40')).toBeTruthy();
  });

  it('finds the pairs by hand, counts the turns and keeps the try', () => {
    vi.useFakeTimers();
    show('memory', 'detailed', 'easy');
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const cards = () => [...document.querySelectorAll<HTMLButtonElement>('[data-card]')];
    const nameOf = (i: number) => cards()[i].getAttribute('aria-label')!.split(', ')[1];
    // Look at every card once, two at a time.
    const seen: string[] = [];
    for (let i = 0; i < cards().length; i += 2) {
      fireEvent.click(cards()[i]);
      seen[i] = nameOf(i);
      fireEvent.click(cards()[i + 1]);
      seen[i + 1] = nameOf(i + 1);
      act(() => void vi.advanceTimersByTime(1000));
    }
    for (const name of new Set(seen))
      for (const i of seen.flatMap((n, at) => (n === name ? [at] : []))) if (!cards()[i].getAttribute('aria-label')!.endsWith('found')) fireEvent.click(cards()[i]);
    expect(screen.getByText(/All found in \d+ turns, your best so far/)).toBeTruthy();
    expect(readTries('memory', 'easy').last).toHaveLength(1);
  });
});
