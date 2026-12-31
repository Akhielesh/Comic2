// Settings, custom MCP servers: a ready-made choice that needs the person's own key fills the form in, asks for that
// key (never for a header), says what it does before it is added, and saves the key under the service's own header.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('../services/accountProviderUsage', () => ({
  fetchAccountProviderUsage: vi.fn(async () => ({ providers: [], balanceReports: [], from: '2026-11-01', generatedAt: '2026-11-05', sources: { models: 'available', connectors: 'available', balances: 'available' } })),
  checkPersonalProviderBalance: vi.fn()
}));
vi.mock('../services/modelCatalog', () => ({ fetchModelCatalog: vi.fn(async () => ({ models: [] })) }));
vi.mock('./ModelSelectionPanel', () => ({ ModelSelectionPanel: () => null }));
vi.mock('../services/byokSync', () => ({ reconcileProviderMirror: vi.fn(async () => 'synced') }));
vi.mock('../services/usageAllowance', () => ({
  USAGE_EXHAUSTED_COPY: '',
  fetchAllowanceStatus: vi.fn(async () => null),
  formatPctLeft: () => '',
  getLastAllowanceStatus: () => null,
  patchBillingPrefs: vi.fn(async () => null),
  publishAllowanceStatus: vi.fn(),
  refreshAllowanceStatus: vi.fn(async () => null),
  resetsLabel: () => null,
  subscribeAllowanceStatus: () => () => undefined
}));

const { ApiConfiguration } = await import('./ApiConfiguration');
const { listMcpServers } = await import('../services/mcpServers');

const address = () => screen.getByPlaceholderText<HTMLInputElement>('https://server.example.com/mcp');

beforeEach(() => {
  window.localStorage.clear();
  render(<ApiConfiguration />);
});
afterEach(cleanup);

describe('Browser Use as a ready-made choice', () => {
  it('fills the form, takes the bare key hidden, and saves it under the service’s header', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Browser Use' }));
    expect(address().value).toBe('https://api.browser-use.com/v3/mcp');
    const key = screen.getByLabelText<HTMLInputElement>('Browser Use API key');
    expect(key.type).toBe('password');
    fireEvent.change(key, { target: { value: 'test-key' } });
    fireEvent.click(screen.getByRole('button', { name: /add server/i }));
    expect(listMcpServers()).toMatchObject([
      { name: 'Browser Use', url: 'https://api.browser-use.com/v3/mcp', headers: { 'X-Browser-Use-API-Key': 'test-key' } }
    ]);
    // The row says that a key is saved, and never shows it.
    expect(screen.getByText(/api\.browser-use\.com\/v3\/mcp · auth/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('test-key');
  });

  it('says what it does and who pays before anything is added, and where the key comes from', () => {
    expect(screen.getByText(/runs a real browser on browser-use\.com with your own key, and your account there pays for it/)).toBeTruthy();
    expect(screen.getByText(/Never put passwords in the chat/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Get a Browser Use key' });
    expect(link.getAttribute('href')).toBe('https://cloud.browser-use.com');
    expect(link.getAttribute('rel')).toMatch(/noreferrer/);
  });

  it('every other server is asked for its Authorization header, as before', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Hugging Face' }));
    const field = screen.getByLabelText<HTMLInputElement>('Authorization header');
    expect(field.type).toBe('text');
    fireEvent.change(field, { target: { value: 'Bearer test-token' } });
    fireEvent.click(screen.getByRole('button', { name: /add server/i }));
    expect(listMcpServers()[0].headers).toEqual({ Authorization: 'Bearer test-token' });
  });
});

describe('a key stays with the server it was typed for', () => {
  const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const add = () => fireEvent.click(screen.getByRole('button', { name: /add server/i }));

  it.each([
    ['Browser Use', 'Browser Use API key', 'Context7', 'Authorization header'],
    ['Hugging Face', 'Authorization header', 'Browser Use', 'Browser Use API key']
  ])('one typed for %s is gone once another service is chosen', (typedFor, itsField, chosen, chosenField) => {
    choose(typedFor);
    fireEvent.change(screen.getByLabelText(itsField), { target: { value: 'test-key' } });
    choose(chosen);
    expect(screen.getByLabelText<HTMLInputElement>(chosenField).value).toBe('');
    add();
    expect(listMcpServers().map((s) => [s.name, s.headers])).toEqual([[chosen, undefined]]);
  });

  it('an address emptied or changed by hand does not carry the key to another service', () => {
    const key = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
    choose('Browser Use');
    fireEvent.change(key('Browser Use API key'), { target: { value: 'test-key' } });
    fireEvent.change(address(), { target: { value: '' } });
    // Another address asks for a header in plain sight.
    expect(key('Authorization header').value).toBe('');
    choose('Context7');
    expect(key('Authorization header').value).toBe('');
    fireEvent.change(address(), { target: { value: 'https://otter.example/mcp' } });
    expect(key('Authorization header').value).toBe('');
    // Back at the service it was typed for, nobody has to look the key up again.
    choose('Browser Use');
    expect(key('Browser Use API key').value).toBe('test-key');
    choose('Context7');
    add();
    expect(listMcpServers().map((s) => [s.name, s.headers])).toEqual([['Context7', undefined]]);
    choose('Browser Use');
    expect(key('Browser Use API key').value).toBe('');
  });

  it('a key typed for an address of one’s own does not go to a ready-made service', () => {
    fireEvent.change(address(), { target: { value: 'https://otter.example/mcp' } });
    fireEvent.change(screen.getByLabelText('Authorization header'), { target: { value: 'Bearer own-key' } });
    fireEvent.change(address(), { target: { value: '' } });
    choose('Hugging Face');
    add();
    expect(listMcpServers()[0].headers).toBeUndefined();
  });

  it('choosing the same service again, or choosing one after pasting its key, keeps the key', () => {
    fireEvent.change(screen.getByLabelText('Authorization header'), { target: { value: 'test-key' } });
    choose('Browser Use');
    fireEvent.change(address(), { target: { value: `${address().value}/` } });
    choose('Browser Use');
    expect(screen.getByLabelText<HTMLInputElement>('Browser Use API key').value).toBe('test-key');
    add();
    expect(listMcpServers()[0].headers).toEqual({ 'X-Browser-Use-API-Key': 'test-key' });
  });
});
