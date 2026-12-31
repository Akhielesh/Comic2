// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KitchenData } from '../../../../shared/board/data/types';
import { clearLocalOwner } from '../../../../services/localOwner';
import { defaultDataset, loadDatasets, resetDatasetsForTests } from '../../../../services/board/datasets';
import { resetTimersForTests, startTimer, useTimers } from '../../board/data/timers';
import { cookDemo } from './cookDemo';
import { resetCookForTests, useCook } from './cookState';
import { stepWords } from './parts';
import { useCooking } from './useCooking';
import { useKitchen } from './useKitchen';
import { useStepVoice } from './useStepVoice';

const said: string[] = [];
let done: ((r: string) => void) | undefined;
const stopped = vi.fn();
vi.mock('../../../../services/speech', () => ({
  speechSupported: () => true,
  speak: (pieces: { text: string }[], o: { onDone?(r: string): void }) => {
    said.push(pieces.map((p) => p.text).join(' '));
    done = o.onDone;
    return { stop: stopped };
  }
}));
const toasts: string[] = [];
vi.mock('../../board/accountToast', () => ({ toast: (t: { title: string }) => toasts.push(t.title) }));

beforeEach(async () => {
  localStorage.clear();
  clearLocalOwner();
  resetCookForTests();
  resetTimersForTests();
  resetDatasetsForTests();
  said.length = 0;
  toasts.length = 0;
  stopped.mockClear();
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ name: 'Voice', lang: 'en-US', default: true, localService: true, voiceURI: 'v' }] } });
  await loadDatasets();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'speechSynthesis');
  Reflect.deleteProperty(window, 'Notification');
});

describe('reading a step aloud', () => {
  it('reads the step, then each next one, until it is turned off', () => {
    const { result, rerender } = renderHook(({ t }) => useStepVoice(t, 'Heat the oven and roast the potatoes for a while'), { initialProps: { t: 'Heat the oven.' } });
    expect(said).toEqual([]);
    act(() => result.current.toggle());
    rerender({ t: 'Roast the potatoes.' });
    expect(said).toEqual(['Heat the oven.', 'Roast the potatoes.']);
    act(() => result.current.toggle());
    expect(stopped).toHaveBeenCalled();
    rerender({ t: 'Serve.' });
    expect(said).toHaveLength(2);
  });

  it('says so when the device cannot', () => {
    const { result } = renderHook(() => useStepVoice('Heat the oven.', 'Heat the oven.'));
    act(() => result.current.toggle());
    act(() => done?.('failed'));
    expect(result.current).toMatchObject({ on: false, notice: 'Your device could not read this aloud.' });
  });

  it('says the amounts and swaps the person cooks with, not the written ones', () => {
    const r = { ...cookDemo.recipe!, id: 'v', steps: [{ text: 'Stir 100 g of the Greek yogurt with the honey.' }] };
    const { result } = renderHook(() => useCooking({ ...cookDemo, id: 'v' }, r));
    expect(stepWords(result.current, 0)).toBe(r.steps[0].text);
    act(() => result.current.set({ scale: 2, swaps: { 8: 'maple syrup' } }));
    expect(stepWords(result.current, 0)).toBe('Stir 200 g of the Greek yogurt with the maple syrup.');
  });
});

describe('what is kept', () => {
  it('holds after a reload, the same in every copy, and forgets nothing it was not told to', () => {
    const a = renderHook(() => useCook('one'));
    const b = renderHook(() => useCook('one'));
    act(() => a.result.current[1]({ scale: 2, ready: [1] }));
    act(() => b.result.current[1]({ step: 3 }));
    act(() => resetCookForTests());
    expect(a.result.current[0]).toMatchObject({ scale: 2, ready: [1], step: 3 });
    expect(renderHook(() => useCook('two')).result.current[0]).toEqual({});
  });

  it('starts empty from a store that cannot be read', () => {
    localStorage.setItem('ds.cook.v1', '[broken');
    act(() => resetCookForTests());
    expect(renderHook(() => useCook('one')).result.current[0]).toEqual({});
  });
});

describe('the way to the kitchen', () => {
  const data = () => defaultDataset('kitchen')?.data as KitchenData | undefined;

  it('adds what is missing to the shopping list once, with its amount and aisle', () => {
    const { result } = renderHook(() => useKitchen());
    act(() => result.current.buy([{ item: 'spring onions', qty: '3' }, { item: 'soy sauce' }]));
    expect(data()!.shopping.map((s) => [s.item, s.qty, s.done])).toEqual([['Spring onions', '3', false], ['Soy sauce', undefined, false]]);
    act(() => result.current.buy([{ item: 'Soy sauce' }]));
    expect(data()!.shopping).toHaveLength(2);
    expect(toasts).toEqual(['Added 2 things to your shopping list', 'Already on your shopping list']);
  });

  it('keeps a recipe once, and then knows it', () => {
    const { result } = renderHook(() => useKitchen());
    const r = cookDemo.recipe!;
    expect(result.current.isKept(r)).toBe(false);
    act(() => result.current.keep(r, r.ingredients));
    expect(result.current.isKept(r)).toBe(true);
    act(() => result.current.keep(r, r.ingredients));
    expect(data()!.recipes).toHaveLength(1);
    expect(data()!.recipes[0]).toMatchObject({ title: r.title, servings: 4, steps: r.steps.map((s) => s.text) });
    expect(result.current.recipes[0]).toMatchObject({ from: 'mine', title: r.title });
  });
});

describe('timers and the device', () => {
  const Show: React.FC = () => <>{useTimers().map((t) => <i key={t.id}>{t.label}</i>)}</>;
  const device = (permission: string) => {
    const asked = vi.fn(async () => 'granted');
    const shown: string[] = [];
    const N = Object.assign(function (this: unknown, title: string) { shown.push(title); }, { permission, requestPermission: asked });
    Object.defineProperty(window, 'Notification', { configurable: true, value: N });
    return { asked, shown };
  };

  it('asks to notify only when a timer is started, and never when one is only shown', () => {
    const { asked } = device('default');
    render(<Show />);
    expect(asked).not.toHaveBeenCalled();
    act(() => startTimer('Roast', 60));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('does not ask again after a no, and tells the device only while another page is in front', () => {
    vi.useFakeTimers();
    const { asked, shown } = device('granted');
    render(<Show />);
    act(() => startTimer('Roast', 1));
    act(() => void vi.advanceTimersByTime(1500));
    expect(shown).toEqual([]);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => startTimer('Rest', 1));
    act(() => void vi.advanceTimersByTime(1500));
    expect(shown).toEqual(['Rest is done']);
    expect(asked).not.toHaveBeenCalled();
    Reflect.deleteProperty(document, 'hidden');
  });
});
