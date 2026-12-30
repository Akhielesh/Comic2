// @vitest-environment jsdom
// The studio menu: the same button beside the mark in every studio, and the one list it opens.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductId } from '../../services/productAccess';

const state = vi.hoisted(() => ({ allowed: null as ReadonlySet<string> | null, inApp: false }));
vi.mock('../../services/productAccess', () => ({ useProductAccess: () => state.allowed as ReadonlySet<ProductId> | null }));
vi.mock('../../services/appHost', async (orig) => ({ ...(await orig<object>()), inAppWebView: () => state.inApp }));

import { DENSITY } from '../chat/studioDesign';
import { FormFactorProvider, formFactorFor } from '../comicstudio/mobile/useFormFactor';
import { StudioNavProvider, type StudioNavValue } from './StudioNav';
import { StudioBrand, StudioSwitcher } from './StudioSwitcher';
import { PLACES } from './places';

const nav = (over: Partial<StudioNavValue> = {}): StudioNavValue => ({ current: 'chat', signedIn: true, staff: false, open: vi.fn(), goHome: vi.fn(), signIn: vi.fn(), ...over });
const DESK = formFactorFor({ w: 1280, h: 800 });
const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });
const show = (ui: React.ReactElement, value = nav(), ff = DESK) => render(<FormFactorProvider value={ff}><StudioNavProvider value={value}>{ui}</StudioNavProvider></FormFactorProvider>);
const trigger = (name = 'DreamStream Chat Studio, switch studio') => screen.getByRole('button', { name });
const openMenu = async () => {
  fireEvent.click(trigger());
  return screen.findByRole('dialog', { name: /Switch studio|Studios/ });
};

beforeEach(() => {
  state.allowed = null;
  state.inApp = false;
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('the top left of a studio', () => {
  it('the mark goes home; the button beside it says where you are and opens the menu', () => {
    const value = nav();
    show(<StudioBrand />, value);
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Studio, home' }));
    expect(value.goHome).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveTextContent('DreamStreamChat Studio');
    expect(trigger().className).toContain(DENSITY.coarse);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('is not there inside the iPhone and iPad app, which has its own places; the brand stands alone', () => {
    state.inApp = true;
    show(<><StudioBrand /><StudioSwitcher /></>);
    expect(screen.queryByRole('button', { name: /switch studio/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'DreamStream Studio, home' })).toBeInTheDocument();
  });

  it('works with no provider: every row is a plain link', async () => {
    render(<StudioSwitcher />);
    fireEvent.click(trigger('DreamStream Studios, switch studio'));
    expect(await screen.findAllByRole('link')).toHaveLength(PLACES.length);
  });
});

describe('the list', () => {
  it('has every place in the one order, each a real link, with the open one marked', async () => {
    show(<StudioSwitcher />);
    const panel = await openMenu();
    const rows = within(panel).getAllByRole('link');
    expect(rows.map((r) => r.querySelector('span span')?.textContent)).toEqual(PLACES.map((p) => p.name));
    for (const row of rows) expect(row.getAttribute('href')).toMatch(/^\//);
    expect(rows.filter((r) => r.getAttribute('aria-current') === 'true').map((r) => r.textContent)).toEqual([expect.stringMatching(/^Chat Studio/)]);
    expect(within(panel).queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('a plain click switches inside the app and closes the list; a click with a key held is the browser’s', async () => {
    const value = nav();
    show(<StudioSwitcher />, value);
    const row = within(await openMenu()).getByRole('link', { name: /^Images/ });
    const held = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    row.addEventListener('click', (e) => e.preventDefault(), { once: true }); // jsdom cannot open a tab
    fireEvent(row, held);
    expect(value.open).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(value.open).toHaveBeenCalledWith('images');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a screen can open a place its own way', async () => {
    const value = nav();
    const images = vi.fn();
    show(<StudioSwitcher own={{ images }} />, value);
    fireEvent.click(within(await openMenu()).getByRole('link', { name: /^Images/ }));
    expect(images).toHaveBeenCalledTimes(1);
    expect(value.open).not.toHaveBeenCalled();
  });

  it('leaves out the studios an account may not use, and offers Sign in when signed out', async () => {
    state.allowed = new Set(['chat_studio']);
    const value = nav({ signedIn: false });
    show(<StudioSwitcher />, value);
    const panel = await openMenu();
    expect(within(panel).getAllByRole('link').map((r) => r.querySelector('span span')?.textContent)).toEqual(['Chat Studio', 'Library', 'Models']);
    fireEvent.click(within(panel).getByRole('button', { name: 'Sign in' }));
    expect(value.signIn).toHaveBeenCalledTimes(1);
  });

  it('arrow keys, Home and End move between the rows; Escape closes it and gives focus back to the button', async () => {
    const heard = vi.fn();
    show(<StudioSwitcher onOpenChange={heard} />);
    trigger().focus();
    const rows = within(await openMenu()).getAllByRole('link');
    await waitFor(() => expect(rows[0]).toHaveFocus());
    fireEvent.keyDown(rows[0], { key: 'ArrowUp' });
    expect(rows[rows.length - 1]).toHaveFocus();
    fireEvent.keyDown(rows[rows.length - 1], { key: 'ArrowDown' });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0], { key: 'End' });
    expect(rows[rows.length - 1]).toHaveFocus();
    fireEvent.keyDown(rows[rows.length - 1], { key: 'Home' });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger()).toHaveFocus();
    expect(heard.mock.calls.map(([open]) => open)).toEqual([true, false]);
  });

  it('is the studio’s bottom sheet on a phone, with the same rows, and a choice is made once the sheet has gone', async () => {
    const value = nav();
    show(<StudioSwitcher />, value, PHONE);
    fireEvent.click(trigger());
    const rows = await screen.findAllByRole('link');
    expect(rows).toHaveLength(PLACES.length);
    fireEvent.click(rows[0]);
    await waitFor(() => expect(value.open).toHaveBeenCalledWith('dashboard'));
    expect(value.open).toHaveBeenCalledTimes(1);
  });
});
