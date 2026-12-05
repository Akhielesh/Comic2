// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The admin Email Console preview shows the email as it goes out: links held to our own
// origins, as the email Worker holds them, with any link it leaves out named.

vi.mock('../config.js', () => ({
  APP_PUBLIC_URL: 'https://dreamstreamstudio.ai',
  AUTH_LINK_ORIGINS: ['http://localhost:3000'],
  EMAIL_PUBLIC_BASE_URL: 'https://api.example.test'
}));
vi.mock('../services/mailer.js', () => ({
  APP_PUBLIC_URL: 'https://dreamstreamstudio.ai',
  getEmailUsageStatus: vi.fn(),
  mailerConfigured: () => true,
  sendBetaInvite: vi.fn(),
  sendEmail: vi.fn()
}));
vi.mock('../services/emailStore.js', () => ({ normalizeEmail: (e: string) => e, recentLog: vi.fn() }));
vi.mock('../services/invites.js', () => ({ generateInvites: vi.fn(), recordInviteSend: vi.fn() }));

const { adminEmailRouter } = await import('./adminEmail.js');

let base: string;
let server: Server;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/email', adminEmailRouter);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/email`;
});
afterAll(() => server.close());

const preview = async (params: Record<string, string>, template = 'announcement') => {
  const res = await fetch(`${base}/preview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ template, params: { heading: 'Studio notice', ctaLabel: 'Read more', ...params } })
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { subject: string; html: string; text: string; droppedLinks?: string[] };
};

describe('POST /api/admin/email/preview', () => {
  it('keeps a button that opens one of our origins', async () => {
    for (const ctaUrl of ['https://dreamstreamstudio.ai/?view=chat', 'https://comics.dreamstreamstudio.ai/', 'https://api.example.test/x', 'http://localhost:3000/']) {
      const out = await preview({ ctaUrl });
      expect(out.text, ctaUrl).toContain(`Read more: ${ctaUrl}`);
      expect(out).not.toHaveProperty('droppedLinks');
    }
  });

  it('leaves out a button that opens another site and names it', async () => {
    const out = await preview({ ctaUrl: 'https://example.com/post' });
    expect(out.droppedLinks).toEqual(['ctaUrl']);
    expect(out.html + out.text).not.toContain('example.com/post');
    expect(out.text).not.toContain('Read more');
  });

  it('shows a product update from its text body and names HTML in the params as left out', async () => {
    const out = await preview({ title: 'News', body: 'The studio is open.', bodyHtml: '<p><a href="https://example.com/x">Read</a></p>' }, 'product-update');
    expect(out.droppedLinks).toEqual(['bodyHtml']);
    expect(out.html).toContain('The studio is open.');
    expect(out.html + out.text).not.toContain('example.com/x');
  });

  it('takes the subject from the announcement’s own params', async () => {
    expect((await preview({ subject: 'Spring schedule' })).subject).toBe('Spring schedule');
    expect((await preview({})).subject).toBe('Studio notice');
  });
});
