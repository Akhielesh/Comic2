// What is left, as a person meets it in Chat: the chip by the model, the line above the message box, and the list of
// every source with what can be done about each.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AllowanceStatus } from '../../../services/usageAllowance';

const mocks = vi.hoisted(() => ({
  check: vi.fn(), platform: vi.fn(), history: vi.fn(), activity: vi.fn(), sources: vi.fn(), prefs: vi.fn(), mirror: vi.fn(),
  buy: true, online: true, disabled: new Set<string>(), refreshUsage: vi.fn()
}));
vi.mock('../../../services/accountProviderUsage', () => ({ checkPersonalProviderBalance: mocks.check, fetchAccountProviderUsage: mocks.activity, ownerBearer: vi.fn() }));
vi.mock('../../../services/adminProviderBalances', () => ({ refreshPlatformBalance: mocks.platform, getPlatformBalances: mocks.history }));
vi.mock('../../../services/dataSourceBudgets', () => ({ fetchDataSourceBudgets: mocks.sources }));
vi.mock('../../../services/byokSync', () => ({ reconcileProviderMirror: mocks.mirror }));
vi.mock('../../../services/appBridge', () => ({ useBuyLinks: () => mocks.buy }));
vi.mock('../../ds/useOnline', () => ({ useOnline: () => mocks.online }));
vi.mock('../../../services/localOwner', async (load) => ({ ...(await load<object>()), getLocalOwner: () => 'owner-1' }));
vi.mock('../../../services/sourceGovernance', async (load) => ({ ...(await load<object>()), isProviderEnabled: (p: string) => !mocks.disabled.has(p) }));
vi.mock('../../../services/usageAllowance', async (load) => ({ ...(await load<object>()), refreshAllowanceStatus: mocks.refreshUsage, patchBillingPrefs: mocks.prefs }));

import { addKey, clearAllKeys, getProviderKeyValue, setAccountKeyMeta, setActiveKey } from '../../../services/apiKeys';
import { chatPaysWith } from '../../../services/chatPayWith';
import { __resetSourceBalances, listSourceCredentials, noteSpend } from '../../../services/sourceBalances';
import { __resetAllowanceStore, publishAllowanceStatus } from '../../../services/usageAllowance';
import { ChatSourcesHost, type ChatSourcesHostProps } from './ChatSourcesHost';
import { followChatSpend } from './chatSources';
import { LowBalanceLine, __resetLowBalanceLine } from './LowBalanceLine';
import { SourceChip, SourcesLine } from './SourceChip';

const FIRST = 'demo-first-key-aaaa';
const SECOND = 'demo-second-key-bbbb';
const usage = (over: Partial<AllowanceStatus> = {}): AllowanceStatus => ({
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [], resetsAt: null, friendlyUnits: null,
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false, ...over
} as AllowanceStatus);
const report = (provider: string, remaining: number, over: object = {}) => ({
  provider, status: 'reported', checkedAt: Date.now(), accountBalances: null,
  keyQuotaUsd: { limit: 25, remaining, usage: 25 - remaining, usedToday: 0.4, resets: 'monthly' }, ...over
});

const pick = vi.fn();
const Studio: React.FC<Partial<ChatSourcesHostProps>> = (props) => (
  <>
    <ChatSourcesHost provider="openrouter" ownerId="owner-1" admin={false} onPickModel={pick} {...props} />
    <LowBalanceLine />
    <SourceChip />
    <nav aria-label="Side"><SourcesLine /></nav>
  </>
);
const chip = () => document.querySelector<HTMLButtonElement>('[data-source-chip]');
/** What the eye reads on it; its name for a screen reader is one sentence. */
const shown = () => [...(chip()?.children ?? [])].filter((n) => !n.classList.contains('sr-only')).map((n) => n.textContent).join('');
const openList = async () => {
  fireEvent.click(chip() ?? within(screen.getByRole('navigation', { name: 'Side' })).getByRole('button'));
  return within(await screen.findByRole('dialog', { name: 'Usage and balances' }, { timeout: 5_000 }));
};
const row = (list: { getAllByRole: typeof screen.getAllByRole }, name: RegExp) => list.getAllByRole('listitem').find((li) => name.test(li.textContent ?? ''))!;

