// The assistant keeps its thread, gives calm errors and saves to the right story (fx-assistant;
// docs/features/universal-assistant.md § Thread, Errors, Save to story).
//
// - The thread lives in services/assistantThread.ts: a remount (a visit to Chat or a comic) and a reload keep it; a
//   reply on its way when the page changes is stopped in place and its late answer dropped.
// - A 402 or 503 is one calm bubble in the server's own words (never "check your API key", never a reason code), kept
//   out of the model's history with the question it answers.
// - A reply saves into the comic it was asked about; when another comic opens, the panel says which comic the chat is
//   about and offers a fresh start.
// - An IME Enter never sends. The reply's Listen/Stop row stays visible while it reads aloud.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { UniversalAssistantResponse } from '../apiTypes';
import type { Project } from '../types';
import { resetAssistantThreadsForTests } from '../services/assistantThread';

const auth = vi.hoisted(() => ({ user: { id: 'account-a' } as null | { id: string } }));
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
const query = vi.mocked(queryUniversalAssistant);

const reply = (text: string): UniversalAssistantResponse => ({ text, model: 'fixture', policy: { scope: 'conversation', offTopicBlocked: false } });
/** What apiClient throws (an ApiError's fields), without importing the client. */
const apiError = (status: number, message: string, code?: string, details?: unknown) => Object.assign(new Error(message), { status, code, details });
const deferred = () => {
  let resolve!: (value: UniversalAssistantResponse) => void;
  const promise = new Promise<UniversalAssistantResponse>((r) => { resolve = r; });
  return { promise, resolve };
};

const harbour = { id: 'comic-a', name: 'Harbour Festival', state: { panels: [] } } as unknown as Project;
const lanterns = { id: 'comic-b', name: 'Lantern Night', state: { panels: [] } } as unknown as Project;
const studioComic = { id: 'comic-v4', name: 'Rooftop Heist', state: { studioVersion: 4 } } as unknown as Project;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  auth.user = { id: 'account-a' };
  query.mockReset();
  // Storage first: a still-mounted panel re-reads the thread when memory empties, and must find nothing.
  window.sessionStorage.clear();
  resetAssistantThreadsForTests();
  vi.clearAllMocks();
});

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
const ask = (text: string) => {
  const box = screen.getByPlaceholderText('Ask a question…');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
};

