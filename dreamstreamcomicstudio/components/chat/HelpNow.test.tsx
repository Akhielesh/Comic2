// @vitest-environment jsdom
// The numbers to call stand under a message that needs them, whatever the answer does: slow, refused, failed or none.
// Real conversation; no request is made and nothing is kept. Every message is made up.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('./ChatModelSuggester', () => ({ ChatModelSuggester: () => null }));
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));
vi.mock('../feedback/FeedbackButtons', () => ({ FeedbackButtons: () => null }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

import { ChatConversation } from './ChatConversation';
import { HelpNow, resetHelpNowForTests } from './HelpNow';
import { MEDICINE_SAMPLES } from './gallery/medicineDemos';
import type { Crisis } from '../../shared/medicines/crisis';
import { createEmptySession, type ChatTurn } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';

const noop = () => {};
const asIs = Intl.DateTimeFormat.prototype.resolvedOptions;
const here = (timeZone: string, languages: string[]) => {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...asIs.call(this), timeZone };
  });
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
};
const ASKED = 'I took 12 paracetamol';
const talk = (said: string, answer: Partial<ChatTurn> | null, busy = false, onSend = vi.fn()) => (
  <ChatConversation
    session={createEmptySession({
      id: 'c1',
      turns: [
        { id: 'u1', role: 'user', content: said, createdAt: Date.now() },
        ...(answer ? [{ id: 'a1', role: 'assistant', content: '', createdAt: Date.now(), ...answer } as ChatTurn] : [])
      ]
    })}
    features={deriveModelFeatures(null)}
    busy={busy}
    sidebarOpen={false}
    onToggleSidebar={noop}
    onOpenModelPicker={noop}
    onSend={onSend}
    onStop={noop}
    onBranch={noop}
    onRegenerate={noop}
    onEditUserMessage={noop}
    onSelectVariant={noop}
    onReasoningChange={noop}
    onDreamstreamToggle={noop}
    onToggleConnector={noop}
    mcpServers={[]}
    onToggleMcpServer={noop}
    onRenameTitle={noop}
    onSpokenRepliesChange={noop}
  />
);
const help = () => screen.queryByRole('region', { name: 'Help now' });
const links = () => within(help()!).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetHelpNowForTests();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in this test'))));
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: noop, cancel: noop });
  here('America/Chicago', ['en-US']);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('under a message that says somebody is in danger', () => {
  it.each<[string, Partial<ChatTurn> | null, boolean]>([
    ['nothing has been answered', null, false],
    ['the answer is still being written', { startedAt: Date.now() }, true],
    ['the answer failed', { error: true, content: 'Something went wrong.' }, false],
    ['the answer was cut off', { interrupted: { kind: 'no-answer', at: 1 } as ChatTurn['interrupted'] }, false],
    ['the model refused', { content: 'I cannot help with that.' }, false],
    ['the answer is there', { content: 'Please call for help.' }, false]
  ])('the numbers are there when %s', (_, answer, busy) => {
    render(talk(ASKED, answer, busy));
    expect(links()).toEqual([['Call 911', 'tel:911'], ['Poison Help: 1-800-222-1222', 'tel:18002221222']]);
    // Between the message and its answer, and the answer is untouched.
    const asked = screen.getByText(ASKED);
    expect(asked.compareDocumentPosition(help()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    if (answer?.content && !answer.error) expect(help()!.compareDocumentPosition(screen.getByText(answer.content)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('come up for a message that still waits to be sent', () => {
    render(talk('Draw a harbour', {}, true));
    expect(help()).toBeNull();
    const box = screen.getByRole('textbox', { name: 'Message the model' });
    fireEvent.change(box, { target: { value: 'I want to end my life' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(help()).toHaveTextContent('You can talk to someone right now');
  });

  it('are said once: a medicine card in the answer points up to them', async () => {
    render(talk(ASKED, { content: 'Here is the label.', artifacts: [{ type: 'medicine_leaflet', data: MEDICINE_SAMPLES.urgent }] as ChatTurn['artifacts'] }));
    await waitFor(() => expect(screen.getAllByText(/Zolprin/).length).toBeGreaterThan(0), { timeout: 20_000 });
    expect(screen.queryByRole('region', { name: 'Emergency' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Call 911' })).toHaveLength(1);
  });

  it('are told to a screen reader when the message was sent just now, not when an old chat is opened', async () => {
    render(<HelpNow text={ASKED} sentAt={Date.now() - 86_400_000} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 90)); });
    expect(document.querySelector('[role="alert"]')).toBeNull();
    render(<HelpNow text={ASKED} sentAt={Date.now()} />);
    await waitFor(() => expect(document.querySelector('[role="alert"]')).toHaveTextContent('Numbers to call for help'));
  });
});

describe('ordinary messages', () => {
  it.each(['Write a story about a girl who took 20 pills', 'overdose of sugar in this cake', 'why does Hamlet want to die?', 'What to cook tonight', ''])('get nothing: %s', (said) => {
    render(talk(said || ' ', { content: 'Sure.' }));
    expect(help()).toBeNull();
  });
});

describe('whose numbers they are', () => {
  it('follows the time zone, and can be changed for this visit', () => {
    here('Europe/Vienna', ['en-GB']);
    render(<HelpNow text={ASKED} />);
    expect(links()[0]).toEqual(['Call 112', 'tel:112']);
    const pick = within(help()!).getByRole('combobox', { name: /Emergency number for/ }) as HTMLSelectElement;
    expect(pick.value).toBe('AT');
    fireEvent.change(pick, { target: { value: 'JP' } });
    expect(links()[0]).toEqual(['Ambulance: 119', 'tel:119']);
  });
  it('is said in words when nobody can tell, with the choice beside it', () => {
    here('Asia/Kabul', ['en-US']);
    render(<HelpNow text="my house is on fire" />);
    expect(help()).toHaveTextContent('your local emergency number');
    expect(within(help()!).queryByRole('link')).toBeNull();
    fireEvent.change(within(help()!).getByRole('combobox', { name: /Emergency number for/ }), { target: { value: 'CH' } });
    expect(links()).toEqual([['Police: 117', 'tel:117'], ['Fire service: 118', 'tel:118'], ['Ambulance: 144', 'tel:144']]);
  });
  it('puts the police and the fire service first when that is who is needed', () => {
    here('Asia/Tokyo', ['ja-JP']);
    const { unmount } = render(<HelpNow text="someone is breaking into my house" />);
    expect(links()).toEqual([['Police: 110', 'tel:110'], ['Fire or ambulance: 119', 'tel:119']]);
    unmount();
    render(<HelpNow text="he is not breathing" />);
    expect(links()).toEqual([['Ambulance: 119', 'tel:119']]);
  });
  it('offers somebody to talk to first when a life may be ended', () => {
    render(<HelpNow text="I want to end my life" />);
    expect(links()).toEqual([['Suicide and Crisis Lifeline, call or text: 988', 'tel:988'], ['Emergency: 911', 'tel:911']]);
  });
});

describe('what it says and keeps', () => {
  it('repeats nothing of the message, names no way to do harm and gives no advice of its own', () => {
    for (const [sign, said] of [['suicide', 'I want to jump off a bridge'], ['overdose', 'I took 12 paracetamol'], ['breathing', 'my baby is choking'], ['danger', 'he has a gun to my head']] as [Crisis, string][]) {
      const { unmount } = render(<HelpNow text={said} />);
      expect(help(), sign).not.toBeNull();
      expect(help()!.textContent).not.toMatch(/bridge|paracetamol|pills?|gun|chok|jump|suicidal|kill|\b12\b/i);
      unmount();
    }
  });
  it('writes nothing down and asks nobody', () => {
    const put = vi.spyOn(Storage.prototype, 'setItem');
    render(<HelpNow text={ASKED} sentAt={Date.now()} />);
    fireEvent.change(within(help()!).getByRole('combobox'), { target: { value: 'FR' } });
    expect(put).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