// The list is its own chunk: loaded once here, so no test waits for it.
beforeAll(async () => { await import('./SourcesSheet'); }, 30_000);
beforeEach(() => {
  localStorage.clear();
  clearAllKeys();
  __resetSourceBalances();
  __resetAllowanceStore();
  __resetLowBalanceLine();
  vi.clearAllMocks();
  Object.assign(mocks, { buy: true, online: true });
  mocks.disabled.clear();
  mocks.check.mockImplementation(async (_o: string, provider: string, _s: unknown, key: string | null) => ({ report: report(provider, key === SECOND ? 3 : 12.4), saved: true }));
  mocks.platform.mockImplementation(async (_o: string, provider: string) => ({ report: report(provider, 80), saved: true }));
  mocks.history.mockResolvedValue({ available: true, balanceReports: [report('deepseek', 0, { keyQuotaUsd: null, accountBalances: [{ currency: 'USD', remaining: 7 }] })] });
  mocks.sources.mockResolvedValue([{ id: 'brave', name: 'Brave', period: 'month', used: 900, budget: 1000, known: true }]);
  mocks.activity.mockResolvedValue({ sources: { models: 'available' }, balanceReports: [], providers: [{ provider: 'anthropic', byokRequests: 12, reportedByokUsd: 0.5, estimatedByokUsd: null, unpricedByokRequests: 0 }] });
  mocks.prefs.mockImplementation(async (prefs: object) => {
    const next = { ...usage(), ...prefs };
    publishAllowanceStatus(next);
    return next;
  });
});
afterEach(() => __resetSourceBalances());

