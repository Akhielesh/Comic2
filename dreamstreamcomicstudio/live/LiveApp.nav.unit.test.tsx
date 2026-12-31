// @vitest-environment jsdom
// The shell's navigation: the studio menu at the top left of the rail and of the phone's one top bar, light or dark and
// the account beside it on a phone, and a tab bar with every place and Help, the current one marked for assistive tech.
// There is no accent to pick: ink is the accent. The views are stand-ins; the shell is real.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveAccount } from './account';

const h = vi.hoisted(() => ({
  account: { status: 'member', userId: 'u1', email: 'ada@example.com', name: 'Ada Lovelace' } as LiveAccount,
  openHelp: vi.fn(),
  calls: { log: [] as object[], uid: null as string | null },
  stub: (id: string) => () => <div data-testid={id} />,
}));

vi.mock('./account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./account')>()),
  consumeAuthReturn: vi.fn(async () => null),
  useAccount: () => h.account,
  openAuth: vi.fn(),
}));
vi.mock('./components/Guide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./components/Guide')>()),
  openHelp: h.openHelp,
  GuideHost: () => null,
  useFirstVisitTour: () => undefined,
}));
vi.mock('./sync', () => ({ pullPrefsFromCloud: vi.fn(async () => undefined) }));
vi.mock('./components/SaveSheet', () => ({ sweepDiscardedRecordings: vi.fn(async () => undefined) }));
vi.mock('./calls/callCenter', () => ({ useCalls: () => h.calls }));
vi.mock('./views/calls/CallHost', () => ({ CallHost: () => null }));
vi.mock('./views/monitor/InviteHost', () => ({ InviteHost: () => null }));
vi.mock('./components/AuthSheet', () => ({ AuthSheetHost: () => null }));
vi.mock('./components/StudiosCard', () => ({ StudiosCard: () => null }));
vi.mock('./monitor/push', () => ({ reconcileLegacyAlerts: vi.fn(async () => undefined) }));
vi.mock('./views/DashboardView', () => ({ DashboardView: h.stub('dashboard') }));
vi.mock('./views/CreateView', () => ({ CreateView: h.stub('create') }));
vi.mock('./views/SettingsView', () => ({ SettingsView: h.stub('settings') }));
vi.mock('./views/MonitorHome', () => ({ MonitorHome: h.stub('monitor'), NurseryHub: h.stub('nursery') }));
vi.mock('./views/CallsView', () => ({ CallsView: h.stub('calls') }));

import { LiveApp, TAB_LABELS } from './LiveApp';

const html = document.documentElement;
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
const tabbar = () => document.querySelector<HTMLElement>('nav.tabbar')!;
const rail = () => document.querySelector<HTMLElement>('nav.rail')!;
const topbar = () => document.querySelector<HTMLElement>('header.mtop')!;

beforeEach(() => {
  localStorage.clear();
  h.openHelp.mockReset();
  h.calls = { log: [], uid: null };
  history.replaceState(null, '', '/live');
  html.removeAttribute('style');
  html.removeAttribute('data-theme');
});
afterEach(() => {
  html.classList.remove('dark');
});