describe('the thread survives', () => {
  it('a remount (a visit to Chat or a comic) and a reload keep the conversation', async () => {
    query.mockResolvedValueOnce(reply('Pages come from the plan.'));
    const first = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('How do pages work?');
    expect(await screen.findByText('Pages come from the plan.')).toBeInTheDocument();
    first.unmount();

    const second = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    expect(screen.getByText('How do pages work?')).toBeInTheDocument();
    expect(screen.getByText('Pages come from the plan.')).toBeInTheDocument();
    second.unmount();

    // A reload: the page's memory is gone, this tab's storage is not.
    resetAssistantThreadsForTests();
    render(<UniversalAssistant currentView="home" projects={[]} />);
    open();
    expect(screen.getByText('Pages come from the plan.')).toBeInTheDocument();
  });

  it('another account never sees it', async () => {
    query.mockResolvedValueOnce(reply('Private answer.'));
    const first = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('My question');
    await screen.findByText('Private answer.');
    first.unmount();
    auth.user = { id: 'account-b' };
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    expect(screen.queryByText('Private answer.')).toBeNull();
    expect(screen.getByText('How can I help?')).toBeInTheDocument();
  });

  it('a reply on its way when the page changes is stopped in place, its late answer dropped; Ask again sends it again', async () => {
    const late = deferred();
    query.mockReturnValueOnce(late.promise);
    const first = render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('Will this come back?');
    await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
    const signal = query.mock.calls[0][3]?.signal;
    first.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => late.resolve(reply('A late answer.')));

    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    expect(screen.getByText('Will this come back?')).toBeInTheDocument();
    expect(screen.getByText('Stopped before a reply.')).toBeInTheDocument();
    expect(screen.queryByText('A late answer.')).toBeNull();

    query.mockResolvedValueOnce(reply('Yes, it did.'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(await screen.findByText('Yes, it did.')).toBeInTheDocument();
    const [message, history] = query.mock.calls[1];
    expect(message).toBe('Will this come back?');
    expect(history).toEqual([]);
    expect(screen.getAllByText('Will this come back?')).toHaveLength(1);
    expect(screen.queryByText('Stopped before a reply.')).toBeNull();
  });

  it('Stop cancels the reply and marks the question stopped; Send comes back', async () => {
    const late = deferred();
    query.mockReturnValueOnce(late.promise);
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('A slow one');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop reply' }));
    expect(query.mock.calls[0][3]?.signal?.aborted).toBe(true);
    expect(screen.getByText('Stopped before a reply.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument();
    await act(async () => late.resolve(reply('Too late.')));
    expect(screen.queryByText('Too late.')).toBeNull();
  });
});

describe('calm errors', () => {
  const usageSentence =
    "You've used all of your DreamStream usage. It doesn't reset on its own — ask us for a top-up, or add your own API key in Settings → API keys to keep going.";

  it('402: the server’s own usage sentence as the bubble; a raw reason code never shows', async () => {
    query.mockRejectedValueOnce(apiError(402, usageSentence, 'BILLING_LIMIT_EXCEEDED'));
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('Draw me a page');
    const bubble = await screen.findByText(usageSentence);
    expect(bubble).toHaveAttribute('role', 'status');
    expect(screen.queryByText(/check your API key/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    query.mockRejectedValueOnce(apiError(402, 'Usage limit reached (DAILY_LIMIT_EXCEEDED).', 'BILLING_LIMIT_EXCEEDED'));
    ask('And another');
    expect(await screen.findByText("You've used your DreamStream usage for now, so I can't answer this one. Nothing was spent.")).toBeInTheDocument();
    expect(screen.queryByText(/DAILY_LIMIT_EXCEEDED/)).toBeNull();
  });

  it('503 busy: the server’s sentence, and Try again asks the same question once more', async () => {
    const busy = "The assistant's free model is busy right now. Nothing was spent — try again in a minute.";
    query.mockRejectedValueOnce(apiError(503, busy, 'ASSISTANT_BUSY'));
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('Hello?');
    expect(await screen.findByText(busy)).toBeInTheDocument();
    expect(screen.queryByText(/API key/i)).toBeNull();
    query.mockResolvedValueOnce(reply('Hello again.'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Hello again.')).toBeInTheDocument();
    expect(screen.queryByText(busy)).toBeNull();
    expect(screen.getAllByText('Hello?')).toHaveLength(1);
    expect(query.mock.calls[1][0]).toBe('Hello?');
  });

  it('a failure or a rate limit never goes back to the model as history, nor the question it answers', async () => {
    query.mockRejectedValueOnce(apiError(503, 'busy', 'ASSISTANT_BUSY'));
    query.mockRejectedValueOnce(apiError(429, 'Assistant guest limit reached (5 requests/hour).', 'ASSISTANT_RATE_LIMITED', { scope: 'guest', limit: 5 }));
    query.mockResolvedValueOnce(reply('Answer three.'));
    query.mockResolvedValueOnce(reply('Answer four.'));
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('One');
    await screen.findByRole('button', { name: 'Try again' });
    ask('Two');
    expect(await screen.findByText(/^Guests can ask 5 questions an hour\./)).toBeInTheDocument();
    ask('Three');
    await screen.findByText('Answer three.');
    ask('Four');
    await screen.findByText('Answer four.');
    expect(query.mock.calls.map((call) => call[1])).toEqual([
      [],
      [],
      [],
      [{ role: 'user', text: 'Three' }, { role: 'model', text: 'Answer three.' }]
    ]);
  });
});

describe('save to the right story', () => {
  it('a project change says what the chat is about and offers a fresh start; a reply still saves into its own comic', async () => {
    query.mockResolvedValueOnce(reply('Give the festival a lost dog.'));
    const onSaveToStory = vi.fn(() => 'saved' as const);
    const view = render(<UniversalAssistant currentView="editor" projects={[harbour, lanterns]} activeProject={harbour} onSaveToStory={onSaveToStory} />);
    open();
    ask('What would make the festival funnier?');
    await screen.findByText('Give the festival a lost dog.');
    expect(screen.getByRole('button', { name: 'Save to story' })).toBeInTheDocument();
    expect(screen.queryByText(/This chat is about/)).toBeNull();

    view.rerender(<UniversalAssistant currentView="editor" projects={[harbour, lanterns]} activeProject={lanterns} onSaveToStory={onSaveToStory} />);
    const banner = screen.getByText(/This chat is about/).closest('[data-thread-moved-on]') as HTMLElement;
    expect(banner).toHaveTextContent('This chat is about Harbour Festival.');
    // The reply names its own comic, and saves there: never into the comic open now.
    const save = screen.getByRole('button', { name: 'Save to story · Harbour Festival' });
    fireEvent.click(save);
    expect(onSaveToStory).toHaveBeenCalledExactlyOnceWith('comic-a', 'Give the festival a lost dog.');
    expect(screen.getByRole('button', { name: 'Saved to story · Harbour Festival' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(screen.queryByText(/This chat is about/)).toBeNull();
    expect(screen.queryByText('Give the festival a lost dog.')).toBeNull();
    expect(screen.getByText('How can I help?')).toBeInTheDocument();
  });

  it('a Comic Studio comic: Save for the Director; a full note box says so; no comic: no save at all', async () => {
    query.mockResolvedValueOnce(reply('Open on the rooftop at night.'));
    query.mockResolvedValueOnce(reply('A general answer.'));
    const onSaveToStory = vi.fn(() => 'full' as const);
    const view = render(<UniversalAssistant currentView="reader" projects={[studioComic]} activeProject={studioComic} onSaveToStory={onSaveToStory} />);
    open();
    ask('How should it open?');
    await screen.findByText('Open on the rooftop at night.');
    fireEvent.click(screen.getByRole('button', { name: 'Save for the Director' }));
    expect(onSaveToStory).toHaveBeenCalledWith('comic-v4', 'Open on the rooftop at night.');
    expect(screen.getByText("There's already a lot waiting for the Director in Rooftop Heist. Open it and send that first.")).toBeInTheDocument();
    // That line stays on screen with a mouse too (its row does not fade out under it).
    const row = document.querySelector('[data-reply-actions]') as HTMLElement;
    expect(opacityWithMouse(await compile(row.className.split(/\s+/).filter(Boolean)), row)).toBe('1');

    view.rerender(<UniversalAssistant currentView="dashboard" projects={[studioComic]} onSaveToStory={onSaveToStory} />);
    ask('Something general');
    await screen.findByText('A general answer.');
    expect(screen.getAllByRole('button', { name: /^Save/ })).toHaveLength(1);
  });

  it('the saved mark outlives a remount', async () => {
    query.mockResolvedValueOnce(reply('Keep the lanterns warm.'));
    const props = { currentView: 'editor', projects: [lanterns], activeProject: lanterns, onSaveToStory: vi.fn(() => 'saved' as const) };
    const first = render(<UniversalAssistant {...props} />);
    open();
    ask('Colour?');
    await screen.findByText('Keep the lanterns warm.');
    fireEvent.click(screen.getByRole('button', { name: 'Save to story' }));
    first.unmount();
    render(<UniversalAssistant {...props} />);
    open();
    expect(screen.getByRole('button', { name: 'Saved to story' })).toBeDisabled();
  });
});

describe('Enter', () => {
  it('an IME composition’s Enter never sends; a plain Enter does', async () => {
    query.mockResolvedValue(reply('ok'));
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    const box = screen.getByPlaceholderText('Ask a question…');
    expect(box).toHaveAttribute('enterkeyhint', 'send');
    fireEvent.change(box, { target: { value: 'にほん' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    expect(query).not.toHaveBeenCalled();
    expect(box).toHaveValue('にほん');
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
    expect(query.mock.calls[0][0]).toBe('にほん');
  });
});

/** The app folder, where tailwind.config.cjs lives. */
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(APP_ROOT, 'package.json'));
const tailwindConfig = req(path.join(APP_ROOT, 'tailwind.config.cjs')) as { theme: { screens: Record<string, string | { raw: string }> } };
const CAN_HOVER = (tailwindConfig.theme.screens['can-hover'] as { raw: string }).raw.replace(/\s+/g, '');
const compile = async (classes: string[]): Promise<postcss.Root> => {
  const tailwind = req('tailwindcss') as (config: unknown) => postcss.AcceptedPlugin;
  const result = await postcss([tailwind({ ...tailwindConfig, content: [{ raw: `<div class="${classes.join(' ')}"></div>`, extension: 'html' }] })]).process('@tailwind utilities;', { from: undefined });
  return postcss.parse(result.css);
};

/**
 * The row's opacity on a mouse-and-hover screen once the pointer has moved away, from the CSS this app's Tailwind builds
 * for its own classes: every rule whose selector the element matches now, without the hover and focus reveals, the
 * most specific last.
 */
const opacityWithMouse = (root: postcss.Root, el: Element): string => {
  const hits: Array<{ value: string; weight: number; order: number }> = [];
  let order = 0;
  root.walkRules((rule) => {
    const parent = rule.parent as postcss.AtRule | undefined;
    const inMedia = parent?.type === 'atrule' && parent.name === 'media';
    if (inMedia && parent.params.replace(/\s+/g, '') !== CAN_HOVER) return;
    let value: string | undefined;
    rule.walkDecls('opacity', (d) => { value = d.value; });
    if (value === undefined) return;
    for (const selector of rule.selectors) {
      if (/:hover|:focus/.test(selector) || !el.matches(selector)) continue;
      // Specificity enough to order these rules: classes, attributes and pseudo-classes outside :has(), plus inside it.
      const plain = selector.replace(/\\./g, 'x');
      const weight = (plain.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).filter((m) => m !== ':has').length;
      hits.push({ value, weight, order: order++ });
    }
  });
  if (!hits.length) return '1';
  hits.sort((a, b) => a.weight - b.weight || a.order - b.order);
  return hits[hits.length - 1].value;
};

describe('the Listen/Stop row', () => {
  it('stays visible with a mouse while its reply is read aloud (and hides again after)', async () => {
    const speak = vi.fn();
    Object.assign(window, {
      speechSynthesis: { getVoices: () => [{ localService: true, lang: 'en-US', default: true }], speak, cancel: vi.fn() },
      SpeechSynthesisUtterance: class { text: string; voice: unknown; lang = ''; onend: null | (() => void) = null; onerror: null | (() => void) = null; constructor(t: string) { this.text = t; } }
    });
    query.mockResolvedValueOnce(reply('Read me.'));
    render(<UniversalAssistant currentView="dashboard" projects={[]} />);
    open();
    ask('Say something');
    await screen.findByText('Read me.');
    const row = document.querySelector('[data-reply-actions]') as HTMLElement;
    expect(row.className).not.toMatch(/(^|\s)sm:opacity-0/);
    const css = await compile(row.className.split(/\s+/).filter(Boolean));
    expect(opacityWithMouse(css, row)).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'Read reply aloud' }));
    expect(speak).toHaveBeenCalled();
    expect(opacityWithMouse(css, row)).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Stop reading reply' }));
    expect(opacityWithMouse(css, row)).toBe('0');
  });
});
