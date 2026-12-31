import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboard, listDashboards, updateDashboard } from '../../../services/customDashboards';
import { takeChatSeeds } from '../../../services/chatStorage';
import { OPENING_FILE_EVENT, type FileOpening } from '../../../services/reader/openFile';
import { readerStore } from '../../reader/readerStore';
import type { GalleryDemo } from '../ComponentGallery';
import { WidgetWall } from './WidgetWall';

const admin = vi.hoisted(() => ({ value: false }));
vi.mock('../../../hooks/useIsAdmin', () => ({ useIsAdmin: () => admin.value }));

/** An IntersectionObserver the test drives: `see` reports tiles as near the screen or gone. */
const observers: FakeObserver[] = [];
class FakeObserver {
  seen = new Set<Element>();
  constructor(private cb: IntersectionObserverCallback, public options: IntersectionObserverInit) {
    observers.push(this);
  }
  observe(el: Element) { this.seen.add(el); }
  unobserve(el: Element) { this.seen.delete(el); }
  disconnect() { this.seen.clear(); }
  report(els: Element[], isIntersecting: boolean) {
    this.cb(els.map((target) => ({ target, isIntersecting, boundingClientRect: target.getBoundingClientRect() }) as IntersectionObserverEntry), this as unknown as IntersectionObserver);
  }
}
const [near, far] = ['400px 0px', '2000px 0px'].map((margin) => () => observers.find((o) => o.options.rootMargin === margin)!);

const mounts = vi.fn();
/** Set to make every widget cost this many ms to mount. */
let cost = 0;
const Card: React.FC<{ name: string }> = ({ name }) => {
  React.useLayoutEffect(() => {
    mounts(name);
    const until = performance.now() + cost;
    while (performance.now() < until);
  }, [name]);
  return <button type="button">{`Inside ${name}`}</button>;
};
const demo = (type: string, over: Partial<GalleryDemo> = {}): GalleryDemo => ({ title: type, type, node: <Card name={type} />, ...over });
const DEMOS: GalleryDemo[] = [
  demo('stock_quote'), demo('portfolio'), demo('ticker_tape'), demo('weather'), demo('itinerary'), demo('map'), demo('quiz'),
  demo('calendar_event_draft'), demo('stock_quote', { title: 'A settled state', state: true })
];
const tile = (id: string) => document.querySelector(`[data-widget-tile="${id}"]`)!;
const nextFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

