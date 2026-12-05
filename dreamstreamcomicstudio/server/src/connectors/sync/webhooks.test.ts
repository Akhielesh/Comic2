// @vitest-environment node
//
// POST /api/connectors/webhooks/:connectorId checks its shared token (header or query) by digest:
// a wrong token of any length, or multibyte text, is a plain 401; the right one reaches the
// connector lookup. With no token configured the endpoint stays off (503).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const registry = vi.hoisted(() => ({
  get: vi.fn((id: string) => (id === 'gmail' ? { metadata: { capabilities: { realtime: true } } } : undefined))
}));
vi.mock('../index.js', () => ({ connectorRegistry: registry }));
vi.mock('../store.js', () => ({ findConnectionsByAccount: vi.fn(async () => []) }));
vi.mock('./trigger.js', () => ({ triggerSync: vi.fn(async () => undefined) }));

const { connectorsWebhookRouter } = await import('./webhooks.js');

const TOKEN = 'synthetic-webhook-token-0123456789';

const app = express();
app.use(express.json());
app.use('/api/connectors/webhooks', connectorsWebhookRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
afterEach(() => {
  vi.unstubAllEnvs();
  registry.get.mockClear();
});

const post = (connector: string, headers: Record<string, string> = {}, query = '') =>
  fetch(`${base}/api/connectors/webhooks/${connector}${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({})
  });

describe('POST /api/connectors/webhooks/:connectorId', () => {
  it('stays off while no token is configured', async () => {
    vi.stubEnv('CONNECTORS_WEBHOOK_TOKEN', '');
    expect((await post('gmail', { 'x-connector-webhook-token': TOKEN })).status).toBe(503);
  });

  it('accepts the configured token in the header or the query', async () => {
    vi.stubEnv('CONNECTORS_WEBHOOK_TOKEN', TOKEN);
    const byHeader = await post('gmail', { 'x-connector-webhook-token': TOKEN });
    expect(byHeader.status).toBe(202);
    expect(await byHeader.json()).toEqual({ ok: true, matched: 0 });
    expect((await post('gmail', {}, `?token=${encodeURIComponent(TOKEN)}`)).status).toBe(202);
    expect((await post('unknown', { 'x-connector-webhook-token': TOKEN })).status).toBe(404);
  });

  it('answers 401 for a missing or wrong token of any length, before any connector lookup', async () => {
    vi.stubEnv('CONNECTORS_WEBHOOK_TOKEN', TOKEN);
    for (const sent of ['', 'x', `${TOKEN}0`, TOKEN.slice(0, -1), 'z'.repeat(2048)]) {
      const res = await post('gmail', sent ? { 'x-connector-webhook-token': sent } : {});
      expect(res.status, sent.slice(0, 12)).toBe(401);
      expect(await res.json()).toEqual({ error: { message: 'Invalid webhook token' } });
    }
    expect(registry.get).not.toHaveBeenCalled();
  });

  it('answers 401 for multibyte input, including text as long as the token in characters', async () => {
    vi.stubEnv('CONNECTORS_WEBHOOK_TOKEN', TOKEN);
    for (const sent of ['é'.repeat(TOKEN.length), '🙂🙂🙂']) {
      expect((await post('gmail', {}, `?token=${encodeURIComponent(sent)}`)).status).toBe(401);
    }
    expect(registry.get).not.toHaveBeenCalled();
  });
});
