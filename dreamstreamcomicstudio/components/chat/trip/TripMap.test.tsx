import { box, countMaps, pinNamed } from '../map/testMap';
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { firstWhen, tripView } from '../../../shared/trip/when';
import { WidgetViewProvider } from '../artifacts/kit/viewState';
import { TripMap } from './TripMap';

let maps: () => number;
vi.setConfig({ testTimeout: 30_000 });
beforeAll(async () => {
  maps = await countMaps();
  await import('../map/MapCanvas');
}, 120_000);
beforeEach(() => {
  box.width = 800;
});
afterEach(cleanup);

const onFocusItem = vi.fn();
const Board: React.FC<{ board: TripBoardData; editable?: boolean; focus?: string | null }> = ({ board, editable = true, focus }) => {
  const [when, setWhen] = useState<TripWhen>(firstWhen(board.brief));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  return (
    <WidgetViewProvider>
      <button type="button" onClick={() => setWhen({ start: '2027-04-23', nights: when.nights })}>April</button>
      <button type="button" onClick={() => setHidden(new Set(['sight-1']))}>Put the tower away</button>
      <TripMap board={board} view={tripView(board, when)} mode="card" focused={focus} onFocusItem={onFocusItem} edits={{ picked, hidden, notes: {}, ...(editable ? { pick: (k: string) => setPicked(new Set([k])) } : {}) }} />
    </WidgetViewProvider>
  );
};
const open = async (props: Partial<React.ComponentProps<typeof Board>> = {}) => {
  const out = render(<Board board={sampleTripBoard()} {...props} />);
  await waitFor(() => expect(document.querySelector('.leaflet-container')).toBeTruthy(), { timeout: 15_000 });
  return out;
};
const goTo = async (name: string | RegExp) => {
  await act(async () => fireEvent.click(screen.getByRole('radio', { name })));
};
const press = async (el: HTMLElement) => {
  await act(async () => fireEvent.click(el));
};

