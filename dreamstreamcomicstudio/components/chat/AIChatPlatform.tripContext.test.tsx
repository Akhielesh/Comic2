// @vitest-environment jsdom
// The trip on a chat's board goes with the next message, so "make it 7 nights" changes that trip; a chat without one
// sends nothing. The real AIChatPlatform sends through the composer; storage, the catalog and the chat API are faked.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import type { CatalogModel } from '../../services/modelCatalog';
import { sampleTripBoard } from '../../shared/trip/sample';

const U = '55555555-5555-4555-8555-555555555555';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: U, email: 'tester@example.com' } }) }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null, buildMessages: () => [] }));
vi.mock('./DashboardsView', () => ({
  default: undefined,
  DashboardsView: ({ onAsk }: { onAsk: (text: string, tripIds: string[], about: () => string) => void }) => (
    <>
      <button onClick={() => onAsk('go in October', [sampleTripBoard().tripId], () => 'The trip: from Chicago to Lisbon.')}>ask on the trip</button>
      <button onClick={() => onAsk('what is new', [], () => '')}>ask on another board</button>
    </>
  )
}));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../services/billing', () => ({ getAdminAccess: async () => ({ isAdmin: false }) }));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: async () => undefined }));
vi.mock('../../services/telemetry', () => ({ captureEvent: () => undefined, captureError: () => undefined }));
vi.mock('../../services/sourceGovernance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sourceGovernance')>()),
  isSourceInScope: () => true
}));

const store = vi.hoisted(() => ({ sessions: [] as ChatSession[] }));
vi.mock('../../services/chatStorage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/chatStorage')>()),
  listChatSessions: async () => store.sessions,
  listChatProjects: async () => [],
  saveChatSession: async () => undefined,
  syncFromCloud: async () => undefined
}));

const catalog = vi.hoisted(() => ({ models: [] as CatalogModel[] }));
vi.mock('../../services/modelCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: async () => ({ models: catalog.models })
}));

const api = vi.hoisted(() => ({ sendChatMessageStream: vi.fn() }));
vi.mock('../../services/chatApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/chatApi')>()),
  sendChatMessageStream: api.sendChatMessageStream,
  updateChatMemory: async () => ({ memory: '' }),
  generateChatTitle: async () => ({ title: 'Lisbon' })
}));

import { AIChatPlatform } from './AIChatPlatform';
import { createEmptySession } from '../../services/chatStorage';

const smartModel = {
  id: 'vendor/smart',
  name: 'Smart',
  source: 'openrouter',
  contextLength: 200_000,
  inputModalities: ['text'],
  outputModalities: ['text'],
  supportedParameters: ['tools', 'temperature'],
  pricing: { promptPerToken: 0.000003, completionPerToken: 0.000015, imagePerImage: 0, requestFlat: 0 },
  isFree: false,
  costClass: 'paid',
  supportsImageOutput: false,
  supportsImageInput: false,
  supportsJsonOutput: false,
  roles: [],
  costBand: 'medium',
  drawbacks: [],
  possibilities: []
} as unknown as CatalogModel;

const send = async (turns: ChatSession['turns']) => {
  store.sessions = [{ ...createEmptySession({ modelId: smartModel.id, modelName: smartModel.name, source: 'openrouter', autoMode: false, ownerUserId: U }), turns }];
  render(<AIChatPlatform onBack={() => undefined} projects={[]} />);
  const box = await screen.findByRole('textbox', { name: 'Message the model' }, { timeout: 10_000 });
  await act(async () => void fireEvent.change(box, { target: { value: 'make it 7 nights' } }));
  await act(async () => void fireEvent.keyDown(box, { key: 'Enter' }));
  await waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1), { timeout: 10_000 });
  return api.sendChatMessageStream.mock.calls[0][0] as Record<string, unknown>;
};

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = (() => {}) as typeof Element.prototype.scrollIntoView;
  catalog.models = [smartModel];
  api.sendChatMessageStream.mockReset().mockResolvedValue({ text: 'Done.', model: smartModel.id });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the trip on the board goes with the next message', () => {
  it('the trip and none of its research', async () => {
    const board = sampleTripBoard();
    const body = await send([
      { id: 'q', role: 'user', content: 'Plan a trip to Lisbon', createdAt: 1 },
      { id: 'a', role: 'assistant', content: 'Here it is.', createdAt: 2, artifacts: [{ type: 'trip_board', data: board }] }
    ] as ChatSession['turns']);
    // The flight of the sample takes a night, and the answer has to know that as well.
    expect(body.trip).toEqual({ tripId: board.tripId, brief: board.brief, air: { lands: 1 } });
  }, 30_000);

  it('nothing in a chat without one', async () => {
    expect(await send([])).not.toHaveProperty('trip');
  }, 30_000);
});

describe('a question asked on a board', () => {
  const chats = (more: unknown[] = []) => {
    const chat = (id: string, turns: unknown[]) => ({ ...createEmptySession({ id, title: id, modelId: smartModel.id, modelName: smartModel.name, source: 'openrouter', autoMode: false, ownerUserId: U }), turns }) as ChatSession;
    store.sessions = [
      chat('Something else', [{ id: 'q1', role: 'user', content: 'Hello', createdAt: 1 }, { id: 'a1', role: 'assistant', content: 'Hi there.', createdAt: 2 }]),
      chat('My trip', [
        { id: 'q2', role: 'user', content: 'Plan a trip to Lisbon', createdAt: 1 },
        { id: 'a2', role: 'assistant', content: 'Here is Lisbon.', createdAt: 2, artifacts: [{ type: 'trip_board', data: sampleTripBoard() }] },
        ...more
      ])
    ];
    window.history.replaceState(null, '', '/?cview=dashboards');
    render(<AIChatPlatform onBack={() => undefined} projects={[]} />);
  };
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('goes to the chat that planned the trip, which can change it', async () => {
    chats();
    fireEvent.click(await screen.findByRole('button', { name: 'ask on the trip' }, { timeout: 10_000 }));
    expect(await screen.findByRole('textbox', { name: 'Message the model' }, { timeout: 10_000 })).toHaveValue('go in October');
    expect(screen.getByText('Here is Lisbon.')).toBeTruthy();
  }, 30_000);

  it('starts a new chat with the trip in words when that chat went on to another trip', async () => {
    chats([{ id: 'a3', role: 'assistant', content: 'And here is Tokyo.', createdAt: 3, artifacts: [{ type: 'trip_board', data: { ...sampleTripBoard(), tripId: 'tokyo' } }] }]);
    fireEvent.click(await screen.findByRole('button', { name: 'ask on the trip' }, { timeout: 10_000 }));
    expect(await screen.findByRole('textbox', { name: 'Message the model' }, { timeout: 10_000 })).toHaveValue('go in October\n\nThe trip: from Chicago to Lisbon.');
    expect(screen.queryByText('And here is Tokyo.')).toBeNull();
  }, 30_000);

  it('starts a new chat from a board without one', async () => {
    chats();
    fireEvent.click(await screen.findByRole('button', { name: 'ask on another board' }, { timeout: 10_000 }));
    expect(await screen.findByRole('textbox', { name: 'Message the model' }, { timeout: 10_000 })).toHaveValue('what is new');
    expect(screen.queryByText('Here is Lisbon.')).toBeNull();
    expect(screen.queryByText('Hi there.')).toBeNull();
  }, 30_000);
});
