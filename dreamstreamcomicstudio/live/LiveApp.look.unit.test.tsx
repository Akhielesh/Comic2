// @vitest-environment jsdom
// Stream Studio's shell while the look changes under it, and while a screen's file cannot load.
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveAccount } from './account';

vi.mock('./account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./account')>()),
  consumeAuthReturn: vi.fn(async () => null),
  useAccount: () => ({ status: 'member', userId: 'u1', email: 'ada@example.com', name: 'Ada', mfa: false }) as LiveAccount,
}));
vi.mock('./sync', () => ({ pullPrefsFromCloud: vi.fn(async () => undefined) }));
vi.mock('./components/SaveSheet', () => ({ sweepDiscardedRecordings: vi.fn(async () => undefined) }));
vi.mock('./calls/callCenter', () => ({ useCalls: () => ({ log: [], uid: null }) }));
vi.mock('./views/calls/CallHost', () => ({ CallHost: () => <div data-testid="call" /> }));
vi.mock('./views/monitor/InviteHost', () => ({ InviteHost: () => null }));
vi.mock('./components/AuthSheet', () => ({ AuthSheetHost: () => null }));
vi.mock('./components/StudiosCard', () => ({ StudiosCard: () => null }));
vi.mock('./components/Guide', () => ({ GuideHost: () => null, openHelp: vi.fn(), useFirstVisitTour: () => undefined }));
vi.mock('./views/DashboardView', () => ({ DashboardView: () => <div data-testid="dashboard" /> }));
vi.mock('./views/SettingsView', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

import { setThemePreference } from '../services/theme';
import { LiveApp } from './LiveApp';

const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const OWN = 'ds-live-appearance';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/live');
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.classList.remove('dark');
});

describe('Stream Studio in a tab that is only open', () => {
  it('does not write its older accent over a newer one when light/dark changes', async () => {
    render(<LiveApp />);
    await settle();
    const chosenElsewhere = JSON.stringify({ accent: 'sage' });
    localStorage.setItem(OWN, chosenElsewhere);
    act(() => setThemePreference('dark'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(OWN)).toBe(chosenElsewhere);
  });
});

describe('a screen that cannot load', () => {
  it('says so with a reload, and keeps the call, the navigation and every other screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    history.replaceState(null, '', '/live#/settings');
    render(<LiveApp />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This page didn’t open');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.getByTestId('call')).toBeInTheDocument();
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
    await act(async () => {
      history.replaceState(null, '', '/live#/');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByTestId('dashboard')).toBeInTheDocument();
    expect(screen.queryByText('This page didn’t open')).toBeNull();
  });
});
