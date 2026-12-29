// @vitest-environment jsdom
// The start screen: a real message box on Home, starters that fill it and never send, Tab to walk the parts in brackets,
// and "For you" only when there is something real to show. Opening it asks the server for nothing.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEmptySession, type ChatSession } from '../../services/chatStorage';
import { CHAT_COMIC_EVENT } from '../../services/chatComicLink';
import { OPEN_DASHBOARD_EVENT } from '../../services/customDashboards';
import { __resetComposerDraftsForTests, DraftOwnerContext } from '../../services/composerDrafts';
import type { Project } from '../../types';
import { ChatHome } from './ChatHome';
import { StartScreen, StartScreenContext, type StartComposerProps, type StartScreenData } from './StartScreen';

const noop = () => undefined;
const composer = (over: Partial<StartComposerProps> = {}): StartComposerProps => ({
  draftId: 'blank',
  busy: false,
  features: { reasoning: false, webSearch: false, vision: true, structured: true, longContext: false, contextLength: 100_000 },
  reasoningLevel: 'none',
  dreamstreamAccess: false,
  enabledTools: [],
  toolsSupported: true,
  mcpServers: [],
  enabledMcpServers: [],
  onReasoningChange: noop,
  onDreamstreamToggle: noop,
  onToggleConnector: noop,
  onToggleMcpServer: noop,
  onSend: noop,
  onStop: noop,
  ...over
});
const chat = (id: string, title: string, over: Partial<ChatSession> = {}): ChatSession => ({
  ...createEmptySession({ id }),
  title,
  turns: [{ id: `${id}-u`, role: 'user', content: 'Hi', createdAt: 1 }, { id: `${id}-a`, role: 'assistant', content: 'Hello', createdAt: 2 }] as ChatSession['turns'],
  updatedAt: Date.now() - 60_000,
  ...over
});
const home = (data: Partial<StartScreenData> = {}, props: Partial<StartComposerProps> = {}) =>
  render(
    <DraftOwnerContext.Provider value="guest">
      <StartScreenContext.Provider value={{ userName: 'Rowan Ash', sessions: [], onOpenChat: noop, ...data }}>
        <ChatHome composer={composer(props)} />
      </StartScreenContext.Provider>
    </DraftOwnerContext.Provider>
  );
const box = () => screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
const picked = () => box().value.slice(box().selectionStart, box().selectionEnd);
const frame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });

const calls = vi.fn(async () => new Response('{}'));
beforeEach(() => {
  __resetComposerDraftsForTests();
  localStorage.clear();
  vi.stubGlobal('fetch', calls);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  calls.mockClear();
});

