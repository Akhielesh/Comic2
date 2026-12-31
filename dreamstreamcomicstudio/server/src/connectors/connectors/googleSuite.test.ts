import { afterEach, describe, it, expect, vi } from 'vitest';
import { GoogleDriveConnector } from './googleDrive.js';
import { GoogleCalendarConnector } from './googleCalendar.js';
import { GoogleSheetsConnector } from './googleSheets.js';
import { YouTubeConnector } from './youtube.js';

describe('Google suite — grouping + normalize', () => {
  it('all four OAuth connectors are in the google provider group', () => {
    for (const c of [new GoogleDriveConnector(), new GoogleCalendarConnector(), new GoogleSheetsConnector(), new YouTubeConnector()]) {
      expect(c.metadata.authType).toBe('user_oauth');
      expect(c.metadata.providerGroup).toBe('google');
      expect(c.metadata.requiredScopes.length).toBeGreaterThan(0);
    }
  });

  it('Drive maps a file to a document', () => {
    const items = new GoogleDriveConnector().normalize({
      id: 'f1',
      name: 'Budget.xlsx',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      modifiedTime: '2026-01-02T03:04:05Z',
      webViewLink: 'https://drive/f1',
      owners: [{ displayName: 'Alice' }],
      size: '2048'
    });
    expect(items[0]).toMatchObject({
      kind: 'document',
      externalId: 'f1',
      title: 'Budget.xlsx',
      author: 'Alice',
      url: 'https://drive/f1',
      occurredAt: '2026-01-02T03:04:05Z'
    });
    expect(items[0].payload).toMatchObject({ size: 2048 });
  });

  it('Calendar maps an event and drops cancelled ones', () => {
    const ev = {
      id: 'e1',
      summary: 'Standup',
      location: 'Room 1',
      htmlLink: 'https://cal/e1',
      start: { dateTime: '2026-01-02T09:00:00Z' },
      end: { dateTime: '2026-01-02T09:30:00Z' },
      attendees: [{ email: 'a@x' }, { email: 'b@x' }],
      organizer: { displayName: 'Bob' }
    };
    const items = new GoogleCalendarConnector().normalize(ev);
    expect(items[0]).toMatchObject({ kind: 'event', externalId: 'e1', title: 'Standup', occurredAt: '2026-01-02T09:00:00Z' });
    expect(items[0].payload).toMatchObject({ attendees: 2, location: 'Room 1' });
    expect(new GoogleCalendarConnector().normalize({ id: 'e2', status: 'cancelled' })).toEqual([]);
  });

  it('Sheets maps rows to records keyed by header row', () => {
    const items = new GoogleSheetsConnector().normalize({
      spreadsheetId: 'sheet1',
      range: 'A1:C3',
      values: [
        ['Name', 'Age', 'City'],
        ['Alice', '30', 'NYC'],
        ['Bob', '25', 'LA']
      ]
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: 'record', title: 'Alice' });
    expect(items[0].payload).toMatchObject({ fields: { Name: 'Alice', Age: '30', City: 'NYC' } });
  });

  it('Sheets is query-on-demand (not syncable)', () => {
    expect(new GoogleSheetsConnector().metadata.capabilities.syncable).toBe(false);
  });

  it('YouTube maps a playlist item to a video document', () => {
    const items = new YouTubeConnector().normalize({
      contentDetails: { videoId: 'vid123', videoPublishedAt: '2026-01-01T00:00:00Z' },
      snippet: { title: 'My Video', description: 'desc', videoOwnerChannelTitle: 'My Channel', thumbnails: { medium: { url: 'https://t/medium.jpg' } } }
    });
    expect(items[0]).toMatchObject({
      kind: 'document',
      externalId: 'vid123',
      title: 'My Video',
      url: 'https://www.youtube.com/watch?v=vid123',
      author: 'My Channel',
      occurredAt: '2026-01-01T00:00:00Z'
    });
    expect(new YouTubeConnector().normalize({ snippet: { title: 'no video id' } })).toEqual([]);
  });
});

