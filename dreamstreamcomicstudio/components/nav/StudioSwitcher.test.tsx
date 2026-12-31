// @vitest-environment jsdom
// The studio menu: the same button beside the mark in every studio, and the one list it opens.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductId } from '../../services/productAccess';

const state = vi.hoisted(() => ({ allowed: null as ReadonlySet<string> | null, inApp: false }));
vi.mock('../../services/allowedProducts', () => ({ useProductAccess: () => state.allowed as ReadonlySet<ProductId> | null }));
vi.mock('../../services/appHost', async (orig) => ({ ...(await orig<object>()), inAppWebView: () => state.inApp }));

import { DENSITY } from '../chat/studioDesign';
import { trackDismissable } from '../ds/dismissStack';
import { FormFactorProvider, formFactorFor } from '../comicstudio/mobile/useFormFactor';
import { StudioNavProvider, type StudioNavValue } from './StudioNav';
import { StudioBrand, StudioSwitcher } from './StudioSwitcher';
import { PLACES } from './places';
import { useMenuCode } from './useMenuCode';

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
  it('the mark goes to the home it names; the button beside it says where you are and opens the menu', () => {
    const value = nav();
    const own = vi.fn();
    show(<StudioBrand onHome={own} />, value);
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Chat Studio, home' }));
    expect(own).toHaveBeenCalledTimes(1);
    expect(value.goHome).not.toHaveBeenCalled();
    expect(trigger()).toHaveTextContent('DreamStream Chat Studio');
    expect(trigger().className).toContain(DENSITY.coarse);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('is not there inside the iPhone and iPad app, which has its own places; the brand stands alone', () => {
    state.inApp = true;
    const value = nav({ current: null });
    show(<><StudioBrand /><StudioSwitcher /></>, value);
    expect(screen.queryByRole('button', { name: /switch studio/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Studio, home' }));
    expect(value.goHome).toHaveBeenCalledTimes(1);
  });

  it('in the app too, a studio’s mark stands beside its own name, never beside the suite’s', () => {
    state.inApp = true;
    show(<StudioBrand onHome={vi.fn()} />, nav({ current: 'comics' }));
    const brand = screen.getByRole('button', { name: 'DreamStream Comic Studio, home' });
    expect(brand.querySelector('svg')).toHaveAttribute('data-mark', 'comic');
    expect(brand).toHaveTextContent(/^DreamStreamComic Studio$|^DreamStream Comic Studio$/);
  });

  it('wears the open studio’s own mark, in the app too, and DreamStream’s where no studio is open', () => {
    const worn = (current: StudioNavValue['current']) => {
      const { container, unmount } = show(<StudioBrand />, nav({ current }));
      const marks = [...container.querySelectorAll('svg[data-mark]')].map((m) => m.getAttribute('data-mark'));
      unmount();
      return marks;
    };
    for (const inApp of [false, true]) {
      state.inApp = inApp;
      expect(worn('chat')).toEqual(['chat']);
      expect(worn('comics')).toEqual(['comic']);
      expect(worn('library')).toEqual(['main']);
      expect(worn(null)).toEqual(['main']);
    }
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
    // The three studios show their marks; the other places a line icon, all in one ink.
    expect(rows.map((r) => r.querySelector('svg')?.getAttribute('data-mark') ?? null)).toEqual(['comic', null, 'chat', 'stream', null, null]);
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

  it('keeps the keys it uses to itself: a comic being read behind it does not turn its page', async () => {
    const page = vi.fn();
    window.addEventListener('keydown', page);
    show(<StudioSwitcher />);
    const rows = within(await openMenu()).getAllByRole('link');
    for (const key of ['ArrowDown', 'ArrowUp', 'End', 'Home']) fireEvent.keyDown(rows[0], { key });
    expect(page).not.toHaveBeenCalled();
    window.removeEventListener('keydown', page);
  });

  it('opened over a comic on the full screen, it leaves the full screen: it is drawn outside it', async () => {
    const exitFullscreen = vi.fn(async () => undefined);
    Object.assign(document, { exitFullscreen });
    show(<div data-testid="reader"><StudioSwitcher /></div>);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => screen.getByTestId('reader') });
    await openMenu();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    delete (document as { fullscreenElement?: unknown }).fullscreenElement;
    delete (document as { exitFullscreen?: unknown }).exitFullscreen;
  });

  it('steps aside when something else takes the focus (a shortcut that opens the search over it)', async () => {
    show(<><StudioSwitcher /><input aria-label="Search" /></>);
    const rows = within(await openMenu()).getAllByRole('link');
    await waitFor(() => expect(rows[0]).toHaveFocus());
    act(() => screen.getByLabelText('Search').focus());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByLabelText('Search')).toHaveFocus();
  });

  it('from inside a drawer, the drawer closes before the place opens', async () => {
    const value = nav();
    const order: string[] = [];
    (value.open as ReturnType<typeof vi.fn>).mockImplementation((view: string) => order.push(view));
    show(<div role="dialog" aria-label="Project navigation"><StudioSwitcher /></div>, value);
    const untrack = trackDismissable({ kind: 'overlay', close: () => { order.push('drawer closed'); untrack(); } });
    fireEvent.click(trigger());
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Switch studio' })).getByRole('link', { name: /^Models/ }));
    await waitFor(() => expect(order).toEqual(['drawer closed', 'models']));
  });
});

describe('a list whose file cannot be fetched', () => {
  const Host = ({ load, onFail }: { load: () => Promise<{ word: string }>; onFail: () => void }) => {
    const [open, setOpen] = useState(false);
    const { code, preload } = useMenuCode(load, open, () => { setOpen(false); onFail(); });
    return (
      <>
        <p>The page</p>
        <button onFocus={preload} onClick={() => setOpen(true)}>Menu</button>
        {open && code && <p>{code.word}</p>}
      </>
    );
  };

  it('leaves the page alone, says so, and the next press asks again', async () => {
    const load = vi.fn<() => Promise<{ word: string }>>().mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    const onFail = vi.fn();
    render(<Host load={load} onFail={onFail} />);
    fireEvent.focus(screen.getByRole('button')); // ahead of the press: silent
    await act(async () => undefined);
    expect(onFail).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(onFail).toHaveBeenCalledTimes(1));
    expect(screen.getByText('The page')).toBeInTheDocument();
    load.mockResolvedValue({ word: 'The list' });
    fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByText('The list')).toBeInTheDocument();
  });
});
