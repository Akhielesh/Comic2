// Where boards are kept in the browser, next to the copy that pages from before them still read and write.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTile, createDashboard, getDashboard, listDashboards, removeDashboard, updateDashboard } from './customDashboards';
import { setBoardSessionUser } from './board/owner';

const OLD = 'ds.dashboards.v1';
const NEW = 'ds.dashboards.v2';
const row = (id: string) => ({ id, name: id, tiles: [], createdAt: '2026-01-01T00:00:00.000Z' });
const oldHolds = (...ids: string[]) => window.localStorage.setItem(OLD, JSON.stringify(ids.map(row)));
const names = () => listDashboards().map((d) => d.name).sort();
const news = { tool: 'get_news', args: { query: 'x' }, density: 'compact' as const };

beforeEach(() => {
  window.localStorage.clear();
  setBoardSessionUser(null);
});
afterEach(() => vi.restoreAllMocks());

describe('boards saved before the new shape', () => {
  it('are all still here, and the earlier copy is never written to', () => {
    oldHolds('One', 'Two');
    const before = window.localStorage.getItem(OLD);
    expect(names()).toEqual(['One', 'Two']);
    updateDashboard('One', { name: 'Uno' });
    removeDashboard('Two');
    createDashboard('Three');
    expect(names()).toEqual(['Three', 'Uno']);
    expect(window.localStorage.getItem(OLD)).toBe(before);
  });

  it('come over when an old page makes one later, and one removed here stays removed', () => {
    oldHolds('One', 'Two');
    removeDashboard('Two');
    oldHolds('One', 'Two', 'Late');
    expect(names()).toEqual(['Late', 'One']);
    removeDashboard('Late');
    expect(names()).toEqual(['One']);
    addTile('One', news);
    expect(names()).toEqual(['One']);
  });

  it('are found in the earlier copy when the new one cannot be read', () => {
    oldHolds('One');
    window.localStorage.setItem(NEW, '{"boards":');
    expect(names()).toEqual(['One']);
  });
});

describe('a browser with no room for both copies', () => {
  /** Storage that takes only so many characters in all, and refuses the rest. */
  const roomFor = (total: number) => {
    const put = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      const others = Object.keys(this).filter((k) => k !== key).reduce((n, k) => n + (this.getItem(k) ?? '').length, 0);
      if (others + value.length > total) throw new DOMException('full', 'QuotaExceededError');
      put.call(this, key, value);
    });
  };

  it('still saves: the earlier copy makes way once everything in it is in the new one', () => {
    oldHolds(...Array.from({ length: 20 }, (_, i) => `Board ${i}`));
    const size = window.localStorage.getItem(OLD)!.length;
    roomFor(size * 2);
    updateDashboard('Board 0', { name: 'Renamed' });
    expect(names()).toHaveLength(20);
    expect(getDashboard('Board 0')!.name).toBe('Renamed');
    expect(window.localStorage.getItem(OLD)).toBeNull();
  });

  it('keeps the earlier copy when even that is not enough, or when nothing can be written at all', () => {
    oldHolds('One', 'Two');
    const before = window.localStorage.getItem(OLD)!;
    roomFor(before.length + 10);
    addTile('One', { ...news, args: { query: 'long '.repeat(200) } });
    expect(window.localStorage.getItem(OLD)).toBe(before);
    expect(getDashboard('One')!.tiles).toEqual([]);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError');
    });
    createDashboard('Three');
    expect(window.localStorage.getItem(OLD)).toBe(before);
    expect(names()).toEqual(['One', 'Two']);
  });
});