beforeEach(() => {
  observers.length = 0;
  mounts.mockClear();
  cost = 0;
  admin.value = false;
  localStorage.clear();
  sessionStorage.clear();
  takeChatSeeds();
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

describe('the wall opens light', () => {
  it('mounts nothing until a tile is near, spreads heavy widgets over frames, and lets go of the far ones', async () => {
    cost = 12;
    render(<WidgetWall demos={DEMOS} />);
    expect(document.querySelectorAll('[data-widget-tile]').length).toBe(8);
    expect(mounts).not.toHaveBeenCalled();

    act(() => near().report([tile('stock_quote'), tile('portfolio')], true));
    expect(mounts).toHaveBeenCalledTimes(1);
    await nextFrame();
    expect(mounts).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('[data-widget-tile-ready]')).toHaveLength(2);

    // Off the screen but still close: it stays. Far away: it goes, and its frame keeps the place.
    act(() => near().report([tile('portfolio')], false));
    expect(screen.queryByText('Inside portfolio')).not.toBeNull();
    act(() => far().report([tile('portfolio')], false));
    expect(screen.queryByText('Inside portfolio')).toBeNull();
    expect(tile('portfolio')).toBeInTheDocument();
  });

  it('takes light widgets together in one frame', () => {
    render(<WidgetWall demos={DEMOS} />);
    act(() => near().report([tile('quiz')], true));
    act(() => near().report([tile('stock_quote')], true));
    expect(mounts).toHaveBeenCalledTimes(2);
  });

  it('shows what is on screen without waiting for the observer', async () => {
    const box = (top: number) => ({ top, bottom: top + 200, left: 0, right: 300, width: 300, height: 200, x: 0, y: top, toJSON: () => ({}) });
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.getAttribute('data-widget-tile') === 'stock_quote' ? box(100) : box(5000);
    });
    render(<WidgetWall demos={DEMOS} />);
    await act(async () => {});
    expect(mounts.mock.calls).toEqual([['stock_quote']]);
    rect.mockRestore();
  });

  it('skips a tile that scrolled past before its turn', async () => {
    cost = 12;
    render(<WidgetWall demos={DEMOS} />);
    act(() => near().report([tile('stock_quote'), tile('portfolio')], true));
    const waiting = mounts.mock.calls[0][0] === 'stock_quote' ? 'portfolio' : 'stock_quote';
    act(() => near().report([tile(waiting)], false));
    await nextFrame();
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('keeps a tile’s widget out of reach: a picture until it is opened', () => {
    render(<WidgetWall demos={DEMOS} />);
    act(() => near().report([tile('quiz')], true));
    expect(screen.getByText('Inside quiz').closest('[inert]')).not.toBeNull();
    expect(within(tile('quiz') as HTMLElement).getByText('Sample')).toBeInTheDocument();
  });
});

describe('finding a widget', () => {
  it('filters by need and by words, and says how many it found', async () => {
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('radio', { name: /^Travel/ }));
    expect([...document.querySelectorAll('[data-widget-tile]')].map((t) => t.getAttribute('data-widget-tile'))).toEqual(['itinerary', 'weather', 'map']);
    fireEvent.click(screen.getByRole('radio', { name: /^All/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search widgets' }), { target: { value: 'photosynthesis' } });
    await waitFor(() => expect(document.querySelectorAll('[data-widget-tile]')).toHaveLength(1));
    expect(screen.getByText('1 widget for photosynthesis')).toBeInTheDocument();
  });

  it('offers to ask for what is not there', async () => {
    const onTry = vi.fn();
    render(<WidgetWall demos={DEMOS} onTry={onTry} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'horoscope' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for it in chat' }));
    expect(onTry).toHaveBeenCalledWith('Make me a widget for horoscope');
  });
});

describe('the detail view', () => {
  it('fills the message box and never sends', () => {
    const sent = vi.fn();
    window.addEventListener('dreamstream:send', sent);
    const onTry = vi.fn();
    render(<WidgetWall demos={DEMOS} onTry={onTry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiz' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Quiz' })).getByRole('button', { name: 'Try it' }));
    expect(onTry).toHaveBeenCalledExactlyOnceWith('Quiz me on photosynthesis');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    window.removeEventListener('dreamstream:send', sent);
  });

  it('leaves the prompt for the next open chat when nobody takes it, and closes what holds it', () => {
    const onLeave = vi.fn();
    render(<WidgetWall demos={DEMOS} onLeave={onLeave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Weather' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try it' }));
    expect(takeChatSeeds()).toEqual(["What's the weather in New York?"]);
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('stops a sample from answering in the chat behind it, only while it is open', () => {
    const sent = vi.fn();
    window.addEventListener('dreamstream:send', sent);
    const send = () => act(() => { window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text: 'hi' } })); });
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open A day out' }));
    send();
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText(/nothing was sent/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    send();
    expect(sent).toHaveBeenCalledOnce();
    window.removeEventListener('dreamstream:send', sent);
  });

  it('says that a sample file was not put into the message, instead of doing nothing', () => {
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiz' }));
    act(() => void window.dispatchEvent(new CustomEvent('dreamstream:attach', { detail: { name: 'costs.xlsx', dataUrl: 'data:,' } })));
    const said = screen.getByRole('status');
    expect(said).toHaveTextContent('nothing was added to your message');
    // Beside Try it, which is always in sight, and not at the end of a card taller than the window.
    expect(said.closest('[data-widget-detail]')).toBeNull();
  });

  it('makes room for a file opened from the example, and is back when the file is closed', () => {
    const gone = readerStore.listen();
    const sent = vi.fn();
    window.addEventListener('dreamstream:send', sent);
    const opening: FileOpening = { id: 'o1', request: { name: 'tides.pdf', source: { from: 'bytes' } }, state: () => ({ at: 'fetching', done: null }), subscribe: () => () => undefined, stop: () => undefined, again: () => undefined };
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiz' }));
    act(() => void window.dispatchEvent(new CustomEvent(OPENING_FILE_EVENT, { detail: opening, cancelable: true })));
    expect(screen.queryByRole('dialog')).toBeNull();
    // What the person asks about the file is meant: the sample no longer holds it back.
    act(() => void window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text: 'hi' } })));
    expect(sent).toHaveBeenCalledOnce();
    act(() => readerStore.close());
    expect(screen.getByRole('dialog', { name: 'Quiz' })).toBeInTheDocument();
    window.removeEventListener('dreamstream:send', sent);
    act(() => gone());
  });

  it('only shows a card whose buttons would write to a calendar', () => {
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open New calendar event' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Inside calendar_event_draft').closest('[inert]')).not.toBeNull();
    expect(within(dialog).getByText(/switched off/)).toBeInTheDocument();
  });

  it('steps through the widgets in the order on screen', () => {
    render(<WidgetWall demos={DEMOS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Stock price' }));
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Your holdings' }));
    expect(screen.getByRole('dialog', { name: 'Your holdings' })).toBeInTheDocument();
  });

  it('starts the keyboard on the panel, never on a button inside the sample, and keeps it there at the ends', () => {
    render(<WidgetWall demos={DEMOS.slice(0, 2)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Stock price' }));
    expect(screen.getByRole('dialog')).toHaveFocus();
    const next = screen.getByRole('button', { name: 'Next: Your holdings' });
    next.focus();
    fireEvent.click(next);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('dialog', { name: 'Your holdings' })).toHaveFocus();
  });
});

describe('Add to dashboard', () => {
  const openForm = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Open ${label}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to dashboard' }));
  };

  it('adds a live tile to the chosen board, and Undo takes it off again', () => {
    const board = createDashboard('My day');
    render(<WidgetWall demos={DEMOS} />);
    openForm('Weather');
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Lisbon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText(/Added to My day/)).toBeInTheDocument();
    const tiles = () => listDashboards().find((b) => b.id === board.id)!.tiles;
    expect(tiles()).toMatchObject([{ tool: 'get_weather', args: { location: 'Lisbon' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(tiles()).toEqual([]);
  });

  it('says why when a board already has it, and never picks a locked board', () => {
    const locked = createDashboard('Locked one');
    updateDashboard(locked.id, { locked: true });
    createDashboard('Open one', undefined, [{ tool: 'get_weather', args: { location: 'New York' }, density: 'detailed' }]);
    render(<WidgetWall demos={DEMOS} />);
    openForm('Weather');
    expect(screen.getByLabelText('Dashboard')).toHaveDisplayValue('Open one');
    expect(screen.getByRole('option', { name: 'Locked one (locked)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Open one already has this one.');
  });

  it('makes a board when there is none, and is not offered for a widget a board cannot run', () => {
    render(<WidgetWall demos={DEMOS} />);
    openForm('Stock price');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(listDashboards()).toMatchObject([{ name: 'My dashboard', tiles: [{ tool: 'get_stock' }] }]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(listDashboards()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Quiz' }));
    expect(screen.queryByRole('button', { name: 'Add to dashboard' })).toBeNull();
  });
});

describe('the Gallery page', () => {
  it('shows the Developer switch to admins only', async () => {
    const { GalleryStudio } = await import('../GalleryStudio');
    const { unmount } = render(<GalleryStudio />);
    expect(screen.queryByRole('switch')).toBeNull();
    unmount();
    admin.value = true;
    render(<GalleryStudio />);
    fireEvent.click(screen.getByRole('switch', { name: 'Developer view' }));
    expect(await screen.findByRole('button', { name: 'Spec' }, { timeout: 15_000 })).toBeInTheDocument();
  }, 30_000);
});