describe('the chip by the model', () => {
  it('shows DreamStream usage as a share, never money, and reads no balance', async () => {
    publishAllowanceStatus(usage());
    render(<Studio />);
    expect(shown()).toBe('62%left');
    expect(chip()).toHaveAccessibleName('DreamStream usage, 62% left. See all sources');
    // The side panel is narrow: a short name there, the whole one for a screen reader.
    const side = within(screen.getByRole('navigation', { name: 'Side' })).getByRole('button', { name: 'DreamStream usage, 62% left. See all sources' });
    expect([...side.querySelectorAll('[aria-hidden]')].map((n) => n.textContent)).toEqual(expect.arrayContaining(['Usage', '62% left']));
    expect(document.body.textContent).not.toMatch(/\$/);
    expect(mocks.check).not.toHaveBeenCalled();
  });

  it('shows the balance of the key that answers, and takes an answer off at once', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    publishAllowanceStatus(usage({ governed: false }));
    render(<Studio />);
    await waitFor(() => expect(shown()).toBe('$12.40left'));
    expect(mocks.check).toHaveBeenCalledTimes(1);
    const spend = followChatSpend('openrouter', false);
    act(() => spend.answered({ source: 'openrouter', usage: { providerCostUsd: 0.4 }, billing: { byokBypass: true } }));
    expect(shown()).toBe('≈$12.00left');
    expect(chip()).toHaveAccessibleName('OpenRouter key ending in aaaa, about $12.00 left. See all sources');
    expect(screen.getByRole('navigation', { name: 'Side' }).textContent).toContain('$12.00');
  });

  it('a key whose provider shares nothing is named by its last characters; a refused one says so', async () => {
    addKey({ provider: 'anthropic', key: 'demo-anthropic-cccc' });
    addKey({ provider: 'openrouter', key: FIRST });
    const { rerender } = render(<Studio provider="anthropic" />);
    expect(shown()).toBe('••cccc');
    mocks.check.mockResolvedValue({ report: { ...report('openrouter', 0), status: 'unavailable', refused: true }, saved: false });
    rerender(<Studio />);
    await waitFor(() => expect(shown()).toBe('Key refused'));
  });

  it('says nothing when nothing is known, while the side panel still leads to the list', async () => {
    render(<Studio ownerId={null} />);
    expect(chip()).toBeNull();
    const list = await openList();
    expect(list.getByText('You’re signed out.')).toBeTruthy();
    expect(mocks.activity).not.toHaveBeenCalled();
  });

  it('reads once for the open chat and never on a clock', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      render(<Studio />);
      await act(async () => { await vi.advanceTimersByTimeAsync(3_600_000); });
      expect(mocks.check).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the list of sources', () => {
  it('is one list with the same row for each, and the one in use is open', async () => {
    addKey({ provider: 'openrouter', key: FIRST, label: 'Home' });
    addKey({ provider: 'openrouter', key: SECOND });
    addKey({ provider: 'anthropic', key: 'demo-anthropic-cccc' });
    setActiveKey(listSourceCredentials().find((c) => c.tail === 'aaaa')!.keyId!);
    publishAllowanceStatus(usage());
    render(<Studio />);
    const list = await openList();
    const current = row(list, /ending in aaaa/);
    await waitFor(() => expect(current.textContent).toContain('$12.40'));
    expect(current.textContent).toContain('Answers this chat');
    expect(current.textContent).toContain('Home');
    expect(within(current).getByRole('meter').getAttribute('aria-valuenow')).toBe('50');
    expect(current.textContent).toContain('of a $25.00 monthly limit · $0.40 used today · Read just now');
    expect(within(current).getByRole('link', { name: /Add funds/ }).getAttribute('href')).toBe('https://openrouter.ai/settings/credits');
    await waitFor(() => expect(row(list, /ending in bbbb/).textContent).toContain('$3.00'));
    expect(row(list, /DreamStream usage/).textContent).toContain('62%');
    const anthropic = row(list, /ending in cccc/);
    await waitFor(() => expect(anthropic.textContent).toContain('This month here: 12 requests, $0.50'));
    fireEvent.click(within(anthropic).getByRole('button', { expanded: false }));
    expect(anthropic.textContent).toContain('doesn’t share a balance');
    expect(within(anthropic).queryByRole('button', { name: 'Check now' })).toBeNull();
    expect(within(anthropic).getByRole('link', { name: /Open Anthropic|Open Claude/ })).toBeTruthy();
  });

  it('Check now reads again', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    render(<Studio />);
    const list = await openList();
    await waitFor(() => expect(row(list, /aaaa/).textContent).toContain('$12.40'));
    mocks.check.mockResolvedValue({ report: report('openrouter', 9), saved: true });
    fireEvent.click(list.getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(row(list, /aaaa/).textContent).toContain('$9.00'));
  });

  it('hands the chat to another key of the same provider', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    addKey({ provider: 'openrouter', key: SECOND });
    setActiveKey(listSourceCredentials().find((c) => c.tail === 'aaaa')!.keyId!);
    render(<Studio />);
    const list = await openList();
    const other = row(list, /ending in bbbb/);
    fireEvent.click(within(other).getByRole('button', { expanded: false }));
    fireEvent.click(within(other).getByRole('button', { name: 'Answer with this key' }));
    await waitFor(() => expect(row(list, /ending in bbbb/).textContent).toContain('Answers this chat'));
    expect(getProviderKeyValue('openrouter')).toBe(SECOND);
    expect(mocks.mirror).toHaveBeenCalledWith('owner-1', 'openrouter');
  });

  it('hands the chat to DreamStream and back, and the key stays saved', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    publishAllowanceStatus(usage({ usePlatformAllowance: false }));
    render(<Studio />);
    const list = await openList();
    const dreamstream = row(list, /DreamStream usage/);
    fireEvent.click(within(dreamstream).getByRole('button', { expanded: false }));
    fireEvent.click(within(dreamstream).getByRole('button', { name: 'Answer with DreamStream' }));
    await waitFor(() => expect(dreamstream.textContent).toContain('Answers this chat'));
    expect(mocks.prefs).toHaveBeenCalledWith({ usePlatformAllowance: true });
    expect(chatPaysWith()).toBe('dreamstream');
    expect(getProviderKeyValue('openrouter')).toBe(FIRST);
    const key = row(list, /ending in aaaa/);
    fireEvent.click(within(key).getByRole('button', { expanded: false }));
    fireEvent.click(within(key).getByRole('button', { name: 'Answer with this key' }));
    await waitFor(() => expect(key.textContent).toContain('Answers this chat'));
    expect(chatPaysWith()).toBe('own');
  });

  it('a switch that does not go through says so and changes nothing', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    publishAllowanceStatus(usage({ usePlatformAllowance: false }));
    mocks.prefs.mockResolvedValue(null);
    render(<Studio />);
    const list = await openList();
    const dreamstream = row(list, /DreamStream usage/);
    fireEvent.click(within(dreamstream).getByRole('button', { expanded: false }));
    fireEvent.click(within(dreamstream).getByRole('button', { name: 'Answer with DreamStream' }));
    await waitFor(() => expect(dreamstream.textContent).toContain('That did not go through'));
    expect(chatPaysWith()).toBe('own');
  });

  it('a key of another provider leads to the model picker; a pictures key says what it is for', async () => {
    addKey({ provider: 'anthropic', key: 'demo-anthropic-cccc' });
    addKey({ provider: 'ideogram', key: 'demo-ideogram-dddd' });
    publishAllowanceStatus(usage());
    render(<Studio />);
    const list = await openList();
    const pictures = row(list, /ending in dddd/);
    fireEvent.click(within(pictures).getByRole('button', { expanded: false }));
    expect(pictures.textContent).toContain('Used for pictures and voice');
    const other = row(list, /ending in cccc/);
    fireEvent.click(within(other).getByRole('button', { expanded: false }));
    fireEvent.click(within(other).getByRole('button', { name: 'Pick a model' }));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('turned off, refused and offline each say what they are', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    addKey({ provider: 'deepseek', key: 'demo-deepseek-eeee' });
    mocks.disabled.add('deepseek');
    mocks.check.mockResolvedValue({ report: { ...report('openrouter', 0), status: 'unavailable', refused: true }, saved: false });
    const { rerender } = render(<Studio />);
    const list = await openList();
    await waitFor(() => expect(row(list, /aaaa/).textContent).toContain('no longer accepts this key'));
    expect(within(row(list, /aaaa/)).getByRole('link', { name: 'Replace it in Settings' })).toBeTruthy();
    expect(row(list, /eeee/).textContent).toContain('Turned off');
    mocks.online = false;
    rerender(<Studio admin={false} refreshKey={1} />);
    expect(await list.findByText(/You see the last readings/)).toBeTruthy();
  });

  it('no Add funds link where the app may not show one', async () => {
    mocks.buy = false;
    addKey({ provider: 'openrouter', key: FIRST });
    render(<Studio />);
    const list = await openList();
    expect(list.queryByRole('link', { name: /Add funds/ })).toBeNull();
    expect(list.getByRole('link', { name: /Open OpenRouter/ }).getAttribute('href')).toBe('https://openrouter.ai/keys');
  });
});

