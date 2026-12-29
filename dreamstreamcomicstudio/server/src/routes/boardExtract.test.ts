// @vitest-environment node
// What may be sent, that it is held on the person's allowance, and what comes back.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const m = vi.hoisted(() => ({ runChat: vi.fn(), hold: vi.fn(), held: vi.fn(async (_hold: unknown, _meter: unknown, call: () => Promise<unknown>) => call()) }));
vi.mock('../ai/chat.js', () => ({ runChat: m.runChat }));
vi.mock('../ai/autoRouter.js', () => ({ TEXT_FALLBACK: 'fallback' }));
vi.mock('./chat.js', () => ({
  resolveChatProvider: () => ({ provider: 'openrouter', apiKey: 'test' }), helperModelFor: () => 'helper', holdForChatHelper: m.hold, runHeldHelper: m.held
}));
import { boardExtractRouter } from './boardExtract.js';

let server: Server;
let url = '';
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/x', boardExtractRouter);
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/x`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => { m.runChat.mockReset(); m.hold.mockReset().mockResolvedValue({ run: true, reserve: null, req: {} }); m.held.mockClear(); });
const send = async (body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const TEXT = 'We fly to Lisbon on the ninth of January and stay near the castle for two nights.';

describe('POST /api/chat/board-extract', () => {
  it('refuses bank data and unknown kinds before anything is held or sent', async () => {
    const bank = 'Date,Description,Amount\n01/02/2026,COFFEE,-4.50\n01/03/2026,RENT,-1450.00\n01/04/2026,PAY,2900.00';
    for (const body of [{ kind: 'ledger', text: bank }, { kind: 'trip', text: bank }, { kind: 'holdings', text: TEXT }, { kind: 'trip', text: 'x'.repeat(12_001) }]) expect((await send(body)).status).toBe(400);
    expect(m.hold).not.toHaveBeenCalled();
    expect(m.runChat).not.toHaveBeenCalled();
  });

  it('runs under a hold and gives back only clean rows', async () => {
    m.runChat.mockResolvedValue({ text: '```json\n{"stops":[{"date":"2027-01-09","title":"Fly to Lisbon","note":"extra"},{"title":"no date"}]}\n```' });
    expect(await send({ kind: 'trip', text: TEXT, today: '2026-12-28' })).toEqual({ status: 200, body: { read: { kind: 'trip', stops: [{ date: '2027-01-09', title: 'Fly to Lisbon' }] } } });
    expect(m.hold).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ operation: 'chat.board_extract', maxTokens: 3000 }));
    expect(m.held).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the allowance is used up, and says so when nothing was found', async () => {
    m.hold.mockResolvedValue({ run: false });
    expect((await send({ kind: 'trip', text: TEXT })).body.error.code).toBe('USAGE_LIMIT');
    expect(m.runChat).not.toHaveBeenCalled();
    m.hold.mockResolvedValue({ run: true, reserve: null, req: {} });
    m.runChat.mockResolvedValue({ text: 'I could not find any dates.' });
    expect((await send({ kind: 'trip', text: TEXT })).body.error.code).toBe('NOTHING_FOUND');
  });
});
