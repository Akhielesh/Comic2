// Chat's usage alert: one indicator (the header chip shows the number), so the strip appears only under 15 % left and
// when the usage is used up, readable in full on a phone with its "API keys" path visible at every width.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), put: vi.fn() }));
vi.mock('../../services/apiClient', () => api);

import { __resetAllowanceStore, normalizeAllowanceStatus, publishAllowanceStatus, type AllowanceStatus } from '../../services/usageAllowance';
import { AllowanceBanner } from './AllowanceBanner';

const RAW = {
  enabled: true,
  governed: true,
  pctUsed: 72,
  pctLeft: 28,
  exhausted: false,
  crossed: [30, 70],
  resetsAt: null,
  friendlyUnits: { standardPages: 40, draftPages: 50, pctPerStandardPage: 0.65, label: 'about 40 standard comic pages left' },
  usePlatformAllowance: true,
  byokFallbackMode: 'ask',
  byokAvailable: false
};
const MONEY = /\$\s?\d|usd|dollar/i;

const show = async (over: Record<string, unknown>) => {
  const raw = { ...RAW, ...over };
  api.get.mockResolvedValue(raw);
  const view = render(<AllowanceBanner />);
  await act(async () => {
    publishAllowanceStatus(normalizeAllowanceStatus(raw) as AllowanceStatus);
  });
  return view;
};

beforeEach(() => {
  __resetAllowanceStore();
  api.get.mockReset();
  try {
    window.localStorage.clear();
  } catch {
    /* storage unavailable */
  }
});
afterEach(() => __resetAllowanceStore());

describe('AllowanceBanner', () => {
  it('leaves the number to the header chip: no strip while there is plenty left', async () => {
    const plenty = await show({});
    expect(plenty.container.textContent).toBe('');
    plenty.unmount();
    __resetAllowanceStore();
    // 85 % used is still not "nearly used up"; under 15 % left is.
    const edge = await show({ pctUsed: 85, pctLeft: 15 });
    expect(edge.container.textContent).toBe('');
  });

  it('under 15 % left it says what happens next, without repeating the number and never in dollars', async () => {
    const { container } = await show({ pctUsed: 88, pctLeft: 12, resetsAt: '2027-02-01T12:00:00Z' });
    const bar = screen.getByRole('status');
    expect(bar.textContent).toContain('Your DreamStream usage is nearly used up.');
    expect(bar.textContent).toContain('It comes back Feb 1.');
    expect(bar.textContent).not.toMatch(/12\s?%/);
    expect(container.textContent).not.toMatch(MONEY);
  });

  it('a dismissed "nearly used up" stays away for the period, and the used-up stop still shows', async () => {
    const low = await show({ pctUsed: 88, pctLeft: 12 });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss usage alert' }));
    expect(low.container.textContent).toBe('');
    low.unmount();
    __resetAllowanceStore();
    const lower = await show({ pctUsed: 95, pctLeft: 5, crossed: [30, 70, 90] });
    expect(lower.container.textContent).toBe('');
    lower.unmount();
    __resetAllowanceStore();
    await show({ pctUsed: 100, pctLeft: 0, exhausted: true, crossed: [30, 70, 90, 100] });
    expect(screen.getByRole('status').textContent).toContain("You've used all of your DreamStream usage.");
  });

  it('used up: wraps (readable at 320 px) and keeps the API keys path at every width', async () => {
    const { container } = await show({ pctUsed: 100, pctLeft: 0, exhausted: true, crossed: [30, 70, 90, 100] });
    const bar = screen.getByRole('status');
    expect(bar.textContent).toContain("You've used all of your DreamStream usage.");
    expect(bar.textContent).toContain('ask us for a top-up, or add your own key');
    const copy = bar.querySelector('p') as HTMLElement;
    expect(copy.className).not.toContain('truncate');
    // At 320 px the actions drop to a second line instead of squeezing the sentence to a sliver.
    expect(bar.className).toMatch(/(^|\s)flex-wrap(\s|$)/);
    expect(copy.className).toContain('min-w-[11rem]');
    const keys = screen.getByRole('button', { name: 'API keys' });
    expect(keys.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(container.textContent).not.toMatch(MONEY);
  });

  it('used up with a key on file: asks before using it', async () => {
    await show({ pctUsed: 100, pctLeft: 0, exhausted: true, crossed: [30, 70, 90, 100], byokAvailable: true });
    expect(screen.getByRole('status').textContent).toContain('Continue with your own key?');
    const calls = api.patch.mock.calls.length + api.put.mock.calls.length;
    expect(calls).toBe(0); // nothing changes until the person says so
    expect(screen.getByRole('button', { name: 'Continue with my key' })).toBeTruthy();
  });

  it('stays hidden for admins / exempt accounts and while the meter is unavailable', async () => {
    const admin = await show({ governed: false, pctUsed: 0, pctLeft: 100, crossed: [] });
    expect(admin.container.textContent).toBe('');
    admin.unmount();
    __resetAllowanceStore();
    const off = await show({ enabled: false, pctUsed: 95, pctLeft: 5, crossed: [30, 70, 90] });
    expect(off.container.textContent).toBe('');
  });
});
