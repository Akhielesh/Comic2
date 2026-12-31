import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorsPage } from './ConnectorsPage';
import type { CatalogEntry, ConnectionSummary } from '../../services/connectorsApi';

const api = vi.hoisted(() => ({
  fetchCatalog: vi.fn(),
  fetchConnections: vi.fn(),
  connectConnector: vi.fn(),
  connectGoogleServices: vi.fn(),
  syncConnection: vi.fn(),
  disconnectConnection: vi.fn()
}));
vi.mock('../../services/connectorsApi', () => api);

const gmail: CatalogEntry = {
  id: 'gmail',
  displayName: 'Gmail',
  description: 'Search email',
  icon: 'Mail',
  category: 'google_workspace',
  authType: 'user_oauth',
  providerGroup: 'google',
  requiredScopes: [],
  capabilities: { searchable: true, syncable: true, realtime: false, apiKeyBased: false },
  userProvidesKey: false,
  configured: true
};
const maps: CatalogEntry = {
  ...gmail,
  id: 'google_maps',
  displayName: 'Google Maps',
  description: 'Find places',
  authType: 'api_key',
  providerGroup: undefined,
  userProvidesKey: true
};

beforeEach(() => {
  vi.resetAllMocks();
  api.fetchCatalog.mockResolvedValue([gmail, maps]);
  api.fetchConnections.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Connector settings', () => {
  it('opens the consent popup during the click and only handles results from that window', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    let finish!: (value: { authorizationUrl: string }) => void;
    api.connectGoogleServices.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));

    render(<ConnectorsPage embedded />);
    await screen.findByText('Add a connection');
    fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Connect 1' }));
    expect(open).toHaveBeenCalledOnce();
    expect(popup.document.body.textContent).toBe('Opening Google…');
    expect(popup.location.href).toBe('');
    expect(api.connectGoogleServices).toHaveBeenCalledWith(['gmail']);

    await act(async () => { finish({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' }); });
    expect(popup.location.href).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const data = { type: 'connector-oauth-result', connected: 'gmail' };
    act(() => window.dispatchEvent(new MessageEvent('message', { data, source: window })));
    expect(popup.close).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new MessageEvent('message', { data, source: popup as unknown as Window })));
    expect(popup.close).toHaveBeenCalledOnce();
    expect(api.fetchConnections).toHaveBeenCalledTimes(2);
  });

  it('lets a user replace an expired Maps key from its Reconnect button', async () => {
    const expired: ConnectionSummary = {
      id: 'maps-connection',
      connectorId: maps.id,
      status: 'expired',
      authType: 'api_key',
      accountIdentifier: 'maps',
      accountLabel: 'Maps for work',
      grantedScopes: [],
      lastError: null,
      lastSyncAt: null,
      sync: null
    };
    api.fetchConnections.mockResolvedValue([expired]);
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: { ...expired, status: 'connected' } });
    render(<ConnectorsPage embedded />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }));
    const dialog = screen.getByRole('dialog', { name: 'Connect Google Maps' });
    expect(api.connectConnector).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('API key'), { target: { value: 'sample-map-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save & connect' }));
    await waitFor(() => expect(api.connectConnector).toHaveBeenCalledWith('google_maps', { apiKey: 'sample-map-key' }));
  });

  describe('opened from a card in the chat for one account', () => {
    const drive: CatalogEntry = { ...gmail, id: 'google_drive', displayName: 'Google Drive', description: 'Search files' };
    const linkedGmail: ConnectionSummary = {
      id: 'c1', connectorId: 'gmail', status: 'connected', authType: 'user_oauth', accountIdentifier: 'me', accountLabel: 'Mail', grantedScopes: [], lastError: null, lastSyncAt: null, sync: null
    };
    const ticked = () => within(screen.getByRole('dialog')).getAllByRole('checkbox').filter((b) => (b as HTMLInputElement).checked || b.getAttribute('aria-checked') === 'true').length;

    it('opens the Google window with that account ticked, beside what is linked and nothing else', async () => {
      api.fetchCatalog.mockResolvedValue([gmail, drive, maps]);
      api.fetchConnections.mockResolvedValue([linkedGmail]);
      render(<ConnectorsPage embedded wanted={['google_drive']} />);
      expect(await screen.findByRole('dialog')).toBeTruthy();
      expect(ticked()).toBe(2);
      cleanup();
      api.fetchConnections.mockResolvedValue([]);
      render(<ConnectorsPage embedded wanted={['google_drive']} />);
      expect(await screen.findByRole('dialog')).toBeTruthy();
      expect(ticked()).toBe(1);
    });

    it('stays the plain page when the account is linked already, and when nothing was asked for', async () => {
      api.fetchConnections.mockResolvedValue([linkedGmail]);
      render(<ConnectorsPage embedded wanted={['gmail']} />);
      await screen.findByText('Add a connection');
      expect(screen.queryByRole('dialog')).toBeNull();
      cleanup();
      render(<ConnectorsPage embedded />);
      await screen.findByText('Add a connection');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it.each([
      ['told the card once Google confirmed, with the accounts that are linked now', { connected: 'gmail' }, [['gmail']]],
      ['told it nothing when Google said no', { error: 'access_denied' }, []]
    ])('%s', async (_name, result, expected) => {
      const heard: string[][] = [];
      const onLinked = (e: Event) => heard.push((e as CustomEvent<{ ids: string[] }>).detail.ids);
      window.addEventListener('dreamstream:accounts-linked', onLinked);
      const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
      vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
      api.connectGoogleServices.mockResolvedValue({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' });
      render(<ConnectorsPage embedded wanted={['gmail']} />);
      const dialog = await screen.findByRole('dialog');
      await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Connect 1' })); });
      expect(heard).toEqual([]);
      api.fetchConnections.mockResolvedValue([linkedGmail, { ...linkedGmail, id: 'c2', connectorId: 'google_drive', status: 'expired' }]);
      await act(async () => window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', ...result }, source: popup as unknown as Window })));
      await waitFor(() => expect(api.fetchConnections).toHaveBeenCalledTimes(2));
      expect(heard).toEqual(expected);
      window.removeEventListener('dreamstream:accounts-linked', onLinked);
    });
  });
});
