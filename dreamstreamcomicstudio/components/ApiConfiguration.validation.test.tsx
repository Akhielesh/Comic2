// API Configuration never re-validates keys on a timer (a timed /api call keeps the sleepable
// backend awake, and the old 10-minute setInterval re-sent every stored key). Keys are checked
// on add, on the explicit Verify button, and — when a row is shown — only if the stored verdict
// is over 24 hours old (BK-0).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const validateApiKey = vi.hoisted(() =>
  vi.fn(async (provider: string) => ({ provider, status: 'valid' as const, valid: true, message: 'Valid key.' }))
);
const reconcileProviderMirror = vi.hoisted(() => vi.fn(async (): Promise<'synced' | 'failed'> => 'synced'));
vi.mock('../services/keyValidation', () => ({ validateApiKey, KEY_CHECK_UNAVAILABLE_COPY: 'Couldn’t check this key right now — try Verify.' }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../services/accountProviderUsage', () => ({
  fetchAccountProviderUsage: vi.fn(async () => ({ providers: [], balanceReports: [], from: '2026-11-01', generatedAt: '2026-11-05', sources: { models: 'available', connectors: 'available', balances: 'available' } })),
  checkPersonalProviderBalance: vi.fn()
}));
vi.mock('../services/modelCatalog', () => ({ fetchModelCatalog: vi.fn(async () => ({ models: [] })) }));
vi.mock('./ModelSelectionPanel', () => ({ ModelSelectionPanel: () => null }));
vi.mock('../services/byokSync', () => ({ reconcileProviderMirror }));
// Who is looking (the buy-link rule inside the iOS app reads it): null until a test says.
const allowance = vi.hoisted(() => ({ status: null as null | { governed: boolean } }));
vi.mock('../services/usageAllowance', () => ({
  USAGE_EXHAUSTED_COPY: '',
  fetchAllowanceStatus: vi.fn(async () => null),
  formatPctLeft: () => '',
  getLastAllowanceStatus: () => allowance.status,
  patchBillingPrefs: vi.fn(async () => null),
  publishAllowanceStatus: vi.fn(),
  refreshAllowanceStatus: vi.fn(async () => null),
  resetsLabel: () => null,
  subscribeAllowanceStatus: () => () => undefined
}));

const { ApiConfiguration } = await import('./ApiConfiguration');
const { addKey, listKeys, setKeyValidation, setAccountKeyMeta, PROVIDER_META } = await import('../services/apiKeys');

const HOUR = 60 * 60 * 1000;
const T0 = new Date('2026-11-05T12:00:00Z').getTime();

const seedKey = (
  provider: 'openrouter' | 'nvidia',
  key: string,
  checkedAgoMs: number,
  verdict: { state: 'valid' | 'invalid'; message: string } = { state: 'valid', message: 'Valid key.' }
) => {
  vi.setSystemTime(T0 - checkedAgoMs);
  const k = addKey({ provider, label: `${provider} mine`, key });
  setKeyValidation(k.id, verdict.state, verdict.message);
  vi.setSystemTime(T0);
  return k;
};

const UNAVAILABLE = { provider: 'openrouter', status: 'unavailable' as const, valid: false, message: 'Sign in again to check this key.' };

const openProvider = (provider: 'openrouter' | 'nvidia') => {
  fireEvent.click(screen.getAllByText(PROVIDER_META[provider].label)[0]);
};

