// @vitest-environment jsdom
// The board's quick question: a streamed answer with the chat's own cards and ways forward, a Stop, and "Continue in
// chat", which opens the exchange as a chat without asking anything again.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatRequest } from '../../../../apiTypes';
import type { ChatSession } from '../../../../services/chatStorage';
import { ApiError } from '../../../../services/apiClient';
import type { TurnStreamHandlers } from '../../../../services/turnStream';

interface Ask { body: ChatRequest; on: TurnStreamHandlers; resolve: (v: unknown) => void; reject: (e: unknown) => void }
const net = vi.hoisted(() => ({ asks: [] as unknown[], stopped: [] as string[], locked: null as null | { id: string; source: string; name: string }, saved: [] as unknown[], opened: [] as string[] }));
const asks = () => net.asks as Ask[];
vi.mock('../../../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn((body: never, on: never) => new Promise((resolve, reject) => { net.asks.push({ body, on, resolve, reject }); }))
}));
vi.mock('../../../../services/turnStream', async (orig) => ({
  ...(await orig<typeof import('../../../../services/turnStream')>()),
  stopChatTurn: vi.fn((runId: string) => { net.stopped.push(runId); })
}));
vi.mock('../../../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => ({ timezone: 'Asia/Tokyo' })) }));
vi.mock('../../../../services/appSettings', async (orig) => ({ ...(await orig<object>()), getLockedChatModel: () => net.locked }));
vi.mock('../../../../services/chatStorage', async (orig) => ({ ...(await orig<object>()), saveChatSession: vi.fn(async (s: unknown) => { net.saved.push(s); }) }));
vi.mock('../../../../services/alerts/chatOpen', () => ({ CHAT_OPEN_EVENT: 'x', requestChatOpen: (id: string) => { net.opened.push(id); } }));

import { AiChatTile } from './AiChatTile';

const ask = async (text = 'Will it rain in Tokyo?') => {
  render(<AiChatTile />);
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await waitFor(() => expect(asks()).toHaveLength(1));
};
// The first answer loads the card renderers, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
const settle = (fn: () => void) => act(async () => { fn(); await new Promise((r) => setTimeout(r, 60)); });

beforeEach(() => { Object.assign(net, { asks: [], stopped: [], locked: null, saved: [], opened: [] }); });
afterEach(() => cleanup());

describe('the board’s quick question', () => {
  it('streams its answer, with the person’s place and time in the request', async () => {
    await ask();
    expect(asks()[0].body).toMatchObject({ messages: [{ role: 'user', content: 'Will it rain in Tokyo?' }], clientContext: { timezone: 'Asia/Tokyo', savesBoards: true } });
    expect(asks()[0].body.runId).toBeTruthy();
    await settle(() => asks()[0].on.onDelta?.('Rain on Satur'));
    expect(await screen.findByText('Rain on Satur')).toBeTruthy();
    await settle(() => asks()[0].resolve({ text: 'Rain on Saturday.', model: 'test/model' }));
    expect(await screen.findByText('Rain on Saturday.')).toBeTruthy();
  });

  it('can be stopped, and what arrived stays', async () => {
    await ask();
    await settle(() => asks()[0].on.onDelta?.('Rain on'));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await settle(() => asks()[0].reject(new DOMException('Stopped', 'AbortError')));
    expect(net.stopped).toEqual([asks()[0].body.runId]);
    expect(await screen.findByText('Rain on')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
  });

  it('a chosen model that is down can be asked again with Auto', async () => {
    net.locked = { id: 'test/slow', source: 'openrouter', name: 'Slow' };
    await ask();
    expect(asks()[0].body).toMatchObject({ model: 'test/slow', source: 'openrouter' });
    await settle(() => asks()[0].reject(new ApiError('down', 503, { code: 'MODEL_DOWN' })));
    fireEvent.click(screen.getByRole('button', { name: /auto/i }));
    await waitFor(() => expect(asks()).toHaveLength(2));
    expect(asks()[1].body).toMatchObject({ routing: 'auto', messages: [{ content: 'Will it rain in Tokyo?' }] });
    expect(asks()[1].body.model).toBeUndefined();
  });

  it('"Continue in chat" opens the exchange as a chat and asks nothing', async () => {
    await ask();
    await settle(() => asks()[0].resolve({ text: 'Rain on Saturday.', model: 'test/model' }));
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Continue in chat' })); });
    const session = net.saved[0] as ChatSession;
    expect(session.turns.map((t) => [t.role, t.content])).toEqual([['user', 'Will it rain in Tokyo?'], ['assistant', 'Rain on Saturday.']]);
    expect(net.opened).toEqual([session.id]);
    expect(asks()).toHaveLength(1);
  });

  it('"Continue in chat" pressed twice, or again later, is one chat', async () => {
    await ask();
    await settle(() => asks()[0].resolve({ text: 'Rain on Saturday.', model: 'test/model' }));
    const button = screen.getByRole('button', { name: 'Continue in chat' });
    await settle(() => { fireEvent.click(button); fireEvent.click(button); });
    await settle(() => { fireEvent.click(button); });
    expect(net.saved).toHaveLength(1);
    const { id } = net.saved[0] as ChatSession;
    expect(net.opened).toEqual([id, id, id]);
    // Another answer is another chat.
    fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'And on Sunday?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(asks()).toHaveLength(2));
    await settle(() => asks()[1].resolve({ text: 'Dry.', model: 'test/model' }));
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Continue in chat' })); });
    expect(net.saved).toHaveLength(2);
  });
});
