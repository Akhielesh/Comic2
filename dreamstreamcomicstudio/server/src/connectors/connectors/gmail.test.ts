import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GmailConnector } from './gmail.js';
import { ConnectorAuthError } from '../types.js';
import type { SyncContext } from '../types.js';

const mockResponse = (body: any, init: { status?: number } = {}) => {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => body
  } as unknown as Response;
};

const sampleMessage = (id: string) => ({
  id,
  threadId: `thread-${id}`,
  snippet: `snippet for ${id}`,
  internalDate: '1700000000000',
  labelIds: ['INBOX'],
  payload: {
    headers: [
      { name: 'From', value: 'alice@example.com' },
      { name: 'Subject', value: `Subject ${id}` },
      { name: 'Date', value: 'Wed, 15 Nov 2023 00:00:00 +0000' }
    ]
  }
});

const ctx = (cursor: Record<string, unknown> = {}): SyncContext => ({
  connection: { id: 'c1', userId: 'u1', connectorId: 'gmail', accountIdentifier: 'a@b.com', grantedScopes: [], metadata: {} },
  getAccessToken: async () => 'tok',
  cursor,
  limit: 2
});

// Route a mocked fetch by URL shape.
const router = (handlers: {
  profile?: () => any;
  list?: (url: string) => any;
  message?: (id: string) => any;
  history?: (url: string) => any;
}) =>
  vi.fn(async (url: string) => {
    if (url.includes('/profile')) return mockResponse(handlers.profile?.() ?? { historyId: '1000' });
    if (url.includes('/history')) return mockResponse(handlers.history?.(url) ?? { history: [] });
    const m = url.match(/\/messages\/([^?]+)/);
    if (m) {
      const r = handlers.message?.(decodeURIComponent(m[1]));
      if (r?.__status) return mockResponse(r.body, { status: r.__status });
      return mockResponse(r ?? sampleMessage(decodeURIComponent(m[1])));
    }
    if (url.includes('/messages')) {
      const r = handlers.list?.(url);
      if (r?.__status) return mockResponse(r.body, { status: r.__status });
      return mockResponse(r ?? { messages: [] });
    }
    return mockResponse({}, { status: 404 });
  });

describe('GmailConnector.normalize', () => {
  it('maps a Gmail message to a normalized document', () => {
    const items = new GmailConnector().normalize(sampleMessage('a'));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'document',
      externalId: 'a',
      title: 'Subject a',
      author: 'alice@example.com',
      occurredAt: new Date(1700000000000).toISOString()
    });
    expect(items[0].payload).toMatchObject({ threadId: 'thread-a', labelIds: ['INBOX'] });
  });

  it('handles an empty/malformed message safely', () => {
    expect(new GmailConnector().normalize({})).toEqual([]);
    expect(new GmailConnector().normalize(null)).toEqual([]);
  });
});

