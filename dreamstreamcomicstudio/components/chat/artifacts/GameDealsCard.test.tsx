// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, GameDealsArtifact } from '../../../apiTypes';
import { GameSample, SAMPLE_GAMES } from '../gallery/gameDemos';
import { GameDealsCard } from './GameDealsCard';
import { gapWords, listWords } from './games/MyGames';
import { keptChoices, withNewPrices } from './games/useGames';
import { DensityProvider, LiveDataContext } from './kit';
import { CardFrameProvider } from './kit/flow';
import { WidgetViewProvider } from './kit/viewState';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ refreshArtifact }));

const NOW = Date.parse('2027-01-05T12:00:00Z');
let looks: ((seen: boolean) => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  window.localStorage.clear();
  refreshArtifact.mockReset();
  looks = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe(target: Element) { looks.push((isIntersecting) => this.tell([{ target, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }])); }
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrap = (node: React.ReactNode, { compact = false, showAll }: { compact?: boolean; showAll?: () => void } = {}) =>
  render(
    <WidgetViewProvider>
      <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>
        <DensityProvider value={compact ? 'compact' : 'detailed'}>{node}</DensityProvider>
      </CardFrameProvider>
    </WidgetViewProvider>
  );
const names = (): string[] => screen.getAllByRole('button', { expanded: false }).map((b) => b.textContent!).filter((t) => SAMPLE_GAMES.sale.games.some((g) => g.title === t));
const real = (minutes: number, over: Partial<GameDealsArtifact> = {}): GameDealsArtifact => ({ ...SAMPLE_GAMES.sale, id: 'real', example: undefined, checkedAt: new Date(NOW - minutes * 60_000).toISOString(), ...over });
const answer = (games: GameDealsArtifact['games']): { artifacts: ChatArtifact[] } => ({ artifacts: [{ type: 'game_deals', data: { ...real(0), games } }] });

describe('game deals', () => {
  it('a price named in a new question wins over the one kept from an earlier one', () => {
    const { unmount } = wrap(<GameSample data={SAMPLE_GAMES.sale} />);
    fireEvent.change(screen.getByLabelText('Pay up to'), { target: { value: '12' } });
    unmount();
    expect(keptChoices(SAMPLE_GAMES.sale).most).toBe(12);
    expect(keptChoices({ ...SAMPLE_GAMES.sale, most: 5 }).most).toBe(5);
    expect(keptChoices({ ...SAMPLE_GAMES.sale, most: 5, rating: 80 })).toMatchObject({ most: 5, rating: 80 });
  });
  it('starts in the order that was asked for', () => {
    expect(keptChoices({ ...SAMPLE_GAMES.sale, id: 'o', order: 'cheap' }).order).toBe('cheap');
    wrap(<GameDealsCard data={real(0, { id: 'o2', order: 'cheap' })} />);
    expect((screen.getByLabelText('Order') as HTMLSelectElement).value).toBe('cheap');
  });
  it('says which edition the list has, and lets a game with a name like it be looked up on a press', () => {
    const refresh = vi.fn(async () => undefined);
    const [first] = SAMPLE_GAMES.sale.games;
    const d = real(0, { id: 'near', asks: 'games', games: [{ ...first, asked: 'Beacon' }], missing: ['Blockland'], near: [{ asked: 'Blockland', games: [{ id: '9', title: 'Blockland Dungeons' }] }] });
    wrap(<LiveDataContext.Provider value={{ canRefresh: true, refreshing: false, refresh }}><GameDealsCard data={d} /></LiveDataContext.Provider>);
    expect(document.body.textContent).toContain(`For Beacon the list has ${first.title}.`);
    fireEvent.click(screen.getByRole('button', { name: 'Blockland Dungeons' }));
    expect(refresh).toHaveBeenCalledWith({ games: [first.title, 'Blockland Dungeons'] });
  });
  it('says how many are at their lowest, and moves the list with the price, the rating and the order', () => {
    wrap(<GameSample data={SAMPLE_GAMES.sale} />);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('2 of these 6 are at the lowest price ever.');
    expect(names()[0]).toBe('Long Orbit');
    fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'cheap' } });
    expect(names()[0]).toBe('Sixteen Keeps');
    fireEvent.change(screen.getByLabelText('Pay up to'), { target: { value: '12' } });
    expect(names()).toEqual(['Sixteen Keeps', 'Long Orbit', 'Emberfall']);
    fireEvent.change(screen.getByLabelText('Liked by at least'), { target: { value: '95' } });
    expect(names()).toEqual(['Long Orbit']);
    expect(keptChoices(SAMPLE_GAMES.sale)).toEqual({ most: 12, rating: 95, order: 'cheap' });
    fireEvent.change(screen.getByLabelText('Pay up to'), { target: { value: '0' } });
    expect(screen.getByText('No game here fits. Raise the price or lower the rating.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(names()).toHaveLength(6);
  });

  it('opens a game in place with every store, its ratings and a target price to keep', () => {
    wrap(<GameSample data={SAMPLE_GAMES.sale} />);
    fireEvent.click(screen.getByRole('button', { name: 'Emberfall' }));
    const stores = screen.getByRole('list', { name: 'Stores that sell Emberfall' });
    expect(within(stores).getAllByRole('link')).toHaveLength(4);
    expect(screen.getByText('48,210 reviews on Steam, "Very Positive"')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it with a target price' }));
    // The lowest it has ever been is the first target.
    expect(screen.getByText('$9.99 or less')).toBeTruthy();
    expect(screen.getByText('Your list')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Buy it at'), { target: { value: '12' } });
    expect(screen.getByText('It costs that or less right now.')).toBeTruthy();
    expect(screen.getByText(/^Emberfall costs your price or less/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take it off my list' }));
    expect(screen.queryByText('Your list')).toBeNull();
    expect(refreshArtifact).not.toHaveBeenCalled();
  });

  it('draws one game with its two known prices, compact and detailed', () => {
    const showAll = vi.fn();
    wrap(<GameSample data={SAMPLE_GAMES.single} list />, { compact: true, showAll });
    expect(screen.getByText(/^Lowest ever \$9\.99, \w+ \d{4}$/)).toBeTruthy();
    expect(screen.getByText('Full price $39.99')).toBeTruthy();
    expect(screen.getByRole('link', { name: /See it at Example Games/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All 4 stores and a target price' }));
    expect(showAll).toHaveBeenCalled();
    cleanup();
    wrap(<GameSample data={SAMPLE_GAMES.single} list />);
    expect(screen.getByText('Every store now')).toBeTruthy();
    expect(screen.getByText(/so nobody here can say when the next sale is/)).toBeTruthy();
  });

  it('says in words what did not come, and never calls a price the lowest without knowing', () => {
    for (const compact of [true, false]) {
      wrap(<GameSample data={SAMPLE_GAMES.partial} />, { compact });
      expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Both are on sale now.');
      expect(screen.getByText(/^Not listed: Harbour Kings IX\./)).toBeTruthy();
      expect(screen.getAllByText('Lowest not listed')).toHaveLength(2);
      expect(document.body.textContent).not.toMatch(/Tick/);
      cleanup();
    }
  });

  it('shows their list with the games that reached their price first', () => {
    wrap(<GameSample data={SAMPLE_GAMES.mine} list />);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Emberfall costs your price or less.');
    const target = screen.getByLabelText('Your price for Moss and Lantern, in US dollars');
    fireEvent.change(target, { target: { value: '25' } });
    fireEvent.blur(target);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('2 games cost your price or less.');
    fireEvent.change(target, { target: { value: 'soon' } });
    fireEvent.blur(target);
    expect((screen.getByLabelText('Your price for Moss and Lantern, in US dollars') as HTMLInputElement).value).toBe('25');
    fireEvent.click(screen.getByRole('button', { name: 'Take Emberfall off the list' }));
    expect(screen.queryByText('Emberfall')).toBeNull();
    cleanup();
    wrap(<GameSample data={SAMPLE_GAMES.mine} />);
    expect(screen.getByText('No games on your list yet.')).toBeTruthy();
  });

  it('asks the stores again only when old prices come into view, once, with the game numbers and nothing else', async () => {
    refreshArtifact.mockResolvedValue(answer(SAMPLE_GAMES.sale.games.map((g) => ({ id: g.id, title: g.title, stores: [{ store: 'New Store', price: 1.5, full: 20, url: 'https://store.example/' }] }))));
    wrap(<GameDealsCard data={real(90)} />, { compact: true });
    expect(refreshArtifact).not.toHaveBeenCalled();
    act(() => looks.forEach((look) => look(true)));
    expect(refreshArtifact).toHaveBeenCalledTimes(1);
    expect(refreshArtifact).toHaveBeenCalledWith('find_game_deals', { ids: SAMPLE_GAMES.sale.games.map((g) => g.id) });
    await waitFor(() => expect(screen.getAllByText('$1.50').length).toBeGreaterThan(0));
  });

  it('keeps the old prices and their time when the stores do not answer', async () => {
    refreshArtifact.mockRejectedValue(new Error('down'));
    wrap(<GameDealsCard data={real(90)} />, { compact: true });
    act(() => looks.forEach((look) => look(true)));
    await waitFor(() => expect(screen.getByText(/^The stores did not answer just now\. Prices from /)).toBeTruthy());
    expect(screen.getByText('$7.49')).toBeTruthy();
  });

  it('leaves fresh prices alone', () => {
    wrap(<GameDealsCard data={real(5)} />);
    act(() => looks.forEach((look) => look(true)));
    expect(refreshArtifact).not.toHaveBeenCalled();
  });

  it('says how far a wanted game is from its price, and when nobody has looked', () => {
    const wish = (over: Record<string, unknown>) => ({ id: 'w', game: '1', title: 'Emberfall', added: '2027-01-01', ...over }) as unknown as Parameters<typeof gapWords>[0];
    const seen = (price: number) => ({ on: '2027-01-05', price });
    expect(gapWords(wish({}))).toBe('Not checked yet');
    expect(gapWords(wish({ gone: true }))).toBe('No store sold it at the last check');
    expect(gapWords(wish({ seen: seen(12), target: 10 }))).toBe('$2.00 over your $10.00');
    expect(gapWords(wish({ seen: seen(10), target: 10 }))).toBe('Your price: $10.00');
    expect(listWords([])).toBe('No games on your list yet.');
    expect(listWords([wish({ seen: seen(12), target: 10 })])).toBe('None has reached your price yet.');
    expect(listWords([wish({})])).toBe('1 game on your list.');
  });

  it('lays new prices over the old and keeps what only the first answer had', () => {
    const [orbit] = SAMPLE_GAMES.sale.games;
    const [now] = withNewPrices([orbit], [{ id: orbit.id, title: orbit.title, stores: [], lowest: { price: 5 } }]);
    expect(now.stores).toEqual([]);
    expect(now.lowest).toEqual({ price: 5 });
    expect(now.players).toEqual(orbit.players);
    expect(withNewPrices([orbit], [])).toEqual([orbit]);
  });
});
