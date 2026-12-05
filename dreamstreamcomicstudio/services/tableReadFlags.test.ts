// Table read flags (fn-readaloud) live on this device, one key per comic: a flag toggles, the list is capped, broken or
// blocked storage never throws, and the hook drops flags whose line has left the comic.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createEmptyDoc, type ComicDoc } from '../shared/comic/doc';
import { readTableReadFlags, TABLE_READ_MAX_FLAGS, toggleTableReadFlag, useTableReadFlags, writeTableReadFlags } from './tableReadFlags';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const docOf = (lineIds: string[]): ComicDoc => {
  const d = createEmptyDoc('cm_1', 'Pond Days', 0);
  d.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: 'Page 1',
      layout: 'Row 1: one panel.',
      panels: [{ id: 'pn_1', n: 1, size: 'medium', shot: 'wide', action: 'A frog leaps', castIds: [], lines: lineIds.map((id) => ({ id, kind: 'caption' as const, text: `Line ${id}` })) }],
      render: { status: 'none', history: [] },
      balloons: []
    }
  ];
  return d;
};

describe('Table read flags on this device', () => {
  it('toggles a line on and off, and keeps at most the newest flags', () => {
    const on = toggleTableReadFlag([], { lineId: 'l1', pageId: 'pg_1' }, 5);
    expect(on).toEqual([{ lineId: 'l1', pageId: 'pg_1', at: 5 }]);
    expect(toggleTableReadFlag(on, { lineId: 'l1', pageId: 'pg_1' })).toEqual([]);
    let many: ReturnType<typeof toggleTableReadFlag> = [];
    for (let i = 0; i < TABLE_READ_MAX_FLAGS + 5; i += 1) many = toggleTableReadFlag(many, { lineId: `l${i}`, pageId: 'pg_1' }, i);
    expect(many).toHaveLength(TABLE_READ_MAX_FLAGS);
    expect(many[0].lineId).toBe('l5');
  });

  it('reads back what it wrote, one key per comic; an empty list removes the key; junk reads as none', () => {
    writeTableReadFlags('cm_1', [{ lineId: 'l1', pageId: 'pg_1', at: 1 }]);
    expect(readTableReadFlags('cm_1')).toEqual([{ lineId: 'l1', pageId: 'pg_1', at: 1 }]);
    expect(readTableReadFlags('cm_2')).toEqual([]);
    writeTableReadFlags('cm_1', []);
    expect(window.localStorage.getItem('comicstudio.tableRead.v1.cm_1')).toBeNull();
    window.localStorage.setItem('comicstudio.tableRead.v1.cm_1', '{not json');
    expect(readTableReadFlags('cm_1')).toEqual([]);
    window.localStorage.setItem('comicstudio.tableRead.v1.cm_1', JSON.stringify([{ lineId: 3 }, { lineId: 'l2', pageId: 'pg_1', at: 2 }]));
    expect(readTableReadFlags('cm_1')).toEqual([{ lineId: 'l2', pageId: 'pg_1', at: 2 }]);
  });

  it('blocked storage: nothing throws and the flags last for the visit', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useTableReadFlags(docOf(['l1'])));
    act(() => result.current.toggle({ lineId: 'l1', pageId: 'pg_1' }));
    expect(result.current.flagged.has('l1')).toBe(true);
  });

  it('the hook: toggles, ignores a line with no id, drops a flag whose line is gone, and clears', () => {
    const { result, rerender } = renderHook(({ doc }) => useTableReadFlags(doc), { initialProps: { doc: docOf(['l1', 'l2']) } });
    act(() => result.current.toggle({ lineId: 'l2', pageId: 'pg_1' }));
    act(() => result.current.toggle({ lineId: 'l1', pageId: 'pg_1' }));
    act(() => result.current.toggle({ pageId: 'pg_1' }));
    expect(result.current.flags.map((f) => f.lineId)).toEqual(['l1', 'l2']);
    expect(readTableReadFlags('cm_1')).toHaveLength(2);
    rerender({ doc: docOf(['l1']) });
    expect([...result.current.flagged]).toEqual(['l1']);
    act(() => result.current.clear());
    expect(result.current.flags).toEqual([]);
    expect(readTableReadFlags('cm_1')).toEqual([]);
  });

  it('a flag keeps the edition it was heard in; sending lets go of only the lines the message carried', () => {
    const { result } = renderHook(() => useTableReadFlags(docOf(['l1', 'l2', 'l3'])));
    act(() => result.current.toggle({ lineId: 'l1', pageId: 'pg_1' }, 'es'));
    act(() => result.current.toggle({ lineId: 'l2', pageId: 'pg_1' }));
    act(() => result.current.toggle({ lineId: 'l3', pageId: 'pg_1' }));
    expect(readTableReadFlags('cm_1').map((f) => f.lang)).toEqual(['es', undefined, undefined]);
    act(() => result.current.remove(['l1', 'l2']));
    expect(result.current.flags.map((f) => f.lineId)).toEqual(['l3']);
    expect(readTableReadFlags('cm_1').map((f) => f.lineId)).toEqual(['l3']);
    // A stored language that is not a string is junk.
    window.localStorage.setItem('comicstudio.tableRead.v1.cm_9', JSON.stringify([{ lineId: 'l1', pageId: 'pg_1', at: 1, lang: 7 }]));
    expect(readTableReadFlags('cm_9')).toEqual([]);
  });
});
