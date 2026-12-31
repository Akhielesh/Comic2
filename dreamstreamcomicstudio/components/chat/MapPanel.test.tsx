import { box, coarse, countMaps, pinNamed } from './map/testMap';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import type { MapArtifact } from '../../apiTypes';
import { InlineMap } from './artifacts/InlineMap';
import { MapArtifactCard } from './artifacts/MapArtifactCard';
import { DensityProvider } from './artifacts/kit';
import MapPanel from './MapPanel';

let maps: () => number;
const leaflets: L.Map[] = [];
vi.setConfig({ testTimeout: 30_000 });
beforeAll(async () => {
  maps = await countMaps();
  await import('./map/MapCanvas');
  L.Map.addInitHook(function (this: L.Map) {
    leaflets.push(this);
  });
}, 120_000);
beforeEach(() => {
  box.width = 800;
  box.height = 400;
  coarse.on = false;
});
afterEach(cleanup);

const paris: MapArtifact = {
  title: 'A day in Paris',
  markers: [
    { lat: 48.8584, lng: 2.2945, label: '1. Eiffel Tower', category: 'sight', description: 'Start' },
    { lat: 48.8606, lng: 2.3376, label: '2. Louvre', category: 'sight', description: 'Afternoon' },
    { lat: 48.8567, lng: 2.3508, label: '3. Hôtel in Le Marais', category: 'hotel', description: 'Check-in 15:00' }
  ],
  route: [{ lat: 48.8584, lng: 2.2945 }, { lat: 48.8606, lng: 2.3376 }, { lat: 48.8567, lng: 2.3508 }],
  routeInfo: { mode: 'walk' }
};
const ready = async () => {
  await waitFor(() => expect(document.querySelector('.leaflet-container')).toBeTruthy(), { timeout: 15_000 });
  return leaflets.at(-1)!;
};
const press = async (el: HTMLElement) => {
  await act(async () => fireEvent.click(el));
};