describe('Google Calendar reads', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown) => vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  const base = { connection: { id: 'c1', userId: 'u1' } as never, getAccessToken: async () => 'token' };

  it('one event brings its call, its files and whether it blocks time', async () => {
    vi.stubGlobal('fetch', answer({
      id: 'e1', summary: 'Review', start: { dateTime: '2026-06-16T15:00:00Z' }, transparency: 'transparent',
      conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:+1' }, { entryPointType: 'video', uri: 'https://video.example.org/r' }] },
      attachments: [{ title: 'Plan', fileUrl: 'https://files.example.org/plan', mimeType: 'application/pdf' }, { title: 'Bad', fileUrl: 'javascript:alert(1)' }]
    }));
    const { event } = (await new GoogleCalendarConnector().fetch({ ...base, resource: 'event', params: { eventId: 'e1' } })) as { event: Record<string, unknown> };
    expect(event).toMatchObject({ free: true, hangoutLink: 'https://video.example.org/r', files: [{ title: 'Plan', url: 'https://files.example.org/plan', mime: 'application/pdf' }] });
    await expect(new GoogleCalendarConnector().fetch({ ...base, resource: 'event', params: {} })).rejects.toThrow(/eventId/);
  });

  it('a changed guest list keeps the answers of the people who stay on it', async () => {
    const fetched = answer({ id: 'e1', attendees: [{ email: 'Dana@example.org', responseStatus: 'accepted', optional: true }, { email: 'lee@example.org', responseStatus: 'declined' }] });
    vi.stubGlobal('fetch', fetched);
    await new GoogleCalendarConnector().mutate({ ...base, action: 'update', params: { eventId: 'e1', attendees: ['dana@example.org', 'ines@example.org'] } });
    const write = fetched.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(String(write?.[1]?.body)).attendees).toEqual([{ email: 'Dana@example.org', responseStatus: 'accepted', optional: true }, { email: 'ines@example.org' }]);
  });
});

describe('Google Calendar writes', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** What Google is asked to save (the network is faked). */
  const saved = async (action: 'create' | 'update', params: Record<string, unknown>) => {
    const fetched = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify({ id: 'e1' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetched);
    await new GoogleCalendarConnector().mutate({ connection: { id: 'c1', userId: 'u1' } as never, getAccessToken: async () => 'token', action, params });
    expect(fetched).toHaveBeenCalledTimes(1);
    return JSON.parse(String(fetched.mock.calls[0][1]?.body)) as { start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } };
  };
  const timeZone = 'America/New_York';

  it('3 pm without an offset is 3 pm where the person is, as the card they confirmed says', async () => {
    // Winter and summer: five and four hours behind UTC.
    expect(await saved('create', { title: 'Call', start: '2026-01-16T15:00:00', end: '2026-01-16T15:30:00', timeZone })).toMatchObject({
      start: { dateTime: '2026-01-16T20:00:00.000Z', timeZone }, end: { dateTime: '2026-01-16T20:30:00.000Z', timeZone }
    });
    // No end: an hour later.
    expect(await saved('create', { title: 'Call', start: '2026-06-16T15:00', timeZone })).toMatchObject({
      start: { dateTime: '2026-06-16T19:00:00.000Z' }, end: { dateTime: '2026-06-16T20:00:00.000Z' }
    });
    expect((await saved('update', { eventId: 'e1', start: '2026-06-16T15:00:00', end: '2026-06-16T16:00:00', timeZone })).start.dateTime).toBe('2026-06-16T19:00:00.000Z');
  });

  it('a time with an offset, and a whole day, are saved as they are written', async () => {
    expect((await saved('create', { title: 'Call', start: '2026-06-16T15:00:00Z', timeZone })).start.dateTime).toBe('2026-06-16T15:00:00.000Z');
    expect((await saved('create', { title: 'Call', start: '2026-06-16T15:00:00+02:00', timeZone })).start.dateTime).toBe('2026-06-16T13:00:00.000Z');
    expect(await saved('create', { title: 'Trip', start: '2026-06-16', allDay: true, timeZone })).toMatchObject({ start: { date: '2026-06-16' }, end: { date: '2026-06-17' } });
  });
});
