// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ChatArtifact } from '../../../apiTypes';
import { LiveMonitorCard } from './LiveMonitorCard';
import { changeSince, loadMonitor, markPassed, monitorKey, saveMonitor, watchedOf, withReading } from './monitorLogic';

const T = Date.parse('2027-03-01T15:00:00Z');
const quote = (price: number): ChatArtifact => ({ type: 'stock_quote', data: { symbol: 'ACME', name: 'Acme', price } });
const news = (...urls: string[]): ChatArtifact => ({ type: 'news_results', data: { query: 'x', items: urls.map((url) => ({ title: url, url })) } });
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('what changed', () => {
  it('says a figure went up or down, and stays quiet about what cannot be seen', () => {
    const w = watchedOf(quote(110))!;
    expect(changeSince(w, { at: 1, v: 100 })).toEqual({ same: false, text: 'Up from $100.00 (+10%)' });
    expect(changeSince(w, { at: 1, v: 110.001 })).toEqual({ same: true, text: 'Still $110.00' });
    // A cent on a large price: no share that rounds to nothing.
    expect(changeSince(w, { at: 1, v: 109.99 })).toEqual({ same: false, text: 'Up from $109.99' });
    expect(changeSince(w, undefined)).toBeNull();
  });
  it('counts what is new in a list', () => {
    const w = watchedOf(news('a', 'b', 'c'))!;
    expect(changeSince(w, { at: 1, ids: ['a'] })!.text).toBe('2 new headlines');
    expect(changeSince(w, { at: 1, ids: ['a', 'b', 'c'] })!.text).toBe('No new headlines');
  });
  it('has nothing to say about a card without a figure', () => {
    expect(watchedOf({ type: 'map', data: {} } as unknown as ChatArtifact)).toBeNull();
    expect(watchedOf(undefined)).toBeNull();
  });
});

describe('what is kept', () => {
  it('knows the same question by its parts, keeps the first reading and drops the ones in between', () => {
    expect(monitorKey('t', { a: 1, b: 2 })).toBe(monitorKey('t', { b: 2, a: 1 }));
    let log = withReading([], watchedOf(quote(1))!, 1);
    for (let i = 2; i < 90; i += 1) log = withReading(log, watchedOf(quote(i))!, i);
    expect(log).toHaveLength(60);
    expect(log[0].at).toBe(1);
    expect(log.at(-1)!.at).toBe(89);
    expect(withReading(log, watchedOf(quote(5))!, 89)).toHaveLength(60);
  });
  it('survives rubbish in the store', () => {
    localStorage.setItem('ds.monitor.v1', JSON.stringify({ k: { log: [{ at: 'x' }, { at: 2, v: 3 }], mark: { at: 1, from: 'side' } } }));
    expect(loadMonitor('k')).toEqual({ log: [{ at: 2, v: 3 }] });
  });
  it('notices the figure from either side', () => {
    const w = watchedOf(quote(100))!;
    expect([markPassed(w, { at: 99, from: 'below' }), markPassed(w, { at: 101, from: 'below' }), markPassed(w, { at: 101, from: 'above' }), markPassed(w, undefined)]).toEqual([true, false, true, false]);
  });
});

describe('on the card', () => {
  const data = (price: number, at: number) => ({ label: 'Acme', tool: 'get_stock', args: { symbol: 'ACME' }, intervalSec: 300, artifact: quote(price), asOf: new Date(at).toISOString() });
  const show = (price: number, at = T) => render(<LiveMonitorCard data={data(price, at)} renderEmbedded={() => <i>card</i>} refreshOnReturn={false} />);
  it('on a second visit tells what changed since the last one', () => {
    show(100, T - 3_600_000);
    expect(document.body.textContent).not.toContain('since');
    cleanup();
    show(90);
    expect(document.body.textContent).toMatch(/Down from \$100\.00 \(-10%\) since/);
  });
  it('watches for a figure, and says so once it is passed', () => {
    show(100);
    fireEvent.click(screen.getByRole('button', { name: 'Watch for a certain figure' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'The figure to hear about' }), { target: { value: '$ 1,05' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'The figure to hear about' }), { target: { value: '105' } });
    fireEvent.click(screen.getByRole('button', { name: 'Watch for it' }));
    expect(document.body.textContent).toContain('at or over $105.00, whenever this card is read');
    cleanup();
    vi.setSystemTime(T + 60_000);
    show(106, T + 60_000);
    expect(screen.getByRole('status').textContent).toContain('It is at or over $105.00');
  });
  it('a store that is full or closed changes nothing on screen', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    saveMonitor('k', { log: [] });
    show(100);
    expect(document.body.textContent).toContain('card');
    vi.restoreAllMocks();
  });
});
