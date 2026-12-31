import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceResult } from '../apiTypes';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('./chatApi', () => ({ refreshArtifact }));

import { askAgain, isShortlisted, listShortlist, onShortlistChanged, removeShortlisted, searchOf, toggleShortlist, type ShortlistPick } from './shortlist';

const KEY = 'ds.shortlist.v1';
const stored = () => localStorage.getItem(KEY) ?? '';
const from = 'restaurants near Lisbon';
const open: ShortlistPick = { name: 'Patio', kind: 'food', lat: 38.7123, lng: -9.1398, address: '12 Rua Example', source: from, service: 'OpenStreetMap', page: 'https://www.openstreetmap.org/node/1' };
const lent: ShortlistPick = { ...open, service: 'Foursquare', page: 'https://foursquare.com/v/abc123' };
/** As a row was written before the service was noted. */
const older = (over: object = {}) => ({ id: 'patio@38.7123,-9.1398', name: 'Patio', kind: 'food', lat: 38.7123, lng: -9.1398, address: '12 Rua Example', source: from, savedAt: '2026-10-01T00:00:00.000Z', ...over });
const THEIRS = /38\.71|9\.139|12 Rua/;
const brings = (...results: PlaceResult[]) => refreshArtifact.mockResolvedValue({ artifacts: [{ type: 'places_results', data: { query: 'restaurants', near: 'Lisbon', results } }] });

beforeEach(() => {
  localStorage.clear();
  refreshArtifact.mockReset();
});

describe('the shortlist', () => {
  it('keeps a place from the open map whole', () => {
    expect(toggleShortlist(open)).toBe(true);
    expect(listShortlist()[0]).toMatchObject({ ...open, id: 'patio@38.7123,-9.1398' });
    expect(isShortlisted(open)).toBe(true);
    expect(toggleShortlist(open)).toBe(false);
    expect(listShortlist()).toEqual([]);
  });

  it.each(['Foursquare', 'Google Maps'])('keeps the name, the page and our own words of a place that %s lends', (service) => {
    toggleShortlist({ ...lent, service });
    expect(stored()).not.toMatch(THEIRS);
    const [row] = listShortlist();
    expect(row).toEqual({ id: 'patio@https://foursquare.com/v/abc123', name: 'Patio', kind: 'food', source: from, service, page: lent.page, savedAt: row.savedAt });
    // The heart knows it on every card, wherever the search stood.
    expect(isShortlisted({ ...lent, service, lat: 38.72, source: 'tapas near Lisbon' })).toBe(true);
    expect(isShortlisted({ ...lent, service, page: 'https://foursquare.com/v/other' })).toBe(false);
  });

  it('cleans an older row when it is read, on the device too, and still knows its heart', () => {
    localStorage.setItem(KEY, JSON.stringify([older(), older({ id: 'cafe@1.0000,2.0000', name: 'Cafe', source: undefined }), { id: '' }, null, 'x']));
    const heard = vi.fn();
    const off = onShortlistChanged(heard);
    expect(listShortlist()).toEqual([
      { id: `patio@${from}`, name: 'Patio', kind: 'food', source: from, savedAt: '2026-10-01T00:00:00.000Z' },
      { id: 'cafe@?', name: 'Cafe', kind: 'food', savedAt: '2026-10-01T00:00:00.000Z' }
    ]);
    expect(stored()).not.toMatch(THEIRS);
    expect(heard).not.toHaveBeenCalled();
    off();
    for (const card of [open, lent]) expect(isShortlisted(card)).toBe(true);
    expect(isShortlisted({ ...open, source: 'restaurants near Porto' })).toBe(false);
    expect(toggleShortlist(lent)).toBe(false);
    expect(listShortlist().map((r) => r.name)).toEqual(['Cafe']);
    removeShortlisted('cafe@?');
    expect(listShortlist()).toEqual([]);
  });

  it('knows what to search for again, and not where the person was', () => {
    expect(searchOf(lent)).toEqual({ query: 'restaurants', near: 'Lisbon' });
    expect(searchOf({ ...lent, source: 'food near me near Lisbon' })).toEqual({ query: 'food near me', near: 'Lisbon' });
    for (const source of ['restaurants near your location', 'restaurants', undefined]) expect(searchOf({ ...lent, source })).toBeNull();
  });
});

describe('asking again', () => {
  it('gives the address of a lent place to the screen and keeps nothing of it', async () => {
    toggleShortlist(lent);
    brings({ name: 'Patio', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/other', address: 'Elsewhere' }, { name: 'Patio', source: 'Foursquare', sourceUrl: lent.page, address: '14 Rua Example', lat: 38.7123, lng: -9.1398 });
    const place = await askAgain(listShortlist()[0]);
    expect(refreshArtifact).toHaveBeenCalledWith('find_places', { query: 'restaurants', near: 'Lisbon' });
    expect(place).toMatchObject({ address: '14 Rua Example' });
    expect(stored()).not.toMatch(/Rua|38\.71/);
  });

  it('makes an older row whole when it turns out to be on the open map', async () => {
    localStorage.setItem(KEY, JSON.stringify([older()]));
    brings({ name: 'Patio', source: 'OpenStreetMap', sourceUrl: open.page, address: '12 Rua Example', lat: 38.7123, lng: -9.1398 });
    await askAgain(listShortlist()[0]);
    expect(listShortlist()).toEqual([{ ...open, id: 'patio@38.7123,-9.1398', savedAt: '2026-10-01T00:00:00.000Z' }]);
  });

  it('never guesses between two of one name, and says so when the place is gone', async () => {
    localStorage.setItem(KEY, JSON.stringify([older()]));
    brings({ name: 'Patio', source: 'Foursquare', address: 'A' }, { name: 'patio', source: 'Foursquare', address: 'B' });
    expect(await askAgain(listShortlist()[0])).toBeNull();
    refreshArtifact.mockResolvedValue({ artifacts: [] });
    expect(await askAgain(listShortlist()[0])).toBeNull();
  });

  it('asks nobody for a place saved from a search around the person', async () => {
    toggleShortlist({ ...lent, source: 'restaurants near your location' });
    expect(await askAgain(listShortlist()[0])).toBeNull();
    expect(refreshArtifact).not.toHaveBeenCalled();
  });
});