describe('an admin', () => {
  it('also sees DreamStream’s own keys and the data sources, under their own headings', async () => {
    publishAllowanceStatus(usage({ governed: false }));
    render(<Studio admin />);
    await waitFor(() => expect(shown()).toBe('$80.00left'));
    const list = await openList();
    const keys = within(await list.findByRole('region', { name: 'Platform keys' }));
    await waitFor(() => expect(keys.getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('$80.00'), expect.stringContaining('$7.00')]));
    const data = within(list.getByRole('region', { name: 'Data sources' }));
    await waitFor(() => expect(data.getByRole('listitem').textContent).toContain('of 1,000 requests a month · 900 used this month'));
    expect(keys.queryByRole('button', { name: /Answer with/ })).toBeNull();
  });

  it('nobody else asks for them or sees the headings', async () => {
    publishAllowanceStatus(usage());
    render(<Studio />);
    const list = await openList();
    expect(list.queryByText('Platform keys')).toBeNull();
    expect(mocks.history).not.toHaveBeenCalled();
    expect(mocks.sources).not.toHaveBeenCalled();
  });
});

describe('the line before a key runs out', () => {
  it('counts the answers left, can be put away, and comes back when the key is empty', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    mocks.check.mockResolvedValue({ report: report('openrouter', 1), saved: true });
    render(<Studio />);
    await waitFor(() => expect(shown()).toBe('$1.00left'));
    expect(document.querySelector('[data-low-balance]')).toBeNull();
    const { id } = listSourceCredentials()[0];
    act(() => { for (let i = 0; i < 3; i += 1) noteSpend(id, 'openrouter', 0.1); });
    expect(document.querySelector('[data-low-balance]')?.textContent).toContain('Enough for about 7 more answers like the last ones on your OpenRouter key.');
    fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
    expect(document.querySelector('[data-low-balance]')).toBeNull();
    mocks.check.mockResolvedValue({ report: { ...report('openrouter', 0), checkedAt: Date.now() + 1 }, saved: true });
    const list = await openList();
    fireEvent.click(list.getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(document.querySelector('[data-low-balance="out"]')?.textContent).toContain('Nothing is left on your OpenRouter key.'));
  });
});
