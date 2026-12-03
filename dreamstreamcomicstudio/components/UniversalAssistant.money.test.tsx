// code-chat-assistant-dollars (client half): with "Include my workspace summaries" ticked, the assistant sent the
// active comic's cost ({ currency: 'USD', totalCost }) for everyone, so a governed person could be told "this comic has
// cost $0.83". The cost now goes only when the usage status positively says no limit applies; a governed or unknown
// status never sends it. code-chat-v4-context-blank: a Comic Studio comic travels as its mirror facts.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComicState, Project } from '../types';
import type { AllowanceStatus } from '../services/usageAllowance';

const auth = vi.hoisted(() => ({ user: { id: 'synthetic-account' } as null | { id: string } }));
const usage = vi.hoisted(() => ({ status: null as AllowanceStatus | null }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../services/geminiService', () => ({ queryUniversalAssistant: vi.fn(async () => ({ text: 'ok', model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false } })) }));
vi.mock('../services/db', () => ({
  loadArtifactsForProject: vi.fn(async () => [{ id: 'a1', projectId: 'classic', timestamp: 1, type: 'text', model: 'some/model', prompt: 'p', usage: { promptTokens: 1000, candidatesTokens: 1000, totalTokens: 2000 } }]),
  countArtifactsForProject: vi.fn(async () => 0)
}));
vi.mock('../services/usageAllowance', async (original) => ({
  ...(await original<typeof import('../services/usageAllowance')>()),
  refreshAllowanceStatus: vi.fn(async () => usage.status)
}));
vi.mock('../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../services/feedback', () => ({ detectSentiment: vi.fn(() => null), submitFeedback: vi.fn() }));

const { UniversalAssistant } = await import('./UniversalAssistant');
const { queryUniversalAssistant } = await import('../services/geminiService');
const { resetAssistantThreadsForTests } = await import('../services/assistantThread');
const { MUTED, TONE_TEXT } = await import('./chat/studioDesign');

const status = (governed: boolean): AllowanceStatus => ({
  enabled: true, governed, pctUsed: 40, pctLeft: 60, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: governed ? { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' } : null,
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
});
const classic: Project = {
  id: 'classic', name: 'Classic comic', createdAt: 1, updatedAt: 3,
  state: {
    step: 3, script: 'A script', scenes: [], panels: [{ id: 'p1', imageId: 'u/p1.png' }], characters: [], items: [], locations: [], styleVariants: [], comments: [],
    pricingConfig: { currency: 'USD', models: { 'some/model': { inputPer1k: 0.01, outputPer1k: 0.02 } } }
  } as unknown as ComicState
};
const studio: Project = {
  id: 'v4', name: 'Studio comic', createdAt: 1, updatedAt: 2,
  state: { studioVersion: 4, step: 0, scenes: [], panels: [], characters: [], items: [], locations: [], styleVariants: [], overview: 'A storm.', studioPages: 8, studioRendered: 3 } as unknown as ComicState
};

// The assistant sees a comic only while it is on screen (services/assistantChrome.ts): a classic comic in its editor,
// a Comic Studio comic in its reader (the studio itself unmounts the assistant).
const send = async (activeProject: Project) => {
  Element.prototype.scrollIntoView = vi.fn();
  const view = activeProject === studio ? 'reader' : 'editor';
  render(<UniversalAssistant currentView={view} activeProject={activeProject} projects={[studio, classic]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Include my workspace summaries/ }));
  const box = screen.getByPlaceholderText('Ask a question…');
  fireEvent.change(box, { target: { value: 'How much has this comic cost?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  const query = vi.mocked(queryUniversalAssistant);
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
  return query.mock.calls[0][2];
};

beforeEach(() => { usage.status = null; });
afterEach(() => {
  // The thread outlives the panel (services/assistantThread.ts): each test starts with none.
  window.sessionStorage.clear();
  resetAssistantThreadsForTests();
  vi.clearAllMocks();
});

describe('the assistant’s workspace context and money', () => {
  it('a governed person sends no cost, and no dollar figure anywhere', async () => {
    usage.status = status(true);
    const context = await send(classic);
    expect(context.reportSummary).toBeDefined();
    expect(context.reportSummary).not.toHaveProperty('cost');
    expect(JSON.stringify(context)).not.toMatch(/USD|totalCost|currency/);
  });

  it('a status that has not loaded (or failed) is treated as governed', async () => {
    usage.status = null;
    const context = await send(classic);
    expect(context.reportSummary).not.toHaveProperty('cost');
  });

  it('an account no usage limit applies to (an admin) still sends the cost', async () => {
    usage.status = status(false);
    const context = await send(classic);
    expect(context.reportSummary?.cost).toMatchObject({ currency: 'USD' });
  });

  it('a Comic Studio comic travels as its mirror facts: all-projects row and snapshot, no classic panel plan', async () => {
    usage.status = status(true);
    const context = await send(studio);
    expect(context.panelPlanSummary).toBeUndefined();
    expect(context.projectSnapshot).toMatchObject({ kind: 'comic_studio', title: 'Studio comic', logline: 'A storm.', pages: { planned: 8, drawn: 3 } });
    // The mirror's coverImageId is page 1's thumbnail when no cover is made: no cover fact is sent for a v4 comic.
    expect(context.projectSnapshot).not.toHaveProperty('cover');
    expect(context.allProjectsSummary?.[0]).not.toHaveProperty('hasCover');
    // The classic report's panel and image counts (0 panels, 1 image: the thumbnail) never sit beside "3 of 8 drawn".
    expect(context.reportSummary?.storage).toBeDefined();
    expect(context.reportSummary?.storage).not.toHaveProperty('panelsCount');
    expect(context.reportSummary?.storage).not.toHaveProperty('imageCount');
    expect(context.allProjectsSummary?.[0]).toMatchObject({ id: 'v4', kind: 'comic_studio', title: 'Studio comic', pagesPlanned: 8, pagesDrawn: 3 });
    expect(context.allProjectsSummary?.[1]).toMatchObject({ id: 'classic', panelCount: 1, generatedPanels: 1 });
  });

  it('a classic comic keeps its storage counts', async () => {
    usage.status = status(true);
    const context = await send(classic);
    expect(context.reportSummary?.storage).toMatchObject({ panelsCount: 1 });
  });
});

// The panel's footer showed the assistant limit as "{remaining}/{limit} left" for every signed-in account, and a
// signed-in account's figures are its CT wallet: "45000/50000 left" is the "$4.50" this package keeps out of the reply.
describe('the limit line under the composer', () => {
  const ask = async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
    const box = screen.getByPlaceholderText('Ask a question…');
    fireEvent.change(box, { target: { value: 'How much is left?' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByText('ok');
  };

  it('never shows a signed-in account’s CT figures, even if a server sent them', async () => {
    vi.mocked(queryUniversalAssistant).mockResolvedValueOnce({
      text: 'ok', model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false },
      limitInfo: { scope: 'free', by: 'user', limit: 50_000, remaining: 45_000 }
    });
    await ask();
    expect(screen.queryByText(/45000|50000|\d+\/\d+ left/)).toBeNull();
  });

  it('shows a guest how many of the hour’s questions are left', async () => {
    auth.user = null;
    try {
      vi.mocked(queryUniversalAssistant).mockResolvedValueOnce({
        text: 'ok', model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false },
        limitInfo: { scope: 'guest', by: 'ip', limit: 5, remaining: 4 }
      });
      await ask();
      expect(screen.getByText('4/5 left')).toBeTruthy();
    } finally {
      auth.user = { id: 'synthetic-account' };
    }
  });

  // The guest limit is 5, and the counter turned danger at "remaining <= 5" (the account wallet's threshold, kept when
  // the counter became guests only): every guest saw a red counter from the first answer. A neutral allowance reads
  // muted; danger ink, with its words, comes only at the last question.
  const guestCounter = async (remaining: number) => {
    auth.user = null;
    try {
      vi.mocked(queryUniversalAssistant).mockResolvedValueOnce({
        text: 'ok', model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false },
        limitInfo: { scope: 'guest', by: 'ip', limit: 5, remaining }
      });
      await ask();
      return document.querySelector<HTMLElement>('[data-guest-counter]');
    } finally {
      auth.user = { id: 'synthetic-account' };
    }
  };

  it.each([5, 4, 2])('a guest with %i of 5 questions left sees a muted counter, not a warning', async (remaining) => {
    const counter = await guestCounter(remaining);
    expect(counter?.textContent).toBe(`${remaining}/5 left`);
    expect(counter?.className).toContain(MUTED);
    expect(counter?.className).not.toContain(TONE_TEXT.danger);
    expect(counter?.dataset.guestCounter).toBe('neutral');
  });

  it.each([
    [1, '1/5 left · Last question this hour'],
    [0, '0/5 left · Sign in to keep going']
  ])('a guest with %i left sees danger ink with its words', async (remaining, words) => {
    const counter = await guestCounter(remaining);
    expect(counter?.textContent).toBe(words);
    expect(counter?.className).toContain(TONE_TEXT.danger);
    expect(counter?.dataset.guestCounter).toBe('last');
  });
});

describe('the usage suggestion', () => {
  it('asks about usage left, in the product’s words (no tokens or money)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
    fireEvent.click(screen.getByRole('button', { name: 'Usage & limits' }));
    const query = vi.mocked(queryUniversalAssistant);
    await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
    expect(query.mock.calls[0][0]).toBe('How much of my usage is left, and how do limits work on my account?');
    expect(screen.queryByRole('button', { name: /Tokens/ })).toBeNull();
  });
});
