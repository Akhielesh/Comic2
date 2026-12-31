// @vitest-environment jsdom
// Stream Studio's copy of the studio menu: the same button and the same places as every other studio, drawn with
// Stream's own parts so its first load stays small.
import { readFileSync } from 'node:fs';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveAccount } from '../account';

const h = vi.hoisted(() => ({ call: null as { state: string } | null, hangup: vi.fn(), account: { status: 'member', userId: 'u1' } as unknown, allowed: null as ReadonlySet<string> | null, go: vi.fn() }));
vi.mock('../account', () => ({ useAccount: () => h.account as LiveAccount }));
vi.mock('../calls/callCenter', () => ({ callCenter: { snapshot: () => ({ active: h.call }), hangup: h.hangup } }));
vi.mock('./StudiosCard', () => ({ go: h.go }));
vi.mock('@/services/allowedProducts', () => ({ getAllowedProducts: async () => h.allowed }));

import { PlaceIcon } from '@/components/nav/PlaceIcon';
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
  h.hangup.mockReset();
  h.call = null;
  history.replaceState(null, '', '/live#/settings');
});
afterEach(cleanup);

describe('the studio menu in Stream Studio', () => {
  it('has the mark for its dashboard, then the same button and the same places as every studio, Stream Studio marked', async () => {
    const home = vi.fn();
    render(<StudioSwitch onHome={home} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stream Studio, dashboard' }));
    expect(home).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveTextContent('DreamStream Stream Studio');
    const rows = within(await openList()).getAllByRole('link');
    expect(rows.map((r) => r.querySelector('svg')?.getAttribute('data-mark') ?? null)).toEqual(['comic', null, 'chat', 'stream', null, null]);
    expect(rows.map((r) => r.querySelector('b')?.textContent)).toEqual(PLACES.map((p) => p.name));
    expect(rows.filter((r) => r.getAttribute('aria-current') === 'true').map((r) => r.querySelector('b')?.textContent)).toEqual(['Stream Studio']);
    for (const row of rows) expect(row).toHaveAttribute('href');
    // Library and Models have the other studios' icons, line for line (Images has Stream's own picture icon).
    for (const id of ['library', 'models'] as const) {
      const drawn = [...rows[PLACES.findIndex((p) => p.id === id)].querySelectorAll('svg path')].map((p) => p.getAttribute('d')).join('');
      const { container, unmount } = render(<PlaceIcon place={id} />);
      const lines = [...container.querySelectorAll('path')].map((p) => p.getAttribute('d')!);
      expect(lines.length, id).toBeGreaterThan(1);
      for (const line of lines) expect(drawn, id).toContain(line);
      unmount();
    }
  });

  it('a plain click goes there with the sign-in kept; Stream Studio itself is its dashboard', async () => {
    render(<StudioSwitch />);
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Chat Studio/ }));
    expect(h.go).toHaveBeenCalledWith('/?view=chat');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Stream Studio/ }));
    expect(h.go).toHaveBeenCalledTimes(1);
    expect(location.pathname + location.search + location.hash).toBe('/live');
  });

  it('from a recap, Stream Studio is the dashboard and not that event’s public page', async () => {
    history.replaceState(null, '', '/live?e=abc123#/summary?k=KEY');
    const heard = vi.fn();
    window.addEventListener('popstate', heard, { once: true });
    render(<StudioSwitch />);
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Stream Studio/ }));
    expect(location.pathname + location.search + location.hash).toBe('/live');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('during a call it asks before leaving, and hangs up only on yes', async () => {
    h.call = { state: 'connected' };
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<StudioSwitch />);
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Chat Studio/ }));
    expect(h.go).not.toHaveBeenCalled();
    expect(h.hangup).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(within(await openList()).getByRole('link', { name: /^Chat Studio/ }));
    expect(h.hangup).toHaveBeenCalledTimes(1);
    expect(h.go).toHaveBeenCalledWith('/?view=chat');
    ask.mockRestore();
  });

  it.each(['offline', 'needs_mfa', 'needs_code', 'member'])('signed in here (%s), Comic Studio opens here', async (status) => {
    h.account = { status, userId: 'u1' };
    render(<StudioSwitch />);
    expect(within(await openList()).getByRole('link', { name: /^Comic Studio/ })).toHaveAttribute('href', expect.stringContaining('view=dashboard'));
  });

  it('leaves out the studios the account may not use; one learned while the list is open goes quiet where it stands', async () => {
    h.account = { status: 'member', userId: 'u2' };
    h.allowed = new Set(['stream_studio']);
    render(<StudioSwitch />);
    const names = (list: HTMLElement) => within(list).getAllByRole('link').map((r) => r.querySelector('b')?.textContent);
    const list = await openList();
    await waitFor(() => expect(names(list)).toEqual(['Stream Studio', 'Library', 'Models']));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const again = await openList();
    expect(again.querySelectorAll('nav > a')).toHaveLength(3);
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

  it('the focus moves to the next open place when the row it was on turns out to be closed to the account', async () => {
    h.account = { status: 'member', userId: 'u3' };
    h.allowed = new Set(['stream_studio']);
    render(<StudioSwitch />);
    const list = await openList();
    await waitFor(() => expect(within(list).getAllByRole('link')).toHaveLength(3));
    expect(within(list).getByRole('link', { name: /^Stream Studio/ })).toHaveFocus();
  });

  it('brings its styles in its own file, so it can never open without them', async () => {
    render(<StudioSwitch />);
    expect((await openList()).querySelector('style')).not.toBeNull();
    expect(readFileSync('live/components/StudioList.tsx', 'utf8')).toContain("import css from './studioList.css?inline'");
  });
});