describe('MapPanel', () => {
  it('says a distance, that it is a straight line, and no travel time', async () => {
    render(<MapPanel data={paris} height={320} />);
    await ready();
    expect(screen.getByText(/^4\.\d km in a straight line from stop to stop$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d+ ?(min|h)\b/);
    expect(screen.getByRole('link', { name: 'Open the route in Google Maps' }).getAttribute('href')).toContain('travelmode=walking');
  });

  it('opens a place with words, not markup, and where to open it', async () => {
    render(<MapPanel data={{ ...paris, markers: [{ ...paris.markers[0], description: '<b onclick="x()">Start</b>' }, ...paris.markers.slice(1)] }} height={320} />);
    await ready();
    await press(pinNamed(/^Stop 1, Eiffel Tower/)!);
    const place = within(document.querySelector<HTMLElement>('.leaflet-popup')!);
    expect(place.getByText('<b onclick="x()">Start</b>')).toBeTruthy();
    expect(place.getByRole('link', { name: 'Google Maps' }).getAttribute('href')).toBe('https://www.google.com/maps/search/?api=1&query=48.8584%2C2.2945');
    await press(pinNamed(/^Stop 2, Louvre/)!);
    expect(document.querySelectorAll('.leaflet-popup')).toHaveLength(1);
    expect(screen.getByText(/km from Eiffel Tower in a straight line/)).toBeTruthy();
  });

  it('keeps the map, the view and the open place when the data changes', async () => {
    const before = maps();
    const { rerender } = render(<MapPanel data={paris} height={320} />);
    const map = await ready();
    await press(pinNamed(/Louvre/)!);
    const popup = document.querySelector('.leaflet-popup');
    await act(async () => {
      map.fire('dragstart');
      map.setView([48.862, 2.33], 14, { animate: false });
    });
    rerender(<MapPanel data={{ ...paris, markers: [...paris.markers, { lat: 48.8867, lng: 2.3431, label: '4. Sacré-Cœur' }] }} height={320} />);
    await waitFor(() => expect(pinNamed(/Sacré-Cœur/)).toBeTruthy());
    expect(maps()).toBe(before + 1);
    expect(map.getZoom()).toBe(14);
    expect(map.getCenter().lat).toBeCloseTo(48.862, 3);
    expect(document.querySelector('.leaflet-popup')).toBe(popup);
    // Places somewhere else entirely are gone to, or the map would show none of them.
    rerender(<MapPanel data={{ markers: [{ lat: 40.7, lng: -74, label: 'New York' }] }} height={320} />);
    await waitFor(() => expect(map.getCenter().lng).toBeCloseTo(-74, 0));
  });

  it('lets the page scroll: a wheel is the page, Ctrl and a wheel is the map', async () => {
    render(<MapPanel data={paris} height={320} />);
    const map = await ready();
    const el = map.getContainer();
    const plain = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    await act(async () => void el.dispatchEvent(plain));
    expect(plain.defaultPrevented).toBe(false);
    expect(screen.getByText(/and scroll to zoom$/)).toBeTruthy();
    const withCtrl = new WheelEvent('wheel', { deltaY: 40, ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => void el.dispatchEvent(withCtrl));
    expect(withCtrl.defaultPrevented).toBe(true);
  });

  it('leaves one finger to the page and says what two fingers do', async () => {
    render(<MapPanel data={paris} height={320} />);
    const map = await ready();
    const el = map.getContainer();
    const at = (clientX: number, clientY: number) => ({ clientX, clientY, identifier: 0, target: el });
    await act(async () => {
      fireEvent.pointerDown(el, { pointerType: 'touch' });
      fireEvent.touchStart(el, { touches: [at(100, 100)] });
    });
    const move = fireEvent.touchMove(el, { touches: [at(160, 104)] });
    expect(move).toBe(true);
    expect(await screen.findByText('Use two fingers to move the map')).toBeTruthy();
    expect(fireEvent.touchMove(el, { touches: [at(160, 104), at(200, 104)] })).toBe(false);
    expect(el.classList.contains('ds-map-shared')).toBe(true);
  });

  it('brings a place into sight when a keyboard comes to it', async () => {
    render(<MapPanel data={paris} height={320} />);
    const map = await ready();
    await act(async () => {
      map.fire('dragstart');
      map.setView([48.8584, 2.2945], 15, { animate: false });
    });
    const far = pinNamed(/Le Marais/)!;
    expect(map.getBounds().contains([48.8567, 2.3508])).toBe(false);
    // jsdom cannot tell a keyboard's focus from a mouse's.
    far.matches = (what: string) => what === ':focus-visible' || Element.prototype.matches.call(far, what);
    await act(async () => far.focus());
    expect(map.getBounds().contains([48.8567, 2.3508])).toBe(true);
    // Clear of the edge, with room for the pin itself (the map rounds to whole pixels).
    expect(map.latLngToContainerPoint([48.8567, 2.3508]).x).toBeLessThan(800 - 40);
  });

  it('has a legend that is also the filter', async () => {
    render(<MapPanel height={320} data={{ markers: [['A', 'cafe', 48.85], ['B', 'cafe', 48.86], ['C', 'bar', 48.87], ['D', 'bar', 48.88]].map(([label, category, lat]) => ({ label: String(label), category: String(category), lat: Number(lat), lng: 2.3 })) }} />);
    await ready();
    await press(screen.getByRole('button', { name: /^Cafés ?2$/ }));
    expect(screen.getByRole('button', { name: /^Cafés ?2$/ }).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelectorAll('.ds-pin-dot')).toHaveLength(2);
    await press(screen.getByRole('button', { name: /^Cafés ?2$/ }));
    expect(document.querySelectorAll('.ds-pin-dot')).toHaveLength(0);
  });

  it('says where the person is only after they ask, and why not when it cannot', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 48.85, longitude: 2.29, accuracy: 30 } } as GeolocationPosition));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    render(<MapPanel data={paris} height={320} />);
    await ready();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await press(screen.getByRole('button', { name: 'Show where I am' }));
    expect(screen.getByRole('status').textContent).toMatch(/^You are .* from Eiffel Tower in a straight line\.$/);
    getCurrentPosition.mockImplementationOnce(((_: unknown, no: PositionErrorCallback) => no({ code: 1 } as GeolocationPositionError)) as never);
    await press(screen.getByRole('button', { name: 'Show where I am' }));
    expect(screen.getByRole('status').textContent).toContain('did not share where you are');
  });

  it('draws every leg of a way over the date line between its own pins', async () => {
    const stops = [{ lat: -37.01, lng: 174.79, label: 'Auckland' }, { lat: -33.39, lng: -70.79, label: 'Santiago' }, { lat: -12.02, lng: -77.11, label: 'Lima' }];
    render(<MapPanel data={{ title: 'Over the Pacific', markers: stops, segments: [{ points: stops.slice(0, 2), arc: true }, { points: stops.slice(1), arc: true }] }} height={320} />);
    const map = await ready();
    const ends = () => {
      const out: number[][] = [];
      map.eachLayer((l) => {
        const way = l instanceof L.Polyline ? (l.getLatLngs() as L.LatLng[]) : [];
        if (way.length > 1) out.push([Math.round(way[0].lng), Math.round(way.at(-1)!.lng)]);
      });
      return out;
    };
    // Each line is there twice: itself, and the light edge under it.
    await waitFor(() => expect(ends()).toEqual([[175, 289], [175, 289], [289, 283], [289, 283]]));
    const pins: number[] = [];
    map.eachLayer((l) => void (l instanceof L.Marker && pins.push(Math.round(l.getLatLng().lng))));
    expect(pins.sort()).toEqual([175, 283, 289]);
    expect(map.getBounds().contains([-33.39, 289.21])).toBe(true);
  });

  it('shows nothing for a map without places', () => {
    const { container } = render(<MapPanel data={{ markers: [{ lat: Number.NaN, lng: 2, label: 'x' }] }} height={200} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('InlineMap', () => {
  it('has one live map: the larger one while it is open', async () => {
    render(<InlineMap data={paris} height={220} />);
    await ready();
    await press(screen.getByRole('button', { name: 'Open the map full screen' }));
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'A day in Paris' })).getByRole('region', { name: /^Map of A day in Paris/ })).toBeTruthy());
    expect(document.querySelectorAll('.leaflet-container')).toHaveLength(1);
    await press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.querySelectorAll('.leaflet-container')).toHaveLength(1));
  });
});

