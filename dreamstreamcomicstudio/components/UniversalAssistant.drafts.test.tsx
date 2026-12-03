// Never lose a draft (G20; docs/features/composer-drafts.md) in the floating assistant: a question half written stays
// through a visit to Chat or a comic (the assistant unmounts there) and a reload, goes when it is sent, and goes with
// the account on a sign-out.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { UniversalAssistantResponse } from '../apiTypes';

const auth = vi.hoisted(() => ({ user: { id: 'account-drafts' } as null | { id: string } }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../services/geminiService', () => ({ queryUniversalAssistant: vi.fn() }));
vi.mock('../services/db', () => ({
  getUsageLimits: vi.fn(async () => null),
  getUserProfile: vi.fn(async () => null),
  loadArtifactsForProject: vi.fn(async () => [])
}));
vi.mock('../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../services/feedback', () => ({ detectSentiment: vi.fn(() => null), submitFeedback: vi.fn() }));

const { UniversalAssistant } = await import('./UniversalAssistant');
const { queryUniversalAssistant } = await import('../services/geminiService');
const { __reloadComposerDraftsForTests } = await import('../services/composerDrafts');
const { forgetOtherIdentities } = await import('../services/sessionIdentity');
const { resetAssistantThreadsForTests } = await import('../services/assistantThread');

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
const box = () => screen.getByPlaceholderText('Ask a question…') as HTMLInputElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  auth.user = { id: 'account-drafts' };
  window.sessionStorage.clear();
  resetAssistantThreadsForTests();
});

describe('the assistant’s question box keeps its draft', () => {
  it('through a visit elsewhere and a reload, and clears once the question goes', async () => {
    const first = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    fireEvent.change(box(), { target: { value: 'How do I share a comic' } });
    first.unmount(); // a visit to Chat: the assistant unmounts

    const second = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    expect(box().value).toBe('How do I share a comic');
    second.unmount();

    __reloadComposerDraftsForTests();
    render(<UniversalAssistant currentView="home" projects={[]} />);
    open();
    expect(box().value).toBe('How do I share a comic');

    const answer: UniversalAssistantResponse = { text: 'From the Share button.', model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false } };
    vi.mocked(queryUniversalAssistant).mockResolvedValueOnce(answer);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('');
    expect(await screen.findByText('From the Share button.')).toBeInTheDocument();
  });

  it('goes with the account on a sign-out', () => {
    const view = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    fireEvent.change(box(), { target: { value: 'Something private' } });
    view.unmount();
    auth.user = null;
    act(() => forgetOtherIdentities('guest'));
    render(<UniversalAssistant currentView="home" projects={[]} />);
    open();
    expect(box().value).toBe('');
  });
});