describe('Home', () => {
  it('has a real message box: what is typed there is what is sent', async () => {
    const onSend = vi.fn(async () => true);
    home({}, { onSend });
    fireEvent.change(box(), { target: { value: 'What should I cook?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect((onSend.mock.calls as unknown[][])[0][0]).toBe('What should I cook?');
  });

  it('greets by first name and asks the server for nothing', async () => {
    home();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Good (morning|afternoon|evening), Rowan$/);
    await frame();
    expect(calls).not.toHaveBeenCalled();
  });

  it('a new person sees the ways in with what each gives back, and no "For you"', () => {
    home();
    expect(screen.queryByText('For you')).toBeNull();
    expect(screen.getByRole('button', { name: /Study something/ }).textContent).toContain('A short lesson, then a quiz');
  });

  it('a starter fills the box, selects its first part and sends nothing; Tab moves to the next part', async () => {
    const onSend = vi.fn(async () => true);
    home({}, { onSend });
    fireEvent.click(screen.getByRole('button', { name: /Plan a trip/ }));
    await frame();
    expect(box().value).toContain('Plan a trip to [place] for [number] days.');
    expect(document.activeElement).toBe(box());
    expect(picked()).toBe('[place]');
    expect(screen.getByRole('status').textContent).toContain('3 parts in brackets');
    fireEvent.keyDown(box(), { key: 'Tab' });
    expect(picked()).toBe('[number]');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('a tap inside a part selects all of it, so typing replaces it', async () => {
    home();
    fireEvent.click(screen.getByRole('button', { name: /^Plan a trip/ }));
    await frame();
    const at = box().value.indexOf('[number]') + 3;
    box().setSelectionRange(at, at);
    fireEvent.click(box());
    expect(picked()).toBe('[number]');
    box().setSelectionRange(2, 2);
    fireEvent.click(box());
    expect(picked()).toBe('');
  });

  it('Tab leaves the box as usual once no part is left', () => {
    home();
    fireEvent.change(box(), { target: { value: 'Plan a trip to Rome for 4 days.' } });
    expect(fireEvent.keyDown(box(), { key: 'Tab' })).toBe(true); // not prevented
    fireEvent.change(box(), { target: { value: 'Teach me [topic]' } });
    expect(fireEvent.keyDown(box(), { key: 'Tab', shiftKey: true })).toBe(true);
  });

  it('the first Send with a part still empty goes to the part; the second sends it as it is', async () => {
    const onSend = vi.fn(async () => true);
    home({}, { onSend });
    fireEvent.click(screen.getByRole('button', { name: /Study something/ }));
    await frame();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await frame();
    expect(onSend).not.toHaveBeenCalled();
    await waitFor(() => expect(box().value).toContain('Teach me [topic]'));
    expect(picked()).toBe('[topic]');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('keeps what was already written when a starter is chosen', async () => {
    home();
    fireEvent.change(box(), { target: { value: 'We are two adults and a dog.' } });
    fireEvent.click(screen.getByRole('button', { name: /Plan a trip/ }));
    await frame();
    expect(box().value).toMatch(/^We are two adults and a dog\.\n\nPlan a trip to/);
    expect(picked()).toBe('[place]');
  });

  it('switches on the tools a starter needs', () => {
    const onUseTools = vi.fn();
    home({ onUseTools });
    fireEvent.click(screen.getByRole('button', { name: /Catch up on email/ }));
    expect(onUseTools).toHaveBeenCalledWith('productivity');
  });
});

describe('For you', () => {
  it('opens the chat, the board and the comic it names', () => {
    localStorage.setItem('ds.dashboards.v1', JSON.stringify([{ id: 'b1', name: 'Morning', tiles: [{ id: 't', tool: 'get_weather', args: {}, label: 'Weather' }], createdAt: new Date().toISOString() }]));
    localStorage.setItem('ds.dashboards.active.v1', 'b1');
    const onOpenChat = vi.fn();
    const comic = { id: 'c1', name: 'Lost dog', createdAt: 1, updatedAt: Date.now(), isPublic: false, state: { panels: [{ imageUrl: 'x' }, {}] } } as unknown as Project;
    home({ sessions: [chat('s1', 'Sourdough')], comics: [comic], onOpenChat });
    const list = within(screen.getByRole('region', { name: 'For you' }));

    fireEvent.click(list.getByRole('button', { name: /Sourdough/ }));
    expect(onOpenChat).toHaveBeenCalledWith('s1');

    const opened = vi.fn();
    window.addEventListener(OPEN_DASHBOARD_EVENT, opened);
    fireEvent.click(list.getByRole('button', { name: /Morning.*had open last/ }));
    window.removeEventListener(OPEN_DASHBOARD_EVENT, opened);
    expect(opened).toHaveBeenCalledTimes(1);

    const asked = vi.fn();
    const onComic = (e: Event) => asked((e as CustomEvent).detail);
    window.addEventListener(CHAT_COMIC_EVENT, onComic);
    fireEvent.click(list.getByRole('button', { name: /Lost dog.*1 of 2 panels drawn/ }));
    window.removeEventListener(CHAT_COMIC_EVENT, onComic);
    expect(asked).toHaveBeenCalledWith({ kind: 'open', id: 'c1' });
  });
});

describe('in a chat', () => {
  it('has no box of its own, and its starters fill the one the chat has', async () => {
    const seen = vi.fn();
    const onCompose = (e: Event) => seen((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:compose', onCompose);
    render(
      <StartScreenContext.Provider value={{ sessions: [], onOpenChat: noop }}>
        <StartScreen />
      </StartScreenContext.Provider>
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.querySelector('[data-chat-empty]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Make a comic/ }));
    window.removeEventListener('dreamstream:compose', onCompose);
    expect(seen.mock.calls[0][0]).toMatch(/^Help me start a comic about/);
    await frame();
  });

  it('every way in is a 44 px target on touch', () => {
    localStorage.clear();
    render(
      <StartScreenContext.Provider value={{ sessions: [chat('s1', 'Sourdough')], onOpenChat: noop }}>
        <StartScreen />
      </StartScreenContext.Provider>
    );
    expect(screen.getByRole('button', { name: 'Plan a trip' }).className).toContain('coarse:min-h-[var(--ds-density-touch)]');
  });
});