beforeEach(() => {
  window.localStorage.clear();
  validateApiKey.mockClear();
  reconcileProviderMirror.mockClear();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('API Configuration key validation', () => {
  it('checks an account-only key only when requested and does not label it connected', async () => {
    setAccountKeyMeta([{ provider: 'openrouter', suffix: '1234' }]);
    render(<ApiConfiguration />);
    if (!screen.queryByRole('button', { name: 'Verify account key' })) await act(async () => { openProvider('openrouter'); });
    expect(screen.getByText('Key saved')).toBeInTheDocument();
    expect(validateApiKey).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Verify account key' })); });
    expect(validateApiKey).toHaveBeenCalledWith('openrouter');
    expect(screen.getByRole('status')).toHaveTextContent('Account key authenticated. Access can vary by model.');
  });

  it('account-check failures use calm status copy instead of displaying response text', async () => {
    setAccountKeyMeta([{ provider: 'openrouter', suffix: '1234' }]);
    validateApiKey.mockResolvedValueOnce({ provider: 'openrouter', status: 'unavailable', valid: false, message: 'Raw upstream detail: internal.example' } as never);
    render(<ApiConfiguration />);
    if (!screen.queryByRole('button', { name: 'Verify account key' })) await act(async () => { openProvider('openrouter'); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Verify account key' })); });
    expect(screen.getByRole('status')).toHaveTextContent('Couldn’t check this key right now — try Verify.');
    expect(screen.queryByText(/internal\.example/)).not.toBeInTheDocument();
  });

  it('rotation starts a new check while an old check is in flight and ignores the old verdict', async () => {
    seedKey('openrouter', 'sk-or-original', 25 * HOUR);
    let finishOld!: (value: never) => void;
    validateApiKey.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    fireEvent.click(screen.getByTitle('Edit label / limit'));
    fireEvent.change(screen.getByPlaceholderText('Leave blank to keep this key'), { target: { value: 'sk-or-replacement' } });
    await act(async () => { fireEvent.click(screen.getByTitle('Save')); });
    expect(validateApiKey).toHaveBeenCalledTimes(2);
    expect(validateApiKey).toHaveBeenLastCalledWith('openrouter', 'sk-or-replacement');
    expect(reconcileProviderMirror).toHaveBeenCalledWith('user-1', 'openrouter');
    await act(async () => { finishOld({ provider: 'openrouter', status: 'invalid', valid: false, message: 'Rejected old key.' } as never); });
    expect(listKeys()[0]).toMatchObject({ key: 'sk-or-replacement', validation: 'valid' });
    expect(screen.queryByText('Rejected old key.')).not.toBeInTheDocument();
  });

  it('registers no interval: an hour (and a day) open validates nothing', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    seedKey('openrouter', 'sk-or-mine', 0);
    seedKey('nvidia', 'nvapi-mine', 0);
    render(<ApiConfiguration />);
    await act(async () => { await vi.advanceTimersByTimeAsync(HOUR); });
    expect(validateApiKey).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(24 * HOUR); });
    expect(validateApiKey).not.toHaveBeenCalled();
    expect(setIntervalSpy).not.toHaveBeenCalled();
  });

  it('opening a provider re-checks nothing when the verdict is under 24 h old', async () => {
    seedKey('openrouter', 'sk-or-mine', 2 * HOUR);
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(screen.getByText('openrouter mine')).toBeInTheDocument();
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('opening a provider re-checks once when the verdict is over 24 h old', async () => {
    seedKey('openrouter', 'sk-or-mine', 25 * HOUR);
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).toHaveBeenCalledTimes(1);
    expect(validateApiKey).toHaveBeenCalledWith('openrouter', 'sk-or-mine');
  });

  it('the Verify button checks that key, on demand', async () => {
    seedKey('openrouter', 'sk-or-mine', 0);
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTitle('Verify key is valid')); });
    expect(validateApiKey).toHaveBeenCalledTimes(1);
    expect(validateApiKey).toHaveBeenCalledWith('openrouter', 'sk-or-mine');
  });

  it('a newly added key is checked once, on add', async () => {
    render(<ApiConfiguration />);
    // With no keys yet, the first provider (OpenRouter) opens by itself.
    if (!screen.queryByLabelText('OpenRouter API key')) await act(async () => { openProvider('openrouter'); });
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), { target: { value: 'sk-or-new' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Add$/ })); });
    expect(validateApiKey).toHaveBeenCalledTimes(1);
    expect(validateApiKey).toHaveBeenCalledWith('openrouter', 'sk-or-new');
    expect(reconcileProviderMirror).toHaveBeenCalledWith('user-1', 'openrouter');
  });

  it('keeps the account key untouched when a spare is added and syncs it once activated', async () => {
    const original = seedKey('openrouter', 'sk-or-original', 0);
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), { target: { value: 'sk-or-spare' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Add$/ })); });
    expect(listKeys().find((key) => key.active)?.id).toBe(original.id);
    expect(reconcileProviderMirror).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByTitle('Set as active')); });
    expect(listKeys().find((key) => key.active)?.key).toBe('sk-or-spare');
    expect(reconcileProviderMirror).toHaveBeenCalledOnce();
  });

  it('surfaces a failed account sync and lets the user retry without re-entering the key', async () => {
    reconcileProviderMirror.mockResolvedValueOnce('failed');
    render(<ApiConfiguration />);
    if (!screen.queryByLabelText('OpenRouter API key')) await act(async () => { openProvider('openrouter'); });
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), { target: { value: 'sk-or-new' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Add$/ })); });
    expect(screen.getByRole('status')).toHaveTextContent('Your account key could not sync');
    expect(listKeys().find((key) => key.active)?.key).toBe('sk-or-new');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry sync' })); });
    expect(reconcileProviderMirror).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry sync' })).not.toBeInTheDocument();
  });

  it('a check that could not run shows no Invalid badge, stores nothing, and the next open re-checks', async () => {
    seedKey('openrouter', 'sk-or-mine', 25 * HOUR);
    validateApiKey.mockResolvedValueOnce(UNAVAILABLE as never);
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Sign in again to check this key.');
    expect(screen.queryByText('Invalid')).not.toBeInTheDocument();
    // The previous verdict and its time are kept — nothing was recorded.
    expect(listKeys()[0]).toMatchObject({ validation: 'valid', validatedAt: T0 - 25 * HOUR, validationMessage: 'Valid key.' });
    // Close and reopen the card: the stale verdict is checked again.
    await act(async () => { openProvider('openrouter'); });
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).toHaveBeenCalledTimes(2);
  });

  it('a new key whose first check could not run reads Unchecked, not Invalid', async () => {
    validateApiKey.mockResolvedValueOnce({ ...UNAVAILABLE, message: 'Couldn’t check this key right now — try Verify.' } as never);
    render(<ApiConfiguration />);
    if (!screen.queryByLabelText('OpenRouter API key')) await act(async () => { openProvider('openrouter'); });
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), { target: { value: 'sk-or-new' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Add$/ })); });
    expect(screen.getByText('Unchecked')).toBeInTheDocument();
    expect(screen.queryByText('Invalid')).not.toBeInTheDocument();
    expect(listKeys()[0].validatedAt).toBeUndefined();
  });

  it.each([
    'Validation failed (HTTP 401).',
    'Could not validate: Failed to fetch.',
    'Could not reach NVIDIA Build: connect ECONNREFUSED 10.0.0.7:443.',
    'NVIDIA returned 503.',
    'OpenRouter rejected this key (or it could not be reached).'
  ])('an old non-verdict stored as Invalid (%s) under 24 h old is not shown, and is re-checked on open', async (message) => {
    seedKey('openrouter', 'sk-or-mine', HOUR, { state: 'invalid', message });
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Invalid')).not.toBeInTheDocument();
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(screen.getByText('Valid')).toBeInTheDocument();
  });

  it('a real Invalid verdict under 24 h old stays, with its reason, and is not re-checked', async () => {
    seedKey('openrouter', 'sk-or-mine', HOUR, { state: 'invalid', message: 'OpenRouter rejected this key.' });
    render(<ApiConfiguration />);
    await act(async () => { openProvider('openrouter'); });
    expect(validateApiKey).not.toHaveBeenCalled();
    expect(screen.getByText('Invalid')).toBeInTheDocument();
    expect(screen.getByText('OpenRouter rejected this key.')).toBeInTheDocument();
  });
});