describe('GmailConnector sync (mocked Google)', () => {
  beforeEach(() => {});
  afterEach(() => vi.restoreAllMocks());

  it('full sync fetches a page, captures historyId, and signals more pages', async () => {
    global.fetch = router({
      profile: () => ({ historyId: '1000' }),
      list: () => ({ messages: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'PAGE2' }),
      message: (id) => sampleMessage(id)
    }) as any;

    const res = await new GmailConnector().syncFull(ctx());
    expect(res.items.map((i) => i.externalId).sort()).toEqual(['a', 'b']);
    expect(res.cursor).toEqual({ pageToken: 'PAGE2', historyId: '1000' });
    expect(res.hasMore).toBe(true);
  });

  it('full sync final page drops the pageToken and keeps historyId', async () => {
    global.fetch = router({
      profile: () => ({ historyId: '2000' }),
      list: () => ({ messages: [{ id: 'a' }] }),
      message: (id) => sampleMessage(id)
    }) as any;

    const res = await new GmailConnector().syncFull(ctx());
    expect(res.cursor).toEqual({ historyId: '2000' });
    expect(res.hasMore).toBe(false);
  });

  it('incremental sync resumes from a historyId via users.history', async () => {
    global.fetch = router({
      history: () => ({ history: [{ messagesAdded: [{ message: { id: 'c' } }] }], historyId: '2100' }),
      message: (id) => sampleMessage(id)
    }) as any;

    const res = await new GmailConnector().syncIncremental(ctx({ historyId: '2000' }));
    expect(res.items.map((i) => i.externalId)).toEqual(['c']);
    expect(res.cursor).toEqual({ historyId: '2100' });
    expect(res.hasMore).toBe(false);
  });

  it('incremental with no baseline falls back to a full sync', async () => {
    const fetchMock = router({
      profile: () => ({ historyId: '3000' }),
      list: () => ({ messages: [{ id: 'z' }] }),
      message: (id) => sampleMessage(id)
    });
    global.fetch = fetchMock as any;

    const res = await new GmailConnector().syncIncremental(ctx({}));
    expect(res.items.map((i) => i.externalId)).toEqual(['z']);
    // profile was consulted → it ran the full-sync path.
    expect(fetchMock.mock.calls.some((c: any[]) => String(c[0]).includes('/profile'))).toBe(true);
  });

  it('surfaces a 401 from Google as a ConnectorAuthError (→ reconnect)', async () => {
    global.fetch = router({
      profile: () => ({ historyId: '1' }),
      list: () => ({ __status: 401, body: 'unauthorized' })
    }) as any;
    await expect(new GmailConnector().syncFull(ctx())).rejects.toBeInstanceOf(ConnectorAuthError);
  });

  it('search returns normalized documents', async () => {
    global.fetch = router({
      list: () => ({ messages: [{ id: 'a' }] }),
      message: (id) => sampleMessage(id)
    }) as any;
    const out: any = await new GmailConnector().fetch({
      connection: ctx().connection,
      getAccessToken: async () => 'tok',
      resource: 'search',
      params: { q: 'from:alice' }
    });
    expect(out.items[0].externalId).toBe('a');
  });

  it('reads a message: text + HTML body, attachments, category, comma display-name From', async () => {
    const b64 = (s: string) => Buffer.from(s).toString('base64url');
    const full = {
      id: 'mx',
      threadId: 't',
      internalDate: '1700000000000',
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'],
      payload: {
        headers: [
          { name: 'From', value: '"Doe, Jane" <jane@x.com>' },
          { name: 'Subject', value: 'Hi' }
        ],
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              { mimeType: 'text/plain', body: { data: b64('Hello body') } },
              { mimeType: 'text/html', body: { data: b64('<p>Hello <b>body</b></p>') } }
            ]
          },
          { mimeType: 'application/pdf', filename: 'a.pdf', body: { attachmentId: 'att-1', size: 1234 } }
        ]
      }
    };
    global.fetch = router({ message: () => full }) as any;
    const out: any = await new GmailConnector().fetch({
      connection: ctx().connection,
      getAccessToken: async () => 'tok',
      resource: 'message',
      params: { id: 'mx' }
    });
    expect(out.email.body).toBe('Hello body'); // attachment text NOT surfaced
    expect(out.email.html).toContain('<b>body</b>'); // original HTML preserved
    expect(out.email.from).toEqual({ name: 'Doe, Jane', email: 'jane@x.com' });
    expect(out.email.unread).toBe(true);
    expect(out.email.category).toBe('primary'); // CATEGORY_PERSONAL → primary
    expect(out.email.attachments).toEqual([
      { attachmentId: 'att-1', filename: 'a.pdf', mimeType: 'application/pdf', size: 1234, inline: false, contentId: null }
    ]);
    expect(out.email.hasAttachments).toBe(true);
  });

  it('fetches an attachment as base64url data', async () => {
    global.fetch = vi.fn(async (url: string) =>
      mockResponse(String(url).includes('/attachments/') ? { data: 'aGVsbG8', size: 5 } : {})
    ) as any;
    const out: any = await new GmailConnector().fetch({
      connection: ctx().connection,
      getAccessToken: async () => 'tok',
      resource: 'attachment',
      params: { id: 'mx', attachmentId: 'att-1' }
    });
    expect(out.data).toBe('aGVsbG8');
    expect(out.size).toBe(5);
  });

  it('inbox skips a message that fails to fetch and returns the rest', async () => {
    global.fetch = router({
      list: () => ({ messages: [{ id: 'a' }, { id: 'bad' }, { id: 'c' }] }),
      message: (id) => (id === 'bad' ? { __status: 404, body: 'not found' } : sampleMessage(id))
    }) as any;
    const out: any = await new GmailConnector().fetch({
      connection: ctx().connection,
      getAccessToken: async () => 'tok',
      resource: 'inbox',
      params: {}
    });
    expect(out.emails.map((e: any) => e.id)).toEqual(['a', 'c']);
  });

  const ask = (resource: string, params: Record<string, unknown> = {}) =>
    new GmailConnector().fetch({ connection: ctx().connection, getAccessToken: async () => 'tok', resource, params }) as Promise<any>;

  it('says which mails carry files and which were sent to a list', async () => {
    global.fetch = router({
      list: (url) => ({ messages: decodeURIComponent(url).includes('has:attachment') ? [{ id: 'b' }] : [{ id: 'a' }, { id: 'b' }] }),
      message: (id) => {
        const m = sampleMessage(id);
        return id === 'a' ? { ...m, snippet: 'It&#39;s &lt;new&gt; &amp; free', payload: { headers: [...m.payload.headers, { name: 'List-Unsubscribe', value: '<mailto:off@example.org>' }] } } : m;
      }
    }) as any;
    const { emails } = await ask('inbox');
    expect(emails.map((e: any) => [e.id, e.hasAttachments, Boolean(e.bulk)])).toEqual([['a', false, true], ['b', true, false]]);
    expect(emails[0].snippet).toBe("It's <new> & free");
  });

  it('lists the conversations the person wrote in last, and only those', async () => {
    const mine = (id: string, labelIds: string[]) => ({ ...sampleMessage(id), labelIds });
    global.fetch = vi.fn(async (url: string) => {
      if (url.includes('/threads/t1')) return mockResponse({ id: 't1', messages: [mine('m1', ['INBOX']), mine('m2', ['SENT']), mine('m3', ['DRAFT'])] });
      if (url.includes('/threads/t2')) return mockResponse({ id: 't2', messages: [mine('m4', ['SENT']), mine('m5', ['INBOX'])] });
      return mockResponse({ messages: [{ id: 'm2', threadId: 't1' }, { id: 'm4', threadId: 't2' }, { id: 'm0', threadId: 't1' }] });
    }) as any;
    const { emails } = await ask('waiting');
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ id: 'm2', lastFromMe: true, inThread: 2 });
  });

  it('archives and marks through labels, and knows when it may', async () => {
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: string, init: any) => (calls.push([url, init.method, JSON.parse(init.body)]), mockResponse({ id: 'a', labelIds: [] }))) as any;
    const act = (action: string, params: Record<string, unknown>) => new GmailConnector().mutate({ connection: ctx().connection, getAccessToken: async () => 'tok', action, params });
    await act('archive', { id: 'a' });
    expect(calls[0]).toEqual([expect.stringContaining('/messages/a/modify'), 'POST', { removeLabelIds: ['INBOX'] }]);
    await expect(act('send', { id: 'a' })).rejects.toThrow(/Unsupported/);
    await expect(act('read', {})).rejects.toThrow(/required/);
    expect(GmailConnector.hasWriteScope(['https://www.googleapis.com/auth/gmail.readonly'])).toBe(false);
    expect(GmailConnector.hasWriteScope(['https://www.googleapis.com/auth/gmail.modify'])).toBe(true);
  });
});
