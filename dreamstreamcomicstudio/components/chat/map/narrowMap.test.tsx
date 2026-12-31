// A map as wide as a phone: every town keeps its name, a time on a line stays clear of the buttons and the edges, and
// the line with the map's authors is always free.
import { box, coarse } from './testMap';
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type L from 'leaflet';

const basemap = vi.hoisted(() => ({ say: null as ((missing: boolean) => void) | null }));
vi.mock('../../../services/basemap', async (load) => ({
  ...(await load<typeof import('../../../services/basemap')>()),
  addBasemap: (_L: unknown, _map: unknown, { onMissing }: { onMissing?: (missing: boolean) => void } = {}) => {
    basemap.say = onMissing ?? null;
    return () => undefined;
  }
}));

import { MapNotice } from '../artifacts/kit/MapNotice';
import MapCanvas from './MapCanvas';
import type { MapLine, MapPin } from './pins';

vi.setConfig({ testTimeout: 30_000 });
const TOWNS: [string, number, number, string][] = [['Seoul', 37.57, 126.98, '3 nights'], ['Busan', 35.18, 129.08, '2 nights'], ['Osaka', 34.69, 135.5, '2 nights'], ['Kyoto', 35.01, 135.77, '3 nights'], ['Tokyo', 35.68, 139.69, '4 nights']];
const KINDS = ['hotel', 'food', 'sight'] as const;
const pins: MapPin[] = [
  ...TOWNS.map(([name, lat, lng, note]): MapPin => ({ key: `town:${name}`, name, lat, lng, note, kind: 'town', town: true })),
  ...TOWNS.flatMap(([name, lat, lng]) => KINDS.map((kind, i): MapPin => ({ key: `${name}-${kind}`, name: `${name} ${kind}`, lat: lat + 0.01 * (i + 1), lng, kind })))
];
const lines: MapLine[] = TOWNS.slice(1).map(([name, lat, lng], i) => ({ key: `to-${name}`, note: '2 h 15 min', points: [{ lat: TOWNS[i][1], lng: TOWNS[i][2] }, { lat, lng }] }) as MapLine);
const frame = { key: 'all', points: TOWNS.map(([, lat, lng]) => ({ lat, lng })) };

interface Box { x: number; y: number; w: number; h: number }
const cross = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('a map as wide as a phone', () => {
  let map: L.Map | null = null;
  const show = async (what: { pins: MapPin[]; lines: MapLine[]; frame: typeof frame } = { pins, lines, frame }) => {
    render(
      <div className="relative">
        <MapCanvas label="Map" {...what} onExpand={() => undefined} onMap={(m) => { map = m; }} />
      </div>
    );
    await waitFor(() => expect(document.querySelectorAll('.ds-town').length).toBeGreaterThan(0));
  };
  const written = () => [...document.querySelectorAll('.ds-town-tag b')].map((b) => b.textContent).sort();
  /** Where the times stand, from where the map put them. */
  const times = (): Box[] => [...document.querySelectorAll<HTMLElement>('.ds-way-note')].map((el) => {
    const mark = el.closest<HTMLElement & { _leaflet_pos?: { x: number; y: number } }>('.ds-map-mark')!;
    const { x, y } = map!.layerPointToContainerPoint(mark._leaflet_pos! as never);
    const w = el.textContent!.length * 6.6 + 34;
    return { x: x - w / 2, y: y - 12, w, h: 24 };
  });

  beforeEach(() => {
    [box.width, box.height] = [340, 300];
    coarse.on = true;
  });
  afterEach(() => {
    cleanup();
    [box.width, box.height] = [800, 400];
    coarse.on = false;
  });

  it('writes the name of every town, and what is in it only where that costs no other town its name', async () => {
    await show();
    expect(written()).toEqual(['Busan', 'Kyoto', 'Osaka', 'Seoul', 'Tokyo']);
    cleanup();
    box.width = 1400;
    box.height = 700;
    await show();
    expect(written()).toHaveLength(5);
    expect(document.querySelectorAll('.ds-town-tag i').length).toBeGreaterThan(2);
  });

  it('keeps the times on the lines clear of the buttons, the edges and the credit, wherever the map is moved', async () => {
    const ends = pins.filter((p) => p.name === 'Seoul' || p.name === 'Kyoto');
    await show({ pins: ends, lines: [{ key: 'way', note: '2 h 15 min', points: ends }], frame: { key: 'two', points: ends } });
    await waitFor(() => expect(times()).toHaveLength(1));
    const buttons = { x: 340 - 148, y: 0, w: 148, h: 58 };
    let shown = 0;
    // From the middle to under the buttons, to an edge and to the credit, one after the other.
    for (const [dx, dy] of [[0, 0], [-60, 110], [60, -110], [140, 0], [-140, 0], [0, -130], [0, 20], [-150, 240]]) {
      await act(async () => { map!.panBy([dx, dy], { animate: false }); });
      for (const t of times()) {
        const where = JSON.stringify({ dx, dy, t });
        expect(cross(t, buttons), where).toBe(false);
        if (t.x > 340 || t.y > 300 || t.x + t.w < 0 || t.y + t.h < 0) continue;
        shown += 1;
        expect(t.x >= 0 && t.y >= 0 && t.x + t.w <= 340 && t.y + t.h <= 300 - 18, where).toBe(true);
      }
    }
    expect(shown).toBeGreaterThan(3);
  });

  it('moves the names out from under the word that the street map is missing, which leaves the credit free', async () => {
    await show();
    await act(async () => basemap.say!(true));
    expect(document.querySelector('.ds-map')!.hasAttribute('data-bare')).toBe(true);
    expect(written()).toHaveLength(5);
    // The frame counts the word too: no town lies under it.
    for (const [name, lat, lng] of TOWNS) expect(map!.latLngToContainerPoint([lat, lng]).y, name).toBeLessThan(300 - 82);
    render(<MapNotice href="https://maps.example/" />);
    // One line of 18 px is the credit's.
    expect(document.querySelector('[role="status"].absolute.bottom-6')).toHaveTextContent("The street map isn't loading.");
  });
});