// IOS-1 (owner decision 27): every top-up link follows one rule. On the web Add funds always shows; inside the DreamStream
// iOS app it shows only where the app says its storefront allows buying on the web (services/appBridge buyLinksAllowed).
describe('Add funds inside the DreamStream iOS app', () => {
  const installApp = (buyOnWeb: boolean, version = 1, v2: Record<string, unknown> = {}) => {
    const postMessage = (m: { id: string; type: string }) =>
      Promise.resolve(
        m.type === 'bridge.hello'
          ? { v: 1, id: m.id, status: 'success', version, actions: ['app.context'] }
          : { v: 1, id: m.id, status: 'success', surface: 'studio', buyOnWeb, ...v2 }
      );
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
  };
  beforeEach(() => {
    // An admin or exempt account (no usage limit applies): only the app's flag decides.
    allowance.status = { governed: false };
  });
  afterEach(async () => {
    allowance.status = null;
    delete (window as unknown as { webkit?: unknown }).webkit;
    (await import('../services/appBridge')).resetAppBridgeForTests();
  });

  it('shows on the web, hides in the app without buyOnWeb, and shows in the app with it', async () => {
    const bridge = await import('../services/appBridge');
    const fundsHrefs = () => screen.queryAllByRole('link', { name: /Add funds/ }).map((a) => a.getAttribute('href'));
    const show = async () => {
      const view = render(<ApiConfiguration />);
      if (!screen.queryByLabelText('OpenRouter API key')) await act(async () => { openProvider('openrouter'); });
      return view;
    };
    let view = await show();
    expect(fundsHrefs()).toEqual(['https://openrouter.ai/settings/credits']);
    view.unmount();
    for (const buyOnWeb of [false, true]) {
      bridge.resetAppBridgeForTests();
      installApp(buyOnWeb);
      await act(async () => { await bridge.startAppBridge(); });
      view = await show();
      expect(fundsHrefs(), `buyOnWeb ${buyOnWeb}`).toEqual(buyOnWeb ? ['https://openrouter.ai/settings/credits'] : []);
      // The way to a key stays either way.
      expect(screen.getAllByRole('link', { name: /Get a key/ }).length).toBeGreaterThan(0);
      view.unmount();
    }
  });

  it('a v2 app decides by canBuyLink; a governed person (or one not known yet) never sees it, whatever the app says', async () => {
    const bridge = await import('../services/appBridge');
    const fundsHrefs = () => screen.queryAllByRole('link', { name: /Add funds/ }).map((a) => a.getAttribute('href'));
    const inApp = async (buyOnWeb: boolean, version: number, v2: Record<string, unknown>) => {
      bridge.resetAppBridgeForTests();
      installApp(buyOnWeb, version, v2);
      await act(async () => { await bridge.startAppBridge(); });
      const view = render(<ApiConfiguration />);
      if (!screen.queryByLabelText('OpenRouter API key')) await act(async () => { openProvider('openrouter'); });
      const hrefs = fundsHrefs();
      view.unmount();
      return hrefs;
    };
    expect(await inApp(false, 2, { canBuyLink: true })).toEqual(['https://openrouter.ai/settings/credits']);
    expect(await inApp(true, 2, { canBuyLink: false })).toEqual([]);
    expect(await inApp(true, 2, {})).toEqual([]);
    for (const status of [{ governed: true }, null]) {
      allowance.status = status;
      expect(await inApp(true, 2, { canBuyLink: true }), JSON.stringify(status)).toEqual([]);
      expect(await inApp(true, 1, {}), JSON.stringify(status)).toEqual([]);
    }
  });
});
