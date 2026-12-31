import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropIndex, stepAside, useRowDrag } from './useRowDrag';

const rows = [0, 1, 2, 3].map((i) => ({ top: i * 44, height: 44 }));

describe('where a dragged row lands', () => {
  it('takes the place of the row whose middle it has passed', () => {
    expect(dropIndex(rows, 0, 22)).toBe(0);
    expect(dropIndex(rows, 0, 60)).toBe(0);
    expect(dropIndex(rows, 0, 70)).toBe(1);
    expect(dropIndex(rows, 0, 9999)).toBe(3);
    expect(dropIndex(rows, 3, 60)).toBe(1);
    expect(dropIndex(rows, 3, -500)).toBe(0);
  });

  it('the rows between step aside by the height of the one that moves', () => {
    const down = { from: 0, to: 2, height: 50 };
    expect([0, 1, 2, 3].map((i) => stepAside(down, i))).toEqual([0, -50, -50, 0]);
    const up = { from: 3, to: 1, height: 50 };
    expect([0, 1, 2, 3].map((i) => stepAside(up, i))).toEqual([0, 50, 50, 0]);
  });
});

describe('useRowDrag', () => {
  afterEach(() => vi.restoreAllMocks());

  const setUp = () => {
    const onDrop = vi.fn();
    const ids = ['a', 'b', 'c'];
    const hook = renderHook(() => useRowDrag(ids, onDrop));
    const list = document.createElement('ul');
    ids.forEach((_, i) => {
      const row = document.createElement('li');
      Object.defineProperties(row, { offsetTop: { value: i * 44 }, offsetHeight: { value: 44 } });
      list.append(row);
    });
    (hook.result.current.list as { current: HTMLUListElement | null }).current = list;
    const press = (id: string) =>
      act(() => hook.result.current.start(id)({ button: 0, pointerId: 1, clientY: 10, currentTarget: document.createElement('span'), preventDefault: () => undefined } as unknown as React.PointerEvent<HTMLElement>));
    const pointer = (type: string, clientY: number, pointerId = 1) => act(() => { window.dispatchEvent(Object.assign(new Event(type), { clientY, pointerId })); });
    return { hook, onDrop, press, pointer };
  };

  it('says the new place once, when the row is let go', () => {
    const { hook, onDrop, press, pointer } = setUp();
    press('a');
    expect(hook.result.current.dragging).toBe('a');
    pointer('pointermove', 120);
    expect(hook.result.current.styleOf('b', 1)).toEqual({ transform: 'translateY(-44px)' });
    expect(onDrop).not.toHaveBeenCalled();
    pointer('pointerup', 120);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('a', 2);
    expect(hook.result.current.dragging).toBeNull();
  });

  it('a second finger moves nothing, and a cancelled drag puts the row back', () => {
    const { hook, onDrop, press, pointer } = setUp();
    press('c');
    pointer('pointermove', -200, 2);
    expect(hook.result.current.styleOf('a', 0)).toEqual({ transform: 'translateY(0px)' });
    pointer('pointermove', -200);
    pointer('pointercancel', -200);
    expect(onDrop).not.toHaveBeenCalled();
    expect(hook.result.current.dragging).toBeNull();
  });
});
