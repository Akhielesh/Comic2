import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../connectors/index.js', () => ({ connectorRegistry: { get: vi.fn() } }));
vi.mock('../../connectors/store.js', () => ({
  getActiveConnection: vi.fn(),
  toConnectionRef: (r: any) => ({
    id: r.id,
    userId: r.user_id,
    connectorId: r.connector_id,
    accountIdentifier: r.account_identifier,
    grantedScopes: [],
    metadata: {}
  })
}));
vi.mock('../../connectors/credentials.js', () => ({ getValidAccessToken: vi.fn(async () => 'tok') }));
vi.mock('../../connectors/retrieval.js', () => ({ retrieveItems: vi.fn() }));

import { CONNECTOR_TOOL_NAMES, buildConnectorTool } from './connectors.js';
import { connectorRegistry } from '../../connectors/index.js';
import * as store from '../../connectors/store.js';
import * as retrieval from '../../connectors/retrieval.js';
import { ConnectorAuthError } from '../../connectors/types.js';

const row = { id: 'c1', user_id: 'u1', connector_id: 'gmail', status: 'connected', account_identifier: 'a@b.com', granted_scopes: [], metadata: {} };
const okConnector = (items: any[]) => ({
  metadata: { capabilities: { syncable: true } },
  fetch: vi.fn(async () => ({ items }))
});

beforeEach(() => vi.clearAllMocks());

