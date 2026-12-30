// @vitest-environment jsdom
// Stream Studio's copy of the studio menu: the same button and the same places as every other studio, drawn with
// Stream's own parts so its first load stays small.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveAccount } from '../account';

const h = vi.hoisted(() => ({ account: { status: 'member', userId: 'u1' } as unknown, allowed: null as ReadonlySet<string> | null, go: vi.fn() }));
vi.mock('../account', () => ({ useAccount: () => h.account as LiveAccount }));
vi.mock('./StudiosCard', () => ({ go: h.go }));
vi.mock('@/services/productAccess', () => ({ getAllowedProducts: async () => h.allowed }));

import { PLACES } from '@/components/nav/places';
import { StudioSwitch } from './StudioSwitch';

const trigger = () => screen.getByRole('button', { name: 'DreamStream Stream Studio, switch studio' });
const openList = async () => {
  fireEvent.click(trigger());
  return screen.findByRole('dialog', { name: 'Switch studio' });
};

beforeEach(() => {
  h.account = { status: 'member', userId: 'u1' };
  h.allowed = null;
  h.go.mockReset();
  history.replaceState(null, '', '/live#/settings');
});
afterEach(cleanup);

describe('the studio menu in Stream Studio', () => {
  it('has the mark for its dashboard, then the same button and the same places as every studio, Stream Studio marked', async () => {
    const home = vi.fn();
    render(<StudioSwitch onHome={home} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stream Studio, dashboard' }));
    expect(home).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveTextContent('DreamStreamStream Studio');
    const rows = within(await openList()).getAllByRole('link');
    expect(rows.map((r) => r.querySelector('b')?.textContent)).toEqual(PLACES.map((p) => p.name));
    expect(rows.filter((r) => r.getAttribute('aria-current') === 'true').map((r) => r.querySelector('b')?.textContent)).toEqual(['Stream Studio']);
    for (const row of rows) expect(row).toHaveAttribute('href');
  });

  it('a plain click goes there with the sign-in kept; Stream Studio itself is its dashboard', async () => {
    render(<StudioSwitch />);
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Chat Studio/ }));
    expect(h.go).toHaveBeenCalledWith('/?view=chat');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Stream Studio/ }));
    expect(h.go).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe('#/');
  });

  it('leaves out the studios the account may not use', async () => {
    h.allowed = new Set(['stream_studio']);
    render(<StudioSwitch />);
    const list = await openList();
    await waitFor(() => expect(within(list).getAllByRole('link').map((r) => r.querySelector('b')?.textContent)).toEqual(['Stream Studio', 'Library', 'Models']));
  });

  it('Escape and a press elsewhere close it, and the button gets the focus back', async () => {
    render(<StudioSwitch />);
    trigger().focus();
    const list = await openList();
    expect(within(list).getAllByRole('link')[0]).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(within(list).getByRole('link', { name: /^Models/ })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger()).toHaveFocus();
    await openList();
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