describe('the phone tab bar', () => {
  it('holds the five places, then Help, which opens Help & tours', async () => {
    render(<LiveApp />);
    await settle();
    const tabs = within(tabbar()).getAllByRole('button');
    expect(tabs.map((t) => t.textContent)).toEqual([...Object.values(TAB_LABELS), 'Help']);
    fireEvent.click(within(tabbar()).getByRole('button', { name: 'Help' }));
    expect(h.openHelp).toHaveBeenCalledTimes(1);
  });

  it('marks the current place, and moves with the route', async () => {
    render(<LiveApp />);
    await settle();
    expect(within(tabbar()).getByRole('button', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(within(tabbar()).getByRole('button', { name: 'Monitor' }));
    await settle();
    expect(within(tabbar()).getByRole('button', { name: 'Monitor' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabbar()).getByRole('button', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
  });

  it('carries the welcome tour’s targets, so the tour works on phones too', async () => {
    render(<LiveApp />);
    await settle();
    for (const id of ['nav-create', 'nav-monitor', 'nav-calls', 'nav-settings', 'help']) expect(tabbar().querySelector(`[data-tour="${id}"]`), id).toBeTruthy();
  });
});

describe('the phone top bar', () => {
  it('is the only header: the studio menu, light or dark, the account', async () => {
    render(<LiveApp />);
    await settle();
    expect(document.querySelectorAll('header')).toHaveLength(1);
    expect(within(topbar()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Stream Studio, dashboard', 'DreamStream Stream Studio, switch studio', 'Dark mode', 'Account menu',
    ]);
  });

  it('switches light and dark for every studio, and offers the way back', async () => {
    render(<LiveApp />);
    await settle();
    expect(html.getAttribute('data-theme')).toBe('light');
    fireEvent.click(within(topbar()).getByRole('button', { name: 'Dark mode' }));
    await settle();
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('ds.theme.v1')).toBe('dark');
    expect(within(topbar()).getByRole('button', { name: 'Light mode' })).toBeTruthy();
  });

  it('comes first in the focus order, as it is drawn: top bar, then the page, then the tab bar', async () => {
    render(<LiveApp />);
    await settle();
    const page = document.querySelector('.content')!;
    expect(topbar().compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(page.compareDocumentPosition(tabbar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('the accent', () => {
  it('is ink: nothing offers or writes another, and one chosen before is kept in storage', async () => {
    localStorage.setItem('ds-live-appearance', JSON.stringify({ accent: 'plum', density: 'pro', corners: 'sharp', studioLayout: 'chat-right' }));
    render(<LiveApp />);
    await settle();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(html.style.getPropertyValue('--accent')).toBe('');
    // Density and corners stay the person's choice.
    expect(html.getAttribute('data-density')).toBe('pro');
    expect(html.getAttribute('data-corners')).toBe('sharp');
    expect(JSON.parse(localStorage.getItem('ds-live-appearance')!).accent).toBe('plum');
  });
});

describe('the top left', () => {
  it('is the mark and the studio menu, on the rail, the slim rail and the phone', async () => {
    render(<LiveApp />);
    await settle();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Collapse navigation' }));
    expect(rail().classList.contains('slim')).toBe(true);
    for (const bar of [rail(), topbar()]) {
      const home = within(bar).getByRole('button', { name: 'Stream Studio, dashboard' });
      expect(within(home).getByRole('img', { name: 'Stream Studio' })).toHaveAttribute('width', '28');
      // Its name never depends on the words, which the slim rail hides.
      expect(within(bar).getByRole('button', { name: 'DreamStream Stream Studio, switch studio' })).toHaveAttribute('aria-expanded', 'false');
    }
  });
});

describe('the rail', () => {
  it('names every button, folded or not: a folded row is its icon alone', async () => {
    h.calls = { log: [1, 2].map((id) => ({ id: `c${id}`, from: { uid: 'u2' }, joined: [], why: 'missed', at: 2_000_000_000 + id })), uid: 'u1' };
    render(<LiveApp />);
    await settle();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Collapse navigation' }));
    const rows = [...rail().querySelectorAll('.nav-item')];
    const names = rows.map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Dashboard', 'New event', 'Baby monitor', 'Calls, 2 missed', 'Customize', 'Help & tours', 'Dark mode']);
    for (const row of rows) expect(row.getAttribute('title'), row.textContent ?? '').toBeTruthy();
  });

  it('keeps the current row in view when the window is too short for them all', async () => {
    const shown: (string | null)[] = [];
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, how) {
      if (this.closest('.rail')) shown.push(`${this.getAttribute('aria-label')} ${(how as ScrollIntoViewOptions).block}`);
    };
    render(<LiveApp />);
    await settle();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Customize' }));
    await settle();
    expect(shown.at(-1)).toBe('Customize nearest');
    const before = shown.length;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(shown.length).toBe(before + 1);
    Element.prototype.scrollIntoView = real;
  });
});

describe('the account menu', () => {
  it('has Privacy, Terms and Support, for the widths where the rail has no room for them', async () => {
    render(<LiveApp />);
    await settle();
    fireEvent.click(within(topbar()).getByRole('button', { name: 'Account menu' }));
    const links = within(within(topbar()).getByRole('group', { name: 'Legal and support links' })).getAllByRole('menuitem');
    expect(links.map((a) => a.textContent)).toEqual(['Privacy', 'Terms', 'Support']);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/^(https:|mailto:|\/)/);
  });
});
