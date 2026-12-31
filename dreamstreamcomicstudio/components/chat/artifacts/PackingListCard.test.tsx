// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PackingListArtifact } from '../../../apiTypes';
import { DensityProvider } from './kit';
import { PackingListCard } from './PackingListCard';

const list: PackingListArtifact = {
  id: 'trip-1', title: 'Weekend bag', destination: 'Porto', context: '2 days',
  groups: [{ name: 'Clothes', items: ['Rain shell', 'Shoes'] }, { name: 'Empty', items: [] }, { name: 'Papers', items: ['Passport'] }],
  tips: ['Roll, do not fold.']
};
const STORE = 'ds.packing.v1';
const ticks = () => JSON.parse(window.localStorage.getItem(STORE) ?? '{}');
const tick = (...keys: string[]) => window.localStorage.setItem(STORE, JSON.stringify({ other: ['0:0'], 'trip-1': keys }));
const glance = () => render(<DensityProvider value="compact"><PackingListCard data={list} /></DensityProvider>);

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('PackingListCard', () => {
  it('keeps ticks under the list and the place of the thing in it, beside other lists', () => {
    tick();
    render(<PackingListCard data={list} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Passport' }));
    expect(ticks()).toEqual({ other: ['0:0'], 'trip-1': ['2:0'] });
    expect(screen.getByRole('progressbar', { name: 'Packed' }).getAttribute('aria-valuetext')).toBe('1 of 3');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Passport' }));
    expect(ticks()['trip-1']).toEqual([]);
  });

  it('ignores ticks for things that are no longer on the list', () => {
    tick('0:0', '0:9', '7:1');
    render(<PackingListCard data={list} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('1 of 3');
  });

  it('says in a glance what is left, and what each group still needs', () => {
    tick('0:0');
    const { container } = glance();
    expect(container.textContent).toContain('2 of 3 still to pack. Next: Shoes, Passport.');
    const clothes = screen.getByRole('button', { name: /Clothes/ });
    expect(clothes.textContent).toContain('1 of 2');
    fireEvent.click(clothes);
    expect(container.querySelector('[data-peek-line]')?.textContent).toContain('Still to pack: Shoes');
  });

  it('says so when everything is packed', () => {
    tick('0:0', '0:1', '2:0');
    expect(glance().container.textContent).toContain('Everything is packed.');
  });

  it('draws nothing without things to pack', () => {
    expect(render(<PackingListCard data={{ ...list, groups: [] }} />).container.textContent).toBe('');
  });
});