describe('connector AI tools', () => {
  it('registers the expected per-user tools', () => {
    expect(CONNECTOR_TOOL_NAMES).toEqual(
      expect.arrayContaining(['gmail_search', 'drive_search', 'calendar_agenda', 'sheets_read', 'maps_lookup', 'connected_data_search'])
    );
    expect(buildConnectorTool('does_not_exist')).toBeNull();
    for (const n of CONNECTOR_TOOL_NAMES) {
      const t = buildConnectorTool(n, { userId: 'u1' });
      expect(t?.name).toBe(n);
      expect(typeof t?.execute).toBe('function');
    }
  });

  it('tells the model to sign in when there is no user on the turn', async () => {
    const res = await buildConnectorTool('gmail_search')!.execute({ query: 'hi' });
    expect(res.notice?.level).toBe('info');
    expect(res.content).toMatch(/no user is signed in/i);
  });

  it('prompts to connect when the user has no Gmail connection', async () => {
    (store.getActiveConnection as any).mockResolvedValue(null);
    (connectorRegistry.get as any).mockReturnValue(okConnector([]));
    const res = await buildConnectorTool('gmail_search', { userId: 'u1' })!.execute({ query: 'hi' });
    expect(res.notice?.fix).toMatch(/connect Gmail/i);
    // The person gets the button; the model is told not to fill the gap.
    expect(res.failure).toBe('not_connected');
    expect(res.nextStep).toMatchObject({ title: 'Connect Gmail', asksAgain: true, routes: [{ kind: 'connect', connectorId: 'gmail' }] });
    expect(res.content).toMatch(/Do not guess/);
  });

  it('a linked account whose service is silent is a failed read, with no raw words for the person', async () => {
    (store.getActiveConnection as any).mockResolvedValue(row);
    (connectorRegistry.get as any).mockReturnValue({ metadata: { capabilities: {} }, fetch: vi.fn(async () => { throw new Error('quota 429 project=1234'); }) });
    for (const name of ['gmail_search', 'gmail_inbox', 'calendar_agenda', 'drive_search']) {
      const res = await buildConnectorTool(name, { userId: 'u1' })!.execute({ query: 'x' });
      expect(res.failure, name).toBe('provider');
      expect(res.nextStep, name).toBeUndefined();
      expect(res.notice?.message, name).toMatch(/did not answer just now/);
      expect(JSON.stringify(res.notice), name).not.toMatch(/429|1234/);
    }
  });

  it('formats Gmail results with citations, scoped to the user', async () => {
    (store.getActiveConnection as any).mockResolvedValue(row);
    const connector = okConnector([
      { kind: 'document', externalId: 'm1', title: 'Invoice', snippet: 'due friday', url: 'https://mail/m1', occurredAt: '2026-01-02T00:00:00Z' }
    ]);
    (connectorRegistry.get as any).mockReturnValue(connector);

    const res = await buildConnectorTool('gmail_search', { userId: 'u1' })!.execute({ query: 'invoice' });
    expect(res.content).toMatch(/Invoice/);
    expect(res.citations?.[0]?.url).toBe('https://mail/m1');
    // Scoped: looked up the signed-in user's connection.
    expect(store.getActiveConnection).toHaveBeenCalledWith('u1', 'gmail');
  });

  it('the inbox says who waits, what is due and what the person waits for', async () => {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    const mail = (id: string, name: string, snippet: string, more = {}) => ({ id, threadId: `t-${id}`, subject: `About ${id}`, from: { name, email: `${id}@example.org` }, snippet, date: at, url: `https://mail.example.org/${id}`, ...more });
    const fetch = vi.fn(async ({ resource }: { resource: string }) =>
      resource === 'waiting'
        ? { emails: [mail('w', 'Me', 'Can you send the quote?', { threadId: 't-c', to: 'Priya <priya@example.org>', lastFromMe: true })] }
        : { emails: [mail('a', 'Dana', 'Could we move the review?'), mail('b', 'Harbour Power', 'Amount due: €48.20.'), mail('c', 'Priya', 'Will you decide today?')], nextCursor: null });
    (store.getActiveConnection as any).mockResolvedValue({ ...row, granted_scopes: ['https://www.googleapis.com/auth/gmail.readonly'] });
    (connectorRegistry.get as any).mockReturnValue({ metadata: {}, fetch });
    const res = await buildConnectorTool('gmail_inbox', { userId: 'u1' })!.execute({});
    const data = res.artifacts![0].data as any;
    expect(fetch.mock.calls.map(([c]) => c.resource).sort()).toEqual(['inbox', 'waiting']);
    expect(data.waiting).toHaveLength(1);
    expect(data.emails.find((e: any) => e.id === 'c').answered).toBe(true);
    expect(data.canModify).toBeUndefined();
    expect(Date.parse(data.fetchedAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(res.content).toMatch(/Dana/);
    expect(res.content).toMatch(/€48\.20/);
  });

  it('the inbox stands without the sent mail, and may change mail only with the right to', async () => {
    const fetch = vi.fn(async ({ resource }: { resource: string }) => {
      if (resource === 'waiting') throw new Error('slow');
      return { emails: [], nextCursor: null };
    });
    (store.getActiveConnection as any).mockResolvedValue({ ...row, granted_scopes: ['https://www.googleapis.com/auth/gmail.modify'] });
    (connectorRegistry.get as any).mockReturnValue({ metadata: {}, fetch });
    const res = await buildConnectorTool('gmail_inbox', { userId: 'u1' })!.execute({});
    expect(res.failure).toBeUndefined();
    expect(res.artifacts![0].data).toMatchObject({ emails: [], canModify: true });
    expect((res.artifacts![0].data as any).waiting).toBeUndefined();
  });

  const calendarRow = { ...row, connector_id: 'google_calendar', granted_scopes: ['https://www.googleapis.com/auth/calendar.events'] };
  const plan = { id: 'e1', title: 'Dentist', start: '2027-03-02T10:00:00Z', end: '2027-03-02T10:45:00Z' };

  it('a calendar draft shows its day, and a change what is there now', async () => {
    const fetch = vi.fn(async ({ resource }: { resource: string; params: Record<string, unknown> }) => (resource === 'event' ? { event: plan } : { events: [plan] }));
    (store.getActiveConnection as any).mockResolvedValue(calendarRow);
    (connectorRegistry.get as any).mockReturnValue({ metadata: {}, fetch });
    const made = await buildConnectorTool('calendar_create_event', { userId: 'u1' })!.execute({ title: 'Call', start: '2027-03-02T10:30:00Z', end: '2027-03-02T11:00:00Z' });
    expect(made.artifacts![0].data).toMatchObject({ action: 'create', event: { title: 'Call' }, day: { events: [plan], from: '2027-03-01T10:30:00.000Z', to: '2027-03-03T11:00:00.000Z' } });
    expect((made.artifacts![0].data as any).before).toBeUndefined();
    expect(fetch.mock.calls.map(([c]) => c.resource)).toEqual(['agenda']);

    const moved = await buildConnectorTool('calendar_update_event', { userId: 'u1' })!.execute({ eventId: 'e1', start: '2027-03-04T10:00:00Z' });
    expect(moved.artifacts![0].data).toMatchObject({ action: 'update', before: plan, day: { from: '2027-03-01T10:00:00.000Z', to: '2027-03-05T10:00:00.000Z' } });
  });

  it('a calendar draft stands when the calendar does not answer', async () => {
    (store.getActiveConnection as any).mockResolvedValue(calendarRow);
    (connectorRegistry.get as any).mockReturnValue({ metadata: {}, fetch: vi.fn(async () => { throw new Error('slow'); }) });
    const res = await buildConnectorTool('calendar_delete_event', { userId: 'u1' })!.execute({ eventId: 'e1', title: 'Dentist' });
    expect(res.failure).toBeUndefined();
    expect(res.artifacts![0].data).toMatchObject({ action: 'delete', event: { eventId: 'e1' } });
    expect((res.artifacts![0].data as any).day).toBeUndefined();
  });

  it('maps a revoked token to a reconnect prompt', async () => {
    (store.getActiveConnection as any).mockResolvedValue(row);
    (connectorRegistry.get as any).mockReturnValue({
      metadata: { capabilities: {} },
      fetch: vi.fn(async () => {
        throw new ConnectorAuthError('unauthorized', 'revoked');
      })
    });
    const res = await buildConnectorTool('drive_search', { userId: 'u1' })!.execute({ query: 'x' });
    expect(res.notice?.level).toBe('warn');
    expect(res.notice?.fix).toMatch(/reconnect/i);
    expect(res).toMatchObject({ failure: 'not_connected', nextStep: { routes: [{ kind: 'connect', connectorId: 'google_drive', again: true }] } });
  });

  it('connected_data_search runs a scoped RAG query over synced items', async () => {
    (retrieval.retrieveItems as any).mockResolvedValue([
      { title: 'Doc A', snippet: 'about widgets', url: 'https://x/a', author: null, occurred_at: '2026-01-01T00:00:00Z', connector_id: 'google_drive', kind: 'document' }
    ]);
    const res = await buildConnectorTool('connected_data_search', { userId: 'u1' })!.execute({ query: 'widgets' });
    expect(retrieval.retrieveItems).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', query: 'widgets' }));
    expect(res.content).toMatch(/Doc A/);
    expect(res.citations?.[0]?.url).toBe('https://x/a');
  });
});
