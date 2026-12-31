// @vitest-environment jsdom
// A recipe's run is drawn like any answer: its live line, its cards, and when it fails a card that says why and what to
// do. The values stay in the form, so a retry sends the same run. Stop ends it on the server, not only here.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/apiClient';
import { stopAllStreams } from '../../services/chatStreams';
import { ChatInterruptedError } from '../../services/chatErrors';
import { TurnNotKeptError, type TurnStreamHandlers } from '../../services/turnStream';

interface Run { req: { recipeId?: string; values?: Record<string, unknown>; runId?: string }; on: TurnStreamHandlers; resolve: (v: unknown) => void; reject: (e: unknown) => void }
const net = vi.hoisted(() => ({ runs: [] as unknown[], resumed: [] as string[], stopped: [] as string[], listed: 0, listFails: false, resume: null as unknown }));
const runs = () => net.runs as Run[];
vi.mock('../../services/recipes', () => ({
  listRecipes: vi.fn(async () => {
    net.listed += 1;
    if (net.listFails) throw new Error('relation "recipes" does not exist');
    return {
      builtins: [{ id: 'market-note', title: 'Market note', description: 'A short note.', prompt: 'go', parameters: [{ key: 'topic', input_type: 'string', requirement: 'required', description: 'Topic' }] }],
      custom: []
    };
  }),
  saveRecipe: vi.fn(),
  deleteRecipe: vi.fn(),
  runRecipe: vi.fn((req: never, on: never) => new Promise((resolve, reject) => { net.runs.push({ req, on, resolve, reject }); }))
}));
vi.mock('../../services/turnStream', async (orig) => ({
  ...(await orig<typeof import('../../services/turnStream')>()),
  resumeChatTurn: vi.fn(async (runId: string, on: { onResumed?: () => void }) => {
    net.resumed.push(runId);
    if (net.resume) return (net.resume as (on: unknown) => Promise<unknown>)(on);
    return { text: 'The note.', model: 'test/model' };
  }),
  stopChatTurn: vi.fn((runId: string) => { net.stopped.push(runId); })
}));

import { RecipeStudio } from './RecipeStudio';

const start = async () => {
  render(<RecipeStudio />);
  fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'tides' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run recipe' }));
  await waitFor(() => expect(runs()).toHaveLength(1));
};
// The first answer loads the card renderers, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
const settle = (fn: () => void) => act(async () => { fn(); await new Promise((r) => setTimeout(r, 60)); });

beforeEach(() => { Object.assign(net, { runs: [], resumed: [], stopped: [], listed: 0, listFails: false, resume: null }); });
afterEach(() => cleanup());

describe('a recipe run', () => {
  it('shows its words as they come, then the finished answer', async () => {
    await start();
    expect(runs()[0].req).toMatchObject({ recipeId: 'market-note', values: { topic: 'tides' } });
    expect(runs()[0].req.runId).toBeTruthy();
    await settle(() => runs()[0].on.onDelta?.('The no'));
    expect(await screen.findByText('The no')).toBeTruthy();
    await settle(() => runs()[0].resolve({ text: 'The note.', model: 'test/model' }));
    expect(await screen.findByText('The note.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run recipe' })).toBeTruthy();
  });

  it('that failed says why in plain words, and Retry sends the same values as a new run', async () => {
    await start();
    await settle(() => runs()[0].reject(new ApiError('upstream 429 {"error":"quota"}', 503, { code: 'MODEL_BUSY' })));
    expect(screen.getAllByRole('status').some((el) => el.textContent?.trim())).toBe(true);
    expect(document.body.textContent).not.toContain('upstream');
    // Only what this panel can do: no way to choose a model here.
    expect(screen.queryByRole('button', { name: /choose/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    await waitFor(() => expect(runs()).toHaveLength(2));
    expect(runs()[1].req.values).toEqual({ topic: 'tides' });
    expect(runs()[1].req.runId).not.toBe(runs()[0].req.runId);
  });

  it('whose connection was lost can be picked up, without a second run', async () => {
    await start();
    await settle(() => runs()[0].reject(new ChatInterruptedError('connection-lost', { canPickUp: true })));
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Get the answer' })); });
    expect(net.resumed).toEqual([runs()[0].req.runId]);
    expect(await screen.findByText('The note.')).toBeTruthy();
    expect(runs()).toHaveLength(1);
  });

  it('that is looked for again keeps the part that had arrived until the answer is told again', async () => {
    await start();
    await settle(() => runs()[0].on.onDelta?.('Half of the no'));
    await settle(() => runs()[0].reject(new ChatInterruptedError('connection-lost', { canPickUp: true })));
    // The server cannot be reached: the words stay, and it can be asked again.
    net.resume = async () => { throw new ChatInterruptedError('connection-lost', { canPickUp: true }); };
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Get the answer' })); });
    expect(screen.getByText('Half of the no')).toBeTruthy();
    // It does not have it any more: the words stay, and nothing offers to look a third time.
    net.resume = async () => { throw new TurnNotKeptError(); };
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Get the answer' })); });
    expect(screen.getByText('Half of the no')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Get the answer' })).toBeNull();
  });

  it('puts the numbers to call above its result when what was filled in says that somebody is in danger', async () => {
    await start();
    expect(screen.queryByRole('region', { name: 'Help now' })).toBeNull();
    await settle(() => runs()[0].resolve({ text: 'The note.', model: 'test/model' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'I took 12 paracetamol' } });
    // Not while it is typed: once it is sent, and before anything is answered.
    expect(screen.queryByRole('region', { name: 'Help now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Run recipe' }));
    const help = await screen.findByRole('region', { name: 'Help now' });
    expect(help.textContent).toContain('If someone took too much, call now');
    expect(help.compareDocumentPosition(screen.getByText('Result')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // It stays when no answer comes.
    await waitFor(() => expect(runs()).toHaveLength(2));
    await settle(() => runs()[1].reject(new ApiError('busy', 503, { code: 'MODEL_BUSY' })));
    expect(screen.getByRole('region', { name: 'Help now' })).toBeTruthy();
  });

  it('is stopped as the account leaves, before the panel is gone', async () => {
    await start();
    act(() => stopAllStreams());
    expect(net.stopped).toEqual([runs()[0].req.runId]);
    await settle(() => runs()[0].reject(new DOMException('Aborted', 'AbortError')));
    act(() => stopAllStreams());
    expect(net.stopped).toHaveLength(1);
  });

  it('is stopped on the server by Stop, and by leaving', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(net.stopped).toEqual([runs()[0].req.runId]);
    await settle(() => runs()[0].reject(new DOMException('Stopped', 'AbortError')));
    fireEvent.click(screen.getByRole('button', { name: 'Run recipe' }));
    await waitFor(() => expect(runs()).toHaveLength(2));
    cleanup();
    expect(net.stopped).toEqual([runs()[0].req.runId, runs()[1].req.runId]);
  });
});

it('a list that did not load can be asked for again, and shows no error of the database', async () => {
  net.listFails = true;
  render(<RecipeStudio />);
  const again = await screen.findByRole('button', { name: 'Try again' });
  expect(document.body.textContent).not.toContain('relation');
  net.listFails = false;
  fireEvent.click(again);
  expect(await screen.findByText('Market note')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