describe('TripMap', () => {
  it('shows the towns from far away, with what the board has in each', async () => {
    await open();
    await waitFor(() => expect(pinNamed(/^Lisbon, 3 nights, 4 places, zoom in/)).toBeTruthy());
    expect(pinNamed(/^Porto, 2 nights, 2 places/)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Sights 3' })).toBeTruthy();
  });

  it('steps to a day: its stops carry the numbers of the plan, with the measured time between them', async () => {
    await open();
    await goTo('Days');
    await goTo('Day 2');
    await waitFor(() => expect(pinNamed(/^Stop 1, Belém Tower, sight, day 2/)).toBeTruthy());
    expect(pinNamed(/^Stop 2, Sample vegetarian kitchen/)).toBeTruthy();
    expect(screen.getByText('Measured between stops: 18 min, 7.4 km. The dashed line only joins the stops.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open this day in Google Maps/ }).getAttribute('href')).toContain('/maps/dir/');
    await press(screen.getByRole('button', { name: 'Day after' }));
    expect(screen.getByText('Sintra', { selector: 'p span' })).toBeTruthy();
  });

  it('opens a place in full, and keeps it open on the same map while the dates move', async () => {
    const before = maps();
    await open();
    await goTo('Days');
    await goTo('Day 2');
    await press(await waitFor(() => pinNamed('Belém Tower')!));
    const popup = document.querySelector<HTMLElement>('.leaflet-popup')!;
    const place = within(popup);
    expect(place.getByText('A river fort from the 1500s', { exact: false })).toBeTruthy();
    expect(place.getByText('€8')).toBeTruthy();
    expect(place.getByText(/^reported|, reported/)).toBeTruthy();
    expect(place.getByText('Takes about 1 h')).toBeTruthy();
    expect(place.getByText(/from Sample guesthouse in Alfama in a straight line/)).toBeTruthy();
    expect(place.getByRole('link', { name: /Apple Maps/ }).getAttribute('rel')).toBe('noopener noreferrer');
    await press(screen.getByRole('button', { name: 'April' }));
    expect(document.querySelector('.leaflet-popup')).toBe(popup);
    expect(maps()).toBe(before + 1);
  });

  it('picks a place from its popup, and the pin says so', async () => {
    await open();
    await goTo('Stays 1');
    await press(await waitFor(() => pinNamed('Sample guesthouse')!));
    await press(screen.getByRole('button', { name: 'Pick: Sample guesthouse in Alfama' }));
    expect(screen.getByRole('button', { name: 'Picked: Sample guesthouse in Alfama' }).getAttribute('aria-pressed')).toBe('true');
    expect(pinNamed(/Sample guesthouse in Alfama.*picked/)).toBeTruthy();
  });

  it('cannot be changed when the board cannot', async () => {
    await open({ editable: false });
    await goTo('Stays 1');
    await press(await waitFor(() => pinNamed('Sample guesthouse')!));
    expect(screen.queryByRole('button', { name: /^Pick/ })).toBeNull();
  });

  it('shares what is looked at with the lists, both ways', async () => {
    const { rerender } = await open();
    await goTo('Days');
    await goTo('Day 2');
    const pin = await waitFor(() => pinNamed('Belém Tower')!);
    await act(async () => fireEvent.mouseOver(pin));
    expect(onFocusItem).toHaveBeenLastCalledWith('sight-1');
    await act(async () => fireEvent.mouseOut(pin));
    expect(onFocusItem).toHaveBeenLastCalledWith(null);
    // The list may name the plan's own line; the pin of the place it is about answers.
    rerender(<Board board={sampleTripBoard()} focus="d2-1" />);
    await waitFor(() => expect(pinNamed('Belém Tower')!.querySelector('[data-on]')).toBeTruthy());
  });

  it('is worked with the keyboard: Enter opens a pin, Esc closes it and goes back to the pin', async () => {
    await open();
    await goTo('Days');
    await goTo('Day 2');
    const pin = await waitFor(() => pinNamed('Belém Tower')!);
    expect(pin.tabIndex).toBe(0);
    expect(pin.getAttribute('role')).toBe('button');
    await act(async () => {
      pin.focus();
      fireEvent.keyDown(pin, { key: 'Enter' });
    });
    const details = screen.getByRole('group', { name: 'Belém Tower' });
    expect(document.activeElement).toBe(details);
    expect(pin.getAttribute('aria-expanded')).toBe('true');
    await act(async () => fireEvent.keyDown(details, { key: 'Escape' }));
    expect(document.querySelector('.leaflet-popup')).toBeNull();
    expect(document.activeElement).toBe(pin);
  });

  it('numbers the rest again when a stop is put away, and closes it', async () => {
    await open();
    await goTo('Days');
    await goTo('Day 2');
    await press(await waitFor(() => pinNamed('Belém Tower')!));
    await press(screen.getByRole('button', { name: 'Put the tower away' }));
    expect(document.querySelector('.leaflet-popup')).toBeNull();
    expect(pinNamed(/^Stop 1, Sample vegetarian kitchen/)).toBeTruthy();
  });

  it('goes back to the pin when the place under a narrow map is closed, with Esc or with its button', async () => {
    box.width = 340;
    await open();
    await goTo('Stays 1');
    const pin = await waitFor(() => pinNamed('Sample guesthouse')!);
    const enter = () => act(async () => { pin.focus(); fireEvent.keyDown(pin, { key: 'Enter' }); });
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    await enter();
    const details = () => screen.queryByRole('group', { name: /^Sample guesthouse/ });
    await waitFor(() => expect(document.activeElement).toBe(details()));
    // It opens past the edge of a small screen more often than not.
    expect(seen.mock.contexts).toContain(details());
    await act(async () => fireEvent.keyDown(details()!, { key: 'Escape' }));
    expect(details()).toBeNull();
    expect(document.activeElement).toBe(pin);
    await enter();
    const shut = within(details()!).getByRole('button', { name: /^Close Sample guesthouse/ });
    shut.focus();
    await press(shut);
    expect(details()).toBeNull();
    expect(document.activeElement).toBe(pin);
  });

  it('opens a place under a narrow map instead of over it', async () => {
    box.width = 340;
    await open();
    await goTo('Stays 1');
    await press(await waitFor(() => pinNamed('Sample guesthouse')!));
    expect(document.querySelector('.leaflet-popup')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Sample guesthouse in Alfama' })).getByText('Breakfast can be made without eggs', { exact: false })).toBeTruthy();
  });

  it('is one map at a time: full screen takes over and gives back', async () => {
    await open();
    await press(screen.getByRole('button', { name: 'Open the map full screen' }));
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Lisbon and Porto' })).getByRole('region', { name: /^Map of/ })).toBeTruthy());
    expect(document.querySelectorAll('.leaflet-container')).toHaveLength(1);
    // Beside it, every place of the layer by town.
    expect(within(screen.getByRole('complementary')).getByRole('button', { name: /Belém Tower/ })).toBeTruthy();
    await press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.querySelectorAll('.leaflet-container')).toHaveLength(1);
    // The map was taken down and drawn again, and the keyboard is back where it was.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open the map full screen' })));
  });

  it('never reads a name as markup', async () => {
    const board = sampleTripBoard();
    board.stays[0].name = '<img src=x onerror=alert(1)> Inn';
    await open({ board });
    await goTo('Stays 1');
    await press(await waitFor(() => pinNamed('Inn')!));
    expect(document.querySelector('.leaflet-popup img')).toBeNull();
    expect(within(document.querySelector<HTMLElement>('.leaflet-popup')!).getByText('<img src=x onerror=alert(1)> Inn')).toBeTruthy();
  });

  it('says no more of a kitchen than is known, and nothing of a diet nobody has', async () => {
    const kitchen = async (change: (b: TripBoardData) => void) => {
      const board = sampleTripBoard();
      change(board);
      const { unmount } = await open({ board });
      await goTo('Days');
      await goTo('Day 2');
      await press(await waitFor(() => pinNamed(/Sample vegetarian kitchen/)!));
      const said = document.querySelector('.leaflet-popup')!.textContent!;
      await goTo(/^All \d/);
      const note = document.body.textContent!;
      unmount();
      return { said, note };
    };
    const asked = await kitchen(() => undefined);
    expect(asked.said).toContain('The whole kitchen fits your diet');
    // A page may have said something about it, only not enough: "says nothing" would be wrong.
    expect(asked.note).toContain('An outlined kitchen is not known to fit your diet: ask first.');
    const none = await kitchen((b) => { b.brief.diet = []; delete b.brief.dietNote; b.food.forEach((f) => { f.match = 'all'; delete f.matchWhy; }); });
    expect(none.said).not.toMatch(/diet/i);
    expect(none.note).not.toMatch(/diet/i);
  });

  it('names what it could not place', async () => {
    const board = sampleTripBoard();
    delete board.sights[1].lat;
    await open({ board });
    expect(screen.getByText(/Not on the map, no position found: Sintra\./)).toBeTruthy();
  });
});