describe('MapArtifactCard', () => {
  const city: MapArtifact = { markers: [{ lat: 48.8584, lng: 2.2945, label: 'Eiffel Tower, Paris' }, { lat: 48.8606, lng: 2.3376, label: 'Louvre, Paris' }] };
  it('in an answer: the area, how far apart, and the names on the pins', async () => {
    render(<DensityProvider value="compact"><MapArtifactCard data={city} /></DensityProvider>);
    await ready();
    expect(screen.getByRole('heading', { name: 'Paris' })).toBeTruthy();
    expect(screen.getByText('2 places, 3.2 km apart in a straight line')).toBeTruthy();
    await waitFor(() => expect([...document.querySelectorAll('.ds-pin-name')].map((n) => n.textContent)).toEqual(['Eiffel Tower', 'Louvre']));
  });
  it('in full: a list that points at its pins', async () => {
    render(<DensityProvider value="detailed"><MapArtifactCard data={paris} /></DensityProvider>);
    await ready();
    const row = screen.getByRole('button', { name: /Louvre.*from the stop before/ });
    await act(async () => fireEvent.mouseEnter(row));
    await waitFor(() => expect(pinNamed(/Louvre/)!.querySelector('[data-on]')).toBeTruthy());
    await press(row);
    expect(row.getAttribute('aria-pressed')).toBe('true');
    expect(within(document.querySelector<HTMLElement>('.leaflet-popup')!).getByText('Afternoon')).toBeTruthy();
  });
});
